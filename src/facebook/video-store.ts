import { con } from "~/lib/console";
import type { RequestSnooper, SnoopRequest } from "~/lib/snoop";

// One Facebook video. The URLs and the details often arrive in separate responses, so all but id is optional.
export type FacebookVideo = {
	id: string;
	author?: string;
	createTime?: number; // seconds since 1970
	desc?: string;       // post text
	hdUrl?: string;      // MP4 with sound, usually 720p
	sdUrl?: string;      // MP4 with sound, low quality
	dashManifest?: string; // separate video and audio tracks, up to the best quality
};

type Details = Pick<FacebookVideo, "author" | "createTime" | "desc">;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x != null && typeof x === "object";
const obj = (x: unknown): Obj => isObj(x) ? x : {};
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const str = (x: unknown): string | undefined => typeof x === "string" && x ? x : undefined;

// Collects every video Facebook sends to the page, by id: the JSON embedded in the page,
// plus intercepted responses (mostly /api/graphql/).
export class VideoStore {
	private readonly byId = new Map<string, FacebookVideo>();
	private readonly scanned = new WeakSet<Element>();

	public constructor(snooper: RequestSnooper) {
		snooper.addHandler(this.snoop);
		if (document.readyState === "loading")
			document.addEventListener("DOMContentLoaded", () => this.scanPageData());
		else
			this.scanPageData();
	}

	public get size(): number { return this.byId.size; }

	public get(id: string | undefined): FacebookVideo | undefined {
		return id ? this.byId.get(id) : undefined;
	}

	// Reads any embedded JSON not read yet (Facebook keeps adding scripts after the page loads).
	public scanPageData(): void {
		for (const script of document.querySelectorAll("script[type='application/json']")) {
			if (this.scanned.has(script))
				continue;
			this.scanned.add(script);
			this.addText(script.textContent ?? "", "page data");
		}
	}

	private readonly snoop = ({ responseText, url }: SnoopRequest): void => {
		if (responseText)
			this.addText(responseText, url.pathname);
	};

	// One JSON document, or several on separate lines (streamed GraphQL), maybe after "for (;;);".
	private addText(text: string, source: string): void {
		if (!/"Video"|browser_native_|playable_url|progressive_url|dash_manifest/.test(text))
			return;
		const body = text.replace(/^for \(;;\);/, "");
		const whole = parseJson(body);
		const documents = whole !== undefined ? [whole] : body.split("\n").map(parseJson);

		const before = this.byId.size;
		for (const doc of documents)
			this.walk(doc, {}, 0);
		if (before < this.byId.size)
			con.print(`facebook: ${this.byId.size - before} videos from ${source} (${this.byId.size} known)`);
	}

	// Walks any JSON looking for videos. The author, date and text usually sit in the post around
	// the video, so they are handed down to whatever is inside it.
	private walk(node: unknown, inherited: Details, depth: number): void {
		if (!isObj(node) || 60 < depth)
			return;

		let details = inherited;
		if (!Array.isArray(node)) {
			// a post: its details can be anywhere inside it, beside the video rather than above it
			details = merge(inherited, node.post_id ? findPostDetails(node) : ownDetails(node));
			this.addVideo(node, details);
		}

		for (const value of Object.values(node))
			this.walk(value, details, depth + 1);
	}

	private addVideo(node: Obj, details: Details): void {
		const id = String(node.videoId ?? node.video_id ?? node.id ?? "");
		if (!/^\d+$/.test(id))
			return;
		const urls = findUrls(node);
		if (node.__typename !== "Video" && !Object.values(urls).some(Boolean))
			return;
		this.byId.set(id, merge(this.byId.get(id) ?? { id }, { ...details, ...urls })); // newer URL tokens win
	}
}

// b's values over a's, skipping the missing ones.
function merge<T extends object>(a: T, b: Partial<T>): T {
	return { ...a, ...Object.fromEntries(Object.entries(b).filter(([, value]) => value !== undefined)) };
}

function parseJson(text: string): unknown {
	try { return JSON.parse(text); }
	catch { return undefined; }
}

// The video's URLs, under any of the shapes Facebook uses.
function findUrls(node: Obj): Pick<FacebookVideo, "hdUrl" | "sdUrl" | "dashManifest"> {
	const response = obj(obj(node.videoDeliveryResponseFragment).videoDeliveryResponseResult);
	const sources = [node, obj(node.videoDeliveryLegacyFields), response];
	const first = (...keys: string[]) => sources.flatMap(s => keys.map(k => str(s[k]))).find(Boolean);

	const progressive = list(response.progressive_urls).map(obj);
	const quality = (q: string) => str(progressive.find(p => obj(p.metadata).quality === q)?.progressive_url);

	return {
		hdUrl: first("browser_native_hd_url", "playable_url_quality_hd") ?? quality("HD"),
		sdUrl: first("browser_native_sd_url", "playable_url") ?? quality("SD"),
		dashManifest: first("dash_manifest_xml_string", "dash_manifest")
			?? sources.flatMap(s => list(s.dash_manifests)).map(m => str(obj(m).manifest_xml)).find(Boolean),
	};
}

// Details written directly on this object.
function ownDetails(node: Obj): Details {
	const owner = [node.video_owner, obj(node.short_form_video_context).video_owner, list(node.actors)[0], node.owner]
		.map(x => str(obj(x).name))
		.find(Boolean);
	const time = Number(node.publish_time ?? node.creation_time);
	return {
		author: owner,
		createTime: 0 < time ? time : undefined,
		desc: str(obj(node.message).text),
	};
}

// Searches a post (nearest first) for its details, staying out of comments and any post shared inside it.
function findPostDetails(post: Obj): Details {
	let found: Details = {};
	const queue: Obj[] = [post];
	for (let i = 0; i < queue.length && i < 2000; ++i) {
		found = merge(ownDetails(queue[i]), found); // earlier (shallower) values win
		for (const [key, value] of Object.entries(queue[i]))
			if (isObj(value) && !/comment|feedback|attached_story/i.test(key) && (!value.post_id || value.post_id === post.post_id))
				queue.push(value);
	}
	return found;
}
