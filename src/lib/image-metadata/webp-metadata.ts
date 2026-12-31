// Keibler metadata in WebP files: a private "KEIB" RIFF chunk holding the padded JSON (docs/MetadataFormatSpec.md §3.3).
import { encodePaddedJson, type KeiblerMetadata, without } from "./keibler-metadata";

const ascii = (b: Uint8Array, at: number, len: number): string => String.fromCharCode(...b.subarray(at, at + len));
const u32le = (b: Uint8Array, at: number): number => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

export function isWebp(bytes: Uint8Array): boolean {
	return bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP";
}

interface WebpChunk { start: number; end: number; type: string; dataStart: number; dataEnd: number } // [start,end) includes header and pad byte

function* chunks(bytes: Uint8Array): Generator<WebpChunk> {
	let pos = 12;
	while (pos + 8 <= bytes.length) {
		const length = u32le(bytes, pos + 4);
		const dataStart = pos + 8;
		const dataEnd = dataStart + length;
		if (dataEnd > bytes.length)
			return;
		const end = Math.min(dataEnd + (length & 1), bytes.length); // RIFF pads odd payloads to even
		yield { start: pos, end, type: ascii(bytes, pos, 4), dataStart, dataEnd };
		pos = end;
	}
}

// Pixel size from the first VP8X / VP8L / VP8 chunk
export function webpSize(bytes: Uint8Array): { w: number; h: number } | undefined {
	if (!isWebp(bytes))
		return undefined;
	for (const c of chunks(bytes)) {
		const d = c.dataStart;
		if (c.type === "VP8X" && c.dataEnd - d >= 10)
			return { w: 1 + (bytes[d + 4] | (bytes[d + 5] << 8) | (bytes[d + 6] << 16)), h: 1 + (bytes[d + 7] | (bytes[d + 8] << 8) | (bytes[d + 9] << 16)) };
		if (c.type === "VP8L" && c.dataEnd - d >= 5 && bytes[d] === 0x2F) {
			const bits = u32le(bytes, d + 1);
			return { w: 1 + (bits & 0x3FFF), h: 1 + ((bits >>> 14) & 0x3FFF) };
		}
		if (c.type === "VP8 " && c.dataEnd - d >= 10)
			return { w: (bytes[d + 6] | (bytes[d + 7] << 8)) & 0x3FFF, h: (bytes[d + 8] | (bytes[d + 9] << 8)) & 0x3FFF };
	}
	return undefined;
}

function buildChunk(meta: KeiblerMetadata): Uint8Array {
	const json = encodePaddedJson(meta); // multiple of 512, so never odd: no RIFF pad byte needed
	const out = new Uint8Array(8 + json.length);
	out.set(new TextEncoder().encode("KEIB"), 0);
	new DataView(out.buffer).setUint32(4, json.length, true);
	out.set(json, 8);
	return out;
}

// Returns a copy of the WebP with the Keibler block replacing the existing one, or inserted after the first chunk.
// The RIFF size field is updated to match.
export function writeWebpMetadata(webp: Uint8Array, meta: KeiblerMetadata): Uint8Array {
	if (!isWebp(webp))
		throw new Error("not a WebP");
	const block = buildChunk(meta);

	let cutStart: number | undefined;
	let cutEnd: number | undefined;
	let firstEnd: number | undefined;
	for (const c of chunks(webp)) {
		firstEnd ??= c.end;
		if (c.type === "KEIB") { cutStart = c.start; cutEnd = c.end; break; }
	}
	if (cutStart === undefined)
		cutStart = cutEnd = firstEnd ?? 12;

	const out = new Uint8Array(webp.length - (cutEnd! - cutStart) + block.length);
	out.set(webp.subarray(0, cutStart), 0);
	out.set(block, cutStart);
	out.set(webp.subarray(cutEnd!), cutStart + block.length);
	new DataView(out.buffer).setUint32(4, out.length - 8, true);
	return out;
}

export function readWebpMetadata(webp: Uint8Array): KeiblerMetadata | undefined {
	if (!isWebp(webp))
		return undefined;
	for (const c of chunks(webp)) {
		if (c.type !== "KEIB")
			continue;
		try {
			const meta = JSON.parse(new TextDecoder().decode(webp.subarray(c.dataStart, c.dataEnd)).trim()) as KeiblerMetadata;
			return meta && typeof meta === "object" ? meta : undefined;
		}
		catch {
			return undefined;
		}
	}
	return undefined;
}

// Returns a copy of the WebP without its Keibler block(s), with the RIFF size field updated to match.
export function removeWebpMetadata(webp: Uint8Array): Uint8Array {
	const found = [...chunks(webp)].filter(c => c.type === "KEIB");
	const out = without(webp, found);
	if (found.length)
		new DataView(out.buffer).setUint32(4, out.length - 8, true);
	return out;
}
