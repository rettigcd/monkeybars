import { cleanTags, formatPhotoDate, type KeiblerMetadata, type KeiblerTagValue } from "~/lib/image-metadata";
import { activeTags, baseName, type ManualTag, type Reference } from "./reference";

export const REF_TAG = "firefly-ref";

const sameValue = (a: KeiblerTagValue, b: KeiblerTagValue): boolean => JSON.stringify(a) === JSON.stringify(b);

// Metadata for a downloaded result: every reference's existing tags are carried forward,
// plus a "firefly-ref" tag naming the reference files, plus any tags typed in by hand.
export function buildResultMetadata(refs: readonly Reference[], manual: readonly ManualTag[], size: { w: number; h: number } | undefined, now: Date): KeiblerMetadata {
	const tags: Record<string, KeiblerTagValue[]> = {};
	const add = (key: string, value: KeiblerTagValue): void => {
		const list = (tags[key] ??= []);
		if (!list.some(x => sameValue(x, value)))
			list.push(value);
	};

	for (const ref of refs) {
		for (const [key, value] of activeTags(ref))
			add(key, value);
		add(REF_TAG, baseName(ref.filename));
	}

	for (const m of manual)
		add(m.key, m.value);

	return {
		up: 0,
		tags: cleanTags(tags),
		...size && { imageSize: size },
		photoDate: formatPhotoDate(now),
	};
}
