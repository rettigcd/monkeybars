// Identifies images, videos and CSS background images, and records what a future auto-filter would need to know about them.

export type Picture = HTMLImageElement | HTMLVideoElement;

// A picture, or any element showing a background image.
export type Media = HTMLElement;

export const hiddenBackgroundAttribute = "data-uapp-hidden-bg";

export type MediaEntry = {
	kind: "image" | "video" | "background";
	keys: string[];             // normalized URLs; a match on any one means "same item"
	urls: string[];             // the URLs as found (src, currentSrc, srcset, poster, data-*)
	pageUrl: string;
	pageTitle: string;
	linkUrl?: string;           // where clicking the item goes
	alt?: string;
	title?: string;
	caption?: string;           // <figcaption> or aria-label near the item
	nearbyText?: string;        // text of the closest ancestor that has any
	domPath: string;            // e.g. "main#content > div.post > a > img.thumb"
	attributes: Record<string, string>;
	naturalSize: [number, number];
	displaySize: [number, number];
	durationSeconds?: number;   // videos only
	addedAt: string;
};

// Query parameters that don't change which picture it is: access codes, scaling and encoding.
const sizingParams = ["verify", "w", "h", "width", "height", "q", "quality", "fit", "dpr", "auto", "format"];

// Shorter data: URLs are usually lazy-load placeholders shared by many images, so they identify nothing.
const minDataUrlLength = 500;

// Icons and spacers aren't worth filtering.
export const minSize = 60;

// A link holding more than this is probably a whole section rather than one card.
const maxGroupSize = 4;

export function isMedia(node: unknown): node is Picture {
	return node instanceof HTMLImageElement || node instanceof HTMLVideoElement;
}

// Hiding a background removes it from the computed style, so remember what it was.
const hiddenBackgrounds = new WeakMap<Element, string[]>();

export function backgroundUrls(element: Element): string[] {
	const urls = [...getComputedStyle(element).backgroundImage.matchAll(/url\((["']?)(.*?)\1\)/g)].map(match => match[2]);
	if (urls.length === 0)
		return element.hasAttribute(hiddenBackgroundAttribute) ? hiddenBackgrounds.get(element) ?? [] : [];
	hiddenBackgrounds.set(element, urls);
	return urls;
}

// Banners are built from stacked backgrounds: take all those in the wrapper that is about the same size.
function backgroundGroup(element: Media): Media[] {
	const { offsetWidth, offsetHeight } = element;
	let card = element;
	for (let parent = card.parentElement; parent && parent !== document.body
		&& parent.offsetWidth <= offsetWidth * 1.1 && parent.offsetHeight <= offsetHeight * 1.1; parent = parent.parentElement)
		card = parent;
	const layers = [card, ...card.querySelectorAll<HTMLElement>("*")].filter(layer => !isMedia(layer) && backgroundUrls(layer).length > 0);
	return layers.length <= maxGroupSize && layers.includes(element) ? layers : [element];
}

// Cards often stack a thumbnail and a preview video inside one link; they are listed and hidden together.
export function mediaGroup(media: Media): Media[] {
	if (!isMedia(media))
		return backgroundGroup(media);
	// size 0 means not laid out yet; small ones (avatars, icons) are shared between cards
	const isSizable = (m: Media) => !m.offsetWidth || (m.offsetWidth >= minSize && m.offsetHeight >= minSize);
	const link = media.closest("a");
	if (!link || !isSizable(media))
		return [media];
	const group = [...link.querySelectorAll<Picture>("img, video")].filter(isSizable);
	return group.length <= maxGroupSize ? group : [media];
}

export function groupKeys(media: Media): string[] {
	return [...new Set(mediaGroup(media).flatMap(mediaKeys))];
}

export function mediaKey(url: string, baseUrl: string): string | undefined {
	// blob: URLs are made fresh on every page load
	if (url.startsWith("blob:"))
		return undefined;
	if (url.startsWith("data:"))
		return url.length < minDataUrlLength ? undefined : `data:${url.length}:${hash(url)}`;

	try {
		const parsed = new URL(url, baseUrl);
		parsed.hash = "";
		// signed storage links get a new X-Amz-… signature and expiry each time they are issued
		for (const name of [...parsed.searchParams.keys()])
			if (sizingParams.includes(name) || /^x-amz-/i.test(name))
				parsed.searchParams.delete(name);
		return parsed.href;
	}
	catch {
		return undefined;
	}
}

// Every URL the element might show. Responsive and lazy-loaded media have several.
export function mediaUrls(media: Media): string[] {
	if (!isMedia(media))
		return backgroundUrls(media);
	const isVideo = media instanceof HTMLVideoElement;
	const names = ["src", "data-src", ...(isVideo ? ["poster", "data-poster"] : ["data-original"])];
	const urls = [media.currentSrc, ...names.map(name => media.getAttribute(name))];

	const container = isVideo ? media : media.parentElement?.tagName === "PICTURE" ? media.parentElement : undefined;
	const sources = container ? [...container.querySelectorAll("source")] : [];
	if (isVideo)
		urls.push(...sources.map(source => source.getAttribute("src")));

	for (const element of [media, ...sources])
		for (const name of ["srcset", "data-srcset"])
			// candidates are separated by a comma and whitespace; URLs themselves may contain commas
			for (const candidate of (element.getAttribute(name) ?? "").split(/,\s+/))
				urls.push(candidate.trim().split(/\s+/)[0]);

	return [...new Set(urls.filter((url): url is string => !!url))];
}

export function mediaKeys(media: Media): string[] {
	const keys = mediaUrls(media)
		.map(url => mediaKey(url, media.baseURI))
		.filter((key): key is string => key !== undefined);
	if (keys.length === 0 && media instanceof HTMLVideoElement)
		return fallbackVideoKeys(media);
	return [...new Set(keys)];
}

// A streamed video with no poster has no lasting URL of its own, so identify it by where it leads or lives.
function fallbackVideoKeys(video: HTMLVideoElement): string[] {
	const link = video.closest("a")?.getAttribute("href");
	const linkKey = link ? mediaKey(link, video.baseURI) : undefined;
	if (linkKey)
		return [`link:${linkKey}`];

	// The page address only identifies the video if it's alone on a page other than the home page.
	const isOnlyVideo = video.ownerDocument.querySelectorAll("video").length === 1;
	const isHomePage = location.pathname === "/" && !location.search;
	return isOnlyVideo && !isHomePage ? [`page:${location.href}`] : [];
}

// Describes the item's whole group, taking details from its video if it has one.
export function describeMedia(target: Media): MediaEntry {
	const group = mediaGroup(target);
	const media = group.find(m => m instanceof HTMLVideoElement) ?? target;
	const rect = media.getBoundingClientRect();
	const isVideo = media instanceof HTMLVideoElement;
	return {
		kind: isVideo ? "video" : media instanceof HTMLImageElement ? "image" : "background",
		keys: groupKeys(target),
		urls: [...new Set(group.flatMap(mediaUrls))].map(url => truncate(url, 300)),
		pageUrl: location.href,
		pageTitle: document.title,
		linkUrl: media.closest("a")?.href,
		alt: group.map(m => m.getAttribute("alt")).find(alt => alt) ?? undefined,
		title: media.title || undefined,
		caption: clean(media.closest("figure")?.querySelector("figcaption")?.textContent
			?? media.closest("[aria-label]")?.getAttribute("aria-label")),
		nearbyText: nearbyText(media),
		domPath: domPath(media),
		attributes: Object.fromEntries([...media.attributes]
			.filter(a => !["src", "srcset", "poster", "alt", "title", "style"].includes(a.name))
			.map(a => [a.name, truncate(a.value, 200)])),
		naturalSize: media instanceof HTMLVideoElement ? [media.videoWidth, media.videoHeight]
			: media instanceof HTMLImageElement ? [media.naturalWidth, media.naturalHeight] : [0, 0],
		displaySize: [Math.round(rect.width), Math.round(rect.height)],
		durationSeconds: isVideo && Number.isFinite(media.duration) ? Math.round(media.duration) : undefined,
		addedAt: new Date().toISOString(),
	};
}

function nearbyText(media: Media): string | undefined {
	let element = media.parentElement;
	for (let level = 0; element && element !== document.body && level < 4; level++, element = element.parentElement) {
		const text = clean(element.textContent);
		if (text)
			return text;
	}
	return undefined;
}

function domPath(media: Element): string {
	const parts: string[] = [];
	for (let element: Element | null = media; element && element !== document.body && parts.length < 8; element = element.parentElement) {
		const id = element.id ? `#${element.id}` : "";
		const classes = [...element.classList].slice(0, 4).map(c => `.${c}`).join("");
		parts.unshift(element.tagName.toLowerCase() + id + classes);
	}
	return parts.join(" > ");
}

function clean(text: string | null | undefined): string | undefined {
	const collapsed = text?.replace(/\s+/g, " ").trim();
	return collapsed ? truncate(collapsed, 200) : undefined;
}

function truncate(text: string, length: number): string {
	return text.length <= length ? text : `${text.slice(0, length)}…`;
}

// FNV-1a
function hash(text: string): string {
	let value = 0x811c9dc5;
	for (let i = 0; i < text.length; i++)
		value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
	return (value >>> 0).toString(16);
}
