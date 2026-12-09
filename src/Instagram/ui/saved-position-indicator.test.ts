import { describe, expect, it } from "vitest";
import { findCurrentTile, formatIndicator } from "./saved-position-indicator";

describe("formatIndicator", () => {
	it("shows position, remaining, and progress", () => {
		expect(formatIndicator({ position: 385, total: 2416 })).toBe([
			"Position:  385 / 2,416",
			"Remaining: 2,031",
			"Progress:  15.9%",
		].join("\n"));
	});

	it("shows the last post", () => {
		expect(formatIndicator({ position: 4, total: 4 })).toBe([
			"Position:  4 / 4",
			"Remaining: 0",
			"Progress:  100.0%",
		].join("\n"));
	});

	it("shows an unknown position, including for an empty list", () => {
		expect(formatIndicator({ position: null, total: 0 })).toBe("Position:  ? / 0");
	});
});

describe("formatIndicator with a KEEP marker", () => {
	it("counts posts between the current one and the marker", () => {
		expect(formatIndicator({ position: 1, total: 933, keepMarker: 452 })).toBe([
			"Position:  1 / 933",
			"Remaining: 450",
			"Progress:  0.1%",
			"KEEP mark: #452",
		].join("\n"));
	});

	it("is never negative at or past the marker", () => {
		expect(formatIndicator({ position: 451, total: 933, keepMarker: 452 })).toContain("Remaining: 0\n");
		expect(formatIndicator({ position: 500, total: 933, keepMarker: 452 })).toContain("Remaining: 0\n");
	});

	it("says when the marked post isn't in the list", () => {
		expect(formatIndicator({ position: 1, total: 10, keepMarker: null })).toContain("KEEP mark: not in list");
	});
});

describe("findCurrentTile", () => {
	const tile = (id: string, top: number, left: number) => ({ id, rect: { top, left, width: 100, height: 100 } });

	it("picks the leftmost tile of the topmost mostly-visible row", () => {
		const tiles = [
			tile("hidden", -80, 0),   // mostly scrolled off the top
			tile("r1c2", 20, 100),
			tile("r1c1", 22, 0),
			tile("r2c1", 120, 0),
		];
		expect(findCurrentTile(tiles, 800)?.id).toBe("r1c1");
	});

	it("returns undefined when nothing is visible", () => {
		expect(findCurrentTile([tile("below", 900, 0)], 800)).toBeUndefined();
	});
});
