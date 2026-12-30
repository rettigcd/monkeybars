import { describe, expect, it } from "vitest";
import { type Reference, type Tag } from "./reference";
import { buildResultMetadata } from "./result-metadata";

const ref = (id: number, filename: string): Reference => ({ id, filename, enabled: true });
const tag = (id: number, key: string, value: Tag["value"]): Tag => ({ id, key, value, enabled: true });

describe("buildResultMetadata", () => {
	const now = new Date(2026, 11, 29, 8, 5, 9);

	it("names the reference files and adds the listed tags", () => {
		const meta = buildResultMetadata("firefly",
			[ref(1, "a.jpg"), ref(2, "b.jpg")], [tag(3, "who", "bob"), tag(4, "who", { v: "al", rect: "1,2,3,4" })],
			{ w: 10, h: 20 }, now);
		expect(meta).toEqual({
			up: 0,
			tags: { who: ["bob", { v: "al", rect: "1,2,3,4" }], "firefly-ref": ["a", "b"] },
			imageSize: { w: 10, h: 20 },
			photoDate: "2026-12-29T08:05:09",
		});
	});

	it("de-duplicates reference names, including ones already listed as tags", () => {
		const meta = buildResultMetadata("firefly", [ref(1, "a.jpg"), ref(2, "a.png")], [tag(3, "firefly-ref", "a")], undefined, now);
		expect(meta.tags).toEqual({ "firefly-ref": ["a"] });
		expect(meta.imageSize).toBeUndefined();
	});

	it("drops the file extension from the reference name, but keeps the full name", () => {
		const long = "x".repeat(60);
		expect(buildResultMetadata("firefly", [ref(1, `${long}.webp`), ref(2, "my.photo.final.jpg")], [], undefined, now).tags!["firefly-ref"]).toEqual([long, "my.photo.final"]);
	});

	it("names the reference tag after the app", () => {
		expect(buildResultMetadata("u_app", [ref(1, "a.jpg")], [], undefined, now).tags).toEqual({ "u_app-ref": ["a"] });
	});

});
