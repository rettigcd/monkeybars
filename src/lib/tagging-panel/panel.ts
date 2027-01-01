import { con } from "~/lib/console";
import { $ } from "~/lib/dom3";
import { injectStyle } from "~/lib/styles";
import encryptSvg from "../../../images/encrypt-gold.svg";
import type { EncryptionSettings, StoredKey } from "./encryption-settings";
import { baseName, type ReferenceStore, shortName } from "./reference";

// Keeps at least part of the box on screen
function place(box: HTMLElement, left: number, top: number): void {
	const maxLeft = Math.max(0, window.innerWidth - 60);
	const maxTop = Math.max(0, window.innerHeight - 30);
	box.style.left = `${Math.min(Math.max(0, left), maxLeft)}px`;
	box.style.top = `${Math.min(Math.max(0, top), maxTop)}px`;
	box.style.right = "auto";
	box.style.bottom = "auto";
}

// Drag the box by its header (not the buttons in it); the position is remembered across page loads.
function makeDraggable(box: HTMLElement, posKey: string): void {
	try {
		const saved = JSON.parse(localStorage.getItem(posKey) ?? "null") as { left: number; top: number } | null;
		if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top))
			place(box, saved.left, saved.top);
	}
	catch { /* ignore unreadable saved position */ }

	box.addEventListener("pointerdown", e => {
		const target = e.target as Element;
		if (e.button !== 0 || !target.closest(".hdr") || target.closest("button"))
			return;
		const rect = box.getBoundingClientRect();
		const dx = e.clientX - rect.left;
		const dy = e.clientY - rect.top;
		box.setPointerCapture(e.pointerId);
		e.preventDefault();

		const move = (m: PointerEvent): void => place(box, m.clientX - dx, m.clientY - dy);
		const up = (): void => {
			box.removeEventListener("pointermove", move);
			box.removeEventListener("pointerup", up);
			box.removeEventListener("pointercancel", up);
			try { localStorage.setItem(posKey, JSON.stringify({ left: box.offsetLeft, top: box.offsetTop })); }
			catch { /* position just isn't remembered */ }
		};
		box.addEventListener("pointermove", move);
		box.addEventListener("pointerup", up);
		box.addEventListener("pointercancel", up);
	});
}

// Small box in the corner listing what the next download will embed: references and tags (hand-typed or
// from references), each with a padlock that protects it from removal, and a box to add more tags.
// The title bar starts with the encrypt toggle, and any downloads that failed to
// encrypt are listed under it. The key itself is loaded from the Tampermonkey menu (key-menu).
// Returns a function that takes the panel away again.
export function showPanel(appId: string, store: ReferenceStore, encryption: EncryptionSettings): () => void {
	const style = injectStyle(`
		#tagging-panel { position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; max-width: 300px;
			background: #222; color: #eee; font: 12px sans-serif; border-radius: 6px; padding: 6px 8px; opacity: .92 }
		#tagging-panel .hdr { cursor: move; user-select: none; touch-action: none; margin: -6px -8px 4px; padding: 6px 8px; background: #2c3e5c; border-radius: 6px 6px 0 0 }
		#tagging-panel button { background: none; border: 0; color: #9cf; cursor: pointer; padding: 0 4px }
		#tagging-panel .row { display: flex; align-items: center; gap: 6px }
		#tagging-panel .lock.off { opacity: .35; filter: grayscale(1) }
		#tagging-panel .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
		#tagging-panel input[type=text] { width: 100%; box-sizing: border-box; margin-top: 4px; background: #333; color: #eee; border: 1px solid #555; border-radius: 3px }
		#tagging-panel .hdr.failed { background: #a31515 }
		#tagging-panel .failures { background: #5c1a1a; border: 1px solid #e55; border-radius: 3px; padding: 4px 6px; margin-bottom: 4px; max-height: 120px; overflow: auto; overflow-wrap: anywhere }
		#tagging-panel .failures button { color: #fff; text-decoration: underline; padding: 0 }
		#tagging-panel .encrypt { padding: 0; vertical-align: middle }
		#tagging-panel .encrypt img { display: block; width: 28px; height: 28px }
		#tagging-panel .encrypt.off img { filter: grayscale(1); opacity: .45 }
	`);
	const box = $("div").attr("id", "tagging-panel").appendTo(document.body);
	makeDraggable(box.el, `${appId}.panelPos`);
	let pending = ""; // survives re-renders so typing isn't lost when something changes

	const add = (): void => {
		// clear first: adding re-renders the panel, which builds the input from `pending`
		const text = pending;
		pending = "";
		if (!store.addTag(text))
			pending = text; // nothing was added (so nothing re-rendered): keep what was typed
	};

	const padlock = (id: number, locked: boolean) => $("button").addClass("lock", locked ? "on" : "off").txt(locked ? "🔒" : "🔓")
		.attr("title", locked ? "Locked: unlock to remove it" : "Unlocked: × or \"clear\" removes it")
		.on("click", () => store.toggleLock(id));

	const failureList = () => $("div").addClass("failures").withChildren(
		$("div").css({ fontWeight: "bold" }).txt("⚠ NOT saved (encryption failed):"),
		...encryption.failures.map(f => $("div").txt(`${f.filename} — ${f.reason}`)),
		$("button").txt("dismiss").on("click", () => encryption.clearFailures()),
	);

	// shown only when there is a key
	const encryptToggle = (key: StoredKey) => {
		const on = encryption.enabled;
		return $("button").addClass("encrypt", on ? "on" : "off")
			.attr("title", on ? `encrypt download with key: ${key.fingerprint.slice(0, 8)}` : "toggle encryption")
			.on("click", () => encryption.setEnabled(!on))
			.withChildren($("img").attr("src", `data:image/svg+xml,${encodeURIComponent(encryptSvg)}`).attr("alt", "encrypt"));
	};

	const render = (): void => {
		const { items, tags } = store;
		const input = $("input").attr("type", "text").attr("placeholder", "add tag  (group: value)")
			.do(el => { el.value = pending; })
			.on("input", function () { pending = this.value; })
			.on("keydown", e => { e.stopPropagation(); if (e.key === "Enter") add(); }, true);
		// the page has its own keyboard shortcuts; typing here must not trigger them
		input.on("keyup", e => e.stopPropagation(), true).on("keypress", e => e.stopPropagation(), true);

		const failed = encryption.failures.length > 0;
		const key = encryption.key;
		box.html("").withChildren(
			$("div").addClass("hdr", failed ? "failed" : "ok").css({ fontWeight: "bold" }).withChildren(
				key && encryptToggle(key),
				"Download Tags",
				(items.length > 0 || tags.length > 0) && $("button").txt("clear").on("click", () => store.clear()),
			),
			failed && failureList(),
			// one list in the order added (ids are shared and only go up), so new entries land at the bottom
			...[
				...items.map(r => ({ ...r, text: shortName(baseName(r.filename)), title: r.filename, remove: () => store.remove(r.id) })),
				...tags.map(t => ({ ...t, text: `${t.key}: ${t.value}`, title: `${t.key}: ${t.value}`, remove: () => store.removeTag(t.id) })),
			].sort((x, y) => x.id - y.id).map(entry => $("div").addClass("row").withChildren(
				padlock(entry.id, entry.locked),
				$("span").addClass("name").txt(entry.text).attr("title", entry.title),
				!entry.locked && $("button").txt("×").on("click", entry.remove),
			)),
			input,
		);
	};
	store.onChange(render);
	encryption.onChange(render);
	render();

	// A site that rebuilds its page after we've added to it takes the panel (or its styles) with it: put them back.
	const keeper = setInterval(() => {
		if (box.el.isConnected && style.isConnected)
			return;
		con.print(`${appId}: the page removed the tagging panel; adding it again`);
		if (!style.isConnected)
			document.head.appendChild(style);
		if (!box.el.isConnected)
			document.body.appendChild(box.el);
	}, 1000);

	return () => {
		clearInterval(keeper);
		box.el.remove();
		style.remove();
	};
}
