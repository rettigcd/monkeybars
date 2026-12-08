import { describe, expect, it } from "vitest";
import { buildVideoFilename } from "./video-filename";

const at = (y: number, mo: number, d: number, h: number, mi: number, s: number) => new Date(y, mo - 1, d, h, mi, s).valueOf() / 1000;

describe("buildVideoFilename", () => {
	it("is username - timestamp - caption", () => {
		expect(buildVideoFilename({ author: "some.user", createTime: at(2026, 12, 4, 15, 30, 45), desc: "Hello world" }))
			.toBe("some.user - 20261204153045 - Hello world.mp4");
	});

	it("leaves the caption out when there isn't one", () => {
		expect(buildVideoFilename({ author: "u", createTime: at(2026, 1, 2, 3, 4, 5), desc: "  " }))
			.toBe("u - 20260102030405.mp4");
	});

	it("removes characters Windows forbids and joins lines", () => {
		expect(buildVideoFilename({ author: "u", createTime: at(2026, 1, 2, 3, 4, 5), desc: 'a/b\\c:d*e?f"g<h>i|j\nk\tl.' }))
			.toBe("u - 20260102030405 - a b c d e f g h i j k l.mp4");
	});

	it("cuts the caption to 80 characters without splitting an emoji", () => {
		const desc = "x".repeat(79) + "😀😀😀";
		const name = buildVideoFilename({ author: "u", createTime: at(2026, 1, 2, 3, 4, 5), desc });
		expect(name).toBe(`u - 20260102030405 - ${"x".repeat(79)}😀.mp4`);
	});
});
