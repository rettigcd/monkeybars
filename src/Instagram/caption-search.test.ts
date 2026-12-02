import { describe, expect, it } from "vitest";
import { findByCaption } from "./caption-search";
import type { PicGroup } from "./models/pic-group";

const post = (owner: string, dateMs: number, captionText?: string) => ({ owner, dateMs, captionText }) as PicGroup;

describe("findByCaption", () => {
	const old = post("a", 1, "Sunny BEACH day");
	const recent = post("b", 2, "beachfront");
	const groups = [old, post("c", 3), recent, post("d", 4, "mountains"), old];

	it("matches substrings ignoring case, once each, newest first", () => {
		expect(findByCaption(groups, "Beach")).toEqual([recent, old]);
	});

	it("finds nothing for empty text", () => {
		expect(findByCaption(groups, "")).toEqual([]);
	});
});
