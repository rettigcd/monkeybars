# Keibler Embedded Metadata Format — Specification

This document specifies the file format Keibler uses to embed its own metadata
(tags, tag bounding-box areas, rotation, rating, photo date, soft-delete flag,
etc.) directly inside image files. It is written to be implementable by a
third-party program that needs to **read** metadata Keibler has written, or
**write** metadata that Keibler can read, without access to Keibler's source
code.

**Versions.** This document is meant to cover every version of the format.
Each version is listed here; §6 explains how a reader tells them apart.

| Version | Version marker | Described in |
|---|---|---|
| 0 | none | §2 – §9 |

Version 0 is currently the only version. It has no version marker: nothing
in the embedded data identifies it as version 0.

Scope: this spec covers the three plain (unencrypted) image containers
Keibler supports — **JPEG**, **PNG**, and **WebP**. Keibler's separate
encrypted container format (`.kenc`) is intentionally out of scope.

Everything in this document was verified directly against the Keibler source
(`core/Storage/Jpg`, `core/Storage/Png`, `core/Storage/Webp`,
`core/Storage/ImageMapperBase.cs`, `core/Dtos/*`, `core/Primitives/*`) as of
this writing.

---

## 1. Overview

Keibler stores all of its per-image metadata as a single **compact UTF-8 JSON
string** (internally called the "Keibler string") embedded inside the image
file itself, using a container-native mechanism:

| Container | Mechanism | Identifier |
|---|---|---|
| JPEG | APP0 marker (segment) | ASCII id `Keibler` |
| PNG | `iTXt` chunk | keyword `Keibler.Metadata` |
| WebP | RIFF chunk | FourCC `KEIB` |

There is no metadata sidecar file involved in this format — it travels with
the image file. (Keibler separately maintains a per-directory JSON cache file
for performance, but that is a local cache, not part of this interchange
format, and a compliant implementation does not need to produce or consume
it.)

---

## 2. Common Embedding Model

The same rules apply across all three container formats.

### 2.1 One block per file, first match wins

A reader scans the container's markers/chunks **in file order from the
start**. The **first** marker/chunk that both (a) is the correct
marker/chunk type for that container, and (b) carries the correct identifier
string (see §3), is used. Scanning stops there.

- If more than one such block exists in a file (e.g. a hand-edited or
  corrupted file), only the first one is read; the rest are ignored.
- There is **no support for splitting a payload across multiple
  markers/chunks and reassembling it**. The entire (padded) JSON string must
  fit in a single marker/chunk.

### 2.2 Where to insert a new block

If no existing Keibler block is found, a writer must insert the new
marker/chunk **immediately after the first marker/chunk already present in
the file** (i.e., it becomes the file's second marker/chunk). Concretely:

- **JPEG**: right after the first marker following `SOI` (`0xFFD8`) — in
  practice, right after whatever marker (commonly the real JFIF `APP0`, or an
  `APP1`) happens to be first.
- **PNG**: right after the file's first chunk. Per the PNG spec, `IHDR` must
  legally be the first chunk, so in practice this means immediately after
  `IHDR`.
- **WebP**: right after the file's first chunk following the 12-byte
  `RIFF....WEBP` header (typically the `VP8X`/`VP8L`/`VP8 ` chunk).

A reader must not assume the block is in this position, though — a
conformant reader always scans the whole file, since the writer only
*inserts* new blocks there; it does not relocate a block it finds elsewhere.

### 2.3 Padding (recommended)

Keibler's own writer pads the JSON payload with trailing ASCII space
characters (`0x20`) up to the next multiple of **512 bytes**, before
embedding it. This is a pure optimization, not a hard requirement: when a
later edit's JSON happens to encode to the exact same padded byte length as
what's already there, Keibler's writer patches the bytes in place at the same
file offset instead of resizing/rewriting the rest of the file. Padding is
stripped by trimming trailing whitespace when the JSON is parsed back out, so
it is never part of the logical JSON value.

A third-party writer is not required to pad, but SHOULD pad to the same
512-byte boundary with ASCII spaces if it wants its own future edits (or
Keibler's edits to a file it wrote) to have a chance at being applied in
place rather than always triggering a full resize.

A conformant reader MUST `Trim()` (strip leading/trailing whitespace from)
the decoded payload string before parsing it as JSON, to tolerate this
padding.

### 2.4 How writers avoid corrupting the rest of the file

Keibler's writer never rewrites a file from scratch. It either:
- **Patches in place**: if the newly-encoded (padded) block is exactly the
  same byte length as the block being replaced, it overwrites just that
  byte range.
- **Splices**: otherwise, it reads everything in the file *after* the old
  block into memory, seeks back to the start of the old block, writes the
  new block followed by that saved tail, and truncates the file to the new
  end position.

Either way, no other part of the file (pixel data, other chunks/markers) is
touched or needs to be re-encoded.

### 2.5 Checksums

- **JPEG**: APP0 markers carry no checksum of any kind. None is computed or
  checked.
- **PNG**: every chunk — including the Keibler `iTXt` chunk — ends with a
  standard **CRC-32** (polynomial `0xEDB88320`, i.e. the same algorithm as
  zlib/the PNG spec itself, init `0xFFFFFFFF`, final XOR `0xFFFFFFFF`,
  computed over the 4-byte chunk type + the chunk payload). Keibler's own
  writer always computes and writes a correct CRC. **Keibler's own reader
  does not validate this CRC on read** — a corrupted CRC will not be
  detected or rejected by Keibler. A third-party writer MUST still compute a
  correct CRC anyway, both because other PNG tools will validate it, and
  because it's cheap and keeps the file spec-compliant.
- **WebP**: RIFF chunks have no per-chunk checksum at all; none is computed
  or checked.

---

## 3. Container-Specific Embedding

### 3.1 JPEG

- **Marker**: `APP0` (marker code `0xFFE0`). This is the same marker code
  normally used for the JFIF header — Keibler distinguishes its own data by
  the identifier string inside the payload, not by a different marker code.
- **Wire format** of the whole marker:

  ```
  byte 0      : 0xFF
  byte 1      : 0xE0                          (APP0)
  bytes 2-3   : big-endian uint16 length       (= payload length + 2; this length field counts itself)
  bytes 4..   : payload
  ```

- **Payload format**:

  ```
  ASCII "Keibler"   (7 bytes, no BOM)
  0x00              (single null terminator)
  UTF-8 JSON text   (padded with ASCII 0x20 to a multiple of 512 bytes — see §2.3)
  ```

  There is no length prefix inside the payload itself (the JSON simply runs
  to the end of the marker's payload, as bounded by the marker's own 2-byte
  length field).

- **Recognizing an existing block**: a marker is a Keibler metadata block
  iff `marker.Header == 0xE0` AND its payload starts with the exact bytes
  `Keibler\0` (case-sensitive, ordinal match). The real JFIF `APP0` segment
  (id `JFIF\0`) and any other APP0-type segment with a different id are
  skipped over, not matched.
- **Placement**: markers are read sequentially starting at byte offset 2
  (immediately after the 2-byte SOI `0xFFD8`). Keibler does not require its
  APP0 to be literally the first marker in the file.
- **Size limit**: the marker's length field is a 16-bit big-endian value, so
  a single APP0 segment is capped at 65535 bytes total (≈65531 bytes of
  payload, i.e. the 7-byte id + null + JSON text). **There is no
  multi-segment splitting implemented** — a JSON payload (after 512-byte
  padding) that would not fit in one APP0 segment is not supported by this
  writer and must be avoided; keep tag/metadata volume per image well under
  this ceiling.
- Note: JPEG EXIF and XMP data live in separate `APP1` markers in the same
  file (ids `Exif\0\0` and `http://ns.adobe.com/xap/1.0/` respectively).
  These coexist with, and are unrelated to, the Keibler APP0 block.

### 3.2 PNG

- **Chunk type**: `iTXt` (the standard PNG "international textual data"
  chunk type — not a private/custom chunk type).
- **Wire format** of the whole chunk (standard PNG chunk framing):

  ```
  bytes 0-3   : big-endian uint32 chunk data length (payload length only, not counting type/CRC)
  bytes 4-7   : ASCII chunk type "iTXt"
  bytes 8..   : payload (iTXt sub-structure, see below)
  last 4 bytes: big-endian uint32 CRC-32 over (chunk type bytes + payload bytes)
  ```

- **Payload (iTXt) format**:

  ```
  ASCII keyword     "Keibler.Metadata"   (Latin-1/ASCII, no BOM)
  0x00              (keyword separator)
  0x00              (compression flag — MUST be 0, i.e. uncompressed)
  0x00              (compression method — MUST be 0)
  0x00              (empty language tag, terminated immediately by null)
  0x00              (empty translated keyword, terminated immediately by null)
  UTF-8 JSON text   (padded with ASCII 0x20 to a multiple of 512 bytes — see §2.3)
  ```

- **Recognizing an existing block**: chunk type must be `iTXt`, its keyword
  must match (ordinal) `Keibler.Metadata`, and both the
  compression flag and compression method bytes must be `0`. A compressed
  `iTXt` chunk (flag `1`) is never treated as a Keibler block, even if the
  keyword matches.
- **Placement**: chunks are read sequentially starting right after the
  standard 8-byte PNG signature (`89 50 4E 47 0D 0A 1A 0A`), until `IEND` is
  reached or the stream ends. No particular position relative to `IDAT` is
  required by the reader; a new block is inserted right after `IHDR` (see
  §2.2).
- No practical size limit (chunk length is a 32-bit field).

### 3.3 WebP

- **Chunk type (FourCC)**: `KEIB` — a private/non-standard RIFF chunk type
  (not a chunk type from the official WebP spec).
- **Wire format** of the whole chunk (standard RIFF chunk framing):

  ```
  bytes 0-3   : ASCII FourCC "KEIB"
  bytes 4-7   : little-endian uint32 payload length
  bytes 8..   : payload = raw UTF-8 JSON text (padded per §2.3) — no identifier prefix, no terminator
  [1 pad byte]: a single 0x00 byte, present only if the payload length is odd (RIFF word-alignment rule)
  ```

  Unlike JPEG/PNG, the payload contains **no internal id string** — the
  FourCC itself is the only identifier, so the entire payload is the
  (padded) JSON text, nothing else.

- **Recognizing an existing block**: chunk FourCC equals `KEIB` (ordinal).
  That's the only check; the payload is decoded as UTF-8 directly.
- **Placement**: chunks are read sequentially starting at byte offset 12,
  after validating the 12-byte `RIFF`&lt;4-byte LE size&gt;`WEBP` header.
  WebP/RIFF has no analog to PNG's `IEND`; reading simply continues until
  the chunk framing runs out of stream. A new block is inserted right after
  the file's first chunk (typically `VP8X`/`VP8L`/`VP8 `) — see §2.2.
- **Caveat — RIFF container size field**: bytes 4-7 of the overall file (the
  RIFF chunk's own declared total size, between `"RIFF"` and `"WEBP"`) are
  **not maintained by Keibler's writer** when a `KEIB` chunk is inserted or
  resized — Keibler's own reader does not depend on this field (it reads
  chunks until actual end-of-stream, not until the declared RIFF size is
  reached), so this does not affect round-tripping through Keibler. However,
  a third-party writer that wants its output to validate cleanly against
  strict RIFF/WebP readers (other than Keibler) SHOULD correctly recompute
  and update this field whenever the file's total length changes.

---

## 4. The Metadata JSON Schema

The decoded, UTF-8, whitespace-trimmed string is parsed as a single compact
(not pretty-printed) JSON object, with **no custom `JsonSerializerOptions`**
applied on either side (default .NET `System.Text.Json` behavior): property
names are exact string literals as listed below (not governed by a global
naming-policy conversion), and **unrecognized/unknown JSON properties are
silently ignored on read** (this is the `System.Text.Json` default, and
Keibler relies on it — see §6 on forward compatibility).

Every field below is optional in the sense that it is omitted from the
serialized JSON entirely when it has no meaningful value (see the "Omitted
when" column); a reader must tolerate the complete absence of every field
except none are actually mandatory. The `up` field is the only one Keibler
itself always writes (it's the only one not JSON-ignorable).

| JSON key | Type | Omitted when | Meaning |
|---|---|---|---|
| `up` | integer | never (always written by Keibler) | Rotation needed to display the image correctly, in degrees clockwise: one of `0`, `90`, `180`, `270`. `0` = no rotation needed ("up" already points up); `90` = currently rotated so the top of the photo is on the right; `180` = upside down; `270` = top is on the left. (See §5 for how this affects tag-area coordinates.) |
| `score` | integer | when absent/null | User rating. No fixed valid range is enforced by this format; Keibler's own UI uses roughly 1-12. |
| `tags` | object | when absent/null | The tag dictionary — see §5. |
| `fileCrc` | integer (uint32) | when absent/null | CRC-32 of the raw image bytes, **excluding** the Keibler metadata block itself and any other markers added after the block was computed — effectively a content hash of "the image as Keibler sees it." Used for duplicate detection; a writer that isn't doing duplicate detection may omit this. |
| `fileSize` | integer (int64) | when `0` | File size in bytes, excluding the Keibler metadata block. Same caveat as `fileCrc` — optional informational field. |
| `imageSize` | object `{"w":int,"h":int}` | when absent/null (or when both are `0`) | Pixel dimensions of the image. |
| `photoDate` | string | when absent/null | See §5 — the date the photo was taken. |
| `deleted` | boolean | when absent/null | `true` means the image is soft-deleted (in Keibler's "trash"). Keibler itself only ever writes `true` or omits the field entirely — it never writes `false`. A reader must treat **absence** and an explicit `false` identically (both mean "not deleted"). |

### 4.1 `imageSize`

```json
{"w": 1920, "h": 1080}
```
Both `w` and `h` are plain non-negative integers (pixel dimensions, after
accounting for `up` rotation is NOT implied — see §5). Missing `w`/`h` inside
the object default to `0` on read.

### 4.2 `photoDate`

An ISO-8601-like local-time string, **no timezone offset**, with a literal
`T` date/time separator, no fractional seconds:

```json
"photoDate": "2025-12-10T14:32:00"
```

Format: `yyyy-MM-ddTHH:mm:ss`, parsed/written using the invariant culture (not
locale-dependent) — this is the one date field in the whole format that is
culture-safe both ways.

---

## 5. Tag Dictionary and Tag Areas

`tags` is a JSON object whose keys are free-form tag-group names (e.g.
`"person"`, `"realname"`, `"instagram"` are the ones Keibler's own UI
creates, but any string key that follows the rules below is a valid tag
group name — there is no fixed enum of allowed keys). An empty tags object
(`"tags":{}`) is valid and distinct from `tags` being absent.

**Key and value rules.** Every tag key, and every tag value (a bare string
element or the `"v"` of an object element), MUST be:

- **Non-empty** — `""` is not a valid key or value.
- **Trimmed** — no leading or trailing whitespace. `"bob"` is valid;
  `" bob"`, `"bob "` and `"   "` are not. Whitespace *inside* a key or value
  (e.g. `"Bob Smith"`) is allowed.

A writer MUST NOT emit keys or values that break these rules. Keibler
treats an empty value as invalid data: it drops empty values when it loads
tags and saves the cleaned tags back.

Each key's value is a JSON **array**, one element per tagged value under
that key:

```json
"tags": {
  "person": [
    {"v":"Bob","rect":"10,20,30,40"},
    "true",
    "2025-12-10"
  ]
}
```

Each array element is **either**:

1. A **bare JSON string** — when this tag value has no associated bounding
   box area. Example: `"true"`, `"2025-12-10 14:32:00"`, `"p03"`.
2. A JSON **object** `{"v": "<string>", "rect": "<string>"}` — when this tag
   value *does* have an associated bounding-box area.
   - `"v"` — the tag's value, always a string (see type-encoding note
     below).
   - `"rect"` — a **single comma-joined string**, not a nested object:
     `"X,Y,Width,Height"`, where each of the four parts is parsed as a plain
     (possibly negative, though not expected in practice) integer via
     `int.Parse`. Example: `"10,20,30,40"` means X=10, Y=20, Width=30,
     Height=40. There must be exactly 4 comma-separated parts or the file is
     considered malformed.

X/Y use a top-left origin, with X increasing rightward and Y increasing
downward (standard raster/screen convention). **Important interoperability
note**: Keibler's own code records these rectangles in the image's
*displayed* pixel space — i.e., the pixel space you get **after** applying
the `up` rotation from §4, not necessarily the image's raw on-disk pixel
orientation. Concretely: if `up` is `90` or `270`, width/height in the
`rect` values correspond to the rotated (as-displayed) image dimensions, not
the raw file's on-disk width/height. A third-party implementation that
wants bounding boxes to line up visually with what Keibler (and a typical
viewer honoring EXIF-style "this photo needs to be rotated" semantics) shows
must apply the same `up` rotation to its own pixel coordinates before
writing/after reading `rect` values.

### 5.1 Tag value type-encoding rules (important gotchas)

Keibler's `TagArea.Value` is always stored and round-tripped as a **plain
string** internally — there is no numeric/boolean/date type preserved across
a save/load cycle except via string formatting conventions:

- **Booleans**: Keibler's own UI writes boolean-ish tags as the literal JSON
  strings `"true"` / `"false"` (not JSON's native `true`/`false` tokens).
  Keibler's reader *does* also tolerate native JSON `true`/`false` tokens as
  tag values, but — **gotcha** — if it reads a native JSON boolean it
  converts it to the C# string `"True"` / `"False"` (capitalized, via
  `bool.ToString()`), not lowercase. **To avoid this surprise, a
  third-party writer SHOULD always emit tag values as JSON strings** (e.g.
  `"true"`, not the bare token `true`), matching Keibler's own convention
  exactly.
- **Numbers**: similarly, a bare JSON number as a tag value is tolerated on
  read but gets stringified via its default `ToString()`. Prefer writing
  numeric-looking tag values as JSON strings too, for the same reason (and
  because sorting/comparison of tag values is done as strings, not numbers,
  elsewhere in Keibler — numeric tag values will not sort numerically
  regardless of how they're encoded).
- **Dates as a tag value** (not the top-level `photoDate` field — this is
  for a date used *as a tag's value*, e.g. tagging an image with an event
  date): written as a string in the format `yyyy-MM-dd HH:mm:ss` (note: a
  **space** separator here, not the `T` used by `photoDate` in §4.2 — these
  two date formats are different; do not confuse them). On read, Keibler
  attempts `DateTime.TryParse` on any bare string tag value using the
  **current thread/system culture**, not the invariant culture — this means
  a tag-value date string's interpretation can in principle vary by the
  locale of the machine reading it. To stay unambiguous across locales, a
  third-party writer should still use the `yyyy-MM-dd HH:mm:ss` format
  (24-hour, zero-padded), which parses consistently under most common
  locales, but be aware this one path is not strictly culture-invariant in
  Keibler's own implementation.

---

## 6. Versioning

The versions this document covers are listed in the table at the top.
A reader identifies a block's version by its version marker; a block with
**no version marker is version 0**. Each later version will define its
marker here when it is added.

### 6.1 Version 0

**Version 0 has no version marker** — there is no format-version field
anywhere in the embedded per-image JSON (no `"version"` or similar key in
`FileMetadataDto`). The
only version field Keibler's metadata system has at all (`"version":"v0.1"`)
belongs to a completely separate, non-embedded per-directory cache file
format, which is out of scope for this spec (see §1).

Within version 0, compatibility is handled implicitly:

- **Unknown JSON properties are silently ignored** on read (default
  `System.Text.Json` deserialization behavior, with no options object
  overriding it). A third-party writer MAY therefore add its own additional
  top-level JSON properties beyond the ones in §4 without breaking Keibler's
  ability to read the fields it does recognize — Keibler will simply ignore
  anything it doesn't know about.
- **New fields Keibler itself has added over time** (e.g. `fileSize`/
  `fileCrc`/`imageSize` per an in-code comment, "feature added around Feb
  2026") are simply left absent in older files and treated as "not known,"
  not as an error — a reader encountering an absent field should treat it as
  "no value," not fail to parse the rest of the document.
- A version 0 writer MUST NOT add a version field to the embedded JSON;
  just follow the field table in §4 and the omission rules, and ignore
  anything unrecognized when reading Keibler-written files.

---

## 7. Container (file-type) detection

To determine which of the three formats a given file is, check the leading
bytes:

| Format | Signature (from byte 0) |
|---|---|
| JPEG | `FF D8 FF` |
| PNG | `89 50 4E 47 0D 0A 1A 0A` (8 bytes) |
| WebP | bytes 0-3 = ASCII `RIFF`, bytes 8-11 = ASCII `WEBP` (bytes 4-7 are the RIFF container's own little-endian total-size field, not part of the signature check) |

---

## 8. Writer compatibility checklist

To produce a file Keibler can read:

- [ ] Pick the correct marker/chunk mechanism and identifier for the
      container (§3).
- [ ] UTF-8 encode the JSON text.
- [ ] Serialize using exactly the field names in §4 (no renaming/casing
      changes), omitting fields per the "omitted when" rules (or, safely,
      simply omitting any optional field you don't have data for — never
      required to emit `null`).
- [ ] Encode tag values and `rect` per §5, as strings, in the documented
      formats — especially watch the `photoDate` (`T` separator) vs.
      tag-value date (space separator) distinction.
- [ ] Make every tag key and tag value non-empty and trimmed (no leading or
      trailing whitespace) per §5.
- [ ] Place at most one Keibler block in the file; if editing an existing
      file, find and replace the **first** matching block rather than
      appending a second one.
- [ ] If inserting fresh, place it right after the file's first existing
      marker/chunk (§2.2).
- [ ] (Recommended) Pad the JSON with ASCII spaces to a 512-byte boundary
      (§2.3) for better interoperability with Keibler's own in-place-patch
      optimization — not required for correctness.
- [ ] (PNG only) Compute and write a correct CRC-32 for the chunk, even
      though Keibler's own reader won't check it — other PNG tools will.
- [ ] (WebP only, recommended) Correctly maintain the RIFF container's
      total-size field for compatibility with non-Keibler WebP readers;
      Keibler itself doesn't care either way.
- [ ] (JPEG only) Keep the padded JSON block under the 65535-byte single-
      segment ceiling; this format has no multi-segment fallback.

To read a file Keibler (or a compliant writer) produced:

- [ ] Scan markers/chunks from the start of the file in order.
- [ ] Use the first one matching both the correct type and identifier.
- [ ] UTF-8 decode the payload (minus any format-specific framing fields
      described in §3), then `Trim()` it before parsing as JSON.
- [ ] Parse leniently: tolerate unknown top-level fields.

---

## 9. Worked examples

**Minimal file** — just a rotation, no other metadata (this is in fact the
smallest payload Keibler itself ever writes, since `up` is always emitted):

```json
{"up":0}
```

**A typical tagged photo**:

```json
{"up":90,"score":9,"tags":{"person":[{"v":"Bob","rect":"10,20,30,40"},"true","2025-12-10"]}}
```

(From Keibler's own test fixtures — this exact string is what
`FileMetadataDto` serializes for an image rotated 90°, rated 9, with a
`person` tag group holding: a value `"Bob"` with a bounding box at
(10,20)-(40,60), a bare boolean-style tag `"true"`, and a bare date-style tag
`"2025-12-10"`.)

**Fuller example showing every field**:

```json
{
  "up": 0,
  "score": 7,
  "tags": { "person": ["p00"], "realname": ["Ted"] },
  "fileCrc": 845304956,
  "fileSize": 875,
  "imageSize": { "w": 1920, "h": 1080 },
  "photoDate": "2025-12-10T14:32:00",
  "deleted": true
}
```

(Shown pretty-printed here for readability; Keibler itself always writes
this compactly, with no extra whitespace, as in the previous example.)

**Empty-but-present tags**:

```json
{"up":0,"tags":{}}
```
