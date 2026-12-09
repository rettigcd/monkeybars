import { beforeEach, describe, expect, it, vi } from "vitest";
import { type FeedPage, SAVED_POSTS_STORAGE_KEY, SavedPostsTracker, isAllPostsPath } from "./saved-posts-tracker";

class MemoryStorage {
	data = new Map<string, string>();
	writes = 0;
	getItem(key: string) { return this.data.get(key) ?? null; }
	setItem(key: string, value: string) { this.writes++; this.data.set(key, value); }
}

const ids = (s: string) => s.split(" ").filter(Boolean);

// Fake post: numeric pk derived from the (single-letter) code, e.g. "A" -> "100065".
const pkOf = (code: string) => `1000${code.charCodeAt(0)}`;

function feedResponse(codes: string, more: boolean, next: string | null) {
	return JSON.stringify({
		items: ids(codes).map(code => ({ media: { code, pk: pkOf(code) } })),
		more_available: more,
		next_max_id: next,
	});
}

function feedRequest(maxId: string | null, codes: string, more: boolean, next: string | null) {
	const url = new URL("https://www.instagram.com/api/v1/feed/saved/posts/");
	if (maxId) url.searchParams.set("max_id", maxId);
	return { url, method: "GET", responseText: feedResponse(codes, more, next) };
}

function saveRequest(code: string, action: "save" | "unsave", status = "ok") {
	return {
		url: new URL(`https://www.instagram.com/api/v1/web/save/${pkOf(code)}/${action}/`),
		method: "POST",
		responseText: JSON.stringify({ status }),
	};
}

describe("SavedPostsTracker", () => {
	let storage: MemoryStorage;
	const make = (extra: Partial<ConstructorParameters<typeof SavedPostsTracker>[0]> = {}) =>
		new SavedPostsTracker({ storage, isOnAllPosts: () => true, findEmbeddedFirstPage: () => undefined, now: () => new Date("2026-12-09T00:00:00Z"), ...extra });
	const seed = (posts: string, reachedEnd = false) =>
		storage.setItem(SAVED_POSTS_STORAGE_KEY, JSON.stringify({ version: 1, posts: ids(posts), reachedEnd, lastFullScan: null }));
	const list = (t: SavedPostsTracker) => t.posts.join(" ");

	beforeEach(() => { storage = new MemoryStorage(); });

	it("starts empty with missing or invalid storage", () => {
		expect(make().getTotalCount()).toBe(0);
		storage.setItem(SAVED_POSTS_STORAGE_KEY, "{not json");
		expect(make().getTotalCount()).toBe(0);
		storage.setItem(SAVED_POSTS_STORAGE_KEY, JSON.stringify({ version: 2, posts: ["A"] }));
		expect(make().getTotalCount()).toBe(0);
	});

	it("builds a baseline across chained pages and verifies on the end", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B C", true, "c1"));
		expect(list(t)).toBe("A B C");
		expect(t.accuracy).toBe("incomplete");

		t.snoop(feedRequest("c1", "D E", false, null));
		expect(list(t)).toBe("A B C D E");
		expect(t.accuracy).toBe("verified");

		// persisted, and a new session is only "estimated"
		const t2 = make();
		expect(list(t2)).toBe("A B C D E");
		expect(t2.accuracy).toBe("estimated");
	});

	it("full scan drops stale entries, including down to an empty list", () => {
		seed("A B C D", true);
		const t = make();
		t.snoop(feedRequest(null, "", false, null));
		expect(list(t)).toBe("");
		expect(t.accuracy).toBe("verified");
	});

	it("reconciles a partial prefix against the stored list", () => {
		seed("A B C D E F");
		const t = make();
		t.snoop(feedRequest(null, "X Y A B", true, "c1"));
		expect(list(t)).toBe("X Y A B C D E F");
	});

	it("recomputes against the session snapshot so early cautious results get corrected", () => {
		seed("A B C D E F G");
		const t = make();
		t.snoop(feedRequest(null, "D E", true, "c1"));      // A B C missing, only 2 anchors: deferred
		expect(list(t)).toBe("D E A B C F G");
		expect(t.provisional).toBe(true);
		t.snoop(feedRequest("c1", "F", true, "c2"));        // 3 anchors now confirm the removals
		expect(list(t)).toBe("D E F G");
		expect(t.provisional).toBe(false);
	});

	it("does not duplicate a page loaded twice", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B", true, "c1"));
		t.snoop(feedRequest("c1", "C D", true, "c2"));
		t.snoop(feedRequest("c1", "C D", true, "c2"));
		t.snoop(feedRequest(null, "A B", true, "c1"));
		expect(list(t)).toBe("A B C D");
	});

	it("ignores pages that do not continue the chain", () => {
		seed("A B C D E F G H");
		const t = make();
		t.snoop(feedRequest("other", "G H", true, "x"));    // never saw the top
		expect(list(t)).toBe("A B C D E F G H");

		t.snoop(feedRequest(null, "A B", true, "c1"));
		t.snoop(feedRequest("wrong", "E H", true, "c9"));   // broken chain: no removals inferred
		expect(list(t)).toBe("A B C D E F G H");
		t.snoop(feedRequest("c1", "C", true, "c2"));        // even the right cursor is ignored after a break
		expect(list(t)).toBe("A B C D E F G H");
	});

	it("starts from an embedded first page when the first fetched page has a cursor", () => {
		seed("A B C D");
		const embedded: FeedPage = { posts: ids("X A").map(code => ({ code, pk: pkOf(code) })), moreAvailable: true, nextMaxId: "c1" };
		const t = make({ findEmbeddedFirstPage: () => embedded });
		t.snoop(feedRequest("c1", "B C", true, "c2"));
		expect(list(t)).toBe("X A B C D");
	});

	it("ignores feed responses when not on All Posts", () => {
		const t = make({ isOnAllPosts: () => false });
		t.snoop(feedRequest(null, "A B", false, null));
		expect(t.getTotalCount()).toBe(0);
	});

	it("removes a post once on a confirmed unsave, idempotently", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B C", true, "c1"));
		t.snoop(saveRequest("B", "unsave"));
		t.snoop(saveRequest("B", "unsave"));
		expect(list(t)).toBe("A C");
		expect(make().posts.join(" ")).toBe("A C"); // persisted immediately

		// and later pages don't resurrect it from the session prefix
		t.snoop(feedRequest("c1", "D", false, null));
		expect(list(t)).toBe("A C D");
	});

	it("ignores unsave responses that did not succeed, or for unknown posts", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B C", true, "c1"));
		t.snoop(saveRequest("B", "unsave", "fail"));
		t.snoop({ ...saveRequest("B", "unsave"), responseText: "<html>" });
		t.snoop(saveRequest("Z", "unsave"));
		expect(list(t)).toBe("A B C");
	});

	it("moves a re-saved post to the front once", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B C", true, "c1"));
		t.snoop(saveRequest("C", "unsave"));
		t.snoop(saveRequest("C", "save"));
		t.snoop(saveRequest("C", "save"));
		expect(list(t)).toBe("C A B");
	});

	it("reports positions", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B C", true, "c1"));
		expect(t.getPosition("A")).toBe(1);
		expect(t.getPosition("C")).toBe(3);
		expect(t.getPosition("Z")).toBeNull();
	});

	it("does not write storage when nothing changed", () => {
		const t = make();
		t.snoop(feedRequest(null, "A B", true, "c1"));
		const writes = storage.writes;
		t.snoop(feedRequest(null, "A B", true, "c1"));
		expect(storage.writes).toBe(writes);
	});

	it("resetSession drops verification but keeps the list", () => {
		const t = make();
		const changed = vi.fn();
		t.on("changed", changed);
		t.snoop(feedRequest(null, "A B", false, null));
		expect(t.accuracy).toBe("verified");
		t.resetSession();
		expect(t.accuracy).toBe("estimated");
		expect(list(t)).toBe("A B");
		expect(changed).toHaveBeenCalled();
	});
});

describe("isAllPostsPath", () => {
	it.each([
		["/someone/saved/all-posts/", true],
		["/someone/saved/all-posts", true],
		["/someone/saved/", false],
		["/someone/saved/my-collection/123/", false],
		["/someone/", false],
	])("%s -> %s", (path, expected) => {
		expect(isAllPostsPath(path)).toBe(expected);
	});
});
