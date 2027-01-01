// ==UserScript==
// @name         Firefly
// @namespace    http://tampermonkey.net/
// @version      1
// @description  Remember the reference images added to Adobe Firefly and embed their metadata in downloaded results, and hide failed generations.
// @author       Dean Rettig
// @run-at       document-start
// @match        https://firefly.adobe.com/*
// @require      file://C:/[monkeyBarsFolder]/firefly.user.js
// @icon64       https://www.google.com/s2/favicons?sz=64&domain=firefly.adobe.com
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @connect      *.adobe.com
// @connect      *.adobe.io
// @connect      *.adobeprojectm.com
// ==/UserScript==

import { startTaggingPanel } from "~/lib/tagging-panel";
import { startHidingFailures } from "./hide-failures";

declare const unsafeWindow: Window & typeof globalThis;

startTaggingPanel(unsafeWindow, "firefly");
startHidingFailures();
