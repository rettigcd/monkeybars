// The black list and white list, kept in Tampermonkey storage so the site can't clear them.
import { mediaKey, type MediaEntry } from "./media-record";

declare function GM_getValue<T>(name: string, defaultValue: T): T;
declare function GM_setValue(name: string, value: unknown): void;

export type ListName = "black" | "white";

export type Lists = Record<ListName, MediaEntry[]>;

// Named before videos were added; renaming it would lose what's already saved.
const storageKey = "imageLists";
const ignoreKey = "ignoreMarks";

export class MediaLists {
	private lists!: Lists;
	private index!: Record<ListName, Set<string>>;
	// Set to see what the hide rule does by itself. The lists are kept.
	isIgnoringMarks = false;

	constructor() {
		this.reload();
	}

	// Picks up changes made in other tabs.
	reload(): void {
		this.isIgnoringMarks = GM_getValue(ignoreKey, false);
		this.lists = GM_getValue<Lists>(storageKey, { black: [], white: [] });
		// saved addresses may predate a change in how they are normalized
		for (const entry of [...this.lists.black, ...this.lists.white])
			entry.keys = entry.keys.map(key => key.startsWith("http") ? mediaKey(key, key) ?? key : key);
		this.reindex();
	}

	toggleIgnoringMarks(): void {
		this.isIgnoringMarks = !this.isIgnoringMarks;
		GM_setValue(ignoreKey, this.isIgnoringMarks);
	}

	find(keys: string[]): ListName | undefined {
		if (this.isIgnoringMarks)
			return undefined;
		return (["white", "black"] as const).find(name => keys.some(key => this.index[name].has(key)));
	}

	// An item is on at most one list.
	add(name: ListName, entry: MediaEntry): void {
		this.reload();
		this.drop(entry.keys);
		this.lists[name].push(entry);
		this.save();
	}

	remove(keys: string[]): void {
		this.reload();
		this.drop(keys);
		this.save();
	}

	toJson(): string {
		return JSON.stringify(this.lists, null, "\t");
	}

	private drop(keys: string[]): void {
		for (const name of ["black", "white"] as const)
			this.lists[name] = this.lists[name].filter(entry => !entry.keys.some(key => keys.includes(key)));
	}

	private save(): void {
		GM_setValue(storageKey, this.lists);
		this.reindex();
	}

	private reindex(): void {
		const keysOf = (entries: MediaEntry[]) => new Set(entries.flatMap(entry => entry.keys));
		this.index = { black: keysOf(this.lists.black), white: keysOf(this.lists.white) };
	}
}
