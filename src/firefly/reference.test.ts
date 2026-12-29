import { describe, expect, it } from "vitest";
import { activeTags, baseName, parseManualTag, ReferenceStore, shortName, tagKey } from "./reference";

const memory = (): Pick<Storage, "getItem" | "setItem"> => {
	const data: Record<string, string> = {};
	return { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

describe("parseManualTag", () => {
	it("splits group: value, defaulting the group to 'tag'", () => {
		expect(parseManualTag(" who :  Bob ")).toEqual({ key: "who", value: "Bob" });
		expect(parseManualTag("sunset")).toEqual({ key: "tag", value: "sunset" });
		expect(parseManualTag("a: b: c")).toEqual({ key: "a", value: "b: c" });
		expect(parseManualTag("who:  ")).toBeUndefined();
		expect(parseManualTag("   ")).toBeUndefined();
	});
});

describe("baseName / shortName", () => {
	it("drops only a trailing extension", () => {
		expect(baseName("a.webp")).toBe("a");
		expect(baseName("my.photo.JPG")).toBe("my.photo");
		expect(baseName("noext")).toBe("noext");
		expect(baseName(".jpg")).toBe(".jpg");
	});

	it("leaves names up to 40 characters alone and cuts longer ones to 39 plus an ellipsis", () => {
		expect(shortName("a".repeat(40))).toBe("a".repeat(40));
		const cut = shortName("a".repeat(41));
		expect(cut).toBe(`${"a".repeat(39)}…`);
		expect(cut.length).toBe(40);
	});
});

describe("ReferenceStore", () => {
	it("restores references, enabled flags and manual tags after a reload, without reusing ids", () => {
		const storage = memory();
		const a = new ReferenceStore(storage);
		const r1 = a.addReference("one.png", new Uint8Array());
		a.addReference("two.png", new Uint8Array());
		a.setEnabled(r1.id, false);
		a.addManualTag("who: Bob");
		a.setTagEnabled(r1.id, "who", "al", false);
		a.addManualTag("tag: skip");
		a.setManualTagEnabled(a.manualTags[1].id, false);

		const b = new ReferenceStore(storage);
		expect(b.items.map(x => [x.filename, x.enabled])).toEqual([["one.png", false], ["two.png", true]]);
		expect(b.manualTags.map(x => [x.key, x.value])).toEqual([["who", "Bob"], ["tag", "skip"]]);
		expect(b.items[0].off).toEqual([tagKey("who", "al")]);
		expect(activeTags({ ...b.items[0], tags: { who: ["bob", "al"] } })).toEqual([["who", "bob"]]);
		b.setTagEnabled(r1.id, "who", "al", true);
		expect(b.items[0].off).toEqual([]);
		expect(b.activeManualTags.map(x => x.value)).toEqual(["Bob"]);
		expect(b.activeItems.map(x => x.filename)).toEqual(["two.png"]);
		const r3 = b.addReference("three.png", new Uint8Array());
		expect(new Set([...b.items.map(x => x.id), ...b.manualTags.map(x => x.id)]).size).toBe(5);
		expect(r3.id).toBeGreaterThan(Math.max(...a.items.map(x => x.id)));
	});

	it("starts empty when the saved state is garbage", () => {
		const storage = memory();
		storage.setItem("firefly.references", "{not json");
		expect(new ReferenceStore(storage).items).toEqual([]);
	});
});
