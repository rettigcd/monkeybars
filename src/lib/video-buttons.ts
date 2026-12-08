import { con } from "./console";
import { $ } from "./dom3";

type Css = Partial<CSSStyleDeclaration>;

// Our own layer over the whole page. Nothing is added to (or restyled in) the site's player:
// TikTok's React code, for one, stops updating the video when anything inside it changes.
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

const INSET = 8; // px in from the video's left edge

// Shows a download button over every <video> on the page, and downloads the one on screen (for the hotkey).
// Which video an element is should be worked out at download time, because sites reuse <video> elements.
export class VideoButtons {
	private readonly buttons = new Map<HTMLVideoElement, HTMLElement>();
	private layer?: HTMLDivElement;

	public constructor(
		private readonly site: string, // for console messages
		private readonly download: (el: HTMLVideoElement, btn?: HTMLElement) => void | Promise<void>,
	) {
		const tick = () => {
			this.placeButtons();
			requestAnimationFrame(tick); // follows scrolling (these sites scroll inner containers, not the window)
		};
		requestAnimationFrame(tick);
	}

	// The video most in view - in a feed, the one playing.
	public downloadOnScreen(): void {
		const el = mostVisibleVideo();
		if (el)
			void this.download(el, this.buttons.get(el));
		else
			con.print(`${this.site}: no video on screen`);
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
				// Left edge, centered on the visible part of the video - clear of the player's controls (e.g. the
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
}

const RESULT_MS = 2000; // how long ✓ / ✗ shows before the button goes back to ⬇
const resetTimers = new WeakMap<HTMLElement, number>();

// ✓ and ✗ are only brief feedback on the click: these sites reuse <video> elements (and so our buttons)
// for other videos, so a lasting mark would end up on videos that weren't downloaded.
export function setButton(btn: HTMLElement | undefined, text: string, title: string): void {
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
