import { afterEach, describe, expect, it } from "vitest";
import { instaDom } from "./instaDom";

const cell = (href: string) => `<div><a href="${href}"><div><img src="x.jpg"></div></a></div>`;

describe("instaDom.thumbRows", () => {
	afterEach(() => { document.body.innerHTML = ""; });

	it("finds each grid row once, in order, without relying on class names", () => {
		document.body.innerHTML = `<main><div>
			<div id="r1">${cell("/user/p/A/")}${cell("/user/reel/B/")}${cell("/p/C/")}</div>
			<div id="r2">${cell("/user/p/D/")}<div></div><div></div></div>
		</div></main>`;
		expect(instaDom.thumbRows.map(row => row.id)).toEqual(["r1", "r2"]);
	});

	it("ignores image links that aren't posts, and post links without an image", () => {
		document.body.innerHTML = `<div>${cell("/someone/")}<div><a href="/p/A/">2 days ago</a></div></div>`;
		expect(instaDom.thumbRows).toEqual([]);
	});
});
