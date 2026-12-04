import { con } from "~/lib/console";
import { $ } from "~/lib/dom3";
import { saveBytesToFile } from "~/lib/download";
import { downloadAsync } from "~/lib/gm";
import { buildVideoFilename } from "./filename";
import type { TikTokVideo, VideoStore } from "./video-store";

type Css = Partial<CSSStyleDeclaration>;

// Our own layer over the whole page. Nothing is added to (or restyled in) TikTok's player:
// its React code stops updating the video when anything inside it changes.
const layerCss: Css = {
	position: "fixed",
	top: "0",
	left: "0",
	width: "0",
	height: "0",
	zIndex: "2147483000",
	pointerEvents: "none", // only the buttons themselves take clicks
};

const buttonCss: Css = {
	position: "fixed", // placed over its video's left edge, vertically centered, each frame
	pointerEvents: "auto",
	padding: "4px 8px",
	borderRadius: "6px",
	background: "rgba(0,0,0,0.6)",
	color: "white",
	font: "bold 16px Tahoma, sans-serif",
	cursor: "pointer",
};

const VIDEO_TIMEOUT_MS = 5 * 60_000;

const INSET = 8; // px in from the video's left edge

// Shows a download button over every <video> TikTok shows, and downloads the one on screen (for the hotkey).
// Which video an element is gets worked out at download time, because TikTok reuses <video> elements.
export class VideoDownloads {
	private readonly buttons = new Map<HTMLVideoElement, HTMLElement>();
	private layer?: HTMLDivElement;

	public constructor(private readonly store: VideoStore) {
		const tick = () => {
			this.placeButtons();
			requestAnimationFrame(tick); // follows scrolling (TikTok scrolls inner containers, not the window)
		};
		requestAnimationFrame(tick);
	}

	// The video most in view - in a feed, the one playing.
	public downloadOnScreen(): void {
		const el = mostVisibleVideo();
		if (el)
			void this.download(el, this.buttonFor(el));
		else
			con.print("tiktok: no video on screen");
	}

	// Adds a button for each new video, moves each over its video, and drops those whose video is gone.
	private placeButtons(): void {
		if (!document.body)
			return; // still loading (the script starts at document-start)
		this.layer ??= $("div").css(layerCss).appendTo(document.body).el;

		for (const el of document.querySelectorAll("video"))
			if (!this.buttons.has(el))
				this.buttons.set(el, this.buildButton(el));

		for (const [el, btn] of this.buttons) {
			if (!el.isConnected) {
				btn.remove();
				this.buttons.delete(el);
				continue;
			}
			const r = el.getBoundingClientRect();
			const onScreen = 50 < r.width && 50 < r.height && 0 < r.bottom && r.top < innerHeight && 0 < r.right && r.left < innerWidth;
			btn.style.display = onScreen ? "block" : "none";
			if (onScreen) {
				// Left edge, centered on the visible part of the video - clear of TikTok's controls (e.g. the
				// full-screen close button at the top left).
				const middle = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
				btn.style.left = `${Math.max(r.left, 0) + INSET}px`;
				btn.style.top = `${middle - btn.offsetHeight / 2}px`;
			}
		}
	}

	private buildButton(el: HTMLVideoElement): HTMLElement {
		const $btn = $("span")
			.txt("⬇")
			.attr("title", "Download video (d)")
			.css(buttonCss)
			.on("click", (event: Event) => {
				event.stopPropagation();
				event.preventDefault();
				void this.download(el, $btn.el);
			});
		return $btn.appendTo(this.layer!).el;
	}

	private buttonFor(el: HTMLVideoElement): HTMLElement | undefined {
		return this.buttons.get(el);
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

const RESULT_MS = 2000; // how long ✓ / ✗ shows before the button goes back to ⬇
const resetTimers = new WeakMap<HTMLElement, number>();

// ✓ and ✗ are only brief feedback on the click: TikTok reuses <video> elements (and so our buttons)
// for other videos, so a lasting mark would end up on videos that weren't downloaded.
function setButton(btn: HTMLElement | undefined, text: string, title: string): void {
	if (!btn)
		return;
	window.clearTimeout(resetTimers.get(btn));
	btn.textContent = text;
	btn.title = title;
	if (text === "✓" || text === "✗")
		resetTimers.set(btn, window.setTimeout(() => {
			btn.textContent = "⬇";
			btn.title = "Download video (d)";
		}, RESULT_MS));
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

function mostVisibleVideo(): HTMLVideoElement | undefined {
	let best: HTMLVideoElement | undefined;
	let bestScore = 0;
	for (const el of document.querySelectorAll("video")) {
		const r = el.getBoundingClientRect();
		const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
		const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
		const visible = Math.max(0, w) * Math.max(0, h);
		const score = visible && (el.paused ? visible : visible + 1e9); // a playing video wins
		if (bestScore < score) {
			best = el;
			bestScore = score;
		}
	}
	return best;
}
