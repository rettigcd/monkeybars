import { con } from "~/lib/console";
import { saveBytesToFile } from "~/lib/download";
import { fetchBytesAsync } from "~/lib/gm";
import { imageKind, imageMime, imageSize, writeImageMetadata } from "~/lib/image-metadata";
import type { ReferenceStore } from "./reference";
import { buildResultMetadata } from "./result-metadata";

// Set while we save a file ourselves, so our own anchor click isn't intercepted again.
let saving = false;

async function getBytesAsync(url: string): Promise<Uint8Array> {
	try {
		const response = await fetch(url);
		if (response.ok)
			return new Uint8Array(await response.arrayBuffer());
	}
	catch { /* fall through to GM */ }
	return await fetchBytesAsync(url);
}

function saveOurselves(bytes: Uint8Array, filename: string, type: string): void {
	saving = true;
	try { saveBytesToFile(bytes, filename, type); }
	finally { saving = false; }
}

function filenameOf(a: HTMLAnchorElement, appId: string): string {
	if (a.download)
		return a.download;
	const last = new URL(a.href, location.href).pathname.split("/").pop();
	return last || `${appId}-image.jpg`;
}

// Intercepts the site's own download (a download link) and saves the image again with the references' metadata embedded.
// With no references, or when the image isn't a JPEG, PNG or WebP, the download is left as the site intended.
export function hookDownloads(win: Window & typeof globalThis, appId: string, store: ReferenceStore): void {
	const origClick = win.HTMLAnchorElement.prototype.click;

	async function embedAndSave(a: HTMLAnchorElement): Promise<void> {
		const filename = filenameOf(a, appId);
		let bytes: Uint8Array;
		try {
			bytes = await getBytesAsync(a.href);
		}
		catch (err) {
			con.print(`${appId}: could not fetch ${a.href}; downloading as-is`, err);
			origClick.call(a);
			return;
		}

		const kind = imageKind(bytes);
		if (!kind) {
			con.print(`${appId}: ${filename} is not a JPEG, PNG or WebP; saved without metadata`);
			saveOurselves(bytes, filename, "application/octet-stream");
			return;
		}
		const meta = buildResultMetadata(appId, store.activeItems, store.activeTags, imageSize(bytes), new Date());
		saveOurselves(writeImageMetadata(bytes, meta), filename, imageMime(kind));
		con.print(`${appId}: ${filename} saved with ${store.activeItems.length} reference(s) and ${store.activeTags.length} tag(s)`, meta);
	}

	const shouldIntercept = (a: HTMLAnchorElement): boolean =>
		!saving && store.hasMetadata && !!a.download && !!a.href && /^(blob:|https?:|data:)/.test(a.href);

	// Sites trigger downloads from code: anchor.click()
	win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement): void {
		if (shouldIntercept(this))
			void embedAndSave(this);
		else
			origClick.call(this);
	};

	// ...and a real click on a download link
	win.document.addEventListener("click", e => {
		const a = (e.target as Element | null)?.closest?.("a");
		if (a instanceof HTMLAnchorElement && shouldIntercept(a)) {
			e.preventDefault();
			e.stopPropagation();
			void embedAndSave(a);
		}
	}, true);
}
