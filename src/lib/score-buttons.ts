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

const columnCss: Css = {
	position: "absolute",
	top: "50%",
	right: "8px",
	transform: "translateY(-50%)",
	transformOrigin: "right center",
	display: "none",
	flexDirection: "column",
	gap: "3px",
};

// Shared by the score buttons and the side panel's video badge so they match.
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

const SLIDE_SECONDS = 1;

// A column of score buttons that appears along the right edge of a thumbnail while the mouse is over it.
// Clicking a button calls onScore with that button's score (12 = Ideal ... 8 = Marginal),
// hides the column and slides the clicked button itself into the host's top right corner, where it stays.
// host must be position:relative (or otherwise positioned) so the column overlays it.
export class ScoreButtons {
	public readonly column: ElementBuilder<HTMLDivElement>;
	private cornerButton?: { btn: HTMLElement; next: Node | null }; // next: where it goes back in the column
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
		if (this.cornerButton)
			this.cornerButton.btn.style.transform = `scale(${this.scale})`;
	}

	// Slides the clicked button from where it is to the top right corner with a CSS transition.
	// It moves out of the column (which gets hidden) into the host, keeping its place on screen as the start.
	private slideToCorner(btn: HTMLElement): void {
		this.returnCornerButton();

		const from = btn.getBoundingClientRect();
		const hostRect = this.host.getBoundingClientRect();
		this.cornerButton = { btn, next: btn.nextSibling };
		Object.assign(btn.style, {
			position: "absolute",
			top: `${from.top - hostRect.top}px`,
			right: `${hostRect.right - from.right}px`,
			transform: `scale(${this.scale})`, // the column's scale no longer applies
			transformOrigin: "top right", // so top/right place the scaled button's corner
			pointerEvents: "none",
			transition: `top ${SLIDE_SECONDS}s ease-in-out, right ${SLIDE_SECONDS}s ease-in-out`,
		});
		this.host.append(btn); // before onScore runs, so the download progress/checkmark is drawn on top

		void btn.offsetHeight; // apply the starting position first, or the browser skips the transition
		btn.style.top = "0";
		btn.style.right = "0";
	}

	// Puts the button in the corner back in its place in the column (when a different score is clicked).
	private returnCornerButton(): void {
		if (!this.cornerButton)
			return;
		const { btn, next } = this.cornerButton;
		Object.assign(btn.style, { position: "relative", top: "", right: "", transform: "", transformOrigin: "", pointerEvents: "", transition: "" });
		this.column.el.insertBefore(btn, next);
		this.cornerButton = undefined;
	}

	// Gray out (still clickable) once the image has been downloaded.
	public dim(): void {
		this.column.css({ opacity: "0.35", filter: "grayscale(1)" });
	}

	private buildButton({ score, label, color, svg }: ScoreOption, onScore: (score: number) => void) {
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
			.on("click", (event: Event) => {
				event.stopPropagation(); // not a click on the image itself
				event.preventDefault();  // and don't follow the link when the host is an <a> (VSCO)
				this.slideToCorner($btn.el); // while the column is still showing, so the button's position is known
				this.column.css({ display: "none" }); // until the mouse leaves and comes back
				$btn.css({ outline: "none" });        // a hidden button doesn't get mouseleave
				$label.css({ display: "none" });
				onScore(score);
			});
		$btn.el.append($label.el); // after .html() so the svg doesn't wipe it out
		return $btn;
	}
}
