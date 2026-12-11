import { delayAsync } from "~/lib/async";
import { $, type ElementBuilder } from "~/lib/dom3";
import { type Employee, type EmployeeDirectory } from "./data-source";
import { downloadObjectURL } from "./download";
import { cachedPhotoAsync, fetchPhotoAsync, type PhotoResult, photoUrl } from "./photo";
import { newEmployeeIds } from "./roster";
import { type SortOrder, sortBy, sortOptions } from "./sort";
import { store } from "./store";
import { downloadEmployeeImageAsync } from "./ui";

const batchSize = 100;
const sortKey = "employeeSortOrder";

// Pop-over window with "scan new" and "show saved" galleries.
export function createPanel() {
	let directory: EmployeeDirectory | null = null;
	let savedView = false; // true while the gallery is showing the saved users
	let run = 0; // bumped to cancel whatever is currently filling the gallery
	const focus = new CardFocus();

	const openButton = button("Employees", () => setOpen(win.el.hidden !== false));
	openButton.css({ position: "fixed", top: "8px", right: "8px", zIndex: "100001" });

	const scanButton = button("", () => void scanAsync());
	const savedButton = button("Show saved users", () => void showSavedAsync());
	const sortSelect = $("select")
		.attr("title", "Order for saved users")
		.withChildren(...Object.entries(sortOptions).map(([value, label]) => $("option").attr("value", value).txt(label)));
	const remembered = localStorage[sortKey] as string | undefined;
	sortSelect.el.value = remembered && Object.hasOwn(sortOptions, remembered) ? remembered : "id";
	sortSelect.on("change", () => { localStorage[sortKey] = sortSelect.el.value; });
	const exportButton = button("Export saved data", exportSavedData);
	const closeButton = button("Close", () => setOpen(false)).css({ marginLeft: "auto" });
	const status = $("span").txt("Loading directory...");
	const gallery = $("div")
		.addClass("emp-gallery")
		.css({ overflow: "auto", flex: "1", display: "flex", flexWrap: "wrap", gap: "4px", alignContent: "flex-start" });

	scanButton.el.hidden = true;
	savedButton.el.disabled = true;

	const toolbar = $("div")
		.css({ display: "flex", gap: "8px", alignItems: "center", marginBottom: "8px" })
		.withChildren(scanButton, savedButton, sortSelect, exportButton, status, closeButton);

	// Layout lives on an inner element so that `hidden` on the window still hides it.
	const win = $("div")
		.addClass("emp-window")
		.css({
			position: "fixed", top: "40px", left: "5%", width: "90%", height: "85%", zIndex: "100000",
			background: "white", color: "black", border: "thin solid gray", boxShadow: "0 4px 20px rgba(0,0,0,0.4)",
		})
		.withChildren(
			$("div")
				.css({ display: "flex", flexDirection: "column", height: "100%", boxSizing: "border-box", padding: "8px" })
				.withChildren(toolbar, gallery)
		);
	win.el.hidden = true;

	document.body.append(openButton.el, win.el);

	// Ctrl+Delete: offers to un-save every employee scored 0.
	document.addEventListener("keydown", e => {
		if (win.el.hidden || e.key !== "Delete" || !e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
		if ((e.target as HTMLElement | null)?.closest("select, input, textarea")) return;
		e.preventDefault();
		unsaveZeroScores();
	});

	function unsaveZeroScores(): void {
		const zeros = store.employees.filter(x => x.score === 0).map(x => x.employeeId);
		if (zeros.length === 0) {
			status.txt("No saved employees have a score of 0.");
			return;
		}
		if (!confirm(`${zeros.length} saved employee(s) have a score of 0.\n\nUn-save all of them?`)) return;

		const removed = new Set(zeros);
		const cards = ([...gallery.el.children] as HTMLElement[]).filter(card => removed.has(card.dataset.id ?? ""));
		if (!focus.isEmpty) focus.moveOffRemoved(gallery.el, cards);
		store.unsave(zeros);
		for (const card of cards)
			if (savedView) card.remove();
			else card.querySelector(".emp-badge")?.remove(); // a scan card stays, but is no longer saved
		status.txt(`Un-saved ${zeros.length} employee(s).`);
	}

	// Left / right arrows move the focus one card and up / down one row; 0-9 score the focused card, then move on to the next.
	// Not while the user is using the sort dropdown or a text field.
	document.addEventListener("keydown", e => {
		if (win.el.hidden || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if ((e.target as HTMLElement | null)?.closest("select, input, textarea")) return;
		if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
			e.preventDefault();
			focus.move(gallery.el, e.key === "ArrowRight" ? 1 : -1);
		} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			focus.moveRow(gallery.el, e.key === "ArrowDown" ? 1 : -1);
		} else if (/^[0-9]$/.test(e.key) && focus.scoreCurrent(Number(e.key))) {
			e.preventDefault();
			focus.move(gallery.el, 1);
		}
	});

	function setOpen(open: boolean): void {
		win.el.hidden = !open;
		if (open) return;
		++run;
		gallery.el.replaceChildren();
		updateScanButton();
	}

	// Doesn't need the directory, so it works even if that failed to load.
	function exportSavedData(): void {
		const data = store.backupData();
		const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, "\t")], { type: "application/json" }));
		const now = new Date();
		const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0")).join("-");
		downloadObjectURL(url, `employee_scan-backup-${date}.json`);
		URL.revokeObjectURL(url);
		status.txt(`Exported ${Object.keys(data.employees).length} saved users.`);
	}

	function updateScanButton(): void {
		if (!directory) return;
		const count = newEmployeeIds(directory).length;
		scanButton.el.hidden = count === 0;
		scanButton.el.disabled = false;
		scanButton.txt(count > batchSize ? `Scan next ${batchSize} of ${count} new` : `Scan ${count} new`);
		openButton.txt(count > 0 ? `Employees (${count} new)` : "Employees");
		status.txt(count === 0 ? "No new employees." : "");
	}

	// maxEmployeeId only advances past cards that have actually been shown.
	async function scanAsync(): Promise<void> {
		if (!directory) return;
		const myRun = ++run;
		scanButton.el.disabled = true;
		savedView = false;
		gallery.el.replaceChildren();

		for (const id of newEmployeeIds(directory).slice(0, batchSize)) {
			const card = buildCard(directory[id], "scan", focus);
			card.div.appendTo(gallery.el);
			const fetched = await card.loadAsync();
			if (myRun !== run) return;
			store.maxEmployeeId = Math.max(store.maxEmployeeId, id);
			if (fetched) await delayAsync(400);
			if (myRun !== run) return;
		}
		updateScanButton();
	}

	async function showSavedAsync(): Promise<void> {
		const myRun = ++run;
		updateScanButton();
		savedView = true;
		gallery.el.replaceChildren();

		const employees = sortBy(store.employees, sortSelect.el.value as SortOrder);
		if (employees.length === 0) status.txt("No saved users.");

		for (const emp of employees) {
			if (!store.isSaved(emp.employeeId)) continue; // un-saved while the gallery was filling
			const card = buildCard(emp, "saved", focus);
			card.div.appendTo(gallery.el);
			const fetched = await card.loadAsync();
			if (myRun !== run) return;
			if (fetched) await delayAsync(250);
			if (myRun !== run) return;
		}
	}

	return {
		setDirectory(dir: EmployeeDirectory): void {
			directory = dir;
			savedButton.el.disabled = false;
			updateScanButton();
		},
		showError(message: string): void {
			status.txt(message);
		},
	};
}

function button(text: string, onClick: () => void): ElementBuilder<HTMLButtonElement> {
	return $("button").attr("type", "button").txt(text).on("click", onClick);
}

// The card with the thick blue outline.  Cleared galleries drop their cards from the page,
// so a focused card that is no longer on the page counts as no focus.
class CardFocus {
	private current: HTMLElement | null = null;
	private readonly scorers = new WeakMap<HTMLElement, (score: number) => void>();

	register(card: HTMLElement, score: (score: number) => void): void { this.scorers.set(card, score); }

	// Scores the focused card.  False if nothing has the focus.
	scoreCurrent(score: number): boolean {
		if (this.isEmpty) return false;
		this.scorers.get(this.current!)?.(score);
		return true;
	}

	get isEmpty(): boolean { return !this.current?.isConnected; }

	set(card: HTMLElement): void {
		if (this.current) this.current.style.outline = "";
		this.current = card;
		card.style.outline = "4px solid blue";
	}

	// Moves the focus to the next (+1) or previous (-1) card in the gallery, stopping at either end.
	move(gallery: HTMLElement, step: 1 | -1): void {
		const cards = [...gallery.children] as HTMLElement[];
		if (cards.length === 0) return;
		const at = this.isEmpty ? -1 : cards.indexOf(this.current!);
		this.show(cards[Math.min(cards.length - 1, Math.max(0, at + step))]);
	}

	// Moves the focus one row down (+1) or up (-1), staying in the same column.  Stays put on the
	// first or last row.  The row length is measured each time because it depends on the window size.
	moveRow(gallery: HTMLElement, direction: 1 | -1): void {
		const cards = [...gallery.children] as HTMLElement[];
		if (cards.length === 0) return;
		if (this.isEmpty) return this.show(cards[0]);

		const at = cards.indexOf(this.current!);
		const perRow = cards.filter(c => c.offsetTop === cards[0].offsetTop).length;
		const onLastRow = this.current!.offsetTop === cards[cards.length - 1].offsetTop;
		if (direction === 1 ? onLastRow : at < perRow) return;
		this.show(cards[Math.min(cards.length - 1, at + direction * perRow)]);
	}

	// If the focused card is among those about to be removed, focuses the nearest card that stays:
	// the next one, otherwise the previous one.
	moveOffRemoved(gallery: HTMLElement, removing: HTMLElement[]): void {
		const cards = [...gallery.children] as HTMLElement[];
		const at = cards.indexOf(this.current!);
		if (!removing.includes(this.current!)) return;
		const staying = (c: HTMLElement) => !removing.includes(c);
		const next = cards.slice(at + 1).find(staying) ?? cards.slice(0, at).reverse().find(staying);
		if (next) this.show(next);
	}

	private show(card: HTMLElement): void {
		this.set(card);
		card.scrollIntoView({ block: "nearest" });
	}
}

function buildCard(emp: Employee, view: "scan" | "saved", focus: CardFocus) {
	const photo = $("div").css({ width: "120px", minHeight: "150px", textAlign: "center" });
	const div = $("div")
		.addClass("emp-card")
		.data("id", emp.employeeId)
		.css({ width: "128px", padding: "3px", border: "thin solid gray", fontSize: "0.75rem", cursor: "pointer", position: "relative" })
		.withChildren(photo);

	const lines = [emp.employeeId, `${emp.firstName} ${emp.lastName}`, emp.location, emp.mobilePhone, emp.startDate?.slice(0, 10)];
	if (emp.statusCode === "TERM") {
		const lastDay = emp.lastWorkDate && !emp.lastWorkDate.startsWith("1900-01-01") ? emp.lastWorkDate.slice(0, 10) : "";
		lines.push(`Terminated ${lastDay}`.trim());
		div.css({ filter: "grayscale(1)", opacity: "0.6" });
	}
	div.withChildren(...lines.map(line => $("p").txt(line).css({ margin: "0px", padding: "1px" })));

	// Top-right corner of the image: a gold star for anyone on the saved list, with their score underneath.
	const badgeCss: Partial<CSSStyleDeclaration> = { color: "gold", lineHeight: "1", textShadow: "0 0 2px black, 0 0 2px black" };
	const star = $("span").txt("★").css({ ...badgeCss, fontSize: "22px" });
	const scoreText = $("span").css({ ...badgeCss, fontSize: "17.6px", fontWeight: "bold" }); // 80% of the star's size
	const badge = $("div").addClass("emp-badge").attr("title", "Saved")
		.css({ position: "absolute", top: "3px", right: "9px", display: "flex", flexDirection: "column", alignItems: "center", pointerEvents: "none" })
		.withChildren(star, scoreText);
	function updateStar(): void {
		if (!store.isSaved(emp.employeeId)) return;
		scoreText.txt(String(store.getScore(emp.employeeId) ?? ""));
		div.withChildren(badge);
	}
	updateStar();
	focus.register(div.el, score => { store.setScore(emp, score); updateStar(); });

	let result: PhotoResult["status"] | "loading" = "loading";

	function showPlaceholder(emoji: string, title: string): void {
		photo.txt(emoji).attr("title", title).css({ fontSize: "80px" });
	}

	// Loads the photo; the first card to finish loading gets the focus if nothing has it.
	// Returns true if the server was asked for the photo.
	async function loadAsync(): Promise<boolean> {
		const askedServer = await loadPhotoAsync();
		if (focus.isEmpty) focus.set(div.el);
		return askedServer;
	}

	async function loadPhotoAsync(): Promise<boolean> {
		if (store.isPhotoMissing(emp.employeeId)) {
			result = "missing";
			showPlaceholder("\u{1F464}", "No photo");
			return false;
		}

		const cached = await cachedPhotoAsync(emp.employeeId);
		const fetched: PhotoResult = cached
			? { status: "ok", blob: cached }
			: await fetchPhotoAsync(emp.employeeId);
		result = fetched.status;
		if (fetched.status === "ok") {
			const url = URL.createObjectURL(fetched.blob);
			const img = $("img").css({ width: "120px" });
			img.on("load", () => URL.revokeObjectURL(url), { once: true });
			img.el.src = url;
			photo.el.replaceChildren(img.el);
		} else if (fetched.status === "missing") {
			store.markPhotoMissing(emp.employeeId); // only affects saved records
			showPlaceholder("\u{1F464}", "No photo");
		} else {
			showPlaceholder("⚠️", "Photo did not load");
		}
		return !cached;
	}

	div.on("click", async () => {
		focus.set(div.el);
		if (view === "scan") {
			store.saveEmployee(emp);
			updateStar();
			if (result === "missing") store.markPhotoMissing(emp.employeeId);
		}
		if (result === "ok") {
			try {
				await downloadEmployeeImageAsync(photoUrl(emp.employeeId), emp);
			} catch (err) {
				console.warn("employee image: download failed", err);
				return;
			}
		}
		if (view === "scan") div.css({ opacity: "0.4" });
	});

	return { div, loadAsync };
}
