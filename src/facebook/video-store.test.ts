import { describe, expect, it } from "vitest";
import type { RequestSnooper, SnoopHandler, SnoopRequest } from "~/lib/snoop";
import { filenameFor } from "./video-downloads";
import { findVideoId, idFromUrl } from "./video-id";
import { VideoStore } from "./video-store";

function makeStore() {
	let handler!: SnoopHandler;
	const snooper = { addHandler(h: SnoopHandler) { handler = h; return this; } } as unknown as RequestSnooper;
	const store = new VideoStore(snooper);
	const respond = (responseText: string) =>
		handler({ url: new URL("https://www.facebook.com/api/graphql/"), responseText } as SnoopRequest);
	return { store, respond };
}

describe("VideoStore", () => {
	it("takes a video's details from the post around it", () => {
		const { store, respond } = makeStore();
		respond(JSON.stringify({ node: {
			post_id: "9",
			comet_sections: {
				header: { actors: [{ name: "Some Page" }], creation_time: 1764862245 },
				body: { message: { text: "my post" } },
			},
			feedback: { message: { text: "a comment" } },
			attachments: [{ media: { __typename: "Video", id: "123", browser_native_hd_url: "https://cdn/hd", browser_native_sd_url: "https://cdn/sd" } }],
		} }));

		expect(store.get("123")).toEqual({
			id: "123", author: "Some Page", createTime: 1764862245, desc: "my post", hdUrl: "https://cdn/hd", sdUrl: "https://cdn/sd",
		});
	});

	it("merges URLs and details arriving on separate lines", () => {
		const { store, respond } = makeStore();
		respond([
			{ video: { __typename: "Video", id: "5", owner: { name: "Reeler" }, publish_time: 1700000000 } },
			{ video: { id: "5", videoDeliveryResponseFragment: { videoDeliveryResponseResult: {
				progressive_urls: [{ progressive_url: "https://cdn/sd", metadata: { quality: "SD" } }],
				dash_manifests: [{ manifest_xml: "<MPD/>" }],
			} } } },
		].map(x => JSON.stringify(x)).join("\n"));

		expect(store.get("5")).toMatchObject({ author: "Reeler", createTime: 1700000000, sdUrl: "https://cdn/sd", dashManifest: "<MPD/>" });
	});

	it("ignores responses without video data", () => {
		const { store, respond } = makeStore();
		respond(JSON.stringify({ user: { __typename: "User", id: "5" } }));
		expect(store.size).toBe(0);
	});
});

describe("idFromUrl", () => {
	it("reads the id from video page addresses", () => {
		expect(idFromUrl("https://www.facebook.com/reel/111")).toBe("111");
		expect(idFromUrl("https://www.facebook.com/page/videos/a-title/222/")).toBe("222");
		expect(idFromUrl("https://www.facebook.com/watch/?v=333")).toBe("333");
		expect(idFromUrl("https://www.facebook.com/page/posts/444")).toBeUndefined();
	});
});

describe("findVideoId", () => {
	it("reads data-video-id from an enclosing element", () => {
		const outer = document.createElement("div");
		outer.innerHTML = `<div data-video-id="2272083950092015"><div><video></video></div></div>`;
		expect(findVideoId(outer.querySelector("video")!)).toBe("2272083950092015");
	});
});

describe("filenameFor", () => {
	it("adds the id when the author or date is unknown", () => {
		expect(filenameFor({ id: "7" })).toBe("facebook - 7.mp4");
	});
});
