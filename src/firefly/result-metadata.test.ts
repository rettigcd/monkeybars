import { describe, expect, it } from "vitest";
import { type Reference, tagKey } from "./reference";
import { buildResultMetadata } from "./result-metadata";

const ref = (id: number, filename: string, tags: Reference["tags"] = {}): Reference => ({ id, filename, tags, enabled: true, off: [] });

describe("buildResultMetadata", () => {
	const now = new Date(2026, 11, 29, 8, 5, 9);

	it("names the reference files and carries their tags forward", () => {
		const meta = buildResultMetadata(
			[ref(1, "a.jpg", { instagram: ["bob"] }), ref(2, "b.jpg")], [],
			{ w: 10, h: 20 }, now);
		expect(meta).toEqual({
			up: 0,
			tags: { instagram: ["bob"], "firefly-ref": ["a", "b"] },
			imageSize: { w: 10, h: 20 },
			photoDate: "2026-12-29T08:05:09",
		});
	});

	it("de-duplicates tags shared by several references", () => {
		const meta = buildResultMetadata(
			[ref(1, "a.jpg", { instagram: ["bob", { v: "al", rect: "1,2,3,4" }] }), ref(2, "a.jpg", { instagram: ["bob", { v: "al", rect: "1,2,3,4" }] })],
			[], undefined, now);
		expect(meta.tags).toEqual({ instagram: ["bob", { v: "al", rect: "1,2,3,4" }], "firefly-ref": ["a"] });
		expect(meta.imageSize).toBeUndefined();
	});

	it("drops the file extension from the reference name, but keeps the full name", () => {
		const long = "x".repeat(60);
		expect(buildResultMetadata([ref(1, `${long}.webp`), ref(2, "my.photo.final.jpg")], [], undefined, now).tags!["firefly-ref"]).toEqual([long, "my.photo.final"]);
	});

	it("adds manual tags, merging with existing groups", () => {
		const meta = buildResultMetadata([ref(1, "a.jpg", { who: ["bob"] })], [{ id: 5, key: "who", value: "al", enabled: true }, { id: 6, key: "tag", value: "sunset", enabled: true }], undefined, now);
		expect(meta.tags).toEqual({ who: ["bob", "al"], "firefly-ref": ["a"], tag: ["sunset"] });
	});

	it("leaves out tags the user unticked, but keeps the reference filename", () => {
		const r = { ...ref(1, "a.jpg", { who: ["bob", "al"], place: ["rome"] }), off: [tagKey("who", "al"), tagKey("place", "rome")] };
		expect(buildResultMetadata([r], [], undefined, now).tags).toEqual({ who: ["bob"], "firefly-ref": ["a"] });
	});
});
