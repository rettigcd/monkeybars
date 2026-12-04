import { con } from "~/lib/console";
import type { RequestSnooper, SnoopRequest } from "~/lib/snoop";

// One TikTok video, as found in TikTok's own JSON (the page's embedded data or an API response).
export type TikTokVideo = {
	id: string;
	author: string;     // @username (uniqueId)
	createTime: number; // seconds since 1970
	desc: string;       // caption
	playUrl?: string;   // MP4 without TikTok's watermark
};

// Collects every video TikTok sends to the page, by id:
// the embedded page data on a fresh load, plus any intercepted response that mentions "playAddr"
// (profile grid /api/post/item_list/, For You /api/recommend/item_list/, /api/item/detail/, ...).
export class VideoStore {
	private readonly byId = new Map<string, TikTokVideo>();

	public constructor(snooper: RequestSnooper) {
		snooper.addHandler(this.snoop);
		if (document.readyState === "loading")
			document.addEventListener("DOMContentLoaded", () => this.scanPageData());
		else
			this.scanPageData();
	}

	public get size(): number { return this.byId.size; }

	public get(id: string | undefined): TikTokVideo | undefined {
		return id ? this.byId.get(id) : undefined;
	}

	// The video whose play URL is this one (ignoring the query string, which holds expiring tokens).
	public findByUrl(url: string): TikTokVideo | undefined {
		const path = pathOf(url);
		if (!path)
			return undefined;
		for (const video of this.byId.values())
			if (video.playUrl && pathOf(video.playUrl) === path)
				return video;
		return undefined;
	}

	private readonly snoop = ({ responseText, url }: SnoopRequest): void => {
		if (responseText?.includes("playAddr"))
			this.addFrom(parseJson(responseText), url.pathname);
	};

	private scanPageData(): void {
		for (const script of document.querySelectorAll("script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE"))
			this.addFrom(parseJson(script.textContent ?? ""), `page data (${script.id})`);
	}

	private addFrom(root: unknown, source: string): void {
		if (root === undefined)
			return;
		const found = findVideos(root);
		for (const video of found)
			this.byId.set(video.id, { ...this.byId.get(video.id), ...video }); // newer data (fresher URL tokens) wins
		if (found.length)
			con.print(`tiktok: ${found.length} videos from ${source} (${this.byId.size} known)`);
	}
}

function parseJson(text: string): unknown {
	try { return JSON.parse(text); }
	catch { return undefined; }
}

function pathOf(url: string): string | undefined {
	try { return new URL(url, location.href).pathname; }
	catch { return undefined; }
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x != null && typeof x === "object";

// Walks any JSON looking for video items: { id, author, createTime, desc, video: { playAddr } }.
// author is { uniqueId } in the newer data and a plain username string in the older SIGI_STATE data.
function findVideos(root: unknown, found: TikTokVideo[] = [], depth = 0): TikTokVideo[] {
	if (!isObj(root) || 40 < depth)
		return found;

	const video = asVideo(root);
	if (video)
		found.push(video);

	for (const value of Object.values(root))
		findVideos(value, found, depth + 1);
	return found;
}

function asVideo(item: Obj): TikTokVideo | undefined {
	const { id, author, createTime, desc, video } = item;
	if ((typeof id !== "string" && typeof id !== "number") || !isObj(video))
		return undefined;
	const username = typeof author === "string" ? author
		: isObj(author) && typeof author.uniqueId === "string" ? author.uniqueId
		: undefined;
	const seconds = Number(createTime);
	if (!username || !Number.isFinite(seconds) || seconds <= 0)
		return undefined;
	return {
		id: String(id),
		author: username,
		createTime: seconds,
		desc: typeof desc === "string" ? desc : "",
		playUrl: findPlayUrl(video),
	};
}

// video.playAddr, or the first URL in video.bitrateInfo[].PlayAddr.UrlList (both are without the watermark;
// downloadAddr has it).
function findPlayUrl(video: Obj): string | undefined {
	if (typeof video.playAddr === "string" && video.playAddr)
		return video.playAddr;
	const bitrates = Array.isArray(video.bitrateInfo) ? video.bitrateInfo : [];
	for (const rate of bitrates) {
		const list = isObj(rate) && isObj(rate.PlayAddr) ? rate.PlayAddr.UrlList : undefined;
		if (Array.isArray(list) && typeof list[0] === "string")
			return list[0];
	}
	return undefined;
}
