import { beforeEach, describe, expect, it } from "vitest";
import { updateFailures } from "./hide-failures";

const frame = (failed: boolean): string => `<div class="media-frame">${failed ? "<firefly-media-error></firefly-media-error>" : "<img>"}</div>`;

// like the page: the feed and each entry's contents are inside shadow roots
function feed(...entries: string[]): HTMLElement[] {
	const list = document.body.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
	return entries.map(html => {
		const cell = list.appendChild(document.createElement("div"));
		cell.setAttribute("role", "article");
		cell.setAttribute("data-item-id", "x");
		cell.appendChild(document.createElement("div")).attachShadow({ mode: "open" }).innerHTML = html;
		return cell;
	});
}

const heights = (cells: HTMLElement[]): string[] => cells.map(c => c.style.height);

describe("updateFailures", () => {
	beforeEach(() => { document.body.innerHTML = ""; });

	it("collapses only entries where every image failed", () => {
		const cells = feed(frame(false), frame(true), frame(true) + frame(false), "");
		updateFailures(true);
		expect(heights(cells)).toEqual(["", "1px", "", ""]);
	});

	it("restores an entry that is reused for a good result, or when failures are to be shown", () => {
		const [reused, failed] = feed(frame(true), frame(true));
		updateFailures(true);
		reused.firstElementChild!.shadowRoot!.innerHTML = frame(false);
		updateFailures(true);
		expect(heights([reused, failed])).toEqual(["", "1px"]);
		updateFailures(false);
		expect(failed.getAttribute("style")).toBeFalsy();
	});
});
