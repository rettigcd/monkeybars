// Writes Keibler metadata into image files. Format: docs/MetadataFormatSpec.md. JPEG only so far.

export type KeiblerTagValue = string | { v: string; rect: string };

export interface KeiblerMetadata {
	up: number;
	score?: number;
	tags?: Record<string, KeiblerTagValue[]>;
	imageSize?: { w: number; h: number };
	photoDate?: string;
}

const PAD_BLOCK = 512;
const MAX_APP0_PAYLOAD = 0xFFFF - 2;
const ID = new TextEncoder().encode("Keibler\0");

// "rect" is "X,Y,Width,Height"
export const rectString = (x: number, y: number, w: number, h: number): string => `${x},${y},${w},${h}`;

// yyyy-MM-ddTHH:mm:ss, local time, no offset
export function formatPhotoDate(d: Date): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function isJpeg(bytes: Uint8Array): boolean {
	return bytes.length > 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF;
}

interface JpegMarker { start: number; end: number; code: number } // [start,end) includes the 0xFF code bytes and length

// Markers between SOI and SOS (start of scan); entropy-coded data follows SOS.
// The JPEG spec allows any number of 0xFF fill bytes before a marker code. They are skipped;
// otherwise FF FF would be read as marker 0xFF with a garbage length, sending the scan
// (and anything inserted at its offsets) into the middle of the image data.
// start points at the 0xFF directly before the code, so any fill bytes stay in front of it.
function* headerMarkers(bytes: Uint8Array): Generator<JpegMarker> {
	let pos = 2;
	while (pos < bytes.length && bytes[pos] === 0xFF) {
		let codePos = pos + 1;
		while (codePos < bytes.length && bytes[codePos] === 0xFF)
			codePos++;
		if (codePos + 2 >= bytes.length) return;
		const code = bytes[codePos];
		if (code === 0xDA) return;
		const length = (bytes[codePos + 1] << 8) | bytes[codePos + 2];
		const end = codePos + 1 + length;
		if (length < 2 || end > bytes.length) return;
		yield { start: codePos - 1, end, code };
		pos = end;
	}
}

function isKeiblerApp0(bytes: Uint8Array, { start, end, code }: JpegMarker): boolean {
	return code === 0xE0 && end - start >= 4 + ID.length && ID.every((b, i) => bytes[start + 4 + i] === b);
}

// Pixel size from the SOF marker (SOF0..SOF15 except DHT/JPG/DAC)
export function jpegSize(bytes: Uint8Array): { w: number; h: number } | undefined {
	for (const m of headerMarkers(bytes)) {
		if (m.code >= 0xC0 && m.code <= 0xCF && m.code !== 0xC4 && m.code !== 0xC8 && m.code !== 0xCC)
			return { h: (bytes[m.start + 5] << 8) | bytes[m.start + 6], w: (bytes[m.start + 7] << 8) | bytes[m.start + 8] };
	}
	return undefined;
}

// Spec ยง5: tag keys and values must be non-empty and trimmed. Trims them and drops
// empty (or non-string) values, and drops groups left with no values.
export function cleanTags(tags: Record<string, KeiblerTagValue[]>): Record<string, KeiblerTagValue[]> {
	const clean: Record<string, KeiblerTagValue[]> = {};
	for (const [rawKey, values] of Object.entries(tags)) {
		const key = rawKey.trim();
		if (!key)
			continue;
		const kept: KeiblerTagValue[] = [];
		for (const value of values ?? []) {
			const v = typeof value === "string" ? value : value?.v;
			if (typeof v !== "string" || !v.trim())
				continue;
			kept.push(typeof value === "string" ? v.trim() : { ...value, v: v.trim() });
		}
		if (kept.length)
			(clean[key] ??= []).push(...kept);
	}
	return clean;
}

// Cleaned, UTF-8 encoded JSON, padded with spaces to a 512-byte multiple (spec ง2.3). Shared by every container.
export function encodePaddedJson(meta: KeiblerMetadata): Uint8Array {
	if (meta.tags)
		meta = { ...meta, tags: cleanTags(meta.tags) };
	const json = new TextEncoder().encode(JSON.stringify(meta));
	const out = new Uint8Array(Math.ceil(json.length / PAD_BLOCK) * PAD_BLOCK).fill(0x20);
	out.set(json);
	return out;
}

function buildApp0(meta: KeiblerMetadata): Uint8Array {
	const paddedJson = encodePaddedJson(meta);
	const payloadLength = ID.length + paddedJson.length;
	if (payloadLength > MAX_APP0_PAYLOAD)
		throw new Error(`Keibler metadata too large for one APP0 segment: ${payloadLength} bytes`);

	const out = new Uint8Array(4 + payloadLength).fill(0x20);
	out[0] = 0xFF;
	out[1] = 0xE0;
	out[2] = (payloadLength + 2) >> 8;
	out[3] = (payloadLength + 2) & 0xFF;
	out.set(ID, 4);
	out.set(paddedJson, 4 + ID.length);
	return out;
}

// Returns a copy of the JPEG with the Keibler block replacing the existing one,
// or inserted right after the file's first marker.
export function writeJpegMetadata(jpeg: Uint8Array, meta: KeiblerMetadata): Uint8Array {
	if (!isJpeg(jpeg))
		throw new Error("not a JPEG");
	const block = buildApp0(meta);

	let cutStart: number | undefined;
	let cutEnd: number | undefined;
	let firstEnd: number | undefined;
	for (const m of headerMarkers(jpeg)) {
		firstEnd ??= m.end;
		if (isKeiblerApp0(jpeg, m)) { cutStart = m.start; cutEnd = m.end; break; }
	}
	if (cutStart === undefined) {
		cutStart = cutEnd = firstEnd ?? 2;
	}

	const out = new Uint8Array(jpeg.length - (cutEnd! - cutStart) + block.length);
	out.set(jpeg.subarray(0, cutStart), 0);
	out.set(block, cutStart);
	out.set(jpeg.subarray(cutEnd!), cutStart + block.length);
	return out;
}

// Returns the Keibler metadata embedded in a JPEG, or undefined if there is none (or it isn't valid JSON).
export function readJpegMetadata(jpeg: Uint8Array): KeiblerMetadata | undefined {
	if (!isJpeg(jpeg))
		return undefined;
	for (const m of headerMarkers(jpeg)) {
		if (!isKeiblerApp0(jpeg, m))
			continue;
		try {
			const json = new TextDecoder().decode(jpeg.subarray(m.start + 4 + ID.length, m.end)).trim();
			const meta = JSON.parse(json) as KeiblerMetadata;
			return meta && typeof meta === "object" ? meta : undefined;
		}
		catch {
			return undefined;
		}
	}
	return undefined;
}

// The bytes with the given [start, end) ranges, in file order, cut out.
export function without(bytes: Uint8Array, ranges: ReadonlyArray<{ start: number; end: number }>): Uint8Array {
	const out = new Uint8Array(bytes.length - ranges.reduce((total, r) => total + r.end - r.start, 0));
	let from = 0;
	let to = 0;
	for (const { start, end } of [...ranges, { start: bytes.length, end: bytes.length }]) {
		out.set(bytes.subarray(from, start), to);
		to += start - from;
		from = end;
	}
	return out;
}

// Returns a copy of the JPEG without its Keibler block(s).
export function removeJpegMetadata(jpeg: Uint8Array): Uint8Array {
	return without(jpeg, [...headerMarkers(jpeg)].filter(m => isKeiblerApp0(jpeg, m)));
}
