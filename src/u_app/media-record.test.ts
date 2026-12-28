// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { describeMedia, groupKeys, mediaKey, mediaKeys } from "./media-record";

const base = "https://example.com/gallery/";

describe("mediaKey", () => {
	it("ignores sizing parameters and the fragment, but keeps identifying ones", () => {
		expect(mediaKey("thumb.jpg?id=5&w=200#top", base)).toBe("https://example.com/gallery/thumb.jpg?id=5");
	});

	it("ignores the signature of a signed storage link", () => {
		expect(mediaKey("https://cdn.test/v.mp4?X-Amz-Date=1&X-Amz-Signature=abc", base)).toBe("https://cdn.test/v.mp4");
	});

	it("does not identify short data URL placeholders or blob URLs", () => {
		expect(mediaKey("data:image/gif;base64,R0lGODlhAQABAAAAACw=", base)).toBeUndefined();
		expect(mediaKey("blob:https://example.com/1234", base)).toBeUndefined();
	});
});

describe("grouping", () => {
	it("lists a card's thumbnail and video together", () => {
		const card = document.createElement("a");
		card.innerHTML = `<img src="https://cdn.test/t.jpg"><video poster="https://cdn.test/p.jpg"></video>`;
		const img = card.querySelector("img")!;

		expect(groupKeys(img)).toEqual(["https://cdn.test/t.jpg", "https://cdn.test/p.jpg"]);
		expect(describeMedia(img).kind).toBe("video");
	});
});

describe("backgrounds", () => {
	it("lists a banner's layers together", () => {
		document.body.innerHTML = `<div><span style="background-image:url(https://cdn.test/banner.avif)"></span>`
			+ `<div style="background-image:url('https://cdn.test/figure.avif')"></div></div>`;
		const banner = document.querySelector("span")!;

		expect(groupKeys(banner)).toEqual(["https://cdn.test/banner.avif", "https://cdn.test/figure.avif"]);
		expect(describeMedia(banner).kind).toBe("background");
	});
});

describe("mediaKeys", () => {
	it("includes lazy-load and srcset URLs", () => {
		const img = document.createElement("img");
		img.setAttribute("data-src", "https://cdn.test/a.jpg");
		img.setAttribute("srcset", "https://cdn.test/b,1.jpg 1x, https://cdn.test/c.jpg 2x");

		expect(mediaKeys(img)).toEqual(["https://cdn.test/a.jpg", "https://cdn.test/b,1.jpg", "https://cdn.test/c.jpg"]);
	});

	it("uses a video's poster and sources", () => {
		const video = document.createElement("video");
		video.setAttribute("poster", "https://cdn.test/p.jpg");
		video.innerHTML = `<source src="https://cdn.test/v.mp4">`;

		expect(mediaKeys(video)).toEqual(["https://cdn.test/v.mp4", "https://cdn.test/p.jpg"]);
	});

	it("falls back to the link around a streamed video", () => {
		const link = document.createElement("a");
		link.setAttribute("href", "https://example.com/watch/7");
		const video = document.createElement("video");
		video.setAttribute("src", "blob:https://example.com/1234");
		link.append(video);

		expect(mediaKeys(video)).toEqual(["link:https://example.com/watch/7"]);
	});
});
