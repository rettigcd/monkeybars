import { fetchBytesAsync } from "../gm";
import { saveBytesToFile } from "../download";
import { imageKind, imageMime, imageSize, writeImageMetadata } from "./any-image";
import type { KeiblerMetadata } from "./keibler-metadata";

export type ImageSize = { w: number; h: number };

// Fetches an image, embeds Keibler metadata and saves it via the browser.
// buildMetadata receives the pixel size (when known) so callers can compute tag rects.
// Returns false (nothing saved) if the image isn't a JPEG, PNG or WebP, so callers can fall back to a plain download.
// Throws on fetch/embed failure.
export async function saveImageWithMetadataAsync(
	url: string,
	filename: string,
	buildMetadata: KeiblerMetadata | ((size: ImageSize | undefined) => KeiblerMetadata),
): Promise<boolean> {
	const image = await fetchBytesAsync(url);
	const kind = imageKind(image);
	if (!kind)
		return false;
	const meta = typeof buildMetadata === "function" ? buildMetadata(imageSize(image)) : buildMetadata;
	saveBytesToFile(writeImageMetadata(image, meta), filename, imageMime(kind));
	return true;
}
