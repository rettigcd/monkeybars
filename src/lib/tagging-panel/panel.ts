import { $ } from "~/lib/dom3";
import { injectStyle } from "~/lib/styles";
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
// from references), each with a padlock that keeps it through "clear", and a box to add more tags.
export function showPanel(appId: string, store: ReferenceStore): void {
	injectStyle(`
		#tagging-panel { position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; max-width: 300px;
			background: #222; color: #eee; font: 12px sans-serif; border-radius: 6px; padding: 6px 8px; opacity: .92 }
		#tagging-panel .hdr { cursor: move; user-select: none; touch-action: none; margin: -6px -8px 4px; padding: 6px 8px; background: #2c3e5c; border-radius: 6px 6px 0 0 }
		#tagging-panel button { background: none; border: 0; color: #9cf; cursor: pointer; padding: 0 4px }
		#tagging-panel .row { display: flex; align-items: center; gap: 6px }
		#tagging-panel .lock.off { opacity: .35; filter: grayscale(1) }
		#tagging-panel .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
		#tagging-panel input[type=text] { width: 100%; box-sizing: border-box; margin-top: 4px; background: #333; color: #eee; border: 1px solid #555; border-radius: 3px }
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
		.attr("title", locked ? "Locked: \"clear\" keeps it" : "Unlocked: \"clear\" removes it")
		.on("click", () => store.toggleLock(id));

	const render = (): void => {
		const { items, tags } = store;
		const input = $("input").attr("type", "text").attr("placeholder", "add tag  (group: value)")
			.do(el => { el.value = pending; })
			.on("input", function () { pending = this.value; })
			.on("keydown", e => { e.stopPropagation(); if (e.key === "Enter") add(); }, true);
		// the page has its own keyboard shortcuts; typing here must not trigger them
		input.on("keyup", e => e.stopPropagation(), true).on("keypress", e => e.stopPropagation(), true);

		box.html("").withChildren(
			$("div").addClass("hdr").css({ fontWeight: "bold" }).withChildren(
				"Download Tags",
				(items.length > 0 || tags.length > 0) && $("button").txt("clear").on("click", () => store.clear()),
			),
			...items.map(r => $("div").addClass("row").withChildren(
				padlock(r.id, r.locked),
				$("span").addClass("name").txt(shortName(baseName(r.filename))).attr("title", r.filename),
				$("button").txt("×").on("click", () => store.remove(r.id)),
			)),
			...tags.map(t => {
				const text = `${t.key}: ${t.value}`;
				return $("div").addClass("row").withChildren(
					padlock(t.id, t.locked),
					$("span").addClass("name").txt(text).attr("title", text),
					$("button").txt("×").on("click", () => store.removeTag(t.id)),
				);
			}),
			input,
		);
	};
	store.onChange(render);
	render();
}
