import { con } from "~/lib/console";
import { saveBytesToFile } from "~/lib/download";
import { downloadAsync } from "~/lib/gm";
import { setButton, VideoButtons } from "~/lib/video-buttons";
import { buildVideoFilename } from "~/lib/video-filename";
import type { TikTokVideo, VideoStore } from "./video-store";

const VIDEO_TIMEOUT_MS = 5 * 60_000;

// TikTok's download button (and hotkey): works out which video it is, then saves it.
export class VideoDownloads {
	private readonly buttons = new VideoButtons("tiktok", (el, btn) => this.download(el, btn));

	public constructor(private readonly store: VideoStore) {}

	public downloadOnScreen(): void {
		this.buttons.downloadOnScreen();
	}

	private async download(el: HTMLVideoElement, btn?: HTMLElement): Promise<void> {
		const video = findVideoFor(el, this.store);
		if (!video) {
			setButton(btn, "✗", "Don't know which video this is - see the console");
			return;
		}
		const src = /^https?:/.test(el.currentSrc) ? el.currentSrc : undefined; // not blob: URLs
		const url = src ?? video.playUrl;
		if (!url) {
			con.print(`tiktok: no video URL for ${video.id}`, video);
			setButton(btn, "✗", "No video URL - see the console");
			return;
		}

		const name = buildVideoFilename(video);
		setButton(btn, "…", `Downloading ${name}`);
		try {
			await saveVideoAsync(url, name);
			setButton(btn, "✓", `Saved ${name}`);
			con.print(`tiktok: saved ${name}`);
		}
		catch (err) {
			setButton(btn, "✗", `Download failed - see the console`);
			con.print(`tiktok: download failed: ${name}`, url, err);
		}
	}
}

// Tries the page's own fetch first (it carries TikTok's cookies), then Tampermonkey's download.
async function saveVideoAsync(url: string, name: string): Promise<void> {
	try {
		const response = await fetch(url, { credentials: "include" });
		if (!response.ok)
			throw new Error(`HTTP ${response.status}`);
		saveBytesToFile(new Uint8Array(await response.arrayBuffer()), name, "video/mp4");
	}
	catch (err) {
		con.print("tiktok: direct fetch failed, trying GM_download", err);
		await downloadAsync({ url, name, timeout: VIDEO_TIMEOUT_MS });
	}
}

// Works out which video a <video> element is showing:
//   1. its src matches a known play URL;
//   2. an enclosing element has the video id in its id, or holds exactly one /video/ID link;
//   3. the page itself is /@user/video/ID.
function findVideoFor(el: HTMLVideoElement, store: VideoStore): TikTokVideo | undefined {
	const bySrc = /^https?:/.test(el.currentSrc) ? store.findByUrl(el.currentSrc) : undefined;
	if (bySrc)
		return bySrc;

	for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
		const idMatch = /(\d{15,})/.exec(node.id)?.[1];
		if (store.get(idMatch))
			return store.get(idMatch);
		const linked = new Set([...node.querySelectorAll<HTMLAnchorElement>("a[href*='/video/']")]
			.map(a => /\/video\/(\d+)/.exec(a.href)?.[1])
			.filter(Boolean));
		if (linked.size === 1)
			return store.get([...linked][0]) ?? notKnown([...linked][0]);
		if (1 < linked.size)
			break; // reached a container of several videos
	}

	const pageId = /\/video\/(\d+)/.exec(location.pathname)?.[1];
	return pageId ? store.get(pageId) ?? notKnown(pageId) : notKnown(undefined);
}

function notKnown(id: string | undefined): undefined {
	con.print(id
		? `tiktok: video ${id} hasn't been seen in TikTok's data yet - try scrolling away and back, or reload`
		: "tiktok: couldn't tell which video this is");
	return undefined;
}
