// Keibler metadata for whichever supported container (JPEG, PNG or WebP) the bytes turn out to be.
import { isJpeg, jpegSize, type KeiblerMetadata, readJpegMetadata, removeJpegMetadata, writeJpegMetadata } from "./keibler-metadata";
import { isPng, pngSize, readPngMetadata, removePngMetadata, writePngMetadata } from "./png-metadata";
import { isWebp, readWebpMetadata, removeWebpMetadata, webpSize, writeWebpMetadata } from "./webp-metadata";

export type ImageKind = "jpeg" | "png" | "webp";

export function imageKind(bytes: Uint8Array): ImageKind | undefined {
	return isJpeg(bytes) ? "jpeg" : isPng(bytes) ? "png" : isWebp(bytes) ? "webp" : undefined;
}

export const imageMime = (kind: ImageKind): string => `image/${kind}`;

export function imageSize(bytes: Uint8Array): { w: number; h: number } | undefined {
	switch (imageKind(bytes)) {
		case "jpeg": return jpegSize(bytes);
		case "png": return pngSize(bytes);
		case "webp": return webpSize(bytes);
		default: return undefined;
	}
}

export function readImageMetadata(bytes: Uint8Array): KeiblerMetadata | undefined {
	switch (imageKind(bytes)) {
		case "jpeg": return readJpegMetadata(bytes);
		case "png": return readPngMetadata(bytes);
		case "webp": return readWebpMetadata(bytes);
		default: return undefined;
	}
}

export function writeImageMetadata(bytes: Uint8Array, meta: KeiblerMetadata): Uint8Array {
	switch (imageKind(bytes)) {
		case "jpeg": return writeJpegMetadata(bytes, meta);
		case "png": return writePngMetadata(bytes, meta);
		case "webp": return writeWebpMetadata(bytes, meta);
		default: throw new Error("unsupported image type");
	}
}

export function removeImageMetadata(bytes: Uint8Array): Uint8Array {
	switch (imageKind(bytes)) {
		case "jpeg": return removeJpegMetadata(bytes);
		case "png": return removePngMetadata(bytes);
		case "webp": return removeWebpMetadata(bytes);
		default: throw new Error("unsupported image type");
	}
}
