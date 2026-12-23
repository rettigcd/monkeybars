import { $, ElementBuilder } from "~/lib/dom3";
import { openInTab } from "~/lib/gm";
import { HotkeyManager } from "~/lib/hotkey-manager";
import type { TaskStatus } from "~/lib/progress-types";
import { iconButtonCss, ScoreButtons } from "~/lib/score-buttons";
import { throwNever } from "~/lib/throw";
import { PicGroup, type PicSource } from "../models/pic-group";
import { SingleImage } from "../models/single-image";
import { instaDom, pageOwnerName } from "../services/instaDom";
import { UserCtx } from "../user-ctx";
import { panelSettings } from "./panel-settings";
import { SettingsModal } from "./settings-modal";
import { showToast } from "./toast";

type GalleryConstructorArgs = {
	batchProducer: { on(eventName: "batchReceived", handler: (batch: PicGroup[]) => void): void; };
};

type Css = Partial<CSSStyleDeclaration>;

type SeparatorArgs = {
	date: Date;
	owner: string;
	captionText?: string;
	source?: PicSource;
};

// Row-title icon for where a group came from (PicSource.label). Hover shows the details.
const sourceIcons: Record<string, string> = {
	Profile_Posts: "▦",   // profile's Posts grid
	UserPosts: "▦",       // profile posts via the feed API
	Profile_Tagged: "🏷",
	SavedPosts: "🔖",
	DetailsPopup: "🔍",   // opened a post
	Story: "⭕",           // story / highlight item - not a post
	Video: "🎞",          // video found in some other response (e.g. Reels)
	LocationContent: "📍",
	InitialLocationPageParser: "📍",
};

// A video thumb container carries this class and closes its inline player when it receives closePlayerEvent.
const videoThumbClass = "ig-video-thumb";
const closePlayerEvent = "ig-close-player";

const newImageCss: Css = {
	border: "thick solid yellow",
	cursor: "pointer",
	maxWidth: "300px",
	maxHeight: "300px",
	width: "auto",
	height: "auto"
};


// The gallery: a fixed, collapsible panel (top left) that streams incoming PicGroup batches as thumbnail rows. 
// Each row shows a separator with the owner, date, and download stats, 
// plus actions to open the owner's profile or mark them as newly tracked, 
// followed by clickable thumbnails that download the full image and show progress. Visibility of groups is
// driven by PicGroup.isVisible and can be toggled via registered hotkeys
// ("o" reopens the last closed group, "x" closes the first visible one, "g" expands/collapses the gallery; not "s" or "b", which Instagram uses - see initInstagram4).
export class Gallery {
	private readonly picGroups: PicGroup[] = [];

	private readonly outerCss: Css = {
		position: "fixed",
		top: "5px",
		left: "5px",
		background: "#66C",
		padding: "2px",
		zIndex: "1001", // above the stats tables (1000)
	};
	private readonly expandedHeight = "95%";
	private readonly containerCollapsedWidth = "120px"; // let user toggle it narrower to see what is behind stuff

	private readonly headerCss: Css = {
		marginTop: "2px",
		marginBottom: "2px",
		fontSize: "12px",
		lineHeight: "15px",
		fontWeight: "bold",
		fontFamily: "Tahoma",
		color: "white",
		display: "flex",
		justifyContent: "space-between",
		flexDirection: "row",
	};

	// Space in the title row for the green "groups remaining" bar (no background - the bar floats on the title bar).
	private readonly remainingTrackCss: Css = {
		flex: "1",
		height: "10px",
		padding: "2px",
		marginRight: "4px",
	};

	private readonly remainingBarCss: Css = {
		width: "0%",
		height: "100%",
		borderRadius: "3px",
		transition: "width 0.2s, background-color 0.2s",
	};

	private readonly innerCss: Css = {
		overflowY: "auto",
		width: "100%",
		height: "100%",
	};

	private readonly separatorCss: Css = {
		// Sticks to the top of the gallery's scroll area until the end of its post (row) scrolls past.
		position: "sticky",
		top: "0",
		zIndex: "2", // above the thumbnails' badges and score buttons
		background: "blue",
		padding: "2px 0", // height follows the contents
		display: "block",
		color: "white",
	};

	private readonly buttonCss: Css = {
		margin: "0 5px",
		cursor: "pointer",
		border: "2px outset",
		padding: "1px 4px",
		fontSize: "10px",
	};

	private readonly taggedUsersBadgeCss: Css = {
		position: "absolute",
		top: "0",
		left: "0",
		background: "rgba(0,0,0,0.6)",
		color: "white",
		fontSize: "10px",
		padding: "1px 3px",
		cursor: "pointer",
	};

	private readonly clickedButtonCss: Css = {
		cursor: "default",
		opacity: "0.5",
		pointerEvents: "none",
		border: "2px inset",
		display: "inline-block",
	};

	private readonly newImageSize = 300;
	private readonly elementId = "galleryPanel";

	private readonly pageOwner?: string;

	private readonly openInTab: (url: string) => void;

	private outer?: HTMLDivElement;
	private headerTextEl?: HTMLSpanElement;
	private remainingTrackEl?: HTMLDivElement; // only shown while expanded
	private remainingBarEl?: HTMLDivElement;
	private toggleEl?: HTMLSpanElement;
	private newImageContainer?: HTMLDivElement;
	private isExpanded = false;
	private readonly settingsModal = new SettingsModal();

	public constructor({
		batchProducer,
	}: GalleryConstructorArgs) {
		this.pageOwner = pageOwnerName;
		this.openInTab = openInTab;

		batchProducer.on("batchReceived", (batch) => this.showNewBatches(batch));
	}

	public register(hotkeys:HotkeyManager): this{
		hotkeys.register("o", () => this.openLastClosed());
		hotkeys.register("x", () => this.closeFirst());
		hotkeys.register("g", () => { if (this.outer) this.setExpanded(!this.isExpanded); }); // panel exists after first batch
		return this;
	}

	public showNewBatches(batch: PicGroup[]): void {
		for (const picGroup of batch)
			if (picGroup.isNew)
				this.addNewGroup(picGroup);

		this.updateHeaderText();
	}

	public closeFirst(): void {
		const visibleModels = this.picGroups.filter((m) => m?.isVisible);
		if (visibleModels.length > 0)
			visibleModels[0].isVisible = false;
	}

	public openLastClosed(): void {

		const hiddenModels = this.picGroups
			.filter((m) => m && !m.isVisible)
			.reverse();

		if (hiddenModels.length > 0)
			hiddenModels[0].isVisible = true;
	}

	private ensureContainer(): HTMLDivElement | undefined {
		if (this.newImageContainer == null)
			this.createNewImageContainer();

		return this.newImageContainer;
	}

	private updateHeaderText(): void {
		if (!this.headerTextEl)
			return;

		const count = this.picGroups.filter((x) => x.isVisible).length;
		this.headerTextEl.textContent = `Groups: ${count}`;
		this.updateRemainingBar(count);
	}

	private addNewGroup(picGroup: PicGroup): void {
		const container = this.ensureContainer();
		if (container == null)
			return;

		this.picGroups.push(picGroup);

		const rowDiv = this.buildGroupRow(picGroup);
		container.appendChild(rowDiv);

		picGroup.listen("isVisible", ({ newValue:isVisible }) => {
			rowDiv.style.display = isVisible ? "block" : "none";
			if (!isVisible) // stop any playing videos and go back to the thumbs
				rowDiv.querySelectorAll(`.${videoThumbClass}`).forEach(el => el.dispatchEvent(new Event(closePlayerEvent)));
			this.updateHeaderText();
			// Closing the last open row collapses the gallery view.
			if (!isVisible && this.isExpanded && !this.picGroups.some((x) => x.isVisible))
				this.setExpanded(false);
		});
	}

	private buildGroupRow(picGroup: PicGroup): HTMLDivElement {
		const { owner, pics, captionText, date, source } = picGroup;

		return $("div")
			.withChildren(
				this.buildSeparator({ date, owner, captionText, source }),
				...pics.map((singleImage) => this.buildThumb(singleImage)),
			)
			.el;
	}

	private buildSeparator({
		date,
		owner,
		captionText,
		source,
	}: SeparatorArgs) {
		const userCtx = new UserCtx(owner);
		const isTracking = userCtx.isTracking;
		const onOwnersPage = owner === this.pageOwner;
		const downloadsInLastYear = userCtx.downloadsInLastYear;
		const totalDownloads = userCtx.totalDownloads;
		const downloadText = totalDownloads > 0
			? ` ↓ ${downloadsInLastYear}/${totalDownloads}`
			: "";

		return $("div")
			.addClass("groupHeader")
			.css(this.separatorCss)
			.attr('title',captionText)
			.withChildren(
				this.buildSourceIcon(source),
				this.buildSeparatorTitle({date,owner,downloadText,isTracking}),
				onOwnersPage
					? null
					: this.buildActionButton({
						text: "OPEN",
						onClick: (buttonEl) => {
							this.openInTab(`https://instagram.com/${owner}`);
							this.markButtonClicked(buttonEl, "OPENED");
						},
					}),
				(onOwnersPage || isTracking)
					? null
					: this.buildActionButton({
						text: "NEW - SAVE",
						onClick: (buttonEl) => {
							this.addOwnerToTracking(owner);
							this.markButtonClicked(buttonEl, "SAVED");
						},
					}),
			);
	}

	private buildSourceIcon(source?: PicSource) {
		return $("span")
			.txt(source ? sourceIcons[source.label] ?? "❓" : "❓")
			.attr("title", source ? source.detail ?? source.label : "unknown source")
			.css({ display: "inline-block", width: "20px", textAlign: "center", marginRight: "4px" });
	}

	private buildSeparatorTitle({
			date,
			owner,
			downloadText,
			isTracking,
		}: {
		date: Date;
		owner: string;
		downloadText: string;
		isTracking: boolean;
	}) {
		return $("span").txt(`${date.toDateString()} (${owner})${downloadText}${isTracking ? " - TRACKING!" : ""}`);
	}

	private buildActionButton(args: {
		text: string;
		onClick: (buttonEl: HTMLElement) => void;
	}) {
		const { text, onClick } = args;

		return $("span")
			.txt(text)
			.css(this.buttonCss)
			.on("click", function () { onClick(this); });
	}

	private markButtonClicked(buttonEl: HTMLElement, newText: string): void {
		buttonEl.textContent = newText;
		Object.assign(buttonEl.style, this.clickedButtonCss);
	}

	private addOwnerToTracking(owner: string): void {
		const newOwners = this.getNewOwners();
		newOwners.push(`${owner}\t${Date.now()}`);
		this.saveNewOwners(newOwners);

		console.log(`Add ${owner} => ${newOwners.length}`);
	}

	private getNewOwners(): string[] {
		const value = localStorage.getItem("newOwners");
		return value ? value.split("\r\n") : [];
	}

	private saveNewOwners(newOwners: string[]): void {
		localStorage.setItem("newOwners", newOwners.join("\r\n"));
	}

	private buildThumb(singleImage: SingleImage) {
		let $img:ElementBuilder<HTMLImageElement>;
		const div = $('div')
			.css({ position: "relative", display: "inline-block"})
			.withChildren(
				$img = $("img")
				.attr("src", singleImage.getThumbUrl(this.newImageSize))
				.css(newImageCss)
				.on("click", () => singleImage.downloadLargestAsync())
			).el;

		// Resize with the Image size setting; fetch a bigger thumbnail when scaled up so it stays sharp.
		panelSettings.listen("imageScale", ({ newValue }) => {
			const size = Math.round(this.newImageSize * newValue / 100);
			const src = singleImage.getThumbUrl(size);
			if ($img.el.src !== src)
				$img.attr("src", src);
			$img.css({ maxWidth: `${size}px`, maxHeight: `${size}px` });
		}, true);

		if (singleImage.taggedUserIds.length > 0)
			$('span')
				.txt(`♦ ${singleImage.taggedUserIds.length}`)
				.css(this.taggedUsersBadgeCss)
				.on("click", (event) => {
					event.stopPropagation();
					this.copyTaggedUsers(singleImage);
				})
				.appendTo(div);

		if (singleImage.isVideo)
			$('span')
				.do(badge => panelSettings.listen("iconScale", ({ newValue }) => badge.style.transform = `scale(${newValue / 100})`, true))
				// movie camera (🎥): two film reels on a body with a lens; 1.5x the score icon size
				.html(`<svg viewBox="0 0 24 24" width="30" height="30" style="display:block" fill="white"><circle cx="7" cy="5.5" r="3"/><circle cx="14" cy="5.5" r="3"/><rect x="2.5" y="10" width="13.5" height="9" rx="1.5"/><path d="M17 13.5l4.5-3v8l-4.5-3z"/></svg>`)
				.css({ ...iconButtonCss, width: "45px", height: "45px", borderRadius: "9px", position: "absolute", left: "8px", bottom: "10px", transformOrigin: "left bottom", background: "#7b3fc4", cursor: "inherit", pointerEvents: "none" })
				.appendTo(div);

		if (singleImage.videoUrl)
			this.addInlinePlayer(div, $img.el, singleImage);

		// Score buttons only where the score can be embedded (JPEGs).
		const scoreButtons = singleImage.canEmbedMetadata
			? new ScoreButtons(div, score => void singleImage.downloadLargestAsync(score))
			: undefined;
		if (scoreButtons)
			panelSettings.listen("iconScale", ({ newValue }) => scoreButtons.setScale(newValue), true);

		let overlay: ElementBuilder<HTMLElement> | null = null;
		singleImage.listen('downloadProgress',({newValue:progress}:{newValue:TaskStatus})=>{
			// Sit just left of the score icon in the corner (if any), top-aligned with it, not on top of it.
			const beside = scoreButtons?.besideCornerIcon() ?? { top: 0, right: 0 };
			const top = `${beside.top}px`, right = `${beside.right}px`;
			overlay?.css({ top, right });
			switch(progress.status){
				case "notStarted": break;
				case "inProgress":
					$img.css({cursor:"wait"});
					overlay ??= $('div').css({position:"absolute",top,right,background:"white",padding:"2px",fontSize:"10px"}).appendTo(div);
					overlay.txt(`${Math.round((progress.loaded/progress.total)*100)}%`);
					break;
				case "complete":
					$img.css({cursor:"default",opacity:"0.3"});
					overlay?.txt("✓");
					scoreButtons?.dim();
					break;
				case "error":
				case "timeout":
					overlay?.txt("❌");
					break;
				default:
					return throwNever(progress);
			}
		})
		return div;
	}

	// A ▶ button on a video thumb swaps the thumb for an inline player so the video can be inspected:
	// native controls (play/pause, scrub/jump-to, volume, fullscreen) plus frame-step and speed buttons.
	// ✕ closes the player and goes back to the thumb.
	private addInlinePlayer(thumbDiv: HTMLElement, thumbImg: HTMLImageElement, singleImage: SingleImage): void {
		const videoUrl = singleImage.videoUrl!;
		const frameSec = 1 / 30; // assumes ~30fps; Instagram doesn't expose the real rate
		const btnCss: Css = { ...iconButtonCss, width: "auto", height: "auto", padding: "1px 5px", fontSize: "11px", lineHeight: "14px", position: "static", background: "rgba(0,0,0,0.65)", color: "white", cursor: "pointer", borderRadius: "3px", userSelect: "none" };
		thumbDiv.classList.add(videoThumbClass);
		thumbDiv.addEventListener(closePlayerEvent, () => close());
		const borderPx = 5; // matches the thumb's "thick" border, so the bar sits just inside the video's top border

		let player: HTMLElement | undefined;
		let closeSpeedMenu = () => {};
		const close = () => {
			if (!player) return;
			closeSpeedMenu();
			player.querySelector("video")?.pause();
			player.remove();
			player = undefined;
			Object.assign(thumbDiv.style, { width: "", height: "" });
			thumbImg.style.display = "";
			playButton.el.style.display = "flex";
		};
		const open = () => {
			// Lock the container to the thumb's current size so swapping thumb <-> player doesn't shift the page.
			const { width, height } = thumbDiv.getBoundingClientRect();
			Object.assign(thumbDiv.style, { width: `${width}px`, height: `${height}px` });
			thumbImg.style.display = "none";
			playButton.el.style.display = "none";

			const video = $("video").el as HTMLVideoElement;
			video.crossOrigin = "anonymous"; // needed so the canvas isn't tainted and a frame can be captured (set before src)
			Object.assign(video, { src: videoUrl, controls: true, autoplay: true, loop: true, playsInline: true });
			Object.assign(video.style, { display: "block", width: "100%", height: "100%", boxSizing: "border-box", objectFit: "contain", border: `${borderPx}px solid yellow`, background: "black" });
			video.addEventListener("error", () => void showToast("video: could not play this video", 3000));

			const step = (dir: number) => { video.pause(); video.currentTime = Math.max(0, video.currentTime + dir * frameSec); };

			// Speed: a small button showing the current rate; click for a popup of the others.
			const rates = [0.25, 0.5, 1, 2];
			const speedButton = $("span").txt("1x").css(btnCss).attr("title", "Playback speed").el;
			const speedMenu = $("div").css({ position: "absolute", top: "100%", left: "0", marginTop: "2px", display: "none", flexDirection: "column", gap: "1px", zIndex: "1" }).el;
			closeSpeedMenu = () => { speedMenu.style.display = "none"; document.removeEventListener("click", closeSpeedMenu); };
			for (const rate of rates)
				speedMenu.appendChild($("span").txt(`${rate}x`).css(btnCss).on("click", () => {
					video.playbackRate = rate;
					speedButton.textContent = `${rate}x`;
				}).el);
			speedButton.addEventListener("click", (event) => {
				event.stopPropagation();
				if (speedMenu.style.display !== "none") return closeSpeedMenu();
				speedMenu.style.display = "flex";
				document.addEventListener("click", closeSpeedMenu); // click anywhere (incl. a speed) closes it
			});
			const speed = $("span").css({ position: "relative" }).withChildren(speedButton, speedMenu).el;

			const capture = async () => {
				video.pause();
				try {
					const name = await singleImage.saveVideoFrameAsync(video);
					void showToast(`frame saved: ${name}`, 3000);
				} catch (err) {
					console.error("video frame capture failed", err);
					const reason = err instanceof DOMException && err.name === "SecurityError"
						? "the video's server doesn't allow reading its frames (CORS)"
						: err instanceof Error ? err.message : String(err);
					void showToast(`frame capture failed: ${reason}`, 5000);
				}
			};

			// Overlaid on the video, just inside its top border (clear of the native controls at the bottom).
			const bar = $("div").css({ position: "absolute", top: `${borderPx}px`, left: `${borderPx}px`, display: "flex", gap: "3px", alignItems: "flex-start" }).withChildren(
				$("span").txt("|◀").css(btnCss).attr("title", "Previous frame").on("click", () => step(-1)).el,
				$("span").txt("▶|").css(btnCss).attr("title", "Next frame").on("click", () => step(1)).el,
				speed,
				$("span").txt("📷").css(btnCss).attr("title", "Capture this frame").on("click", () => void capture()).el,
			).el;
			const closeButton = $("span").txt("✕").css({ ...btnCss, position: "absolute", top: `${borderPx}px`, right: `${borderPx}px` }).attr("title", "Close player").on("click", close).el;

			player = $("div").css({ position: "relative", width: "100%", height: "100%" }).withChildren(video, bar, closeButton).el;
			thumbDiv.appendChild(player);
		};

		const playButton = $("span")
			.txt("▶")
			.css({ ...iconButtonCss, position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "50px", height: "50px", borderRadius: "25px", fontSize: "24px", background: "rgba(0,0,0,0.6)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" })
			.on("click", (event) => { event.stopPropagation(); open(); })
			.appendTo(thumbDiv);
	}

	private copyTaggedUsers(singleImage: SingleImage): void {
		const usernames = singleImage.taggedUsers.filter((u): u is string => !!u);
		void navigator.clipboard.writeText(usernames.join(" "));
		void showToast(`${usernames.length} tags copied to clipboard: ${usernames.join(" ")}`, 3000);
	}

	private createNewImageContainer(): void {

		const newImageContainerBuilder = $("div").css(this.innerCss);

		const outerBuilder = $("div")
			.attr("id", this.elementId)
			.css(this.outerCss)
			.withChildren(
				this.buildHeader(),
				newImageContainerBuilder,
			)
			.appendTo(instaDom.body);

		this.outer = outerBuilder.el;
		this.newImageContainer = newImageContainerBuilder.el;

		this.setExpanded(false);
	}

	private setExpanded(expanded: boolean): void {
		this.isExpanded = expanded;

		if (this.toggleEl)
			this.toggleEl.textContent = expanded ? "«" : "»";

		if (this.outer) {
			// expanded: stretch to the full window width (left/right 5px); collapsed: a narrow tab
			this.outer.style.width = expanded ? "auto" : this.containerCollapsedWidth;
			this.outer.style.right = expanded ? "5px" : "auto";
			this.outer.style.height = expanded ? this.expandedHeight : "auto";
		}

		if (this.newImageContainer)
			this.newImageContainer.style.display = expanded ? "block" : "none";

		if (this.remainingTrackEl)
			this.remainingTrackEl.style.display = expanded ? "block" : "none";
	}

	private buildHeader() {
		const headerTextBuilder = $("span").txt("Groups: 0");
		this.headerTextEl = headerTextBuilder.el;

		const toggleBuilder = $("span")
			.txt("»")
			.css({ cursor: "pointer" })
			.on("click", () => this.setExpanded(!this.isExpanded));
		this.toggleEl = toggleBuilder.el;

		const menuBuilder = $("span")
			.txt("☰")
			.attr("title", "settings")
			.css({ cursor: "pointer" })
			.on("click", () => this.settingsModal.open());

		const remainingBuilder = $("div").css(this.remainingBarCss);
		this.remainingBarEl = remainingBuilder.el;
		this.remainingTrackEl = $("div").css(this.remainingTrackCss).withChildren(remainingBuilder).el;

		return $("div")
			.css({ display: "flex", alignItems: "center", gap: "8px", background: "black" })
			.withChildren(
				$("h2")
					.css(this.headerCss)
					.css({ width: this.containerCollapsedWidth, flex: "none" }) // same width expanded, so the toggle doesn't jump to the far right
					.withChildren(
						$("span").css({ display: "flex", gap: "6px" }).withChildren(menuBuilder, headerTextBuilder),
						toggleBuilder,
					),
				this.remainingTrackEl, // fills the rest of the title row
			);
	}

	// How many groups are still visible, out of every group added so far (hidden ones included).
	// Logarithmic, so hiding one of many barely moves it, but it drops in big steps near the end.
	// c softens the log: 1 = plain log(1+x), bigger = flatter (closer to a straight percentage).
	private updateRemainingBar(visible: number): void {
		if (!this.remainingBarEl)
			return;
		const c = 3;
		const total = this.picGroups.length;
		const fraction = total === 0 ? 0 : Math.log(1 + visible / c) / Math.log(1 + total / c);
		this.remainingBarEl.style.width = `${fraction * 100}%`;
		this.remainingBarEl.style.backgroundColor =
			visible <= 20 ? "#3c3"      // green
			: visible <= 50 ? "cyan"
			: visible <= 100 ? "#8080ff" // halfway between cyan and magenta
			: "magenta";
	}
}