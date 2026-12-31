// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { readImageMetadata, writeImageMetadata } from "~/lib/image-metadata/any-image";
import { encryptImageAsync } from "./kenc";
import { loadPublicKeyAsync } from "./key-file";

let kkey: string;
let privateKey: CryptoKey;

const base64 = (bytes: ArrayBuffer): string => Buffer.from(bytes).toString("base64");
const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x04, 1, 2, 0xFF, 0xDA, 3, 4, 0xFF, 0xD9]);

beforeAll(async () => {
	const pair = await crypto.subtle.generateKey(
		{ name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
	privateKey = pair.privateKey;
	const der = await crypto.subtle.exportKey("spki", pair.publicKey);
	const fingerprint = Buffer.from(await crypto.subtle.digest("SHA-256", der)).toString("hex").toUpperCase();
	// only the public part is read, so the private key block is a stand-in
	kkey = [
		"KEIBLER-KEYPAIR-V1", "Algorithm: RSA-3072", "Created: 2026-07-09T12:34:56.0000000+00:00",
		`Fingerprint-SHA256: ${fingerprint}`, "KDF: PBKDF2-SHA256", "KDF-Iterations: 600000", "KDF-Salt: AAAA",
		"ENC: AES-256-GCM", "Nonce: AAAA", "Tag: AAAA", "",
		"-----BEGIN PUBLIC KEY-----", ...base64(der).match(/.{1,64}/g)!, "-----END PUBLIC KEY-----", "",
	].join("\r\n");
});

// Reads a block as the spec lays it out (§4.3)
async function decryptBlockAsync(data: Uint8Array, at: number): Promise<{ plaintext: Uint8Array; end: number }> {
	const view = new DataView(data.buffer, data.byteOffset + at);
	const lengths = [view.getInt32(0, true), view.getInt32(4, true), view.getInt32(8, true), Number(view.getBigInt64(12, true))];
	expect(lengths.slice(0, 3)).toEqual([384, 12, 16]);
	let pos = at + 20;
	const [wrappedKey, nonce, tag, ciphertext] = lengths.map(n => data.slice(pos, pos += n));
	const raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, wrappedKey);
	const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
	const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aes, new Uint8Array([...ciphertext, ...tag]));
	return { plaintext: new Uint8Array(plaintext), end: pos };
}

async function decryptAsync(data: Uint8Array) {
	expect([...data.subarray(0, 8)]).toEqual([0x4B, 0x45, 0x4E, 0x43, 1, 1, 0, 0]);
	const imageBlockLength = Number(new DataView(data.buffer).getBigInt64(8, true));
	const image = await decryptBlockAsync(data, 16);
	expect(image.end).toBe(16 + imageBlockLength);
	const meta = await decryptBlockAsync(data, image.end);
	expect(meta.end).toBe(data.length);
	return { image: image.plaintext, meta: JSON.parse(new TextDecoder().decode(meta.plaintext)) as unknown };
}

describe("loadPublicKeyAsync", () => {
	it("rejects a changed fingerprint, a repeated or missing header, and other files", async () => {
		await expect(loadPublicKeyAsync(kkey.replace(/(Fingerprint-SHA256: ).{8}/, "$100000000"))).rejects.toThrow("fingerprint");
		await expect(loadPublicKeyAsync(kkey.replace("ENC:", "KDF: x\r\nENC:"))).rejects.toThrow("repeated header KDF");
		await expect(loadPublicKeyAsync(kkey.replace("Tag: AAAA\r\n", ""))).rejects.toThrow("missing header Tag");
		await expect(loadPublicKeyAsync("hello")).rejects.toThrow("not a KEIBLER-KEYPAIR-V1 file");
	});
});

describe("encryptImageAsync", () => {
	it("moves the embedded metadata out of the image into the metadata block", async () => {
		const tagged = writeImageMetadata(jpeg, { up: 0, score: 9, tags: { person: ["Ted"] } });
		const result = await encryptImageAsync(tagged, "C:\\pictures\\photo.jpg", await loadPublicKeyAsync(kkey));
		expect(result.filename).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.kenc$/);
		const { image, meta } = await decryptAsync(result.bytes);
		expect(image).toEqual(jpeg);
		expect(meta).toEqual({ logicalFilename: "photo.jpg", up: 0, score: 9, tags: { person: ["Ted"] } });
	});

	it("stores the given metadata instead, and uses new keys each time", async () => {
		const key = await loadPublicKeyAsync(kkey);
		const given = { up: 90, tags: { who: [" bob "] } };
		const a = await encryptImageAsync(writeImageMetadata(jpeg, { up: 0, score: 1 }), "a.jpg", key, given);
		const b = await encryptImageAsync(jpeg, "a.jpg", key, given);
		expect((await decryptAsync(a.bytes)).meta).toEqual({ logicalFilename: "a.jpg", up: 90, tags: { who: ["bob"] } });
		expect(readImageMetadata((await decryptAsync(a.bytes)).image)).toBeUndefined();
		expect(a.filename).not.toBe(b.filename);
		expect(a.bytes.slice(16)).not.toEqual(b.bytes.slice(16));
	});

	it("refuses anything that isn't a JPEG, PNG or WebP", async () => {
		await expect(encryptImageAsync(new Uint8Array([1, 2, 3]), "a.mp4", await loadPublicKeyAsync(kkey))).rejects.toThrow("unsupported image type");
	});
});
