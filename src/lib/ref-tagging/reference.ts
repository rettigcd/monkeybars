import { cleanTags, type KeiblerTagValue, readImageMetadata } from "~/lib/image-metadata";

// What we remember about one reference image the user added to the site.
export type Reference = {
	id: number;
	filename: string;
	enabled: boolean; // only enabled references are named in downloads
};

// A tag added to every download while enabled: typed in by hand, or copied from a reference image.
// It stays when the reference it came from is removed.
export type Tag = { id: number; key: string; value: string; enabled: boolean };

// An embedded value may carry a rectangle locating it in that image. It doesn't apply to the results, so only the text is kept.
const tagText = (value: KeiblerTagValue): string => typeof value === "string" ? value : value.v;

// What versions before the single tag list saved: each reference held its own tags, "off" naming the unticked ones.
type SavedReference = Reference & { tags?: Record<string, KeiblerTagValue[]>; off?: string[] };
type Saved = { items?: SavedReference[]; manual?: Array<Omit<Tag, "value"> & { value: KeiblerTagValue }> };

const DEFAULT_KEY = "tag";

// "sunset photo.webp" -> "sunset photo"
export const baseName = (filename: string): string => filename.replace(/\.[A-Za-z0-9]{1,5}$/, "") || filename;

const MAX_DISPLAY = 40;

// Names over 40 characters are cut to 39 plus an ellipsis, so the result is 40 characters
export function shortName(name: string): string {
	return name.length > MAX_DISPLAY ? `${name.slice(0, MAX_DISPLAY - 1)}…` : name;
}

// "who: Bob" -> group "who", value "Bob"; no colon -> group "tag".
export function parseTag(text: string): { key: string; value: string } | undefined {
	const i = text.indexOf(":");
	const key = (i > 0 ? text.slice(0, i) : DEFAULT_KEY).trim();
	const value = (i > 0 ? text.slice(i + 1) : text).trim();
	return key && value ? { key, value } : undefined;
}

// The references and tags the next download will embed; kept in localStorage so they survive a page reload.
export class ReferenceStore {
	private _items: Reference[] = [];
	private _tags: Tag[] = [];
	private _nextId = 1;
	private readonly _listeners: Array<() => void> = [];
	private readonly _storageKey: string;

	constructor(appId: string, private readonly storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
		this._storageKey = `${appId}.references`;
		try {
			this.restore(JSON.parse(this.storage.getItem(this._storageKey) ?? "null") as Saved | null);
		}
		catch { /* unreadable saved state: start empty */ }
	}

	get items(): readonly Reference[] { return this._items; }
	get tags(): readonly Tag[] { return this._tags; }
	get activeItems(): Reference[] { return this._items.filter(x => x.enabled); }
	get activeTags(): Tag[] { return this._tags.filter(x => x.enabled); }
	get hasMetadata(): boolean { return this.activeItems.length > 0 || this.activeTags.length > 0; }

	onChange(listener: () => void): void { this._listeners.push(listener); }

	// Also copies the Keibler tags embedded in the image (JPEG, PNG or WebP) into the tag list.
	addReference(filename: string, bytes: Uint8Array): Reference {
		const ref = { id: this._nextId++, filename, enabled: true };
		this._items.push(ref);
		for (const [key, values] of Object.entries(cleanTags(readImageMetadata(bytes)?.tags ?? {})))
			for (const value of values)
				this.merge(key, tagText(value));
		this.changed();
		return ref;
	}

	setEnabled(id: number, enabled: boolean): void {
		const ref = this._items.find(x => x.id === id);
		if (ref)
			ref.enabled = enabled;
		this.changed();
	}

	remove(id: number): void {
		this._items = this._items.filter(x => x.id !== id);
		this.changed();
	}

	// Typing a tag that's already listed ticks it rather than adding it again.
	addTag(text: string): boolean {
		const tag = parseTag(text);
		if (!tag)
			return false;
		this.merge(tag.key, tag.value).enabled = true;
		this.changed();
		return true;
	}

	setTagEnabled(id: number, enabled: boolean): void {
		const tag = this._tags.find(x => x.id === id);
		if (tag)
			tag.enabled = enabled;
		this.changed();
	}

	removeTag(id: number): void {
		this._tags = this._tags.filter(x => x.id !== id);
		this.changed();
	}

	clear(): void {
		this._items = [];
		this._tags = [];
		this.changed();
	}

	// The tag with this group and text, added if there isn't one yet.
	private merge(key: string, value: string, enabled = true): Tag {
		let tag = this._tags.find(x => x.key === key && x.value === value);
		if (!tag) {
			tag = { id: this._nextId++, key, value, enabled };
			this._tags.push(tag);
		}
		return tag;
	}

	private restore(saved: Saved | null): void {
		const items = saved?.items ?? [];
		const manual = saved?.manual ?? [];
		this._nextId = 1 + Math.max(0, ...items.map(x => x.id), ...manual.map(x => x.id));
		this._items = items.map(x => ({ id: x.id, filename: x.filename, enabled: x.enabled !== false }));
		this._tags = manual.map(x => ({ ...x, value: tagText(x.value), enabled: x.enabled !== false }));
		// move tags saved under a reference into the list, unticked if they wouldn't have been embedded
		for (const item of items)
			for (const [key, values] of Object.entries(cleanTags(item.tags ?? {})))
				for (const value of values) {
					const enabled = item.enabled !== false && !item.off?.includes(JSON.stringify([key, value]));
					const tag = this.merge(key, tagText(value), enabled);
					tag.enabled ||= enabled;
				}
	}

	private changed(): void {
		try { this.storage.setItem(this._storageKey, JSON.stringify({ items: this._items, manual: this._tags })); }
		catch { /* storage full or blocked: still works for this page */ }
		this._listeners.forEach(l => l());
	}
}
