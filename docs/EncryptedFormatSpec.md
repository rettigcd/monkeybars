# Keibler Encrypted File Formats — Specification

This document specifies the three file formats Keibler uses for encryption:

| File | Purpose | Described in |
|---|---|---|
| `.kkey` | The user's RSA key pair, with the private key protected by a passphrase | §3 |
| `.kenc` | One encrypted image and its metadata | §4 |
| `Keibler.json.kdce` | Encrypted per-folder metadata cache | §5 |

It is written so that a third-party program can read or write these files
without Keibler's source code. In particular, it is enough to recover
encrypted images if Keibler itself is unavailable; §7 has a complete, working
decryptor.

For metadata embedded in unencrypted JPEG, PNG and WebP files, see
[MetadataFormatSpec.md](MetadataFormatSpec.md).

The source of truth is `core/Encryption/KeyBackupService.cs`,
`core/Storage/Encrypted/EncryptedMapper.cs`,
`core/Storage/DirectoryMetadataCache.cs` and `core/Dtos/*`.

---

## 1. Overview

Encryption is hybrid. Each piece of data is encrypted with its own random AES
key, and that AES key is encrypted ("wrapped") with the user's RSA public key:

```
passphrase --PBKDF2--> AES key --decrypts--> RSA private key     (.kkey)
RSA private key --unwraps--> per-block AES key --decrypts--> data (.kenc, .kdce)
```

Two consequences:

- **Encrypting needs only the public key**, which is stored unencrypted in the
  `.kkey` file. No passphrase is needed.
- **Decrypting needs the `.kkey` file and its passphrase.** If either is lost
  and no other copy of the private key exists, the images cannot be recovered.

The `.kdce` file is a cache. Recovering images needs only the `.kenc` files,
the `.kkey` file and the passphrase.

---

## 2. Common Rules

### 2.1 Conventions

- All binary integers are **little-endian** and signed.
- `int32` is 4 bytes and `int64` is 8 bytes.
- Base64 is the standard alphabet with padding. Readers must ignore whitespace
  and line breaks inside Base64 blocks.
- JSON is UTF-8 without a byte order mark.

### 2.2 The encrypted block

`.kenc` and `.kdce` both store data as an *encrypted block* made of four
values:

| Value | Size | Contents |
|---|---|---|
| Wrapped key | RSA key size (384 bytes for RSA-3072) | The AES key, encrypted with the RSA public key |
| Nonce | 12 bytes | Random AES-GCM nonce |
| Tag | 16 bytes | AES-GCM authentication tag |
| Ciphertext | same length as the plaintext | The encrypted data |

To encrypt a block:

1. Generate a random 32-byte AES key and a random 12-byte nonce. Both are new
   for every block, every time it is written.
2. Encrypt the plaintext with **AES-256-GCM**, with a 16-byte tag and **no
   associated data**.
3. Encrypt the 32-byte AES key with **RSA-OAEP**, using **SHA-256** for both
   the OAEP hash and MGF1, and an empty label.

Some libraries default MGF1 to SHA-1 even when SHA-256 is chosen as the OAEP
hash. That will not work here, so set both explicitly.

To decrypt, unwrap the AES key with the RSA private key, then decrypt and
verify the ciphertext. The data is only valid if the tag verifies.

**The two file types lay these four values out differently.** Compare §4.3
and §5.2 before sharing code between them.

---

## 3. Key File (`.kkey`)

### 3.1 Layout

A `.kkey` file is UTF-8 text without a byte order mark. It has a version line,
`Name: value` headers, a blank line, and then two PEM-style blocks:

```
KEIBLER-KEYPAIR-V1
Algorithm: RSA-3072
Created: 2026-07-09T12:34:56.0000000+00:00
Fingerprint-SHA256: 16DF3D68D15C83FE...
KDF: PBKDF2-SHA256
KDF-Iterations: 600000
KDF-Salt: <base64>
ENC: AES-256-GCM
Nonce: <base64>
Tag: <base64>

-----BEGIN PUBLIC KEY-----
<base64>
-----END PUBLIC KEY-----

-----BEGIN KEIBLER ENCRYPTED PRIVATE KEY-----
<base64>
-----END KEIBLER ENCRYPTED PRIVATE KEY-----
```

Line endings may be `\n`, `\r\n`, or a mix of both. Files written on Windows
normally contain a mix.

### 3.2 Version line and headers

The first line must be exactly `KEIBLER-KEYPAIR-V1`. Every header below is
required. Names are case-sensitive, a repeated name is an error, and the first
blank line ends the headers.

| Header | Value |
|---|---|
| `Algorithm` | `RSA-` followed by the key size in bits. Keibler generates `RSA-3072`. |
| `Created` | When the file was exported, in UTC. The format is `yyyy-MM-ddTHH:mm:ss.fffffff+00:00`: exactly 7 fractional digits and a numeric offset, not `Z`. |
| `Fingerprint-SHA256` | SHA-256 of the DER-encoded public key (§3.3), as 64 uppercase hex digits. Compared case-insensitively. |
| `KDF` | `PBKDF2-SHA256`. No other value is supported. |
| `KDF-Iterations` | PBKDF2 iteration count. Keibler writes `600000`; readers must use the value in the file. |
| `KDF-Salt` | Random salt, Base64. Keibler writes 16 bytes. |
| `ENC` | `AES-256-GCM`. No other value is supported. |
| `Nonce` | AES-GCM nonce, Base64. Must be 12 bytes. |
| `Tag` | AES-GCM authentication tag, Base64. Must be 16 bytes. |

### 3.3 Key blocks

- **`PUBLIC KEY`** is the RSA public key as a standard PEM block: a
  DER-encoded X.509 SubjectPublicKeyInfo. It is not encrypted.
- **`KEIBLER ENCRYPTED PRIVATE KEY`** is the AES-GCM ciphertext of the RSA
  private key, whose plaintext is a DER-encoded PKCS#8 PrivateKeyInfo. This is
  a Keibler-specific block. It is **not** the standard PEM `ENCRYPTED PRIVATE
  KEY` format, so tools such as OpenSSL cannot open it directly. Older files
  have the Base64 on one long line.

### 3.4 Passphrase-derived key

The AES key that protects the private key is:

```
PBKDF2-HMAC-SHA256(
	password   = passphrase as UTF-8,
	salt       = decoded KDF-Salt,
	iterations = KDF-Iterations,
	length     = 32 bytes)
```

The passphrase is used as given, with no trimming or Unicode normalization. It
must not be empty or only whitespace.

### 3.5 Associated data

The private key is encrypted with AES-256-GCM, and the headers are included as
**associated data**. Changing any of them therefore makes decryption fail,
exactly as a wrong passphrase does.

The associated data is the UTF-8 encoding of these nine lines, in this order:

```
Version:KEIBLER-KEYPAIR-V1
Algorithm:<Algorithm>
Created:<Created>
Fingerprint-SHA256:<Fingerprint-SHA256, uppercase>
KDF:<KDF>
KDF-Iterations:<KDF-Iterations>
KDF-Salt:<KDF-Salt>
ENC:<ENC>
PublicKeyDer:<public key DER as Base64, on one line>
```

It has to match byte for byte:

- There is **no space after the colon**, unlike in the file itself.
- Every line ends with a single `\n`, **including the last one**.
- `Version` and `PublicKeyDer` are not headers in the file. They come from the
  first line and the `PUBLIC KEY` block.
- `Nonce` and `Tag` are not included.
- `Created` must be in the exact format given in §3.2. Keibler reformats the
  value to that format before using it.

**Old files:** some files exported on Windows by early versions used `\r\n`
instead of `\n` in the associated data. A reader should try `\n` first and
then `\r\n`. A writer must always use `\n`.

### 3.6 Reading a key file

For the **public key only** (no passphrase):

1. Check the version line, `KDF`, `KDF-Iterations` (greater than 0) and `ENC`.
2. Decode the `PUBLIC KEY` block, and check that its SHA-256 matches
   `Fingerprint-SHA256`.

For the **private key**, also:

3. Derive the AES key (§3.4) and build the associated data (§3.5).
4. Decrypt the private key block using `Nonce` and `Tag`. A failure means the
   passphrase is wrong or the file was changed; the two cannot be told apart.
5. Import the result as PKCS#8. Check that its size matches `Algorithm` and
   that its public key matches the `PUBLIC KEY` block.

### 3.7 Re-exporting and passphrase changes

Every export uses a new salt and nonce, so two exports of the same key differ.
Exporting the same key pair with a new passphrase does not affect any encrypted
image, because the RSA key is unchanged. It also means that older copies of the
`.kkey` file still work with their old passphrase.

---

## 4. Encrypted Image (`.kenc`)

### 4.1 File name

Keibler names these files `<guid>.kenc`, for example
`a5a9021f-a2f7-4663-9a3f-bc4875d817ec.kenc`, so the name reveals nothing about
the image. The original file name is in the encrypted metadata (§4.5). The
file's created and modified dates are copied from the original image and are
not hidden.

### 4.2 Header

The file is a 16-byte header, the image block, and then the metadata block:

| Offset | Size | Value |
|---|---|---|
| 0 | 4 | ASCII `KENC` |
| 4 | 1 | Format version: `1` |
| 5 | 1 | Algorithm: `1` = AES-256-GCM with RSA-OAEP-SHA256 (§2.2) |
| 6 | 2 | Reserved. Write `0`; ignore when reading. |
| 8 | 8 | `int64`: total size of the image block, **including its 20 bytes of lengths** |
| 16 | — | Image block |
| 16 + image block size | — | Metadata block, which runs to the end of the file |

A reader must reject any other version or algorithm. The image block size lets
a reader skip to the metadata without reading the image.

### 4.3 Block layout

Both blocks have the same layout. All four lengths come first, followed by the
four values:

| Offset in block | Size | Value |
|---|---|---|
| 0 | 4 | `int32`: wrapped key length |
| 4 | 4 | `int32`: nonce length |
| 8 | 4 | `int32`: tag length |
| 12 | 8 | **`int64`**: ciphertext length |
| 20 | — | Wrapped key, nonce, tag, ciphertext, in that order with no padding |

The two blocks are encrypted independently, each with its own AES key and
nonce.

### 4.4 Image block contents

The plaintext is a complete JPEG, PNG or WebP file. If the original contained
an embedded Keibler metadata block
([MetadataFormatSpec.md §2](MetadataFormatSpec.md)), **that block is left out**.
Everything else, including EXIF data, is kept byte for byte.

The format is not recorded. Detect it from the image's leading bytes, or use
the extension of the original file name.

### 4.5 Metadata block contents

The plaintext is a JSON object. It has the same fields as the embedded metadata
([MetadataFormatSpec.md §4 and §5](MetadataFormatSpec.md)), plus:

| JSON key | Type | Meaning |
|---|---|---|
| `logicalFilename` | string | Original file name with extension, without a folder, such as `photo.jpg` |
| `logicalPath` | string | **Deprecated 2026-06-22.** The original full path. If `logicalFilename` is missing or blank, use the file name part of this. Do not write it. |

One of the two is required. Unlike the embedded form, the JSON is not padded.
Example:

```json
{"logicalFilename":"photo.jpg","up":0,"score":9,"tags":{"person":["Ted"]}}
```

### 4.6 Updating metadata

Keibler does not re-encrypt the image when only the metadata changes. It
encrypts the new metadata as a new block, with a new AES key and nonce, writes
it over the old metadata block, and truncates the file there. The header and
the image block are untouched.

### 4.7 Worked example

The start of a real file, holding an 875-byte JPEG encrypted with an RSA-3072
key:

```
00000000: 4b45 4e43 0101 0000 1b05 0000 0000 0000
00000010: 8001 0000 0c00 0000 1000 0000 6b03 0000
00000020: 0000 0000 ...
```

| Offset | Bytes | Meaning |
|---|---|---|
| 0 | `4b 45 4e 43` | `KENC` |
| 4 | `01 01 00 00` | Version 1, algorithm 1, reserved |
| 8 | `1b 05 00 00 00 00 00 00` | Image block is 1307 bytes: 20 + 384 + 12 + 16 + 875 |
| 16 | `80 01 00 00` | Wrapped key is 384 bytes |
| 20 | `0c 00 00 00` | Nonce is 12 bytes |
| 24 | `10 00 00 00` | Tag is 16 bytes |
| 28 | `6b 03 00 00 00 00 00 00` | Ciphertext is 875 bytes |
| 36 | ... | Wrapped key starts here |

The metadata block starts at 16 + 1307 = offset 1323.

---

## 5. Encrypted Folder Cache (`Keibler.json.kdce`)

### 5.1 Purpose

Keibler keeps a cache in each folder so it doesn't have to open every image.
Unencrypted images are listed in `Keibler.json`, which is plain JSON. Encrypted
images are listed in `Keibler.json.kdce`, so that their names and tags are not
exposed. Both files are normally hidden, and each exists only if it has
something to list.

### 5.2 Layout

| Offset | Size | Value |
|---|---|---|
| 0 | 4 | ASCII `KDCE` |
| 4 | 4 | `int32`: wrapped key length |
| | — | Wrapped key |
| | 4 | `int32`: nonce length |
| | — | Nonce |
| | 4 | `int32`: tag length |
| | — | Tag |
| | 4 | **`int32`**: ciphertext length |
| | — | Ciphertext |

This differs from a `.kenc` block (§4.3) in two ways: each length comes
directly before its value, and the ciphertext length is 4 bytes instead of 8.
There is no version or algorithm byte.

**Old files:** a file that doesn't start with `KDCE` is plain, unencrypted JSON
from before this format existed. Keibler still reads it.

### 5.3 Contents

The plaintext is JSON with the same structure as `Keibler.json`:

```json
{
  "version": "v0.1",
  "guid": "155c99630bb347119d459268746c1e0e",
  "images": {
    "a5a9021f-a2f7-4663-9a3f-bc4875d817ec.kenc": {
      "syncDatetime": "2026-12-31T12:27:20",
      "logicalFile": "photo.jpg",
      "up": 0,
      "score": 9,
      "tags": { "person": ["Ted"] }
    }
  }
}
```

| JSON key | Meaning |
|---|---|
| `version` | Must be `v0.1`. Keibler treats any other value as an empty cache. |
| `guid` | Identifier for the cache: 32 hex digits, no hyphens |
| `images` | One entry per image. The key is the name of the file on disk, without a folder. |

Each entry has the embedded metadata fields
([MetadataFormatSpec.md §4 and §5](MetadataFormatSpec.md)), plus:

| JSON key | Type | Meaning |
|---|---|---|
| `logicalFile` | string | Original file name. **Named differently from `logicalFilename` in `.kenc`.** Keibler ignores entries without it. |
| `syncDatetime` | string | Local time of the last sync between file and cache, `yyyy-MM-ddTHH:mm:ss` |
| `exifScanned` | boolean | `true` if EXIF data has been read. Omitted when false. |
| `c2pa` | boolean | Whether the image has C2PA Content Credentials. Omitted if not checked yet. |

---

## 6. What the Encryption Does and Doesn't Protect

- **Contents are protected.** Image data, original file names, tags and all
  other metadata are unreadable without the private key, and changes to the
  ciphertext are detected.
- **Some information is still visible:** the number of encrypted images, their
  approximate sizes, and their file dates.
- **The `.kenc` header and lengths are not authenticated.** A reader must treat
  them as untrusted and check them against the file size before allocating
  memory.
- **The two `.kenc` blocks are not tied to each other.** Someone who can modify
  the files could move a metadata block from one file to another encrypted with
  the same key, and it would still decrypt.
- **Encryption doesn't prove who made a file.** Anyone with the public key can
  create a valid `.kenc` or `.kdce` file.
- **The `.kkey` file is only as strong as its passphrase.** Someone who has the
  file can try passphrases offline.

---

## 7. Reference Decryptor

This Python 3 script reads all three formats. It implements the rules above and
shares no code with Keibler. It needs one package: `pip install cryptography`.

```
python keibler_decrypt.py KeyPair.kkey "passphrase" image.kenc output.jpg
python keibler_decrypt.py KeyPair.kkey "passphrase" Keibler.json.kdce
```

The first command prints the metadata, including the original file name, and
saves the image. Without an output name it only prints the metadata. The second
prints the cache. A passphrase typed on the command line may be saved in the
shell's history.

The saved image doesn't contain the Keibler metadata. To put it back, embed it
as described in [MetadataFormatSpec.md](MetadataFormatSpec.md).

```python
import base64, hashlib, json, re, struct, sys
from pathlib import Path
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def load_private_key(path, passphrase):
	text = Path(path).read_text(encoding="utf-8")
	lines = text.splitlines()
	if lines[0].strip() != "KEIBLER-KEYPAIR-V1":
		raise ValueError("not a KEIBLER-KEYPAIR-V1 file")

	headers = {}
	for line in lines[1:]:
		if not line.strip():
			break
		name, value = line.split(":", 1)
		headers[name.strip()] = value.strip()

	def block(label):
		match = re.search(f"-----BEGIN {label}-----(.*?)-----END {label}-----", text, re.S)
		return base64.b64decode("".join(match.group(1).split()))

	public_der = block("PUBLIC KEY")
	encrypted_private_key = block("KEIBLER ENCRYPTED PRIVATE KEY")
	if hashlib.sha256(public_der).hexdigest().upper() != headers["Fingerprint-SHA256"].upper():
		raise ValueError("fingerprint does not match the public key")

	aes_key = hashlib.pbkdf2_hmac(
		"sha256", passphrase.encode("utf-8"),
		base64.b64decode(headers["KDF-Salt"]), int(headers["KDF-Iterations"]), 32)

	associated_lines = [
		"Version:" + lines[0].strip(),
		"Algorithm:" + headers["Algorithm"],
		"Created:" + headers["Created"],
		"Fingerprint-SHA256:" + headers["Fingerprint-SHA256"].upper(),
		"KDF:" + headers["KDF"],
		"KDF-Iterations:" + headers["KDF-Iterations"],
		"KDF-Salt:" + headers["KDF-Salt"],
		"ENC:" + headers["ENC"],
		"PublicKeyDer:" + base64.b64encode(public_der).decode("ascii"),
	]
	nonce = base64.b64decode(headers["Nonce"])
	tag = base64.b64decode(headers["Tag"])
	for newline in ("\n", "\r\n"):  # "\r\n" is only needed for old key files
		associated_data = "".join(line + newline for line in associated_lines).encode("utf-8")
		try:
			pkcs8 = AESGCM(aes_key).decrypt(nonce, encrypted_private_key + tag, associated_data)
		except Exception:
			continue
		return serialization.load_der_private_key(pkcs8, password=None)
	raise ValueError("wrong passphrase, or the key file was modified")


def decrypt_block(private_key, wrapped_key, nonce, tag, ciphertext):
	aes_key = private_key.decrypt(wrapped_key, padding.OAEP(
		mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
	return AESGCM(aes_key).decrypt(nonce, ciphertext + tag, None)


def split(data, offset, lengths):
	parts = []
	for length in lengths:
		if len(data) < offset + length:
			raise ValueError("file is truncated")
		parts.append(data[offset:offset + length])
		offset += length
	return parts


def decrypt_kenc(private_key, data):
	magic, version, algorithm, _, image_block_length = struct.unpack_from("<4sBBHq", data, 0)
	if (magic, version, algorithm) != (b"KENC", 1, 1):
		raise ValueError("not a supported .kenc file")

	def read_block(offset):
		lengths = struct.unpack_from("<iiiq", data, offset)
		return decrypt_block(private_key, *split(data, offset + 20, lengths))

	image = read_block(16)
	metadata = json.loads(read_block(16 + image_block_length).decode("utf-8"))
	return image, metadata


def decrypt_kdce(private_key, data):
	if data[:4] != b"KDCE":
		return json.loads(data.decode("utf-8"))  # old, unencrypted cache file
	offset, parts = 4, []
	for _ in range(4):
		(length,) = struct.unpack_from("<i", data, offset)
		parts += split(data, offset + 4, [length])
		offset += 4 + length
	return json.loads(decrypt_block(private_key, *parts).decode("utf-8"))


if __name__ == "__main__":
	key_file, passphrase, source, *output = sys.argv[1:]
	key = load_private_key(key_file, passphrase)
	data = Path(source).read_bytes()
	if source.lower().endswith(".kdce"):
		print(json.dumps(decrypt_kdce(key, data), indent=2, ensure_ascii=False))
	else:
		image, metadata = decrypt_kenc(key, data)
		print(json.dumps(metadata, indent=2, ensure_ascii=False))
		if output:
			Path(output[0]).write_bytes(image)
```
