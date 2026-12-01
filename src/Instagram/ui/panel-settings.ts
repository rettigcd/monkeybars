import { makeObservable } from "~/lib/observable";

// User-adjustable side panel settings, persisted to localStorage.
// Values are whole percentages (100 = default size) so +/-10 steps don't drift.
const STORAGE_KEY = "sidePanelSettings";
export const MIN_SCALE = 30;
export const MAX_SCALE = 300;

class PanelSettings {
	public imageScale = 100; // side panel thumbnails
	public iconScale = 100;  // score buttons + video badge
}

export type ScaleSetting = "imageScale" | "iconScale";

function load(): PanelSettings {
	const settings = new PanelSettings();
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<PanelSettings>;
		for (const key of ["imageScale", "iconScale"] as const)
			if (typeof saved[key] === "number")
				settings[key] = clampScale(saved[key]);
	}
	catch { /* bad JSON - use defaults */ }
	return settings;
}

export function clampScale(value: number): number {
	return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value)));
}

export const panelSettings = makeObservable(load());

const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify({
	imageScale: panelSettings.imageScale,
	iconScale: panelSettings.iconScale,
}));
panelSettings.listen("imageScale", save);
panelSettings.listen("iconScale", save);
