import { describe, expect, it } from "vitest";
import type { RequestSnooper, SnoopHandler, SnoopRequest } from "~/lib/snoop";
import { VideoStore } from "./video-store";

function makeStore() {
	let handler!: SnoopHandler;
	const snooper = { addHandler(h: SnoopHandler) { handler = h; return this; } } as unknown as RequestSnooper;
	const store = new VideoStore(snooper);
	const respond = (path: string, json: unknown) =>
		handler({ url: new URL(`https://www.tiktok.com${path}`), responseText: JSON.stringify(json) } as SnoopRequest);
	return { store, respond };
}

describe("VideoStore", () => {
	it("reads items from an item_list response", () => {
		const { store, respond } = makeStore();
		respond("/api/post/item_list/", { itemList: [{
			id: "7312345678901234567",
			desc: "my caption",
			createTime: 1764862245,
			author: { uniqueId: "some.user", nickname: "Some User" },
			video: { playAddr: "https://v16-webapp-prime.tiktok.com/video/tos/abc/def/?a=1", downloadAddr: "https://x/wm" },
		}] });

		expect(store.get("7312345678901234567")).toEqual({
			id: "7312345678901234567",
			author: "some.user",
			createTime: 1764862245,
			desc: "my caption",
			playUrl: "https://v16-webapp-prime.tiktok.com/video/tos/abc/def/?a=1",
		});
	});

	it("reads the older format (author is a string, createTime a string, URL in bitrateInfo)", () => {
		const { store, respond } = makeStore();
		respond("/api/item/detail/", { itemInfo: { itemStruct: {
			id: "7300000000000000001", author: "older", createTime: "1700000000", desc: "",
			video: { playAddr: "", bitrateInfo: [{ PlayAddr: { UrlList: ["https://cdn/video/tos/x/y/"] } }] },
		} } });

		expect(store.get("7300000000000000001")).toMatchObject({ author: "older", createTime: 1700000000, playUrl: "https://cdn/video/tos/x/y/" });
	});

	it("finds a video by its play URL, ignoring the query string", () => {
		const { store, respond } = makeStore();
		respond("/api/recommend/item_list/", { itemList: [{
			id: "1", author: { uniqueId: "u" }, createTime: 1, desc: "", video: { playAddr: "https://cdn/video/tos/a/b/?token=old" },
		}] });

		expect(store.findByUrl("https://cdn/video/tos/a/b/?token=new")?.id).toBe("1");
		expect(store.findByUrl("https://cdn/video/tos/other/")).toBeUndefined();
	});

	it("ignores responses without video data", () => {
		const { store, respond } = makeStore();
		respond("/api/user/detail/", { userInfo: { user: { id: "5", uniqueId: "u" } } });
		expect(store.size).toBe(0);
	});
});
