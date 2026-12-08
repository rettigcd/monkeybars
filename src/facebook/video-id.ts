// Works out which video a <video> element is showing (its src is a blob: URL, which says nothing):
//   1. an enclosing element names it in data-video-id;
//   2. an enclosing element holds links to exactly one video;
//   3. the page itself is a video's page.
export function findVideoId(el: HTMLVideoElement): string | undefined {
	return idFromData(el) ?? idFromLinks(el) ?? idFromUrl(location.href);
}

function idFromData(el: HTMLElement): string | undefined {
	const id = el.closest("[data-video-id]")?.getAttribute("data-video-id");
	return id && /^\d+$/.test(id) ? id : undefined;
}

function idFromLinks(el: HTMLElement): string | undefined {
	for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
		const ids = new Set([...node.querySelectorAll<HTMLAnchorElement>("a[href]")]
			.map(a => idFromUrl(a.href))
			.filter(Boolean));
		if (ids.size === 1)
			return [...ids][0];
		if (1 < ids.size)
			break; // reached a container of several videos
	}
	return undefined;
}

// /reel/ID, /PAGE/videos/ID, /PAGE/videos/some-title/ID, /watch/?v=ID
export function idFromUrl(href: string): string | undefined {
	let url: URL;
	try { url = new URL(href, "https://www.facebook.com"); }
	catch { return undefined; }
	return /\/(?:reel|videos(?:\/[^/]+)*)\/(\d+)/.exec(url.pathname)?.[1]
		?? (/^\/(watch|video\.php)/.test(url.pathname) ? /^\d+$/.exec(url.searchParams.get("v") ?? "")?.[0] : undefined);
}
