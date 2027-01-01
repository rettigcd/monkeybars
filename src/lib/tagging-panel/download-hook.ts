import { con } from "~/lib/console";
import { saveBytesToFile } from "~/lib/download";
import { encryptImageAsync } from "~/lib/encryption/kenc";
import { fetchBytesAsync } from "~/lib/gm";
import { imageKind, imageMime, imageSize, writeImageMetadata } from "~/lib/image-metadata";
import type { EncryptionSettings } from "./encryption-settings";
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

// Files that are never encrypted or given metadata: their downloads are left alone.
const OTHER_FILE = /\.(mp4|m4v|mov|webm|mkv|mp3|wav|gif|zip|pdf|json|txt|csv)$/i;

// From the name alone, for when the bytes can't be fetched: an image name, or no extension to judge by.
const mayBeImage = (filename: string): boolean => /\.(jpe?g|png|webp)$/i.test(filename) || !/\.[a-z0-9]{1,5}$/i.test(filename);

// Intercepts the site's own download (a download link) and saves JPEG, PNG and WebP images again, with the
// listed metadata embedded or, when encryption is on, as a .kenc file. Other files are downloaded unchanged.
// With encryption on, an image that can't be encrypted is not saved at all, and the failure is recorded.
export function hookDownloads(win: Window & typeof globalThis, appId: string, store: ReferenceStore, encryption: EncryptionSettings): void {
	const origClick = win.HTMLAnchorElement.prototype.click;
	const origDispatch = win.HTMLAnchorElement.prototype.dispatchEvent;

	function fail(filename: string, what: string, err: unknown): void {
		con.print(`${appId}: ${filename} was NOT saved: ${what}`, err);
		encryption.addFailure({ filename, reason: `${what}: ${err instanceof Error ? err.message : String(err)}` });
	}

	async function processAndSave(a: HTMLAnchorElement): Promise<void> {
		// read now: the site may change the link or the toggle while we wait
		const filename = filenameOf(a, appId);
		const encrypting = encryption.enabled;
		let bytes: Uint8Array;
		try {
			bytes = await getBytesAsync(a.href);
		}
		catch (err) {
			if (encrypting && mayBeImage(filename))
				fail(filename, "could not fetch it", err);
			else {
				con.print(`${appId}: could not fetch ${a.href}; downloading as-is`, err);
				origClick.call(a);
			}
			return;
		}

		const kind = imageKind(bytes);
		if (!kind) {
			con.print(`${appId}: ${filename} is not a JPEG, PNG or WebP; saved unchanged`);
			saveOurselves(bytes, filename, "application/octet-stream");
			return;
		}

		try {
			// with nothing listed, encryption keeps whatever metadata the image already has
			const meta = store.hasMetadata ? buildResultMetadata(appId, store.items, store.tags, imageSize(bytes), new Date()) : undefined;
			if (encrypting) {
				const encrypted = await encryptImageAsync(bytes, filename, await encryption.publicKeyAsync(), meta);
				saveOurselves(encrypted.bytes, encrypted.filename, "application/octet-stream");
				con.print(`${appId}: ${filename} saved encrypted as ${encrypted.filename}`);
			}
			else {
				saveOurselves(meta ? writeImageMetadata(bytes, meta) : bytes, filename, imageMime(kind));
				con.print(`${appId}: ${filename} saved with ${store.items.length} reference(s) and ${store.tags.length} tag(s)`, meta);
			}
		}
		catch (err) {
			if (encrypting)
				fail(filename, "could not encrypt it", err);
			else {
				con.print(`${appId}: could not embed metadata in ${filename}; saved without it`, err);
				saveOurselves(bytes, filename, imageMime(kind));
			}
		}
	}

	const shouldIntercept = (a: HTMLAnchorElement): boolean =>
		!saving && (store.hasMetadata || encryption.enabled) && !!a.download && !OTHER_FILE.test(a.download)
		&& !!a.href && /^(blob:|https?:|data:)/.test(a.href);

	// Sites trigger downloads from code: anchor.click()
	win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement): void {
		if (shouldIntercept(this))
			void processAndSave(this);
		else
			origClick.call(this);
	};

	// ...or by sending a click event to a link that isn't on the page, which the listener below never sees
	win.HTMLAnchorElement.prototype.dispatchEvent = function (this: HTMLAnchorElement, event: Event): boolean {
		if (event.type === "click" && !this.isConnected && shouldIntercept(this)) {
			void processAndSave(this);
			return true;
		}
		return origDispatch.call(this, event);
	};

	// ...and a real click on a download link
	win.document.addEventListener("click", e => {
		const a = (e.target as Element | null)?.closest?.("a");
		if (a instanceof HTMLAnchorElement && shouldIntercept(a)) {
			e.preventDefault();
			e.stopPropagation();
			void processAndSave(a);
		}
	}, true);
}
