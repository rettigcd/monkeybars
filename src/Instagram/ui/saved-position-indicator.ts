import { $ } from "~/lib/dom3";
import type { HotkeyManager } from "~/lib/hotkey-manager";
import { type SavedPostsTracker, isAllPostsPath } from "../saved/saved-posts-tracker";

const boxCss: Partial<CSSStyleDeclaration> = {
	position: "fixed",
	bottom: "40px", // clear of the browser's link-preview bar on hover
	left: "10px",
	zIndex: "10000",
	background: "rgba(0, 0, 0, 0.8)",
	color: "white",
	padding: "6px 10px",
	borderRadius: "6px",
	font: "12px monospace",
	whiteSpace: "pre",
	pointerEvents: "none",
};

const tileLabelCss: Partial<CSSStyleDeclaration> = {
	position: "absolute",
	left: "4px",
	bottom: "4px",
	zIndex: "1000",
	background: "rgba(0, 0, 0, 0.6)",
	color: "white",
	padding: "1px 5px",
	borderRadius: "3px",
	font: "11px monospace",
	pointerEvents: "none",
};

// /p/CODE/, /reel/CODE/, /user/p/CODE/
const POST_HREF = /\/(?:p|reel)\/([A-Za-z0-9_-]+)/;

const markerTileLabelCss: Partial<CSSStyleDeclaration> = {
	background: "#FFD700",
	color: "black",
	fontWeight: "bold",
};

// Shortcode of the first post to keep. Everything newer than it is "to process".
export const KEEP_MARKER_STORAGE_KEY = "savedPostsKeepMarker";

type Tile = { code: string; img: HTMLImageElement; rect: DOMRect };

type IndicatorArgs = {
	hotkeys?: Pick<HotkeyManager, "register">;
	storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
	isOnAllPosts?: () => boolean;
};

// Floating "position / total" box on Saved > All Posts, plus a position number on each thumbnail.
// Hotkey "k" toggles the keep marker on the current (top-left) post.
export class SavedPositionIndicator {
	private box?: HTMLDivElement;
	private readonly tileLabels = new WeakMap<HTMLElement, HTMLSpanElement>();
	private wasOnAllPosts = false;
	private scheduled = false;
	private currentCode?: string;
	private keepMarker: string | null;
	private readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
	private readonly isOnAllPosts: () => boolean;

	public constructor(private readonly tracker: SavedPostsTracker, {
		hotkeys,
		storage = localStorage,
		isOnAllPosts = () => isAllPostsPath(location.pathname),
	}: IndicatorArgs = {}) {
		this.storage = storage;
		this.isOnAllPosts = isOnAllPosts;
		this.keepMarker = storage.getItem(KEEP_MARKER_STORAGE_KEY) || null;

		hotkeys?.register("k", () => this.toggleKeepMarker());
		tracker.on("changed", this.schedule);
		window.addEventListener("scroll", this.schedule, { passive: true });
		window.setInterval(this.schedule, 1000); // catches SPA navigation and late-rendered tiles
	}

	// Marks the current post as the first one to keep, or clears the marker if it's already there.
	public toggleKeepMarker(): void {
		if (!this.isOnAllPosts() || !this.currentCode) return;
		this.keepMarker = this.keepMarker === this.currentCode ? null : this.currentCode;
		if (this.keepMarker)
			this.storage.setItem(KEEP_MARKER_STORAGE_KEY, this.keepMarker);
		else
			this.storage.removeItem(KEEP_MARKER_STORAGE_KEY);
		this.schedule();
	}

	private schedule = (): void => {
		if (this.scheduled) return;
		this.scheduled = true;
		requestAnimationFrame(() => {
			this.scheduled = false;
			this.update();
		});
	};

	private update(): void {
		if (!this.isOnAllPosts()) {
			if (this.wasOnAllPosts) {
				this.wasOnAllPosts = false;
				this.tracker.resetSession();
			}
			if (this.box) this.box.style.display = "none";
			return;
		}
		this.wasOnAllPosts = true;
		if (!document.body) return;

		const tiles = findTiles();
		this.labelTiles(tiles);

		const current = findCurrentTile(tiles);
		this.currentCode = current?.code;
		const box = this.getBox();
		box.style.display = "";
		box.textContent = formatIndicator({
			position: current ? this.tracker.getPosition(current.code) : null,
			total: this.tracker.getTotalCount(),
			keepMarker: this.keepMarker === null ? undefined : this.tracker.getPosition(this.keepMarker),
		});
	}

	private getBox(): HTMLDivElement {
		if (!this.box || !this.box.isConnected)
			this.box = $("div").css(boxCss).appendTo(document.body).el;
		return this.box;
	}

	private labelTiles(tiles: Tile[]): void {
		for (const { code, img } of tiles) {
			const host = img.parentElement;
			if (!host) continue;

			let label = this.tileLabels.get(host);
			if (!label || !label.isConnected) {
				host.style.position = "relative";
				label = $("span").css(tileLabelCss).appendTo(host).el;
				this.tileLabels.set(host, label);
			}
			const position = this.tracker.getPosition(code);
			const isMarker = code === this.keepMarker;
			const text = position === null ? "" : `${isMarker ? "KEEP ▶ " : ""}${position.toLocaleString()}`;
			if (label.textContent !== text) label.textContent = text;
			label.style.display = text ? "" : "none";
			Object.assign(label.style, isMarker ? markerTileLabelCss : { background: tileLabelCss.background, color: tileLabelCss.color, fontWeight: "" });
		}
	}
}

function findTiles(): Tile[] {
	const tiles: Tile[] = [];
	for (const a of document.querySelectorAll<HTMLAnchorElement>("main a[href]")) {
		const code = POST_HREF.exec(a.getAttribute("href") ?? "")?.[1];
		const img = a.querySelector("img");
		if (!code || !img) continue;
		tiles.push({ code, img, rect: a.getBoundingClientRect() });
	}
	return tiles;
}

// Leftmost tile of the topmost row that is at least half visible.
export function findCurrentTile<T extends { rect: Pick<DOMRect, "top" | "left" | "width" | "height"> }>(tiles: T[], viewportHeight = window.innerHeight): T | undefined {
	const visible = tiles.filter(({ rect }) => {
		if (rect.width === 0 || rect.height === 0) return false;
		const middle = rect.top + rect.height / 2;
		return middle >= 0 && middle < viewportHeight;
	});
	if (visible.length === 0) return undefined;

	const top = Math.min(...visible.map(t => t.rect.top));
	const row = visible.filter(t => t.rect.top - top < t.rect.height / 2);
	return row.reduce((a, b) => (b.rect.left < a.rect.left ? b : a));
}

// keepMarker: undefined = no marker set; null = marker set but not in the list; number = its position.
// Accuracy (incomplete/estimated/verified) is deliberately not shown; reaching the end is logged to the console instead.
export function formatIndicator({ position, total, keepMarker }: {
	position: number | null;
	total: number;
	keepMarker?: number | null;
}): string {
	const n = (x: number) => x.toLocaleString("en-US");

	const lines = [`Position:  ${position === null ? "?" : n(position)} / ${n(total)}`];

	if (position !== null) {
		if (typeof keepMarker === "number") {
			// Posts after the current one and before the first one to keep.
			const toKeep = Math.max(0, keepMarker - position - 1);
			lines.push(`Remaining: ${n(toKeep)}`);
		} else {
			lines.push(`Remaining: ${n(total - position)}`);
		}
		if (total > 0)
			lines.push(`Progress:  ${(position / total * 100).toFixed(1)}%`);
	}

	if (typeof keepMarker === "number")
		lines.push(`KEEP mark: #${n(keepMarker)}`);
	else if (keepMarker === null)
		lines.push("KEEP mark: not in list");
	return lines.join("\n");
}
