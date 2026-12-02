import { con } from "~/lib/console";
import type { PicGroup } from "./models/pic-group";

// Case-insensitive substring search of captions, newest first.
export function findByCaption(groups: Iterable<PicGroup>, text: string): PicGroup[] {
	const needle = text.toLowerCase();
	if (!needle) return [];
	return [...new Set(groups)]
		.filter(g => g.captionText?.toLowerCase().includes(needle))
		.sort((a, b) => b.dateMs - a.dateMs);
}

export function logCaptionSearch(groups: Iterable<PicGroup>, text: string): void {
	const matches = findByCaption(groups, text);
	for (const { owner, date, captionText } of matches)
		con.print(`${owner}  ${date.toLocaleDateString()}\n${captionText}`);
	con.print(`${matches.length} caption(s) contain "${text}".`);
}
