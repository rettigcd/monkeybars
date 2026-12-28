// Decides what is hidden. Marks win; anything unmarked is shown only if it comes from an allowed server.
import type { ListName } from "./media-lists";
import { minSize } from "./media-record";

// Where the results of My Generations are served from.
const allowedHosts = ["results.uprjcts.app"];

export function isAllowedSource(urls: string[], baseUrl: string): boolean {
	const hosts = urls.map(url => remoteHost(url, baseUrl)).filter(host => host !== undefined);
	// data: and blob: addresses are made in the browser, such as the preview of an upload
	return hosts.length === 0 || hosts.some(host => allowedHosts.includes(host));
}

export function shouldHide(element: HTMLElement, list: ListName | undefined, urls: () => string[]): boolean {
	if (list)
		return list === "black";
	// leave icons alone; size 0 means not laid out yet
	const isIcon = element.offsetWidth > 0 && element.offsetWidth < minSize && element.offsetHeight < minSize;
	return !isIcon && !isAllowedSource(urls(), element.baseURI);
}

// The server an address is fetched from, looking through the site's image resizer.
function remoteHost(url: string, baseUrl: string): string | undefined {
	try {
		let parsed = new URL(url, baseUrl);
		const original = parsed.pathname === "/_next/image" ? parsed.searchParams.get("url") : null;
		if (original)
			parsed = new URL(original, parsed);
		return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.hostname : undefined;
	}
	catch {
		return undefined;
	}
}
