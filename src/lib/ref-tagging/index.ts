// Remembers the reference images added to a site and embeds their metadata in the images downloaded from it.
// The script needs: @run-at document-start, @grant unsafeWindow and GM_xmlhttpRequest, and @connect for the image hosts.
import { con } from "~/lib/console";
import { captureReferences } from "./capture";
import { hookDownloads } from "./download-hook";
import { showPanel } from "./panel";
import { ReferenceStore } from "./reference";

export type TaggingApp = {
	id: string;    // prefixes the storage keys, the reference tag and console messages
	label: string; // shown on the panel
};

// win is the page's own window (unsafeWindow), so the hooks see the page's own calls
export function startImageTagging(win: Window & typeof globalThis, { id, label }: TaggingApp): void {
	const store = new ReferenceStore(id);
	captureReferences(win, id, store);
	hookDownloads(win, id, store);

	con.print(`${id}: image tagging loaded`);

	// document-start: body may not exist yet; or the page may already be loaded
	const start = (): void => showPanel(id, label, store);
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", start);
	else
		start();
}
