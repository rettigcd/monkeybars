// The tagging panel's encryption state, kept per site in localStorage: the public key, the on/off toggle,
// and the downloads that failed to encrypt.
// Only the public key is stored. The .kkey file also holds the private key, which the site's scripts must never get.
import { importPublicKeyAsync, loadPublicKeyAsync } from "~/lib/encryption/key-file";

export type StoredKey = { der: string; fingerprint: string }; // base64 SubjectPublicKeyInfo, uppercase hex SHA-256
export type Failure = { filename: string; reason: string };

type SettingsStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const toBase64 = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export class EncryptionSettings {
	private readonly _listeners: Array<() => void> = [];
	private readonly _keyKey: string;
	private readonly _enabledKey: string;
	private readonly _failuresKey: string;
	private _failures: Failure[] = []; // also in memory, so a failure still shows if storage is full

	constructor(appId: string, private readonly storage: SettingsStorage = localStorage) {
		this._keyKey = `${appId}.publicKey`;
		this._enabledKey = `${appId}.encrypt`;
		this._failuresKey = `${appId}.encryptFailures`;
		this._failures = this.read<Failure[]>(this._failuresKey) ?? [];
	}

	// Read from storage each time, so a change made in another tab applies here too.
	get key(): StoredKey | undefined { return this.read<StoredKey>(this._keyKey); }
	// Never on without a key: downloads are then left as normal.
	get enabled(): boolean { return this.key !== undefined && this.storage.getItem(this._enabledKey) === "true"; }
	get failures(): readonly Failure[] { return this._failures; }

	onChange(listener: () => void): void { this._listeners.push(listener); }

	// Another tab changed something.
	reload(): void {
		this._failures = this.read<Failure[]>(this._failuresKey) ?? [];
		this.changed();
	}

	// Takes the text of a .kkey file and keeps its public key. Encryption starts off.
	// Throws (and keeps the old key) if the text isn't a valid key file.
	async loadKeyAsync(kkeyText: string): Promise<void> {
		const publicKey = await loadPublicKeyAsync(kkeyText.trimStart());
		const der = await crypto.subtle.exportKey("spki", publicKey);
		const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", der));
		const fingerprint = [...digest].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
		this.storage.setItem(this._enabledKey, "false");
		this.storage.setItem(this._keyKey, JSON.stringify({ der: toBase64(der), fingerprint } satisfies StoredKey));
		this.changed();
	}

	removeKey(): void {
		this.storage.removeItem(this._keyKey);
		this.storage.removeItem(this._enabledKey);
		this.changed();
	}

	setEnabled(enabled: boolean): void {
		this.storage.setItem(this._enabledKey, String(enabled));
		this.changed();
	}

	async publicKeyAsync(): Promise<CryptoKey> {
		const stored = this.key;
		if (!stored)
			throw new Error("no key is loaded");
		return await importPublicKeyAsync(fromBase64(stored.der));
	}

	addFailure(failure: Failure): void {
		this._failures = [...this._failures, failure];
		this.saveFailures();
	}

	clearFailures(): void {
		this._failures = [];
		this.saveFailures();
	}

	private saveFailures(): void {
		try { this.storage.setItem(this._failuresKey, JSON.stringify(this._failures)); }
		catch { /* still shown on this page */ }
		this.changed();
	}

	private read<T>(key: string): T | undefined {
		try { return (JSON.parse(this.storage.getItem(key) ?? "null") as T | null) ?? undefined; }
		catch { return undefined; }
	}

	private changed(): void {
		this._listeners.forEach(l => l());
	}
}
