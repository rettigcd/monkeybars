// The tagging panel: remembers the reference images added to a site and embeds their metadata in the images downloaded from it.
// The script needs: @run-at document-start, @grant unsafeWindow and GM_xmlhttpRequest, and @connect for the image hosts.
import { con } from "~/lib/console";
import { captureReferences } from "./capture";
import { hookDownloads } from "./download-hook";
import { showPanel } from "./panel";
import { ReferenceStore } from "./reference";

// win is the page's own window (unsafeWindow), so the hooks see the page's own calls.
// appId prefixes the storage keys, the reference tag and console messages.
export function startTaggingPanel(win: Window & typeof globalThis, appId: string): void {
	const store = new ReferenceStore(appId);
	captureReferences(win, appId, store);
	hookDownloads(win, appId, store);

	con.print(`${appId}: tagging panel loaded`);

	// document-start: body may not exist yet; or the page may already be loaded
	const start = (): void => showPanel(appId, store);
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", start);
	else
		start();
}
