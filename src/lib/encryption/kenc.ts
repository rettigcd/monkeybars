// Writes encrypted images (.kenc, docs/EncryptedFormatSpec.md §4).
import { readImageMetadata, removeImageMetadata } from "~/lib/image-metadata/any-image";
import { cleanTags, type KeiblerMetadata } from "~/lib/image-metadata/keibler-metadata";

const HEADER_LENGTH = 16;
const LENGTHS_LENGTH = 20;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;

export type EncryptedImage = { bytes: Uint8Array; filename: string };

// Four lengths, then wrapped key, nonce, tag and ciphertext (§4.3). Key and nonce are new for every block.
async function encryptBlockAsync(plaintext: Uint8Array, publicKey: CryptoKey): Promise<Uint8Array> {
	const aesKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
	const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LENGTH));
	// Web Crypto returns the tag appended to the ciphertext
	const sealed = new Uint8Array(await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv: nonce, tagLength: TAG_LENGTH * 8 }, aesKey, plaintext as BufferSource));
	const ciphertext = sealed.subarray(0, sealed.length - TAG_LENGTH);
	const tag = sealed.subarray(sealed.length - TAG_LENGTH);
	const wrappedKey = new Uint8Array(await crypto.subtle.encrypt(
		{ name: "RSA-OAEP" }, publicKey, await crypto.subtle.exportKey("raw", aesKey)));

	const out = new Uint8Array(LENGTHS_LENGTH + wrappedKey.length + nonce.length + tag.length + ciphertext.length);
	const view = new DataView(out.buffer);
	view.setInt32(0, wrappedKey.length, true);
	view.setInt32(4, nonce.length, true);
	view.setInt32(8, tag.length, true);
	view.setBigInt64(12, BigInt(ciphertext.length), true);
	let at = LENGTHS_LENGTH;
	for (const part of [wrappedKey, nonce, tag, ciphertext]) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

// Encrypts a JPEG, PNG or WebP and its metadata. filename is the original name; it is stored encrypted,
// and the result gets a random name that reveals nothing.
// Any metadata embedded in the image moves to the metadata block; pass `metadata` to store that instead.
// Throws if the image is some other type.
export async function encryptImageAsync(image: Uint8Array, filename: string, publicKey: CryptoKey, metadata?: KeiblerMetadata): Promise<EncryptedImage> {
	const logicalFilename = filename.split(/[\\/]/).pop()!;
	if (!logicalFilename.trim())
		throw new Error("a file name is required");

	const meta = metadata ?? readImageMetadata(image) ?? { up: 0 };
	const json = JSON.stringify({ logicalFilename, ...meta, ...meta.tags && { tags: cleanTags(meta.tags) } });

	const imageBlock = await encryptBlockAsync(removeImageMetadata(image), publicKey);
	const metadataBlock = await encryptBlockAsync(new TextEncoder().encode(json), publicKey);

	const bytes = new Uint8Array(HEADER_LENGTH + imageBlock.length + metadataBlock.length);
	bytes.set(new TextEncoder().encode("KENC"), 0);
	bytes[4] = 1; // format version
	bytes[5] = 1; // AES-256-GCM with RSA-OAEP-SHA256; 6-7 are reserved
	new DataView(bytes.buffer).setBigInt64(8, BigInt(imageBlock.length), true);
	bytes.set(imageBlock, HEADER_LENGTH);
	bytes.set(metadataBlock, HEADER_LENGTH + imageBlock.length);
	return { bytes, filename: `${crypto.randomUUID()}.kenc` };
}
