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

import { startImageTagging } from "~/lib/ref-tagging";

declare const unsafeWindow: Window & typeof globalThis;

startImageTagging(unsafeWindow, { id: "firefly", label: "Firefly" });
