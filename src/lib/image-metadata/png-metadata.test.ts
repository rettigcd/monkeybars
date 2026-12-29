import { describe, expect, it } from "vitest";
import { type KeiblerMetadata } from "./keibler-metadata";
import { isPng, pngSize, readPngMetadata, writePngMetadata } from "./png-metadata";

const chunk = (type: string, data: number[]): number[] => {
	const body = [...type].map(c => c.charCodeAt(0)).concat(data);
	return [0, 0, 0, data.length, ...body, 0xAA, 0xBB, 0xCC, 0xDD]; // CRC irrelevant for these fixtures
};
const ihdr = chunk("IHDR", [0, 0, 0, 30, 0, 0, 0, 20, 8, 6, 0, 0, 0]);
const idat = chunk("IDAT", [1, 2, 3]);
const iend = chunk("IEND", []);
const png = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...ihdr, ...idat, ...iend]);

const meta: KeiblerMetadata = { up: 0, tags: { "firefly-ref": ["a.jpg", "b é.png"] }, photoDate: "2026-12-29T08:05:09" };

// CRC-32 reference implementation (bitwise), independent of the one under test
function crc(bytes: number[]): number {
	let c = 0xFFFFFFFF;
	for (const b of bytes) {
		c ^= b;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
	}
	return (c ^ 0xFFFFFFFF) >>> 0;
}

describe("png-metadata", () => {
	it("detects png and reads size from IHDR", () => {
		expect(isPng(png)).toBe(true);
		expect(isPng(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]))).toBe(false);
		expect(pngSize(png)).toEqual({ w: 30, h: 20 });
	});

	it("inserts a padded iTXt chunk right after IHDR, with a valid CRC, leaving the rest alone", () => {
		const out = writePngMetadata(png, meta);
		const at = 8 + ihdr.length;
		expect([...out.subarray(0, at)]).toEqual([...png.subarray(0, at)]);
		const length = new DataView(out.buffer).getUint32(at);
		expect(String.fromCharCode(...out.subarray(at + 4, at + 8))).toBe("iTXt");
		expect(length).toBe("Keibler.Metadata".length + 5 + 512);
		const crcAt = at + 8 + length;
		expect(new DataView(out.buffer).getUint32(crcAt)).toBe(crc([...out.subarray(at + 4, crcAt)]));
		expect([...out.subarray(crcAt + 4)]).toEqual([...idat, ...iend]);
		expect(readPngMetadata(out)).toEqual(meta);
	});

	it("replaces an existing block instead of adding a second", () => {
		const once = writePngMetadata(png, meta);
		const twice = writePngMetadata(once, { ...meta, score: 5 });
		expect(twice.length).toBe(once.length);
		expect(readPngMetadata(twice)).toEqual({ ...meta, score: 5 });
	});

	it("reads nothing from a plain png", () => {
		expect(readPngMetadata(png)).toBeUndefined();
	});
});
