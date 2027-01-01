// Loading, replacing and removing the encryption key, from the Tampermonkey menu.
// The script needs: @grant GM_registerMenuCommand and GM_unregisterMenuCommand.
// A menu command can't open a file chooser itself, so loading shows a dialog with one, and a box to paste into.
import { con } from "~/lib/console";
import { $ } from "~/lib/dom3";
import { injectStyle } from "~/lib/styles";
import type { EncryptionSettings } from "./encryption-settings";

declare function GM_registerMenuCommand(caption: string, onClick: () => void): number | string;
declare function GM_unregisterMenuCommand(id: number | string): void;

const DIALOG_ID = "tagging-key-dialog";

export function showKeyDialog(encryption: EncryptionSettings): void {
	if (document.getElementById(DIALOG_ID))
		return;

	const style = injectStyle(`
		#${DIALOG_ID} { position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.5) }
		#${DIALOG_ID} .box { width: 420px; max-width: 90vw; background: #222; color: #eee; font: 13px sans-serif; border-radius: 6px; padding: 12px }
		#${DIALOG_ID} .title { font-weight: bold; margin-bottom: 8px }
		#${DIALOG_ID} input, #${DIALOG_ID} textarea { display: block; width: 100%; box-sizing: border-box; margin: 4px 0 8px; color: #eee }
		#${DIALOG_ID} textarea { height: 140px; background: #333; border: 1px solid #555; border-radius: 3px; font: 11px monospace }
		#${DIALOG_ID} button { background: #2c3e5c; border: 0; border-radius: 3px; color: #eee; cursor: pointer; padding: 4px 10px; margin-right: 6px }
		#${DIALOG_ID} .error { color: #f88; margin-bottom: 8px; overflow-wrap: anywhere }
	`);

	let keyText = "";
	const overlay = $("div").attr("id", DIALOG_ID);
	const error = $("div").addClass("error");
	const close = (): void => {
		overlay.el.remove();
		style.remove();
	};
	const load = async (text: string): Promise<void> => {
		try {
			await encryption.loadKeyAsync(text);
			close();
		}
		catch (err) {
			error.txt(err instanceof Error ? err.message : String(err));
		}
	};

	overlay.withChildren(
		$("div").addClass("box").withChildren(
			$("div").addClass("title").txt(encryption.key ? "Replace encryption key" : "Load encryption key"),
			$("div").txt("Choose a .kkey file:"),
			$("input").attr("type", "file").attr("accept", ".kkey")
				.on("change", function () {
					const file = this.files?.[0];
					if (file)
						void file.text().then(load);
				}),
			$("textarea").attr("placeholder", "…or paste its text here")
				.on("input", function () { keyText = this.value; }),
			error,
			$("button").txt("load pasted text").on("click", () => void load(keyText)),
			$("button").txt("cancel").on("click", close),
		),
	);

	// stops these from bubbling to the page's own keyboard shortcuts and paste handlers
	for (const type of ["keydown", "keyup", "keypress", "paste", "input", "change", "click"])
		overlay.el.addEventListener(type, e => e.stopPropagation());
	overlay.el.addEventListener("keydown", e => {
		if (e.key === "Escape")
			close();
	});

	overlay.appendTo(document.body);
	overlay.el.querySelector("textarea")!.focus();
}

// "load encryption key" without a key; "replace" and "remove" with one.
export function registerKeyMenu(appId: string, encryption: EncryptionSettings): void {
	if (typeof GM_registerMenuCommand !== "function" || typeof GM_unregisterMenuCommand !== "function") {
		con.print(`${appId}: no key menu; the script header needs @grant GM_registerMenuCommand and GM_unregisterMenuCommand`);
		return;
	}

	let ids: Array<number | string> = [];
	let shownForKey: boolean | undefined;

	const update = (): void => {
		const hasKey = encryption.key !== undefined;
		if (hasKey === shownForKey)
			return;
		shownForKey = hasKey;
		ids.forEach(id => GM_unregisterMenuCommand(id));
		const open = (): void => showKeyDialog(encryption);
		ids = hasKey
			? [
				GM_registerMenuCommand("Replace encryption key", open),
				GM_registerMenuCommand("Remove encryption key", () => encryption.removeKey()),
			]
			: [GM_registerMenuCommand("Load encryption key", open)];
	};

	encryption.onChange(update);
	update();
}
