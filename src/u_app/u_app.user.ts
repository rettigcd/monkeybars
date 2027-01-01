// ==UserScript==
// @name         u_app
// @namespace    http://tampermonkey.net/
// @version      1
// @description  Show only your own results, with buttons on hover to hide or allow other images and videos, and embed reference images' metadata in downloads.
// @author       Dean Rettig
// @run-at       document-start
// @match        https://u.app/*
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      u.app
// @connect      *
// ==/UserScript==

import { con } from "~/lib/console";
import { saveTextToFile } from "~/lib/download";
import { startTaggingPanel } from "~/lib/tagging-panel";
import { formatDateForFilename } from "~/lib/time";
import { startDiagnostics } from "./diagnose";
import { shouldHide } from "./hide-rule";
import { startHoverButtons } from "./hover-buttons";
import { MediaLists, type ListName } from "./media-lists";
import { backgroundUrls, describeMedia, groupKeys, hiddenBackgroundAttribute, isMedia, mediaGroup, mediaKeys, mediaUrls, type Media, type Picture } from "./media-record";

declare function GM_registerMenuCommand(caption: string, onClick: () => void, options?: { id: string }): void;
declare const unsafeWindow: Window & typeof globalThis;

const hiddenAttribute = "data-uapp-hidden";

const lists = new MediaLists();
let isRevealing = false; // shows hidden items, outlined, so mistakes can be corrected

function applyTo(target: Picture): void {
	const group = mediaGroup(target);
	const isBlocked = shouldHide(target, lists.find(groupKeys(target)), () => group.flatMap(mediaUrls));
	for (const media of group) {
		media.toggleAttribute(hiddenAttribute, isBlocked);
		// a hidden video must not be heard either
		if (isBlocked && !isRevealing && media instanceof HTMLVideoElement)
			media.pause();
	}
}

// Each layer is matched by its own address; a list entry holds all of them.
function applyToBackground(element: Element): void {
	const urls = backgroundUrls(element);
	element.toggleAttribute(hiddenBackgroundAttribute, urls.length > 0
		&& shouldHide(element as HTMLElement, lists.find(mediaKeys(element as HTMLElement)), () => urls));
}

// Applies to the node itself and any media inside it.
function applyWithin(node: ParentNode | Node): void {
	if (isMedia(node))
		applyTo(node);
	else if (node instanceof HTMLSourceElement) {
		// belongs to a <video> or a <picture>
		if (node.parentElement instanceof HTMLVideoElement)
			applyTo(node.parentElement);
		else
			node.parentElement?.querySelectorAll("img").forEach(applyTo);
	}
	else if (node instanceof Element || node instanceof Document) {
		if (node instanceof Element)
			applyToBackground(node);
		node.querySelectorAll("*").forEach(element => isMedia(element) ? applyTo(element) : applyToBackground(element));
	}
}

// Hide items as they are added or change their source (lazy loading).
function watchMedia(): void {
	new MutationObserver((mutations) => {
		for (const { type, target, addedNodes } of mutations) {
			// a new class or style can only change the element's own background
			if (type === "attributes" && target instanceof Element && !isMedia(target) && !(target instanceof HTMLSourceElement))
				applyToBackground(target);
			else if (type === "attributes")
				applyWithin(target);
			else
				addedNodes.forEach(applyWithin);
		}
	}).observe(document.documentElement, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ["class", "style", "src", "srcset", "poster", "data-src", "data-srcset", "data-original", "data-poster"],
	});

	// currentSrc is only known once loading starts. These events don't bubble, so capture them.
	for (const eventName of ["load", "loadstart", "play"])
		document.addEventListener(eventName, (event) => {
			if (isMedia(event.target))
				applyTo(event.target);
		}, true);

	// backgrounds come from stylesheets, which may arrive after the elements
	window.addEventListener("load", () => applyWithin(document));
}

function addStyles(): void {
	const style = document.createElement("style");
	const hidden = `[${hiddenAttribute}]`;
	style.textContent = `
		img${hidden}, video${hidden} { visibility: hidden !important; }
		html.uapp-reveal img${hidden}, html.uapp-reveal video${hidden} { visibility: visible !important; outline: 4px solid red !important; }
		html:not(.uapp-reveal) [${hiddenBackgroundAttribute}] { background-image: none !important; }
		html.uapp-reveal [${hiddenBackgroundAttribute}] { outline: 4px solid red !important; }`;
	document.documentElement.append(style);
}

function choose(media: Media, list: ListName): void {
	const entry = describeMedia(media);
	if (entry.keys.length === 0) {
		showMessage(`This ${entry.kind} has no lasting address yet, so it can't be identified.`);
		return;
	}
	lists.add(list, entry);
	applyWithin(document);
	showMessage(list === "black" ? "Added to black list" : "Added to white list", () => {
		lists.remove(entry.keys);
		applyWithin(document);
	});
}

let message: HTMLDivElement | undefined;

function showMessage(text: string, undo?: () => void): void {
	message?.remove();
	const box = message = document.createElement("div");
	box.style.cssText = "position:fixed; bottom:12px; left:12px; z-index:2147483647; padding:8px 12px; border-radius:4px; background:#222; color:white; font:13px sans-serif;";
	box.textContent = text;
	if (undo) {
		const button = document.createElement("button");
		button.textContent = "Undo";
		button.style.cssText = "margin-left:12px; cursor:pointer;";
		button.addEventListener("click", () => { undo(); box.remove(); });
		box.append(button);
	}
	document.documentElement.append(box);
	setTimeout(() => box.remove(), 5000);
}

addStyles();
watchMedia();
applyWithin(document);
startHoverButtons(lists, choose);
startDiagnostics(showMessage);
startTaggingPanel(unsafeWindow, "u_app");

GM_registerMenuCommand("Export black and white lists", () =>
	saveTextToFile({ text: lists.toJson(), filename: `u_app.lists ${formatDateForFilename(new Date())}.json`, type: "application/json" }));

GM_registerMenuCommand("Show / hide hidden items", () => {
	isRevealing = !isRevealing;
	document.documentElement.classList.toggle("uapp-reveal", isRevealing);
	applyWithin(document);
});

// Registering again with the same id replaces the menu item, so its caption can show the current state.
function registerMarksCommand(): void {
	const caption = lists.isIgnoringMarks ? "My marks: IGNORED (click to use them)" : "My marks: IN USE (click to ignore them)";
	GM_registerMenuCommand(caption, () => {
		lists.toggleIgnoringMarks();
		applyWithin(document);
		registerMarksCommand();
		showMessage(lists.isIgnoringMarks ? "Ignoring your marks: only the rule applies" : "Using your marks again");
	}, { id: "marks" });
}
registerMarksCommand();

// Returning to a tab: apply choices made in other tabs.
document.addEventListener("visibilitychange", () => {
	if (document.hidden)
		return;
	lists.reload();
	applyWithin(document);
	registerMarksCommand();
});

con.print(`%cu_app loaded${lists.isIgnoringMarks ? " (ignoring your marks)" : ""}`, "background-color:#DFD");
