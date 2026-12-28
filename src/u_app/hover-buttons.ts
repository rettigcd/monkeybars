// A single ✓ / ✗ button pair that moves to the top right corner of whichever image, video or background the mouse is over.
import { backgroundUrls, groupKeys, isMedia, minSize, type Media } from "./media-record";
import type { ListName, MediaLists } from "./media-lists";

export function startHoverButtons(lists: MediaLists, onChoose: (media: Media, list: ListName) => void): void {
	const host = document.createElement("div");
	host.style.cssText = "position:fixed; z-index:2147483647; display:none;";
	// shadow DOM keeps the site's styles off the buttons
	const root = host.attachShadow({ mode: "open" });
	root.innerHTML = `
		<style>
			button { width:30px; height:30px; margin-left:4px; border:2px solid white; border-radius:50%; cursor:pointer;
				font:bold 16px/1 sans-serif; color:white; background:rgba(0,0,0,0.6); box-shadow:0 0 4px black; }
			button[data-list=white].on, button[data-list=white]:hover { background:#2a2; }
			button[data-list=black].on, button[data-list=black]:hover { background:#c22; }
		</style>
		<button data-list="white" title="Add to white list">✓</button><button data-list="black" title="Add to black list and hide">✗</button>`;
	const buttons = [...root.querySelectorAll("button")];

	let current: Media | undefined;

	const hide = () => {
		current = undefined;
		host.style.display = "none";
	};

	const show = (media: Media) => {
		current = media;
		const rect = media.getBoundingClientRect();
		const list = lists.find(groupKeys(media));
		for (const button of buttons)
			button.classList.toggle("on", button.dataset.list === list);
		// a full screen video only shows its own descendants
		const parent = document.fullscreenElement && !isMedia(document.fullscreenElement)
			? document.fullscreenElement : document.documentElement;
		if (host.parentElement !== parent)
			parent.append(host);
		host.style.display = "block";
		host.style.top = `${Math.max(rect.top, 0) + 4}px`;
		host.style.left = `${Math.min(rect.right, document.documentElement.clientWidth) - host.offsetWidth - 4}px`;
	};

	for (const button of buttons)
		button.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			if (current)
				onChoose(current, button.dataset.list as ListName);
			hide();
		});

	window.addEventListener("mousemove", (event) => {
		if (event.target === host)
			return;
		const media = mediaAt(event.clientX, event.clientY);
		if (media)
			show(media);
		else
			hide();
	}, true);

	window.addEventListener("scroll", hide, true);
}

// Hit testing alone isn't enough: it skips media with pointer-events:none, so boxes are compared too.
function mediaAt(x: number, y: number): Media | undefined {
	const stack = document.elementsFromPoint(x, y);
	const top = stack[0];
	if (!top)
		return undefined;

	// last in the document is normally drawn on top
	const elements = [...document.body.querySelectorAll<HTMLElement>("*")].reverse();

	const isUnderMouse = (media: Media) => {
		const rect = media.getBoundingClientRect();
		if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom
			|| media.offsetWidth < minSize || media.offsetHeight < minSize)
			return false;
		// not behind a popup: it was hit itself, or what's on top belongs to the same card
		const card = media.closest("a") ?? media.parentElement;
		return (stack.includes(media) || top.contains(media) || !!card?.contains(top))
			&& getComputedStyle(media).visibility !== "hidden";
	};

	// Pictures win over backgrounds. A background filling most of the window is page decoration.
	return elements.find(element => isMedia(element) && isUnderMouse(element))
		?? [...stack, ...elements].find((element): element is HTMLElement => element instanceof HTMLElement
			&& element !== document.body && element !== document.documentElement
			&& element.offsetWidth * element.offsetHeight < 0.8 * window.innerWidth * window.innerHeight
			&& isUnderMouse(element)
			&& getComputedStyle(element).backgroundImage !== "none" && backgroundUrls(element).length > 0);
}
