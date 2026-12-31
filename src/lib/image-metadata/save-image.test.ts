import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveBytesToFile } from "../download";
import { fetchBytesAsync } from "../gm";
import { readImageMetadata } from "./any-image";
import { saveImageWithMetadataAsync } from "./save-image";

vi.mock("../gm", () => ({ fetchBytesAsync: vi.fn() }));
vi.mock("../download", () => ({ saveBytesToFile: vi.fn() }));

const ascii = (text: string) => [...new TextEncoder().encode(text)];

const samples = {
	"image/jpeg": [0xFF, 0xD8, 0xFF, 0xD9],
	// signature, then IHDR and IEND chunks (CRCs aren't checked)
	"image/png": [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
		0, 0, 0, 13, ...ascii("IHDR"), 0, 0, 0, 2, 0, 0, 0, 3, 8, 0, 0, 0, 0, 0, 0, 0, 0,
		0, 0, 0, 0, ...ascii("IEND"), 0, 0, 0, 0],
	"image/webp": [...ascii("RIFF"), 18, 0, 0, 0, ...ascii("WEBPVP8L"), 5, 0, 0, 0, 0x2F, 0, 0, 0, 0, 0],
};

describe("saveImageWithMetadataAsync", () => {
	beforeEach(() => { vi.clearAllMocks(); });

	it.each(Object.entries(samples))("embeds the photo date in %s", async (mime, bytes) => {
		vi.mocked(fetchBytesAsync).mockResolvedValue(new Uint8Array(bytes));
		expect(await saveImageWithMetadataAsync("u", "a", { up: 0, photoDate: "2026-12-31T12:00:00" })).toBe(true);
		const [saved, filename, type] = vi.mocked(saveBytesToFile).mock.calls[0];
		expect([filename, type]).toEqual(["a", mime]);
		expect(readImageMetadata(saved)?.photoDate).toBe("2026-12-31T12:00:00");
	});

	it("saves nothing for other types", async () => {
		vi.mocked(fetchBytesAsync).mockResolvedValue(new Uint8Array([1, 2, 3, 4]));
		expect(await saveImageWithMetadataAsync("u", "a", { up: 0 })).toBe(false);
		expect(saveBytesToFile).not.toHaveBeenCalled();
	});
});
