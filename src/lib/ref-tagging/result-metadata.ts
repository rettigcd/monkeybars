import { cleanTags, formatPhotoDate, type KeiblerMetadata, type KeiblerTagValue } from "~/lib/image-metadata";
import { baseName, type Reference, type Tag } from "./reference";

// The tag group naming the reference files, e.g. "firefly-ref"
export const refTag = (appId: string): string => `${appId}-ref`;

const sameValue = (a: KeiblerTagValue, b: KeiblerTagValue): boolean => JSON.stringify(a) === JSON.stringify(b);

// Metadata for a downloaded result: the listed tags, plus an "<app>-ref" tag naming the reference files.
export function buildResultMetadata(appId: string, refs: readonly Reference[], listed: readonly Tag[], size: { w: number; h: number } | undefined, now: Date): KeiblerMetadata {
	const tags: Record<string, KeiblerTagValue[]> = {};
	const add = (key: string, value: KeiblerTagValue): void => {
		const list = (tags[key] ??= []);
		if (!list.some(x => sameValue(x, value)))
			list.push(value);
	};

	for (const tag of listed)
		add(tag.key, tag.value);

	for (const ref of refs)
		add(refTag(appId), baseName(ref.filename));

	return {
		up: 0,
		tags: cleanTags(tags),
		...size && { imageSize: size },
		photoDate: formatPhotoDate(now),
	};
}
