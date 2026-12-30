// ==UserScript==
// @name         Facebook Video Download
// @namespace    http://tampermonkey.net/
// @version      1
// @description  Download Facebook videos and reels (button on each video, or "d"), with speed, frame-step and capture controls.
// @author       Dean Rettig
// @run-at       document-start
// @match        https://www.facebook.com/*
// @match        https://web.facebook.com/*
// @icon64       https://www.google.com/s2/favicons?sz=64&domain=facebook.com
// @noframes
// @sandbox      raw
// @grant        GM_download
// @grant        unsafeWindow
// ==/UserScript==

import { con, silenceConsole } from "~/lib/console";
import { HotkeyManager } from "~/lib/hotkey-manager";
import { startPageVideoControls } from "~/lib/page-video-controls";
import { RequestSnooper } from "~/lib/snoop";
import { captureFrame } from "./frame-capture";
import { VideoDownloads } from "./video-downloads";
import { VideoStore } from "./video-store";

type FacebookWindow = Window & typeof globalThis & {
	facebook?: { videos: VideoStore };
};

declare const unsafeWindow: FacebookWindow;

// Silences Facebook's console.log / info / debug (the big "Stop!" warning, for one). Our con.print still works.
silenceConsole(unsafeWindow);

// Runs from document-start, so it sees Facebook's requests from the start
// (Facebook changes pages without reloading).
const videos = new VideoStore(new RequestSnooper(unsafeWindow));
const downloads = new VideoDownloads(videos);
const hotkeys = new HotkeyManager();
hotkeys.register("d", () => downloads.downloadOnScreen());
hotkeys.start();
startPageVideoControls({ capture: video => captureFrame(videos, video) }); // shown while the mouse is on a video
unsafeWindow.facebook = { videos }; // for poking around in the console

// Clears Chrome's header warnings. con.print is deferred, so none of our own messages are lost.
con.clear();
con.print("%cFacebook video download loaded", "background-color:#DFD");
