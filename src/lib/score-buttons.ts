import { $, ElementBuilder } from "./dom3";

type Css = Partial<CSSStyleDeclaration>;

type ScoreOption = { score: number; label: string; color: string; svg: string };

// 24x24 white icons. Kept tiny on purpose - they only need to be recognizable.
const W = `fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
const icon = (body: string) => `<svg viewBox="0 0 24 24" width="20" height="20" style="display:block">${body}</svg>`;

const scoreOptions: ScoreOption[] = [
	{ score: 12, label: "Ideal", color: "#1e6b3a",
		svg: icon(`<path d="M6 4h12l4 5-10 12L2 9z" fill="white"/><path d="M2 9h20M9 4l3 5 3-5M12 21L9 9M12 21l3-12" stroke="#1e6b3a" stroke-width="1.2" fill="none"/>`) },
	{ score: 11, label: "Near Ideal", color: "#3fa54a",
		svg: icon(`<g ${W}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/></g><circle cx="12" cy="12" r="1.8" fill="white"/>`) },
	{ score: 10, label: "Preferred", color: "#3b78c4",
		svg: icon(`<path d="M12 2l3 7 7.5.6-5.7 4.9 1.8 7.5L12 18l-6.6 4 1.8-7.5L1.5 9.6 9 9z" fill="white"/>`) },
	{ score: 9, label: "Workable", color: "#8a8a8a",
		svg: icon(`<g ${W}><circle cx="12" cy="12" r="9"/><path d="M7.5 12.5l3 3 6-6"/></g>`) },
	{ score: 8, label: "Marginal", color: "#c99a2e",
		svg: icon(`<path d="M4 7h5a2.2 2.2 0 1 1 4 0h5v4a2.2 2.2 0 1 1 0 4v5H4z" fill="white"/>`) },
];

// Gap between the image's right edge and the buttons. The corner icon keeps it on the right and the top.
const EDGE_MARGIN = 8;

const columnCss: Css = {
	position: "absolute",
	top: "50%",
	right: `${EDGE_MARGIN}px`,
	transform: "translateY(-50%)",
	transformOrigin: "right center",
	display: "none",
	flexDirection: "column",
	gap: "3px",
};

// Shared by the score buttons and the Instagram gallery's video badge so they match.
export const iconButtonCss: Css = {
	position: "relative",
	width: "30px",
	height: "30px",
	borderRadius: "6px",
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	cursor: "pointer",
	boxShadow: "0 1px 3px rgba(0,0,0,0.5)",
};

const labelCss: Css = {
	position: "absolute",
	right: "calc(100% + 6px)",
	top: "50%",
	transform: "translateY(-50%)",
	display: "none",
	whiteSpace: "nowrap",
	background: "rgba(0,0,0,0.8)",
	color: "white",
	fontFamily: "Tahoma, sans-serif",
	fontSize: "12px",
	fontWeight: "bold",
	lineHeight: "14px",
	padding: "3px 6px",
	borderRadius: "4px",
	pointerEvents: "none",
};

const SLIDE_SECONDS = 0.75;

// A column of score buttons that appears along the right edge of a thumbnail while the mouse is over it.
// Clicking a button calls onScore with that button's score (12 = Ideal ... 8 = Marginal),
// hides the column and slides a copy of the clicked button into the host's top right corner, where it stays.
// host must be position:relative (or otherwise positioned) so the column overlays it.
export class ScoreButtons {
	public readonly column: ElementBuilder<HTMLDivElement>;
	private cornerIcon?: HTMLElement;
	private scale = 1;

	public constructor(private readonly host: HTMLElement, onScore: (score: number) => void) {
		this.column = $("div")
			.css(columnCss)
			.withChildren(...scoreOptions.map(opt => this.buildButton(opt, onScore)))
			.appendTo(host);

		host.addEventListener("mouseenter", () => this.column.el.style.display = "flex");
		host.addEventListener("mouseleave", () => this.column.el.style.display = "none");
	}

	// percent: 100 = default size
	public setScale(percent: number): void {
		this.scale = percent / 100;
		this.column.css({ transform: `translateY(-50%) scale(${this.scale})` });
		if (this.cornerIcon)
			this.cornerIcon.style.transform = `scale(${this.scale})`;
	}

	// Where other corner content (download progress, checkmark) should go (px from the host's top and right)
	// to sit just left of the corner icon, top-aligned with it, instead of on top of it. {0,0} when there's no icon.
	// Uses the icon's final spot, so it's right even while the icon is still sliding.
	public besideCornerIcon(): { top: number; right: number } {
		if (!this.cornerIcon)
			return { top: 0, right: 0 };
		const width = this.cornerIcon.getBoundingClientRect().width; // as drawn (scaled)
		return { top: EDGE_MARGIN, right: EDGE_MARGIN + width + 2 };
	}

	// Moves a copy of the clicked button from where it is to the top right corner with a CSS transition.
	private slideToCorner(btn: HTMLElement, { color, svg }: ScoreOption): void {
		this.cornerIcon?.remove();

		const from = btn.getBoundingClientRect();
		const hostRect = this.host.getBoundingClientRect();
		// top/right of an absolute child are measured from inside the host's border, the rects from outside it
		const borderTop = this.host.clientTop;
		const borderRight = this.host.offsetWidth - this.host.clientWidth - this.host.clientLeft;
		const icon = this.cornerIcon = $("span")
			.css({
				...iconButtonCss,
				background: color,
				position: "absolute",
				top: `${from.top - hostRect.top - borderTop}px`,
				right: `${hostRect.right - from.right - borderRight}px`,
				transform: `scale(${this.scale})`,
				transformOrigin: "top right", // so top/right place the scaled icon's corner
				pointerEvents: "none",
				transition: `top ${SLIDE_SECONDS}s ease-in-out, right ${SLIDE_SECONDS}s ease-in-out`,
			})
			.html(svg)
			.appendTo(this.host) // before onScore runs, so the download progress/checkmark is drawn on top
			.el;

		void icon.offsetHeight; // apply the starting position first, or the browser skips the transition
		icon.style.top = `${EDGE_MARGIN}px`;
		icon.style.right = `${EDGE_MARGIN}px`; // same right margin it had in the column
	}

	// Gray out (still clickable) once the image has been downloaded.
	public dim(): void {
		this.column.css({ opacity: "0.35", filter: "grayscale(1)" });
	}

	private buildButton(option: ScoreOption, onScore: (score: number) => void) {
		const { score, label, color, svg } = option;
		const $label = $("span").txt(`${label} ${score}`).css(labelCss);
		const $btn = $("span")
			.css({ ...iconButtonCss, background: color })
			.html(svg)
			.on("mouseenter", () => {
				$btn.css({ outline: "2px solid white", outlineOffset: "1px" });
				$label.css({ display: "block" });
			})
			.on("mouseleave", () => {
				$btn.css({ outline: "none" });
				$label.css({ display: "none" });
			})
			.on("click", (event) => {
				event.stopPropagation(); // not a click on the image itself
				event.preventDefault();  // and don't follow the link when the host is an <a> (VSCO)
				this.slideToCorner($btn.el, option); // while the column is still showing, so the button's position is known
				this.column.css({ display: "none" }); // until the mouse leaves and comes back
				$btn.css({ outline: "none" });        // a hidden button doesn't get mouseleave
				$label.css({ display: "none" });
				onScore(score);
			});
		$btn.el.append($label.el); // after .html() so the svg doesn't wipe it out
		return $btn;
	}
}
