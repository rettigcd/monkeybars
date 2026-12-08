import { formatDateForFilename } from "./time";

export type VideoNameParts = {
	author: string;
	createTime?: number; // seconds since 1970
	desc: string;        // caption
};

const MAX_CAPTION = 80; // characters of the caption kept in the filename

// "username - YYYYMMDDHHMMSS - caption.mp4" (caption cut to 80 characters; left out when empty).
export function buildVideoFilename({ author, createTime, desc }: VideoNameParts): string {
	const stamp = createTime ? formatDateForFilename(new Date(createTime * 1000)) : "";
	const caption = cleanForFilename(Array.from(cleanForFilename(desc)).slice(0, MAX_CAPTION).join("")); // Array.from: don't split an emoji in half
	return [cleanForFilename(author), stamp, caption].filter(Boolean).join(" - ") + ".mp4";
}

// One line, without the characters Windows forbids in filenames, and no trailing dots/spaces (also forbidden).
function cleanForFilename(text: string): string {
	return text
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[. ]+$/, "");
}
