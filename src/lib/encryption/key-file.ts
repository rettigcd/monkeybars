// Reads the public key from a .kkey file (docs/EncryptedFormatSpec.md §3). No passphrase is needed to encrypt.

const VERSION = "KEIBLER-KEYPAIR-V1";
const REQUIRED_HEADERS = ["Algorithm", "Created", "Fingerprint-SHA256", "KDF", "KDF-Iterations", "KDF-Salt", "ENC", "Nonce", "Tag"];

function fail(reason: string): never {
	throw new Error(`invalid .kkey file: ${reason}`);
}

function parseHeaders(lines: string[]): Map<string, string> {
	const headers = new Map<string, string>();
	for (const line of lines) {
		if (!line.trim())
			break;
		const colon = line.indexOf(":");
		if (colon < 0)
			fail(`bad header line "${line}"`);
		const name = line.slice(0, colon).trim();
		if (headers.has(name))
			fail(`repeated header ${name}`);
		headers.set(name, line.slice(colon + 1).trim());
	}
	const missing = REQUIRED_HEADERS.find(name => !headers.has(name));
	if (missing)
		fail(`missing header ${missing}`);
	return headers;
}

function publicKeyDer(text: string): Uint8Array<ArrayBuffer> {
	const match = /-----BEGIN PUBLIC KEY-----([\s\S]*?)-----END PUBLIC KEY-----/.exec(text);
	if (!match)
		fail("no PUBLIC KEY block");
	return Uint8Array.from(atob(match[1].replace(/\s+/g, "")), c => c.charCodeAt(0));
}

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");

export async function loadPublicKeyAsync(kkeyText: string): Promise<CryptoKey> {
	const lines = kkeyText.split(/\r?\n/);
	if (lines[0] !== VERSION)
		fail(`not a ${VERSION} file`);
	const headers = parseHeaders(lines.slice(1));
	if (headers.get("KDF") !== "PBKDF2-SHA256")
		fail("unsupported KDF");
	if (!(Number(headers.get("KDF-Iterations")) > 0))
		fail("bad KDF-Iterations");
	if (headers.get("ENC") !== "AES-256-GCM")
		fail("unsupported ENC");

	const der = publicKeyDer(kkeyText);
	if (hex(await crypto.subtle.digest("SHA-256", der)) !== headers.get("Fingerprint-SHA256")!.toLowerCase())
		fail("fingerprint does not match the public key");

	return await importPublicKeyAsync(der);
}

// der is the SubjectPublicKeyInfo from a PUBLIC KEY block
export async function importPublicKeyAsync(der: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
	// SHA-256 here sets both the OAEP hash and MGF1, as §2.2 requires
	return await crypto.subtle.importKey("spki", der, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]);
}
