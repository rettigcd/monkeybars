import { makeObservable } from "~/lib/observable";

// User-adjustable gallery settings, persisted to localStorage.
// Values are whole percentages (100 = default size) so +/-10 steps don't drift.
const STORAGE_KEY = "gallerySettings";

// TODO: remove sometime in 2027, once this has run on all computers.
// The gallery used to be the "side panel" and saved its settings under "sidePanelSettings".
// Move them to the new key (unless already there) and delete the old one.
const OLD_STORAGE_KEY = "sidePanelSettings";
const oldSettings = localStorage.getItem(OLD_STORAGE_KEY);
if (oldSettings !== null) {
	if (localStorage.getItem(STORAGE_KEY) === null)
		localStorage.setItem(STORAGE_KEY, oldSettings);
	localStorage.removeItem(OLD_STORAGE_KEY);
}

export const MIN_SCALE = 30;
export const MAX_SCALE = 300;

class PanelSettings {
	public imageScale = 100; // gallery thumbnails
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
