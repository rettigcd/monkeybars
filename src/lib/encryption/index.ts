// Encrypts images as they are downloaded (docs/EncryptedFormatSpec.md). The tagging panel uses kenc and key-file directly.
// Usage: const publicKey = await loadPublicKeyAsync(kkeyText);
//        await saveEncryptedImageAsync(bytes, "photo.jpg", publicKey, metadata);
import { saveBytesToFile } from "~/lib/download";
import type { KeiblerMetadata } from "~/lib/image-metadata";
import { encryptImageAsync } from "./kenc";

export * from "./kenc";
export * from "./key-file";

// Encrypts the image and saves it as <guid>.kenc. Nothing is saved if this throws.
export async function saveEncryptedImageAsync(image: Uint8Array, filename: string, publicKey: CryptoKey, metadata?: KeiblerMetadata): Promise<void> {
	const encrypted = await encryptImageAsync(image, filename, publicKey, metadata);
	saveBytesToFile(encrypted.bytes, encrypted.filename, "application/octet-stream");
}
