// ==UserScript==
// @name         Firefly
// @namespace    http://tampermonkey.net/
// @version      1
// @description  Remember the reference images added to Adobe Firefly and embed their metadata in downloaded results.
// @author       Dean Rettig
// @run-at       document-start
// @match        https://firefly.adobe.com/*
// @require      file://C:/[monkeyBarsFolder]/firefly.user.js
// @icon64       https://www.google.com/s2/favicons?sz=64&domain=firefly.adobe.com
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      *.adobe.com
// @connect      *.adobe.io
// @connect      *.adobeprojectm.com
// ==/UserScript==

import { con } from "~/lib/console";
import { captureReferences } from "./capture";
import { hookDownloads } from "./download-hook";
import { showPanel } from "./panel";
import { ReferenceStore } from "./reference";

declare const unsafeWindow: Window & typeof globalThis;

(function () {
	'use strict';

	const store = new ReferenceStore();

	// Hooks go on the page's own window so they see the page's own calls
	captureReferences(unsafeWindow, store);
	hookDownloads(unsafeWindow, store);

	con.print("firefly: script loaded");

	// document-start: body may not exist yet; or the page may already be loaded
	const start = (): void => showPanel(store);
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", start);
	else
		start();
})();
