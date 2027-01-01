import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hookDownloads } from "./download-hook";
import { EncryptionSettings } from "./encryption-settings";
import { registerKeyMenu } from "./key-menu";
import { showPanel } from "./panel";
import { ReferenceStore } from "./reference";

const { saveBytesToFile } = vi.hoisted(() => ({ saveBytesToFile: vi.fn<(bytes: Uint8Array, filename: string, type: string) => void>() }));
vi.mock("~/lib/download", () => ({ saveBytesToFile }));
vi.mock("~/lib/gm", () => ({ fetchBytesAsync: () => Promise.reject(new Error("offline")) }));

const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x04, 1, 2, 0xFF, 0xDA, 3, 4, 0xFF, 0xD9]);
const PRIVATE_BLOCK = "c2VjcmV0LXByaXZhdGUta2V5";
let kkey: string;

beforeAll(async () => {
	const pair = await crypto.subtle.generateKey(
		{ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
	const der = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
	const fingerprint = [...new Uint8Array(await crypto.subtle.digest("SHA-256", der))].map(b => b.toString(16).padStart(2, "0")).join("");
	kkey = [
		"KEIBLER-KEYPAIR-V1", "Algorithm: RSA-2048", "Created: 2026-07-09T12:34:56.0000000+00:00",
		`Fingerprint-SHA256: ${fingerprint}`, "KDF: PBKDF2-SHA256", "KDF-Iterations: 600000", "KDF-Salt: AAAA",
		"ENC: AES-256-GCM", "Nonce: AAAA", "Tag: AAAA", "",
		"-----BEGIN PUBLIC KEY-----", btoa(String.fromCharCode(...der)), "-----END PUBLIC KEY-----",
		"-----BEGIN KEIBLER ENCRYPTED PRIVATE KEY-----", PRIVATE_BLOCK, "-----END KEIBLER ENCRYPTED PRIVATE KEY-----", "",
	].join("\r\n");
});

beforeEach(() => localStorage.clear());

describe("EncryptionSettings", () => {
	it("stores only the public key, with encryption off", async () => {
		const settings = new EncryptionSettings("app");
		await settings.loadKeyAsync(`\n${kkey}`);
		expect(settings.enabled).toBe(false);
		expect(settings.key?.fingerprint).toMatch(/^[0-9A-F]{64}$/);
		expect(JSON.stringify({ ...localStorage })).not.toContain(PRIVATE_BLOCK);
	});

	it("keeps the old key when given something that isn't a key file", async () => {
		const settings = new EncryptionSettings("app");
		await settings.loadKeyAsync(kkey);
		settings.setEnabled(true);
		await expect(settings.loadKeyAsync("hello")).rejects.toThrow("invalid .kkey file");
		expect(settings.enabled).toBe(true);
		expect(settings.key).toBeDefined();
	});

	it("remembers the toggle and failures across page loads, until cleared", async () => {
		const settings = new EncryptionSettings("app");
		await settings.loadKeyAsync(kkey);
		settings.setEnabled(true);
		settings.addFailure({ filename: "a.jpg", reason: "nope" });
		const reloaded = new EncryptionSettings("app");
		expect(reloaded.enabled).toBe(true);
		expect(reloaded.failures).toEqual([{ filename: "a.jpg", reason: "nope" }]);
		reloaded.clearFailures();
		expect(new EncryptionSettings("app").failures).toEqual([]);
	});
});

describe("downloads and panel", () => {
	const settings = (): EncryptionSettings => encryption;
	let encryption: EncryptionSettings;
	let store: ReferenceStore;
	const siteClick = vi.fn();
	let fetched: Uint8Array | undefined;

	beforeAll(() => {
		// stands in for the browser's own download
		HTMLAnchorElement.prototype.click = siteClick;
		vi.stubGlobal("fetch", () => fetched ? Promise.resolve(new Response(fetched as BodyInit)) : Promise.reject(new Error("offline")));
		// hooked once; the hooks see whatever the variables hold for the current test
		hookDownloads(window, "app", { get hasMetadata() { return store.hasMetadata; }, get items() { return store.items; }, get tags() { return store.tags; } } as ReferenceStore, {
			get enabled() { return settings().enabled; },
			publicKeyAsync: () => settings().publicKeyAsync(),
			addFailure: f => settings().addFailure(f),
		} as EncryptionSettings);
	});

	beforeEach(async () => {
		encryption = new EncryptionSettings("app");
		await encryption.loadKeyAsync(kkey);
		encryption.setEnabled(true);
		store = new ReferenceStore("app");
		fetched = jpeg;
		siteClick.mockClear();
		saveBytesToFile.mockClear();
	});

	const download = (filename: string): void => {
		const a = document.createElement("a");
		a.href = "https://example.com/x";
		a.download = filename;
		a.click();
	};

	it("saves an image as .kenc even with no tags listed", async () => {
		download("a.jpg");
		await vi.waitFor(() => expect(saveBytesToFile).toHaveBeenCalledOnce());
		const [bytes, filename] = saveBytesToFile.mock.calls[0];
		expect(filename).toMatch(/\.kenc$/);
		expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("KENC");
		expect(siteClick).not.toHaveBeenCalled();
	});

	it("also catches a click event sent to a link that isn't on the page", async () => {
		const a = document.createElement("a");
		a.href = "https://example.com/x";
		a.download = "a.jpg";
		a.dispatchEvent(new MouseEvent("click"));
		await vi.waitFor(() => expect(saveBytesToFile).toHaveBeenCalledOnce());
		expect(saveBytesToFile.mock.calls[0][1]).toMatch(/\.kenc$/);
	});

	it("downloads other files normally", async () => {
		download("movie.mp4");
		expect(siteClick).toHaveBeenCalledOnce();
		// not recognizable from the name, so judged by its contents
		fetched = new Uint8Array([1, 2, 3]);
		download("data.bin");
		await vi.waitFor(() => expect(saveBytesToFile).toHaveBeenCalledOnce());
		expect(saveBytesToFile.mock.calls[0].slice(0, 2)).toEqual([fetched, "data.bin"]);
		expect(encryption.failures).toEqual([]);
	});

	it("saves nothing and records a failure when an image can't be encrypted", async () => {
		localStorage.setItem("app.publicKey", JSON.stringify({ der: "AAAA", fingerprint: "AAAA" })); // a damaged key
		download("a.png.jpg");
		await vi.waitFor(() => expect(encryption.failures).toHaveLength(1));
		fetched = undefined;
		download("b.webp");
		await vi.waitFor(() => expect(encryption.failures).toHaveLength(2));
		expect(encryption.failures.map(f => f.reason.split(":")[0])).toEqual(["could not encrypt it", "could not fetch it"]);
		expect(saveBytesToFile).not.toHaveBeenCalled();
		expect(siteClick).not.toHaveBeenCalled();
	});

	it("leaves downloads alone when encryption is off and nothing is listed", () => {
		encryption.setEnabled(false);
		download("a.jpg");
		expect(siteClick).toHaveBeenCalledOnce();
		expect(saveBytesToFile).not.toHaveBeenCalled();
	});

	it("downloads normally when the key is gone, even if encryption was on", () => {
		localStorage.removeItem("app.publicKey");
		expect(encryption.enabled).toBe(false);
		download("a.jpg");
		expect(siteClick).toHaveBeenCalledOnce();
		expect(saveBytesToFile).not.toHaveBeenCalled();
		expect(encryption.failures).toEqual([]);
	});

	it("shows the toggle and failures, which stay through \"clear\" until dismissed", () => {
		showPanel("app", store, encryption);
		const panel = document.getElementById("tagging-panel")!;
		const button = (text: string) => [...panel.querySelectorAll("button")].find(b => b.textContent === text)!;
		const toggle = () => panel.querySelector<HTMLButtonElement>(".hdr .encrypt")!;
		expect(panel.querySelector(".hdr")!.firstElementChild).toBe(toggle());
		expect(getComputedStyle(toggle().querySelector("img")!).width).toBe("28px");
		expect(panel.textContent).not.toContain(encryption.key!.fingerprint.slice(0, 8));
		expect(toggle().title).toBe(`encrypt download with key: ${encryption.key!.fingerprint.slice(0, 8)}`);
		toggle().dispatchEvent(new MouseEvent("click"));
		expect(encryption.enabled).toBe(false);
		expect(toggle().title).toBe("toggle encryption");
		expect(toggle().classList.contains("off")).toBe(true);
		toggle().dispatchEvent(new MouseEvent("click"));
		expect(encryption.enabled).toBe(true);
		expect(toggle().querySelector("img")!.getAttribute("src")).toContain("data:image/svg+xml,%3Csvg");

		encryption.addFailure({ filename: "a.jpg", reason: "nope" });
		store.addTag("who: Bob");
		button("clear").dispatchEvent(new MouseEvent("click"));
		expect(panel.querySelector(".failures")?.textContent).toContain("a.jpg — nope");
		button("dismiss").dispatchEvent(new MouseEvent("click"));
		expect(panel.querySelector(".failures")).toBeNull();

		expect([...panel.querySelectorAll("button")].map(b => b.textContent).join(" ")).not.toContain("key");
		encryption.removeKey();
		expect(toggle()).toBeNull();
		panel.remove();
	});

	it("lists filenames and tags together, newest at the bottom", () => {
		showPanel("app", store, encryption);
		const panel = document.getElementById("tagging-panel")!;
		store.addTag("who: Bob");
		store.toggleLock(store.tags[0].id);
		store.addReference("one.jpg", jpeg);
		store.addTag("place: rome");
		expect([...panel.querySelectorAll(".name")].map(x => x.textContent)).toEqual(["who: Bob", "one", "place: rome"]);
		panel.remove();
	});

	it("comes back when the page removes it or its styles", () => {
		vi.useFakeTimers();
		const dispose = showPanel("app", store, encryption);
		const panel = document.getElementById("tagging-panel")!;
		const style = [...document.head.querySelectorAll("style")].at(-1)!;
		document.body.innerHTML = "";
		style.remove();
		vi.advanceTimersByTime(1000);
		expect(panel.isConnected).toBe(true);
		expect(style.isConnected).toBe(true);
		dispose();
		vi.advanceTimersByTime(1000);
		expect(panel.isConnected).toBe(false);
		vi.useRealTimers();
	});

	it("offers loading, replacing and removing the key from the Tampermonkey menu", async () => {
		const menu = new Map<number, { caption: string; run: () => void }>();
		let nextId = 0;
		vi.stubGlobal("GM_registerMenuCommand", (caption: string, run: () => void) => (menu.set(++nextId, { caption, run }), nextId));
		vi.stubGlobal("GM_unregisterMenuCommand", (id: number) => menu.delete(id));
		const captions = (): string[] => [...menu.values()].map(x => x.caption);
		const pick = (caption: string): void => [...menu.values()].find(x => x.caption === caption)!.run();

		registerKeyMenu("app", encryption);
		expect(captions()).toEqual(["Replace encryption key", "Remove encryption key"]);
		pick("Remove encryption key");
		expect(encryption.key).toBeUndefined();
		expect(captions()).toEqual(["Load encryption key"]);

		siteClick.mockClear();
		pick("Load encryption key");
		const dialog = (): HTMLElement | null => document.getElementById("tagging-key-dialog");
		const loadPasted = (text: string): void => {
			const box = dialog()!.querySelector("textarea")!;
			box.value = text;
			box.dispatchEvent(new Event("input"));
			[...dialog()!.querySelectorAll("button")].find(b => b.textContent === "load pasted text")!.dispatchEvent(new MouseEvent("click"));
		};
		expect(dialog()!.querySelector("input[type=file]")).not.toBeNull();
		loadPasted("hello");
		await vi.waitFor(() => expect(dialog()!.querySelector(".error")!.textContent).toContain("invalid .kkey file"));
		loadPasted(kkey);
		await vi.waitFor(() => expect(dialog()).toBeNull());
		expect(captions()).toEqual(["Replace encryption key", "Remove encryption key"]);
	});
});
