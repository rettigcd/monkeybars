// The tagging panel: remembers the reference images added to a site and embeds their metadata in the images downloaded from it.
// With a key loaded it can also encrypt those downloads.
// The script needs: @run-at document-start, @connect for the image hosts, and @grant unsafeWindow, GM_xmlhttpRequest,
// GM_registerMenuCommand and GM_unregisterMenuCommand.
import { con } from "~/lib/console";
import { captureReferences } from "./capture";
import { hookDownloads } from "./download-hook";
import { EncryptionSettings } from "./encryption-settings";
import { registerKeyMenu } from "./key-menu";
import { showPanel } from "./panel";
import { ReferenceStore } from "./reference";

// win is the page's own window (unsafeWindow), so the hooks see the page's own calls.
// appId prefixes the storage keys, the reference tag and console messages.
export function startTaggingPanel(win: Window & typeof globalThis, appId: string): void {
	const store = new ReferenceStore(appId);
	const encryption = new EncryptionSettings(appId);
	captureReferences(win, appId, store);
	hookDownloads(win, appId, store, encryption);
	registerKeyMenu(appId, encryption);
	// fired when another tab of this site writes to localStorage
	window.addEventListener("storage", () => encryption.reload());

	con.print(`${appId}: tagging panel loaded`);

	// document-start: body may not exist yet; or the page may already be loaded
	const start = (): void => { showPanel(appId, store, encryption); };
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", start);
	else
		start();
}
