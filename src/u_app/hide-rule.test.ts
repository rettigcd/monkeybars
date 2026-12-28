// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { isAllowedSource, shouldHide } from "./hide-rule";

const base = "https://example.com/explore";
const result = "https://results.uprjcts.app/1/output.jpg";
const preset = "/_next/image?url=%2Fimages%2Fa.avif&w=384";

describe("isAllowedSource", () => {
	it("allows results and addresses made in the browser", () => {
		expect(isAllowedSource([result], base)).toBe(true);
		expect(isAllowedSource([`/_next/image?url=${encodeURIComponent(result)}`], base)).toBe(true);
		expect(isAllowedSource(["blob:https://example.com/123"], base)).toBe(true);
	});

	it("rejects other servers", () => {
		expect(isAllowedSource([preset], base)).toBe(false);
		expect(isAllowedSource(["https://media.uprjcts.app/female_gallery/1.avif"], base)).toBe(false);
	});
});

describe("shouldHide", () => {
	it("lets a mark override the rule", () => {
		const img = document.createElement("img");

		expect(shouldHide(img, "white", () => ["https://media.uprjcts.app/1.avif"])).toBe(false);
		expect(shouldHide(img, "black", () => [result])).toBe(true);
	});
});
