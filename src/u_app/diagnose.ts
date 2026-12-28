// Alt+Shift+D reports what is under the mouse, to work out why an item has no buttons.
// The report holds element names, sizes and styles, but no page text, and only the host of each address.
import { con } from "~/lib/console";
import { setClipboard } from "~/lib/gm";

export function startDiagnostics(showMessage: (text: string) => void): void {
	let x = 0;
	let y = 0;
	window.addEventListener("mousemove", (event) => { x = event.clientX; y = event.clientY; }, true);

	window.addEventListener("keydown", (event) => {
		if (!event.altKey || !event.shiftKey || event.code !== "KeyD")
			return;
		event.preventDefault();
		const report = buildReport(x, y);
		con.print(report);
		setClipboard(report);
		showMessage("Report copied to the clipboard and logged to the console.");
	}, true);
}

function buildReport(x: number, y: number): string {
	const everything = allElements(document);

	// includes elements that elementsFromPoint skips, such as those with pointer-events:none
	const atPoint = everything.filter(element => {
		const rect = element.getBoundingClientRect();
		return rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom;
	});

	return [
		`u_app report, mouse at ${x},${y}`,
		"-- hit test, topmost first --",
		...document.elementsFromPoint(x, y).map(describe),
		"-- every element whose box contains the mouse, outermost first --",
		...atPoint.map(describe),
		"-- video, iframe, canvas, object and embed elements on the page --",
		...everything.filter(element => element.matches("video, iframe, canvas, object, embed")).map(describe),
		`fullscreen: ${document.fullscreenElement?.tagName ?? "no"}, open dialog: ${document.querySelector("dialog[open]") ? "yes" : "no"}`,
	].join("\n");
}

// Including the contents of open shadow roots.
function allElements(root: Document | ShadowRoot): Element[] {
	return [...root.querySelectorAll("*")].flatMap(element =>
		element.shadowRoot ? [element, ...allElements(element.shadowRoot)] : [element]);
}

function describe(element: Element): string {
	const rect = element.getBoundingClientRect();
	const style = getComputedStyle(element);
	const classes = [...element.classList].slice(0, 3).map(c => `.${c}`).join("");
	const parts = [
		`${element.tagName.toLowerCase()}${classes} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
		style.pointerEvents === "none" ? "pointer-events:none" : "",
		style.visibility !== "visible" ? `visibility:${style.visibility}` : "",
		style.opacity !== "1" ? `opacity:${style.opacity}` : "",
		style.backgroundImage !== "none" ? "has-background-image" : "",
		element.shadowRoot ? "has-shadow-root" : "",
		element.getRootNode() instanceof ShadowRoot ? "inside-shadow-root" : "",
		...["src", "poster"].map(name => {
			const url = element.getAttribute(name);
			return url ? `${name}=${origin(url)}` : "";
		}),
	];
	return parts.filter(part => part).join(" ");
}

function origin(url: string): string {
	const parsed = new URL(url, document.baseURI);
	return parsed.protocol === "data:" ? "data:" : `${parsed.protocol}//${parsed.host}`;
}
