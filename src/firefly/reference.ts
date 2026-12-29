import { type KeiblerTagValue, readImageMetadata } from "~/lib/image-metadata";

// What we remember about one reference image the user added to Firefly.
export type Reference = {
	id: number;
	filename: string;
	tags: Record<string, KeiblerTagValue[]>; // Keibler tags already embedded in the image (JPEG, PNG or WebP)
	enabled: boolean; // only enabled references are embedded in downloads
	off: string[]; // tags (see tagKey) the user unticked; left out even when the reference is enabled
};

// Identifies one tag value within a reference
export const tagKey = (group: string, value: KeiblerTagValue): string => JSON.stringify([group, value]);

// The reference's embedded tags that are still ticked
export function activeTags(ref: Reference): Array<[string, KeiblerTagValue]> {
	return Object.entries(ref.tags).flatMap(([group, values]) =>
		values.filter(v => !ref.off.includes(tagKey(group, v))).map((v): [string, KeiblerTagValue] => [group, v]));
}

// A tag the user typed in by hand; added to every download while enabled.
export type ManualTag = { id: number; key: string; value: string; enabled: boolean };

const STORAGE_KEY = "firefly.references";
const DEFAULT_KEY = "tag";

// "sunset photo.webp" -> "sunset photo"
export const baseName = (filename: string): string => filename.replace(/\.[A-Za-z0-9]{1,5}$/, "") || filename;

const MAX_DISPLAY = 40;

// Names over 40 characters are cut to 39 plus an ellipsis, so the result is 40 characters
export function shortName(name: string): string {
	return name.length > MAX_DISPLAY ? `${name.slice(0, MAX_DISPLAY - 1)}…` : name;
}

export function makeReference(id: number, filename: string, bytes: Uint8Array): Reference {
	return { id, filename, tags: readImageMetadata(bytes)?.tags ?? {}, enabled: true, off: [] };
}

// "who: Bob" -> group "who", value "Bob"; no colon -> group "tag".
export function parseManualTag(text: string): { key: string; value: string } | undefined {
	const i = text.indexOf(":");
	const key = (i > 0 ? text.slice(0, i) : DEFAULT_KEY).trim();
	const value = (i > 0 ? text.slice(i + 1) : text).trim();
	return key && value ? { key, value } : undefined;
}

// The references and manual tags the next download will embed; kept in localStorage so they survive a page reload.
export class ReferenceStore {
	private _items: Reference[] = [];
	private _manual: ManualTag[] = [];
	private _nextId = 1;
	private readonly _listeners: Array<() => void> = [];

	constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
		try {
			const saved = JSON.parse(this.storage.getItem(STORAGE_KEY) ?? "null") as { items?: Reference[]; manual?: ManualTag[] } | null;
			this._items = (saved?.items ?? []).map(x => ({ ...x, enabled: x.enabled !== false, off: x.off ?? [] }));
			this._manual = (saved?.manual ?? []).map(x => ({ ...x, enabled: x.enabled !== false }));
			this._nextId = 1 + Math.max(0, ...this._items.map(x => x.id), ...this._manual.map(x => x.id));
		}
		catch { /* unreadable saved state: start empty */ }
	}

	get items(): readonly Reference[] { return this._items; }
	get manualTags(): readonly ManualTag[] { return this._manual; }
	get activeItems(): Reference[] { return this._items.filter(x => x.enabled); }
	get activeManualTags(): ManualTag[] { return this._manual.filter(x => x.enabled); }
	get hasMetadata(): boolean { return this.activeItems.length > 0 || this.activeManualTags.length > 0; }

	onChange(listener: () => void): void { this._listeners.push(listener); }

	addReference(filename: string, bytes: Uint8Array): Reference {
		const ref = makeReference(this._nextId++, filename, bytes);
		this._items.push(ref);
		this.changed();
		return ref;
	}

	setEnabled(id: number, enabled: boolean): void {
		const ref = this._items.find(x => x.id === id);
		if (ref)
			ref.enabled = enabled;
		this.changed();
	}

	setTagEnabled(id: number, group: string, value: KeiblerTagValue, enabled: boolean): void {
		const ref = this._items.find(x => x.id === id);
		if (ref) {
			const key = tagKey(group, value);
			ref.off = ref.off.filter(k => k !== key);
			if (!enabled)
				ref.off.push(key);
		}
		this.changed();
	}

	remove(id: number): void {
		this._items = this._items.filter(x => x.id !== id);
		this.changed();
	}

	addManualTag(text: string): boolean {
		const tag = parseManualTag(text);
		if (!tag)
			return false;
		this._manual.push({ id: this._nextId++, ...tag, enabled: true });
		this.changed();
		return true;
	}

	setManualTagEnabled(id: number, enabled: boolean): void {
		const tag = this._manual.find(x => x.id === id);
		if (tag)
			tag.enabled = enabled;
		this.changed();
	}

	removeManualTag(id: number): void {
		this._manual = this._manual.filter(x => x.id !== id);
		this.changed();
	}

	clear(): void {
		this._items = [];
		this._manual = [];
		this.changed();
	}

	private changed(): void {
		try { this.storage.setItem(STORAGE_KEY, JSON.stringify({ items: this._items, manual: this._manual })); }
		catch { /* storage full or blocked: still works for this page */ }
		this._listeners.forEach(l => l());
	}
}
