import { $ } from "~/lib/dom3";
import { clampScale, panelSettings, type ScaleSetting } from "./panel-settings";

type Css = Partial<CSSStyleDeclaration>;

const STEP = 10;

const backdropCss: Css = {
	position: "fixed",
	inset: "0",
	background: "rgba(0,0,0,0.5)",
	zIndex: "100000",
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
};

const boxCss: Css = {
	background: "white",
	color: "black",
	fontFamily: "Tahoma, sans-serif",
	fontSize: "14px",
	borderRadius: "8px",
	padding: "12px 16px 16px",
	minWidth: "260px",
	boxShadow: "0 4px 20px rgba(0,0,0,0.5)",
};

const stepButtonCss: Css = {
	width: "28px",
	height: "28px",
	fontSize: "16px",
	cursor: "pointer",
	border: "1px solid #999",
	borderRadius: "4px",
	background: "#eee",
};

// Settings dialog for the side panel. Built on first open, then shown/hidden.
export class SettingsModal {
	private backdrop?: HTMLDivElement;

	private readonly onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Escape")
			this.close();
		event.stopPropagation(); // keep page hotkeys (o, x, d, ...) from firing while open
	};

	public open(): void {
		this.backdrop ??= this.build();
		this.backdrop.style.display = "flex";
		document.addEventListener("keydown", this.onKeyDown, true);
	}

	public close(): void {
		if (this.backdrop)
			this.backdrop.style.display = "none";
		document.removeEventListener("keydown", this.onKeyDown, true);
	}

	private build(): HTMLDivElement {
		const box = $("div")
			.css(boxCss)
			.on("click", (event: Event) => event.stopPropagation())
			.withChildren(
				$("div")
					.css({ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" })
					.withChildren(
						$("b").txt("Side Panel Settings"),
						$("span").txt("✕").css({ cursor: "pointer", fontSize: "16px", padding: "0 4px" })
							.on("click", () => this.close()),
					),
				this.buildScaleRow("Image size", "imageScale"),
				this.buildScaleRow("Button icon size", "iconScale"),
			);

		return $("div")
			.css(backdropCss)
			.on("click", () => this.close())
			.withChildren(box)
			.appendTo(document.body)
			.el;
	}

	private buildScaleRow(label: string, setting: ScaleSetting) {
		const $value = $("span").css({ display: "inline-block", width: "48px", textAlign: "center" });
		panelSettings.listen(setting, ({ newValue }) => $value.txt(`${newValue}%`), true);

		const step = (delta: number) => () => panelSettings[setting] = clampScale(panelSettings[setting] + delta);

		return $("div")
			.css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", margin: "6px 0" })
			.withChildren(
				$("span").txt(label),
				$("span").css({ display: "flex", alignItems: "center" }).withChildren(
					$("button").txt("−").attr("title", `-${STEP}%`).css(stepButtonCss).on("click", step(-STEP)),
					$value,
					$("button").txt("+").attr("title", `+${STEP}%`).css(stepButtonCss).on("click", step(+STEP)),
				),
			);
	}
}
