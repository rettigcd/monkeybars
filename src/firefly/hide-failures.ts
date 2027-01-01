// Collapses the feed entries for generations that failed, so the feed ends with the latest successful result.
// A Tampermonkey menu command shows them again.

declare function GM_registerMenuCommand(caption: string, onClick: () => void): number | string;
declare function GM_unregisterMenuCommand(id: number | string): void;

const SHOW_KEY = "firefly.showFailures";
const HIDDEN = "data-failed-hidden";

// querySelectorAll that also looks inside shadow roots, which Firefly's components use
function deepQueryAll(root: Element | Document | ShadowRoot, selector: string): HTMLElement[] {
	const found = [...root.querySelectorAll<HTMLElement>(selector)];
	const hosts = [...root.querySelectorAll("*")];
	if (root instanceof Element)
		hosts.push(root);
	for (const host of hosts)
		if (host.shadowRoot)
			found.push(...deepQueryAll(host.shadowRoot, selector));
	return found;
}

// Every image in the entry shows an error; one with any good image is kept.
function hasFailed(cell: HTMLElement): boolean {
	const frames = deepQueryAll(cell, ".media-frame");
	return frames.length > 0 && frames.every(frame => deepQueryAll(frame, "firefly-media-error").length > 0);
}

// Collapsed to 1px rather than removed: the feed measures its entries to place them, and may not cope with nothing.
function setHidden(cell: HTMLElement, hidden: boolean): void {
	if (hidden === cell.hasAttribute(HIDDEN))
		return;
	cell.toggleAttribute(HIDDEN, hidden);
	for (const [name, value] of [["height", "1px"], ["min-height", "0"], ["padding", "0"], ["overflow", "hidden"], ["visibility", "hidden"]]) {
		if (hidden)
			cell.style.setProperty(name, value, "important");
		else
			cell.style.removeProperty(name);
	}
}

// Entries are re-checked each time, since the feed reuses its elements as it scrolls.
export function updateFailures(hide: boolean): void {
	for (const cell of deepQueryAll(document, 'div[role="article"][data-item-id]'))
		setHidden(cell, hide && hasFailed(cell));
}

export function startHidingFailures(): void {
	let hide = localStorage.getItem(SHOW_KEY) !== "true";
	let menuId: number | string | undefined;

	const registerMenu = (): void => {
		if (typeof GM_registerMenuCommand !== "function")
			return;
		if (menuId !== undefined)
			GM_unregisterMenuCommand(menuId);
		menuId = GM_registerMenuCommand(hide ? "Show failed generations" : "Hide failed generations", () => {
			hide = !hide;
			localStorage.setItem(SHOW_KEY, String(!hide));
			updateFailures(hide);
			registerMenu();
		});
	};

	registerMenu();
	// polled: a MutationObserver doesn't see into shadow roots
	setInterval(() => updateFailures(hide), 500);
}
