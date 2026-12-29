import { con } from "~/lib/console";
import type { ReferenceStore } from "./reference";

async function addFiles(store: ReferenceStore, files: Iterable<File> | null | undefined): Promise<void> {
	for (const file of files ?? []) {
		if (!file.type.startsWith("image/"))
			continue;
		try {
			const ref = store.addReference(file.name, new Uint8Array(await file.arrayBuffer()));
			con.print(`firefly: reference added: ${ref.filename}`, ref.tags);
		}
		catch (err) {
			con.print(`firefly: could not read reference ${file.name}`, err);
		}
	}
}

// Watches every way a local image can reach Firefly: file pickers, drag & drop and paste.
// Reading a File does not consume it, so the page still gets the image untouched.
export function captureReferences(win: Window & typeof globalThis, store: ReferenceStore): void {
	const doc = win.document;
	const watched = new WeakSet<EventTarget>();

	const onChange = (e: Event): void => {
		const t = e.target;
		if (!(t instanceof win.HTMLInputElement) || t.type !== "file")
			return;
		con.print(`firefly: file input change (${t.files?.length ?? 0} file(s))`);
		void addFiles(store, t.files ? [...t.files] : []);
	};
	// "change" is not composed, so it never leaves a shadow root: listen inside each root and on each input
	const watch = (target: EventTarget): void => {
		if (watched.has(target))
			return;
		watched.add(target);
		target.addEventListener("change", onChange, true);
	};

	watch(doc);

	// Adobe's UI is built from web components: file inputs usually live inside shadow roots.
	const origAttachShadow = win.Element.prototype.attachShadow;
	win.Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit): ShadowRoot {
		const root = origAttachShadow.call(this, init);
		watch(root);
		return root;
	};

	// Inputs the page creates detached and click()s.
	const origClick = win.HTMLInputElement.prototype.click;
	win.HTMLInputElement.prototype.click = function (this: HTMLInputElement): void {
		if (this.type === "file")
			watch(this);
		return origClick.call(this);
	};

	const onDrop = (e: DragEvent): void => {
		const files = e.dataTransfer ? [...e.dataTransfer.files] : [];
		if (files.length)
			con.print(`firefly: drop (${files.length} file(s))`);
		void addFiles(store, files);
	};
	const onPaste = (e: ClipboardEvent): void => {
		const files = e.clipboardData ? [...e.clipboardData.files] : [];
		if (files.length)
			con.print(`firefly: paste (${files.length} file(s))`);
		void addFiles(store, files);
	};
	doc.addEventListener("drop", onDrop, true);
	doc.addEventListener("paste", onPaste, true);
}
