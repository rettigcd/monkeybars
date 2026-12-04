// ==UserScript==
// @name         Tiktok
// @namespace    http://tampermonkey.net/
// @version      2
// @description  Download TikTok videos (button on each video, or "d"); go() pulls big images to the top.
// @author       Dean Rettig
// @run-at       document-start
// @match        https://www.tiktok.com/*
// @icon64       https://www.google.com/s2/favicons?sz=64&domain=tiktok.com
// @grant        GM_download
// @grant        GM_setClipboard
// @grant        GM_log
// @grant        unsafeWindow
// ==/UserScript==

import { con } from "~/lib/console";
import { $, $qAll } from "~/lib/dom3";
import { HotkeyManager } from "~/lib/hotkey-manager";
import { RequestSnooper } from "~/lib/snoop";
import { VideoDownloads } from "./video-downloads";
import { VideoStore } from "./video-store";

type TikTokWindow = Window & typeof globalThis & {
	go?: () => void;
	tiktok?: { videos: VideoStore };
};

declare const unsafeWindow: TikTokWindow;

function go(): void {
	const used: Record<string, true> = {};

	$qAll<HTMLImageElement>("img")
		.filter((img) => img.width > 300)
		.forEach((img) => {
			if (used[img.src])
				return;

			$(img)
				.css({ height: "300px", display: "inline-block", margin: "10px" })
				.do((el) => {
					el.className = "";
					document.body.prepend(el);
				});

			used[img.src] = true;
		});

	console.log(`Relocated ${Object.keys(used).length} images.`);
}

unsafeWindow.go = go;

// Video downloads. Runs on every TikTok page from document-start, so it sees TikTok's
// requests from the start (TikTok changes pages without reloading).
const videos = new VideoStore(new RequestSnooper(unsafeWindow));
const downloads = new VideoDownloads(videos);
const hotkeys = new HotkeyManager();
hotkeys.register("d", () => downloads.downloadOnScreen());
hotkeys.start();
unsafeWindow.tiktok = { videos }; // for poking around in the console

con.print("%cTikTok loaded", "background-color:#DFD");