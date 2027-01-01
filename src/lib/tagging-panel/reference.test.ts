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
	const listed = (store: ReferenceStore) => store.tags.map(x => [x.key, x.value, x.locked]);
	const names = (store: ReferenceStore) => store.items.map(x => [x.filename, x.locked]);

	it("restores references, tags and locks after a reload, without reusing ids", () => {
		const storage = memory();
		const a = new ReferenceStore("firefly", storage);
		const r1 = a.addReference("one.png", new Uint8Array());
		a.addReference("two.png", new Uint8Array());
		a.addTag("who: Bob");
		a.addTag("tag: skip");
		a.toggleLock(r1.id);
		a.toggleLock(a.tags[0].id);

		const b = new ReferenceStore("firefly", storage);
		expect(names(b)).toEqual([["one.png", true], ["two.png", false]]);
		expect(listed(b)).toEqual([["who", "Bob", true], ["tag", "skip", false]]);
		const r3 = b.addReference("three.png", new Uint8Array());
		expect(new Set([...b.items.map(x => x.id), ...b.tags.map(x => x.id)]).size).toBe(5);
		expect(r3.id).toBeGreaterThan(Math.max(...a.tags.map(x => x.id)));
	});

	it("clears everything except what is locked", () => {
		const storage = memory();
		const store = new ReferenceStore("firefly", storage);
		store.addReference("one.png", new Uint8Array());
		const r2 = store.addReference("two.png", new Uint8Array());
		store.addTag("who: bob");
		store.addTag("who: al");
		store.toggleLock(r2.id);
		store.toggleLock(store.tags[1].id);
		store.clear();
		expect(names(store)).toEqual([["two.png", true]]);
		expect(listed(new ReferenceStore("firefly", storage))).toEqual([["who", "al", true]]);

		store.toggleLock(r2.id);
		store.toggleLock(store.tags[0].id);
		store.clear();
		expect(store.hasMetadata).toBe(false);
	});

	it("won't remove a locked reference or tag until it is unlocked", () => {
		const store = new ReferenceStore("firefly", memory());
		const ref = store.addReference("one.jpg", new Uint8Array());
		store.addTag("who: bob");
		const tag = store.tags[0];
		store.toggleLock(ref.id);
		store.toggleLock(tag.id);
		store.remove(ref.id);
		store.removeTag(tag.id);
		expect(names(store)).toEqual([["one.jpg", true]]);
		expect(listed(store)).toEqual([["who", "bob", true]]);

		store.toggleLock(ref.id);
		store.toggleLock(tag.id);
		store.remove(ref.id);
		store.removeTag(tag.id);
		expect(store.hasMetadata).toBe(false);
	});

	it("lists a reference's tags once each without rectangles, and keeps them when the reference is removed", () => {
		const store = new ReferenceStore("firefly", memory());
		store.addTag("who: bob");
		const r1 = store.addReference("one.jpg", tagged({ who: ["bob", { v: "al", rect: "1,2,3,4" }] }));
		store.addReference("two.jpg", tagged({ who: ["al"], place: ["rome"] }));
		store.addTag("place: rome");
		store.remove(r1.id);
		expect(listed(store)).toEqual([["who", "bob", false], ["who", "al", false], ["place", "rome", false]]);
	});

	it("leaves a listed tag's lock alone when it is added again", () => {
		const store = new ReferenceStore("firefly", memory());
		store.addTag("who: bob");
		store.toggleLock(store.tags[0].id);
		store.addReference("one.jpg", tagged({ who: ["bob"] }));
		store.addTag("who: bob");
		expect(listed(store)).toEqual([["who", "bob", true]]);
	});

	it("lists everything saved by earlier versions, unlocked and without rectangles", () => {
		const storage = memory();
		storage.setItem("firefly.references", JSON.stringify({
			items: [{ id: 1, filename: "one.jpg", enabled: false, tags: { who: ["bob", { v: "al", rect: "1,2,3,4" }] }, off: [JSON.stringify(["who", "bob"])] }],
			manual: [{ id: 2, key: "who", value: { v: "cy", rect: "5,6,7,8" }, enabled: false }],
		}));
		const store = new ReferenceStore("firefly", storage);
		expect(listed(store)).toEqual([["who", "cy", false], ["who", "bob", false], ["who", "al", false]]);
		expect(names(store)).toEqual([["one.jpg", false]]);
		expect(new Set([...store.items, ...store.tags].map(x => x.id)).size).toBe(4);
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
