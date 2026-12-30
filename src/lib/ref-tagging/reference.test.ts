import { describe, expect, it } from "vitest";
import { writeImageMetadata } from "~/lib/image-metadata";
import type { KeiblerTagValue } from "~/lib/image-metadata";
import { baseName, parseTag, ReferenceStore, shortName } from "./reference";

const memory = (): Pick<Storage, "getItem" | "setItem"> => {
	const data: Record<string, string> = {};
	return { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

describe("parseTag", () => {
	it("splits group: value, defaulting the group to 'tag'", () => {
		expect(parseTag(" who :  Bob ")).toEqual({ key: "who", value: "Bob" });
		expect(parseTag("sunset")).toEqual({ key: "tag", value: "sunset" });
		expect(parseTag("a: b: c")).toEqual({ key: "a", value: "b: c" });
		expect(parseTag("who:  ")).toBeUndefined();
		expect(parseTag("   ")).toBeUndefined();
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
	const tagged = (tags: Record<string, KeiblerTagValue[]>): Uint8Array =>
		writeImageMetadata(new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]), { up: 0, tags });
	const listed = (store: ReferenceStore) => store.tags.map(x => [x.key, x.value, x.enabled]);

	it("restores references, tags and enabled flags after a reload, without reusing ids", () => {
		const storage = memory();
		const a = new ReferenceStore("firefly", storage);
		const r1 = a.addReference("one.png", new Uint8Array());
		a.addReference("two.png", new Uint8Array());
		a.setEnabled(r1.id, false);
		a.addTag("who: Bob");
		a.addTag("tag: skip");
		a.setTagEnabled(a.tags[1].id, false);

		const b = new ReferenceStore("firefly", storage);
		expect(b.items.map(x => [x.filename, x.enabled])).toEqual([["one.png", false], ["two.png", true]]);
		expect(listed(b)).toEqual([["who", "Bob", true], ["tag", "skip", false]]);
		expect(b.activeItems.map(x => x.filename)).toEqual(["two.png"]);
		const r3 = b.addReference("three.png", new Uint8Array());
		expect(new Set([...b.items.map(x => x.id), ...b.tags.map(x => x.id)]).size).toBe(5);
		expect(r3.id).toBeGreaterThan(Math.max(...a.tags.map(x => x.id)));
	});

	it("lists a reference's tags once each without rectangles, and keeps them when the reference is removed", () => {
		const store = new ReferenceStore("firefly", memory());
		store.addTag("who: bob");
		const r1 = store.addReference("one.jpg", tagged({ who: ["bob", { v: "al", rect: "1,2,3,4" }] }));
		store.addReference("two.jpg", tagged({ who: ["al"], place: ["rome"] }));
		store.addTag("place: rome");
		store.remove(r1.id);
		expect(listed(store)).toEqual([["who", "bob", true], ["who", "al", true], ["place", "rome", true]]);
	});

	it("leaves an unticked tag unticked when a reference repeats it, but ticks it when typed again", () => {
		const store = new ReferenceStore("firefly", memory());
		store.addTag("who: bob");
		store.setTagEnabled(store.tags[0].id, false);
		store.addReference("one.jpg", tagged({ who: ["bob"] }));
		expect(listed(store)).toEqual([["who", "bob", false]]);
		store.addTag("who: bob");
		expect(listed(store)).toEqual([["who", "bob", true]]);
	});

	it("moves tags saved under a reference into the list", () => {
		const storage = memory();
		storage.setItem("firefly.references", JSON.stringify({
			items: [
				{ id: 1, filename: "one.jpg", enabled: true, tags: { who: ["bob", "al"] }, off: [JSON.stringify(["who", "al"])] },
				{ id: 2, filename: "two.jpg", enabled: false, tags: { who: ["bob"], place: ["rome"] }, off: [] },
			],
			manual: [{ id: 3, key: "tag", value: "sunset", enabled: true }],
		}));
		const store = new ReferenceStore("firefly", storage);
		expect(listed(store)).toEqual([["tag", "sunset", true], ["who", "bob", true], ["who", "al", false], ["place", "rome", false]]);
		expect(store.items).toEqual([{ id: 1, filename: "one.jpg", enabled: true }, { id: 2, filename: "two.jpg", enabled: false }]);
		expect(new Set([...store.items, ...store.tags].map(x => x.id)).size).toBe(6);
	});

	it("drops rectangles from saved tags", () => {
		const storage = memory();
		storage.setItem("firefly.references", JSON.stringify({
			items: [{ id: 1, filename: "one.jpg", enabled: true, tags: { who: [{ v: "bob", rect: "1,2,3,4" }] }, off: [] }],
			manual: [{ id: 2, key: "who", value: { v: "al", rect: "5,6,7,8" }, enabled: true }],
		}));
		expect(listed(new ReferenceStore("firefly", storage))).toEqual([["who", "al", true], ["who", "bob", true]]);
	});

	it("keeps each app's references apart", () => {
		const storage = memory();
		new ReferenceStore("firefly", storage).addTag("sunset");
		expect(new ReferenceStore("u_app", storage).tags).toEqual([]);
	});

	it("starts empty when the saved state is garbage", () => {
		const storage = memory();
		storage.setItem("firefly.references", "{not json");
		expect(new ReferenceStore("firefly", storage).items).toEqual([]);
	});
});
