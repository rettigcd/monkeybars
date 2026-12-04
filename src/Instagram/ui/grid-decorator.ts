import { $ } from "~/lib/dom3";
import { getAgeColor, getAgeInfo as StdGetAgeInfo, type AgeType, type GetAgeInfoFn } from "../age";
import { BatchProducerGroup } from "../extractors/batch-producer-group";
import { PicGroup } from "../models/pic-group";
import { sanitizeImgUrl } from "../services/img-url";
import { instaDom } from "../services/instaDom";

type GridDecoratorConstructorArgs = {
	batchProducer: BatchProducerGroup;
	getAgeInfo?: GetAgeInfoFn;
	// pk/id of the page owner, if any (e.g. not applicable on location pages).
	// Lazy because at construction time (document-start) the page's own preload
	// scripts - where this id comes from - aren't in the DOM yet.
	getId?: () => string | undefined;
};


type ThumbRowElement = HTMLElement & {
	index?: number;
};

type ThumbCellElement = HTMLElement & {
	decorated?: boolean;
};

const css = {
	rowLabel : {
		position: "absolute",
		bottom: "5px",
		right: "10px",
		background: "rgba(0,0,0,0.2)",
		padding: "2px 10px",
		color: "white",
	},
	showImagesSpan : {
		position: "absolute",
		bottom: "0",
		zIndex: "1000",
		color: "red",
		background: "white",
		border: "thin solid red",
		borderRadius: "4px",
		font: "bold 28px Arial",
		padding: "4px 12px",
	},
	getAgeBadge: function(isNew:boolean,following:boolean,ageType:AgeType){
		return {
			...(isNew
				? { color: "black", background: "yellow" }
				: { color: "white", background: getAgeColor(ageType) }),
			...(following
				? { border: "solid black thick", fontWeight: "900" }
				: {}),
			position: "absolute",
			zIndex: "1000",
		};
	}
};

// Decorates Instagram's own grid of post thumbnails (profile and location pages).
// Stores PicGroups as they come in via the batch producer.
// Runs on a timer and decorates thumbs as they appear with info from the PicGroup.
export class GridDecorator {
	private readonly lookup: Record<string, PicGroup>;
	private readonly sanitizeImgUrl: (url: string) => string;
	private readonly ageInfoFormatter: GetAgeInfoFn;
	private readonly getId?: () => string | undefined;
	private resolvedId?: string;

	public constructor({
		batchProducer,
		getAgeInfo,
		getId
	}: GridDecoratorConstructorArgs) {
		this.lookup = {};
		this.sanitizeImgUrl = sanitizeImgUrl;
		this.ageInfoFormatter = getAgeInfo ?? StdGetAgeInfo;
		this.getId = getId;

		this.startWatchingThumbs();
		batchProducer.on("batchReceived", (batch) => this.storeBatch(batch));
	}

	// Every post loaded so far.  A post may appear more than once.
	get picGroups(): PicGroup[] {
		return Object.values(this.lookup);
	}

	// Resolves and caches the page-owner id so we don't re-scan the DOM's
	// preload scripts (instaDom.pageOwnerId) on every batch once we have it.
	private resolveId(): string | undefined {
		if (this.resolvedId == null)
			this.resolvedId = this.getId?.();
		return this.resolvedId;
	}

	private storeBatch(batch: PicGroup[]): void {
		const id = this.resolveId();

		for (const picGroup of batch) {
			this.lookup[picGroup.sanitizedImgUrl] = picGroup;

			// The grid thumbnail isn't always the group's first image - e.g. on the
			// Tagged tab it's whichever slide the page owner was actually tagged in -
			// so also register that slide's image, if we can find it.
			const taggedPic = id && picGroup.pics.find(pic => pic.taggedUserIds.includes(id));
			if (taggedPic)
				this.lookup[this.sanitizeImgUrl(taggedPic.smallestUrl)] = picGroup;
		}
	}

	private startWatchingThumbs(): void {
		window.setInterval(() => this.decorateThumbs(), 1000);
	}

	private decorateThumbs(): void {
		const rows = instaDom.thumbRows as ThumbRowElement[];
		if (rows.length === 0)
			return;

		const firstIndex = rows[0].index;
		const lastIndex = rows[rows.length - 1].index;
		const rowOffset =
			firstIndex
			?? (lastIndex !== undefined ? lastIndex - (rows.length - 1) : 0);

		for (let i = 0; i < rows.length; ++i) {
			const row = rows[i];

			if (row.index == null) {
				row.index = rowOffset + i;
				row.style.position = "relative";
				this.buildRowRangeLabel(row.index).appendTo(row);
			}

			for (let j = 0; j < row.children.length; ++j) {
				const cell = row.children[j] as ThumbCellElement;
				if (cell.decorated)
					continue;

				const imgEl = cell.querySelector("img");
				if (!(imgEl instanceof HTMLImageElement))
					continue;

				const sanitizedImgUrl = this.sanitizeImgUrl(imgEl.src);
				const picGroup = this.lookup[sanitizedImgUrl];

				if (picGroup == null)
					continue;

				this.decorateThumb({ imgEl, picGroup });
				cell.decorated = true;
			}
		}
	}

	private decorateThumb(args: {
		imgEl: HTMLImageElement;
		picGroup: PicGroup;
	}): void {
		const { imgEl, picGroup } = args;
		const { following = false, liked = false, pics } = picGroup;

		const { ageType, text: ageText } = this.ageInfoFormatter(picGroup.dateMs);

		const isNew = picGroup.isNew ?? false;

		picGroup.thumbUrl = imgEl.src;

		if (pics.length === 0)
			return;

		// The rendered thumbnail isn't always the group's first slide (e.g. the
		// Tagged tab can show whichever slide the page owner was tagged in), so
		// check against every pic in the group rather than assuming pics[0].
		const a = this.sanitizeImgUrl(imgEl.src);
		const matchesAnyPic = pics.some(pic => this.sanitizeImgUrl(pic.smallestUrl) === a);
		if (!matchesAnyPic)
			console.warn("Group urls do not match", a, pics.map(pic => this.sanitizeImgUrl(pic.smallestUrl)));

		const host = imgEl.parentElement;
		if (host == null)
			return;

		host.style.position = "relative";

		this.buildAgeBadge({
			ageText,
			ageType,
			liked,
			isNew,
			following,
			dateMs: picGroup.dateMs,
		}).appendTo(host);

		if (pics.length > 1) {
			this.buildMultiImageOverlay({
				host,
				imgEl,
				pics,
			}).appendTo(host);
		}
	}

	private buildRowRangeLabel(rowIndex: number) {
		return $("div")
			.txt(`${rowIndex * 3 + 1}-${rowIndex * 3 + 3}`)
			.css(css.rowLabel);
	}

	private buildAgeBadge(args: {
		ageText: string;
		liked: boolean;
		isNew: boolean;
		following: boolean;
		ageType: AgeType;
		dateMs: number;
	}) {
		const {
			ageText,
			liked,
			isNew,
			following,
			ageType,
			dateMs
		} = args;

		let txt = `Age: ${ageText}`;
		if (liked)
			txt += " ♥ ";
		if (isNew)
			txt += " NEW! ";

		const dateLabel = new Date(dateMs).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

		return $("span").txt(txt).attr("title", dateLabel).css(css.getAgeBadge(isNew, following, ageType));
	}

	private buildMultiImageOverlay(args: {
		host: HTMLElement;
		imgEl: HTMLImageElement;
		pics: PicGroup["pics"];
	}) {
		const { host, imgEl, pics } = args;

		const showImagesSpan = $("span")
			.txt(`+ ${pics.length - 1}`)
			.css(css.showImagesSpan)
			.on("click", (event) => {
				event.stopPropagation();
				event.preventDefault();

				this.hideGrayOverlay(showImagesSpan.el);
				showImagesSpan.el.remove();

				const numPerRow = 4;
				const clipSize = imgEl.width / numPerRow;
				const thumbPics = pics.slice(1);
				const rowsNeeded = Math.floor((thumbPics.length - 1) / numPerRow) + 1;

				thumbPics.forEach((si, index) => {
					const colIndex = index % numPerRow;
					const rowIndex = (index - colIndex) / numPerRow;
					const useRow = rowsNeeded - rowIndex - 1;

					this.buildOverlayImage({
						src: si.smallestUrl,
						left: `${colIndex * clipSize}px`,
						bottom: `${useRow * clipSize}px`,
						size: `${clipSize - 4}px`,
					}).appendTo(host);
				});
			});

		return showImagesSpan;
	}

	private buildOverlayImage(args: {
		src: string;
		left: string;
		bottom: string;
		size: string;
	}) {
		const { src, left, bottom, size } = args;

		return $("img")
			.attr("src", src)
			.css({
				position: "absolute",
				width: size,
				height: size,
				border: "thick solid black",
				left,
				bottom,
			});
	}

	private hideGrayOverlay(sourceElement: HTMLElement): void {
		try {
			const aElement = sourceElement.parentElement?.parentElement?.parentElement;
			const ul = aElement?.querySelector("ul");
			const overlay = ul?.parentElement;
			const overlayContainer = overlay?.parentElement;

			if (overlay instanceof HTMLElement)
				overlay.style.display = "none";

			if (overlayContainer instanceof HTMLElement)
				overlayContainer.style.display = "none";
		}
		catch (error) {
			console.error(error);
		}
	}
}