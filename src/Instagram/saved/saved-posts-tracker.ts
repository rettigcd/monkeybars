import { con } from "~/lib/console";
import { EventHostBase } from "~/lib/observable";
import type { SnoopRequest } from "~/lib/snoop";
import { dedupe, reconcile } from "./reconcile";

// Tracks the ordered list of posts on Saved > All Posts (/{user}/saved/all-posts/),
// newest saved first, from the API responses the page itself requests.
//
// Continuity: a feed request without max_id is the top of the list; a request whose
// max_id equals the previous response's next_max_id continues it. more_available:false is the end.

export const SAVED_POSTS_STORAGE_KEY = "savedPostsTracker";

export interface SavedPostsState {
	version: 1;
	posts: string[];             // shortcodes, newest saved first, no duplicates
	reachedEnd: boolean;         // a complete scan has happened at least once
	lastFullScan: string | null; // ISO time of the most recent complete scan
}

export type Accuracy = "incomplete" | "estimated" | "verified";

export type FeedPage = {
	posts: { code: string; pk: string }[];
	moreAvailable: boolean;
	nextMaxId: string | null;
};

type SnoopedRequest = Pick<SnoopRequest, "url" | "method" | "body" | "responseText">;

type SavedPostsTrackerEvents = {
	changed: [];
};

export type SavedPostsTrackerArgs = {
	storage?: Pick<Storage, "getItem" | "setItem">;
	// Whether the browser is currently on Saved > All Posts.
	isOnAllPosts?: () => boolean;
	// On a full page load the first page may be embedded in the HTML instead of fetched.
	findEmbeddedFirstPage?: () => FeedPage | undefined;
	now?: () => Date;
};

const FEED_PATH = "/api/v1/feed/saved/posts/";
// e.g. /api/v1/web/save/3456789012345678901/unsave/  (also tolerates pk_userId ids and the /media/ form)
const SAVE_PATH = /^\/api\/v1\/(?:web\/save|media)\/(\d+)(?:_\d+)?\/(save|unsave)\/?$/;
const ALL_POSTS_PATH = /^\/[^/]+\/saved\/all-posts\/?$/;

export const isAllPostsPath = (pathname: string) => ALL_POSTS_PATH.test(pathname);

export class SavedPostsTracker extends EventHostBase<SavedPostsTrackerEvents> {
	private readonly storage: Pick<Storage, "getItem" | "setItem">;
	private readonly isOnAllPosts: () => boolean;
	private readonly findEmbeddedFirstPage: () => FeedPage | undefined;
	private readonly now: () => Date;

	private state: SavedPostsState;

	// --- session ---
	private snapshot: string[] = [];
	private prefix: string[] = [];
	private chainActive = false;              // prefix can still be extended
	private lastMaxId: string | null = null;  // cursor of the last page applied (to spot re-fetches)
	private nextMaxId: string | null = null;  // cursor expected for the next page
	private ended = false;
	private verified = false;
	private readonly pkToCode = new Map<string, string>();
	private warnedNoTop = false;

	public provisional = false;

	public constructor({
		storage = localStorage,
		isOnAllPosts = () => isAllPostsPath(location.pathname),
		findEmbeddedFirstPage = findEmbeddedFeedPage,
		now = () => new Date(),
	}: SavedPostsTrackerArgs = {}) {
		super();
		this.storage = storage;
		this.isOnAllPosts = isOnAllPosts;
		this.findEmbeddedFirstPage = findEmbeddedFirstPage;
		this.now = now;
		this.state = this.load();
	}

	// ===== queries =====

	public get posts(): readonly string[] { return this.state.posts; }

	public getTotalCount(): number { return this.state.posts.length; }

	// One-based position, or null when unknown.
	public getPosition(code: string): number | null {
		const i = this.state.posts.indexOf(code);
		return i < 0 ? null : i + 1;
	}

	public get accuracy(): Accuracy {
		if (this.verified) return "verified";
		return this.state.reachedEnd ? "estimated" : "incomplete";
	}

	// ===== snooping =====

	public snoop = (req: SnoopedRequest): void => {
		const { pathname } = req.url;
		if (pathname === FEED_PATH) {
			if (this.isOnAllPosts())
				this.handleFeedResponse(req);
			return;
		}

		const save = SAVE_PATH.exec(pathname);
		if (save)
			this.handleSaveResponse(save[1], save[2] as "save" | "unsave", req.responseText);
	};

	private handleFeedResponse(req: SnoopedRequest): void {
		let page: FeedPage | undefined;
		try {
			page = parseFeedPage(JSON.parse(req.responseText));
		} catch {
			page = undefined;
		}
		if (!page) {
			console.warn("SavedPostsTracker: unrecognized saved-posts response");
			return;
		}
		this.applyPage(getMaxId(req), page);
	}

	// Applies one page of the saved-posts feed. maxId = the request's cursor (null = top of list).
	public applyPage(maxId: string | null, page: FeedPage): void {
		for (const { pk, code } of page.posts)
			this.pkToCode.set(pk, code);

		if (maxId === null) {
			this.startPrefix();
		} else if (this.chainActive && maxId === this.lastMaxId) {
			// Same page fetched again: fine, dedupe handles it.
		} else if (!(this.chainActive && maxId === this.nextMaxId)) {
			if (!this.chainActive && this.prefix.length === 0 && this.tryStartFromEmbedded(maxId)) {
				// continues below
			} else {
				if (!this.chainActive && this.prefix.length === 0 && !this.warnedNoTop) {
					this.warnedNoTop = true;
					console.warn("SavedPostsTracker: never saw the top of the list (first page missing); not tracking this session.");
				}
				this.chainActive = false; // broken chain: keep what we have, stop extending
				return;
			}
		}

		this.extendPrefix(maxId, page);
	}

	private tryStartFromEmbedded(maxId: string): boolean {
		let first: FeedPage | undefined;
		try {
			first = this.findEmbeddedFirstPage();
		} catch (err) {
			console.debug("SavedPostsTracker: embedded first page lookup failed", err);
		}
		if (!first || first.nextMaxId !== maxId)
			return false;

		for (const { pk, code } of first.posts)
			this.pkToCode.set(pk, code);
		this.startPrefix();
		this.extendPrefix(null, first);
		return true;
	}

	private startPrefix(): void {
		this.snapshot = [...this.state.posts];
		this.prefix = [];
		this.chainActive = true;
		this.ended = false;
	}

	private extendPrefix(maxId: string | null, page: FeedPage): void {
		this.prefix = dedupe([...this.prefix, ...page.posts.map(p => p.code)]);
		this.lastMaxId = maxId;
		this.nextMaxId = page.nextMaxId;
		if (!page.moreAvailable) {
			this.ended = true;
			this.chainActive = false;
		}
		this.applyReconcile();
		if (this.ended)
			con.print(`%cSaved posts: reached the end. Verified total: ${this.state.posts.length.toLocaleString("en-US")}`, "background-color:#DFD");
	}

	private applyReconcile(): void {
		const { posts, provisional } = reconcile(this.snapshot, this.prefix, this.ended);
		this.provisional = provisional;
		const next: SavedPostsState = { ...this.state, posts };
		if (this.ended) {
			next.reachedEnd = true;
			next.lastFullScan = this.now().toISOString();
			this.verified = true;
		}
		this.commit(next);
	}

	// ===== explicit save / unsave =====

	private handleSaveResponse(pk: string, action: "save" | "unsave", responseText: string): void {
		let ok = false;
		try {
			ok = (JSON.parse(responseText) as { status?: string }).status === "ok";
		} catch { /* not JSON = not success */ }
		if (!ok)
			return;

		const code = this.pkToCode.get(pk);
		if (!code) {
			console.debug(`SavedPostsTracker: ${action} of unknown post pk=${pk} ignored`);
			return;
		}
		if (action === "unsave")
			this.removePost(code);
		else
			this.addPostToFront(code);
	}

	// Idempotent.
	public removePost(code: string): void {
		const without = (list: string[]) => list.filter(x => x !== code);
		this.snapshot = without(this.snapshot);
		this.prefix = without(this.prefix);
		this.commit({ ...this.state, posts: without(this.state.posts) });
	}

	// Idempotent. A newly saved post is the newest saved.
	public addPostToFront(code: string): void {
		const toFront = (list: string[]) => [code, ...list.filter(x => x !== code)];
		this.snapshot = toFront(this.snapshot);
		this.prefix = toFront(this.prefix);
		this.commit({ ...this.state, posts: toFront(this.state.posts) });
	}

	// ===== session =====

	// Call when leaving All Posts. Keeps the persistent list.
	public resetSession(): void {
		this.snapshot = [];
		this.prefix = [];
		this.chainActive = false;
		this.lastMaxId = null;
		this.nextMaxId = null;
		this.ended = false;
		this.verified = false;
		this.provisional = false;
		this.warnedNoTop = false;
		this.trigger("changed");
	}

	// ===== persistence =====

	private commit(next: SavedPostsState): void {
		const changed = !sameState(this.state, next);
		this.state = next;
		if (changed)
			this.storage.setItem(SAVED_POSTS_STORAGE_KEY, JSON.stringify(next));
		this.trigger("changed"); // accuracy/provisional may change even if the list didn't
	}

	private load(): SavedPostsState {
		const empty: SavedPostsState = { version: 1, posts: [], reachedEnd: false, lastFullScan: null };
		try {
			const raw = this.storage.getItem(SAVED_POSTS_STORAGE_KEY);
			if (!raw) return empty;
			const parsed = JSON.parse(raw) as Partial<SavedPostsState>;
			if (parsed.version !== 1 || !Array.isArray(parsed.posts) || !parsed.posts.every(p => typeof p === "string"))
				return empty;
			return {
				version: 1,
				posts: dedupe(parsed.posts),
				reachedEnd: parsed.reachedEnd === true,
				lastFullScan: typeof parsed.lastFullScan === "string" ? parsed.lastFullScan : null,
			};
		} catch {
			return empty;
		}
	}
}

function sameState(a: SavedPostsState, b: SavedPostsState): boolean {
	return a.reachedEnd === b.reachedEnd
		&& a.lastFullScan === b.lastFullScan
		&& a.posts.length === b.posts.length
		&& a.posts.every((x, i) => x === b.posts[i]);
}

function getMaxId({ url, body }: SnoopedRequest): string | null {
	const fromUrl = url.searchParams.get("max_id");
	if (fromUrl) return fromUrl;
	if (body) {
		try {
			const fromBody = new URLSearchParams(body).get("max_id");
			if (fromBody) return fromBody;
		} catch { /* not form-encoded */ }
	}
	return null;
}

// Reads a saved-posts feed page ({items:[{media}], more_available, next_max_id}). undefined if not one.
export function parseFeedPage(json: unknown): FeedPage | undefined {
	if (json == null || typeof json !== "object") return undefined;
	const { items, more_available, next_max_id } = json as Record<string, unknown>;
	if (!Array.isArray(items) || typeof more_available !== "boolean") return undefined;

	const posts: FeedPage["posts"] = [];
	for (const item of items) {
		const media = (item as { media?: { code?: unknown; pk?: unknown } } | null)?.media;
		if (typeof media?.code === "string")
			posts.push({ code: media.code, pk: String(media.pk ?? "") });
	}
	return {
		posts,
		moreAvailable: more_available,
		nextMaxId: typeof next_max_id === "string" ? next_max_id : null,
	};
}

// Looks through the page's embedded JSON <script>s for a saved-posts feed page.
function findEmbeddedFeedPage(): FeedPage | undefined {
	for (const script of document.querySelectorAll<HTMLScriptElement>('script[type="application/json"]')) {
		const text = script.textContent ?? "";
		if (!text.includes("more_available")) continue;
		let json: unknown;
		try { json = JSON.parse(text); } catch { continue; }
		const found = findFeedPageIn(json, new Set());
		if (found) return found;
	}
	return undefined;
}

function findFeedPageIn(obj: unknown, seen: Set<unknown>): FeedPage | undefined {
	if (obj == null || typeof obj !== "object" || seen.has(obj)) return undefined;
	seen.add(obj);
	const page = parseFeedPage(obj);
	if (page && page.posts.length > 0) return page;
	for (const v of Object.values(obj as Record<string, unknown>)) {
		const found = findFeedPageIn(v, seen);
		if (found) return found;
	}
	return undefined;
}
