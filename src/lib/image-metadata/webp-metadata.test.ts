import { describe, expect, it } from "vitest";
import { type KeiblerMetadata } from "./keibler-metadata";
import { isWebp, readWebpMetadata, webpSize, writeWebpMetadata } from "./webp-metadata";

const ascii = (s: string): number[] => [...s].map(c => c.charCodeAt(0));
const le32 = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const chunk = (type: string, data: number[]): number[] => [...ascii(type), ...le32(data.length), ...data, ...(data.length & 1 ? [0] : [])];

// VP8X: flags(4) + canvas width-1 (24 bit) + height-1 (24 bit): 30 x 20
const vp8x = chunk("VP8X", [0, 0, 0, 0, 29, 0, 0, 19, 0, 0]);
const vp8 = chunk("VP8 ", [1, 2, 3]); // odd length, so it is followed by a pad byte
const body = [...ascii("WEBP"), ...vp8x, ...vp8];
const webp = new Uint8Array([...ascii("RIFF"), ...le32(body.length), ...body]);

const meta: KeiblerMetadata = { up: 0, tags: { person: ["al", { v: "bo", rect: "1,2,3,4" }] }, score: 3 };

describe("webp-metadata", () => {
	it("detects webp and reads size from VP8X", () => {
		expect(isWebp(webp)).toBe(true);
		expect(isWebp(new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
		expect(webpSize(webp)).toEqual({ w: 30, h: 20 });
	});

	it("inserts a padded KEIB chunk after the first chunk and fixes the RIFF size", () => {
		const out = writeWebpMetadata(webp, meta);
		const at = 12 + vp8x.length;
		expect(String.fromCharCode(...out.subarray(at, at + 4))).toBe("KEIB");
		expect(new DataView(out.buffer).getUint32(at + 4, true)).toBe(512);
		expect([...out.subarray(at + 8 + 512)]).toEqual(vp8);
		expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
		expect(readWebpMetadata(out)).toEqual(meta);
	});

	it("replaces an existing block instead of adding a second", () => {
		const once = writeWebpMetadata(webp, meta);
		const twice = writeWebpMetadata(once, { ...meta, score: 5 });
		expect(twice.length).toBe(once.length);
		expect(readWebpMetadata(twice)).toEqual({ ...meta, score: 5 });
	});

	it("reads nothing from a plain webp", () => {
		expect(readWebpMetadata(webp)).toBeUndefined();
	});
});
