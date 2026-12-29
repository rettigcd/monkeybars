import { $ } from "~/lib/dom3";
import { injectStyle } from "~/lib/styles";
import { baseName, type ReferenceStore, shortName, tagKey } from "./reference";

const POS_KEY = "firefly.panelPos";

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
function makeDraggable(box: HTMLElement): void {
	try {
		const saved = JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as { left: number; top: number } | null;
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
			try { localStorage.setItem(POS_KEY, JSON.stringify({ left: box.offsetLeft, top: box.offsetTop })); }
			catch { /* position just isn't remembered */ }
		};
		box.addEventListener("pointermove", move);
		box.addEventListener("pointerup", up);
		box.addEventListener("pointercancel", up);
	});
}

// Small box in the corner listing what the next download will embed: references (tick to include),
// hand-typed tags, and a box to add more tags.
export function showPanel(store: ReferenceStore): void {
	injectStyle(`
		#ff-refs { position: fixed; right: 12px; bottom: 12px; z-index: 2147483647; max-width: 300px;
			background: #222; color: #eee; font: 12px sans-serif; border-radius: 6px; padding: 6px 8px; opacity: .92 }
		#ff-refs .hdr { cursor: move; user-select: none; touch-action: none }
		#ff-refs button { background: none; border: 0; color: #9cf; cursor: pointer; padding: 0 4px }
		#ff-refs .row { display: flex; align-items: center; gap: 6px }
		#ff-refs .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
		#ff-refs .tags { margin-left: 18px; color: #bbb; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
		#ff-refs input[type=text] { width: 100%; box-sizing: border-box; margin-top: 4px; background: #333; color: #eee; border: 1px solid #555; border-radius: 3px }
	`);
	const box = $("div").attr("id", "ff-refs").appendTo(document.body);
	makeDraggable(box.el);
	let pending = ""; // survives re-renders so typing isn't lost when something changes

	const add = (): void => {
		// clear first: adding re-renders the panel, which builds the input from `pending`
		const text = pending;
		pending = "";
		if (!store.addManualTag(text))
			pending = text; // nothing was added (so nothing re-rendered): keep what was typed
	};

	const render = (): void => {
		const { items, manualTags } = store;
		const input = $("input").attr("type", "text").attr("placeholder", "add tag  (group: value)")
			.do(el => { el.value = pending; })
			.on("input", function () { pending = this.value; })
			.on("keydown", e => { e.stopPropagation(); if (e.key === "Enter") add(); }, true);
		// the page has its own keyboard shortcuts; typing here must not trigger them
		input.on("keyup", e => e.stopPropagation(), true).on("keypress", e => e.stopPropagation(), true);

		box.html("").withChildren(
			$("div").addClass("hdr").css({ fontWeight: "bold" }).withChildren(
				items.length || manualTags.length ? `Firefly metadata (${store.activeItems.length}/${items.length} refs)` : "Firefly refs: none yet",
				(items.length > 0 || manualTags.length > 0) && $("button").txt("clear all").on("click", () => store.clear()),
			),
			...items.map(r => $("div").css({ opacity: r.enabled ? "1" : ".5" }).withChildren(
				$("div").addClass("row").withChildren(
					$("input").attr("type", "checkbox").do(el => { el.checked = r.enabled; })
						.on("change", function () { store.setEnabled(r.id, this.checked); }),
					$("span").addClass("name").txt(shortName(baseName(r.filename))).attr("title", r.filename),
					$("button").txt("×").on("click", () => store.remove(r.id)),
				),
				...Object.entries(r.tags).flatMap(([group, values]) => values.map(v => {
					const text = `${group}: ${typeof v === "string" ? v : v.v}`;
					const on = !r.off.includes(tagKey(group, v));
					return $("div").addClass("row", "tags").css({ opacity: on && r.enabled ? "1" : ".5" }).withChildren(
						$("input").attr("type", "checkbox").do(el => { el.checked = on; })
							.on("change", function () { store.setTagEnabled(r.id, group, v, this.checked); }),
						$("span").addClass("name").txt(text).attr("title", text),
					);
				})),
			)),
			...manualTags.map(t => $("div").addClass("row").css({ opacity: t.enabled ? "1" : ".5" }).withChildren(
				$("input").attr("type", "checkbox").do(el => { el.checked = t.enabled; })
					.on("change", function () { store.setManualTagEnabled(t.id, this.checked); }),
				$("span").addClass("name").txt(`${t.key}: ${t.value}`).attr("title", `${t.key}: ${t.value}`),
				$("button").txt("×").on("click", () => store.removeManualTag(t.id)),
			)),
			input,
		);
	};
	store.onChange(render);
	render();
}
