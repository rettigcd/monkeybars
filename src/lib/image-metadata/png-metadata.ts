// Keibler metadata in PNG files: an uncompressed iTXt chunk, keyword "Keibler.Metadata" (docs/MetadataFormatSpec.md §3.2).
import { encodePaddedJson, type KeiblerMetadata, without } from "./keibler-metadata";

const SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
const KEYWORD = new TextEncoder().encode("Keibler.Metadata");

export function isPng(bytes: Uint8Array): boolean {
	return bytes.length >= 8 && SIGNATURE.every((b, i) => bytes[i] === b);
}

interface PngChunk { start: number; end: number; type: string; dataStart: number; dataEnd: number } // [start,end) includes length, type and CRC

const u32 = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

function* chunks(bytes: Uint8Array): Generator<PngChunk> {
	let pos = 8;
	while (pos + 12 <= bytes.length) {
		const length = u32(bytes, pos);
		const end = pos + 12 + length;
		if (end > bytes.length)
			return;
		const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
		yield { start: pos, end, type, dataStart: pos + 8, dataEnd: pos + 8 + length };
		if (type === "IEND")
			return;
		pos = end;
	}
}

// Start of the JSON inside a Keibler iTXt chunk, or undefined if this chunk isn't one.
function keiblerJsonStart(bytes: Uint8Array, c: PngChunk): number | undefined {
	if (c.type !== "iTXt" || c.dataEnd - c.dataStart < KEYWORD.length + 5)
		return undefined;
	if (!KEYWORD.every((b, i) => bytes[c.dataStart + i] === b))
		return undefined;
	const at = c.dataStart + KEYWORD.length;
	// separator, compression flag, compression method must all be 0 (compressed chunks are never Keibler blocks)
	if (bytes[at] !== 0 || bytes[at + 1] !== 0 || bytes[at + 2] !== 0)
		return undefined;
	// language tag and translated keyword: both empty in our own writes, but skip them if present
	let pos = at + 3;
	for (let nulls = 0; nulls < 2; nulls++) {
		while (pos < c.dataEnd && bytes[pos] !== 0)
			pos++;
		pos++;
	}
	return pos <= c.dataEnd ? pos : undefined;
}

let crcTable: Uint32Array | undefined;
function crc32(parts: Uint8Array[]): number {
	if (!crcTable) {
		crcTable = new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++)
				c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
			crcTable[n] = c >>> 0;
		}
	}
	let crc = 0xFFFFFFFF;
	for (const part of parts)
		for (const b of part)
			crc = crcTable[(crc ^ b) & 0xFF] ^ (crc >>> 8);
	return (crc ^ 0xFFFFFFFF) >>> 0;
}

function buildChunk(meta: KeiblerMetadata): Uint8Array {
	const json = encodePaddedJson(meta);
	const typeAndData = new Uint8Array(4 + KEYWORD.length + 5 + json.length);
	typeAndData.set(new TextEncoder().encode("iTXt"), 0);
	typeAndData.set(KEYWORD, 4);
	// 5 zero bytes already in place: separator, flag, method, empty language, empty translated keyword
	typeAndData.set(json, 4 + KEYWORD.length + 5);

	const out = new Uint8Array(4 + typeAndData.length + 4);
	const view = new DataView(out.buffer);
	view.setUint32(0, typeAndData.length - 4);
	out.set(typeAndData, 4);
	view.setUint32(4 + typeAndData.length, crc32([typeAndData]));
	return out;
}

// Pixel size from IHDR
export function pngSize(bytes: Uint8Array): { w: number; h: number } | undefined {
	if (!isPng(bytes) || bytes.length < 24)
		return undefined;
	return { w: u32(bytes, 16), h: u32(bytes, 20) };
}

// Returns a copy of the PNG with the Keibler block replacing the existing one, or inserted right after IHDR.
export function writePngMetadata(png: Uint8Array, meta: KeiblerMetadata): Uint8Array {
	if (!isPng(png))
		throw new Error("not a PNG");
	const block = buildChunk(meta);

	let cutStart: number | undefined;
	let cutEnd: number | undefined;
	let firstEnd: number | undefined;
	for (const c of chunks(png)) {
		firstEnd ??= c.end;
		if (keiblerJsonStart(png, c) !== undefined) { cutStart = c.start; cutEnd = c.end; break; }
	}
	if (cutStart === undefined)
		cutStart = cutEnd = firstEnd ?? 8;

	const out = new Uint8Array(png.length - (cutEnd! - cutStart) + block.length);
	out.set(png.subarray(0, cutStart), 0);
	out.set(block, cutStart);
	out.set(png.subarray(cutEnd!), cutStart + block.length);
	return out;
}

export function readPngMetadata(png: Uint8Array): KeiblerMetadata | undefined {
	if (!isPng(png))
		return undefined;
	for (const c of chunks(png)) {
		const start = keiblerJsonStart(png, c);
		if (start === undefined)
			continue;
		try {
			const meta = JSON.parse(new TextDecoder().decode(png.subarray(start, c.dataEnd)).trim()) as KeiblerMetadata;
			return meta && typeof meta === "object" ? meta : undefined;
		}
		catch {
			return undefined;
		}
	}
	return undefined;
}

// Returns a copy of the PNG without its Keibler block(s).
export function removePngMetadata(png: Uint8Array): Uint8Array {
	return without(png, [...chunks(png)].filter(c => keiblerJsonStart(png, c) !== undefined));
}
