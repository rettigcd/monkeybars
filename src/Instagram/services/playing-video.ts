import type { SingleImage } from "../models/single-image";
import { codeFromPath, type PlayingVideo, storyItemIdFromPath, videoLookup } from "./video-lookup";

// Stories & highlights (photo or video): /stories/<user>/<pk>/ names the item. Otherwise (highlights,
// or a story's first item before the url updates) the card's "posted ... ago" <time datetime=...>
// label identifies it by its exact posting time. The viewer also shows neighboring cards with
// their own labels, so use the nearest ancestor of the media that holds exactly one label.
export function findStoryItem(mediaEl: Element): SingleImage | undefined {
	const byUrl = videoLookup.getById(storyItemIdFromPath(location.pathname));
	if (byUrl)
		return byUrl;

	for (let ancestor = mediaEl.parentElement; ancestor; ancestor = ancestor.parentElement) {
		const times = ancestor.querySelectorAll("time[datetime]");
		if (times.length > 1)
			return undefined; // reached the neighboring cards without finding our own label
		if (times.length === 1)
			return videoLookup.getByTakenAt(Date.parse(times[0].getAttribute("datetime")!) / 1000);
	}
	return undefined;
}

// Traces a <video> playing on screen (whose src is an anonymous blob: url) back to the API data for its post or story item.
// Returns undefined when we have no data for it (e.g. it was never seen in an API response).
export function identifyPlayingVideo(videoEl: HTMLVideoElement): SingleImage | undefined {
	if (location.pathname.startsWith("/stories/")) {
		const storyItem = findStoryItem(videoEl);
		if (storyItem)
			return storyItem;
	}

	// For carousels: which slide is playing (matched by duration, else the url's 1-based ?img_index=)
	const imgIndex = Number(new URLSearchParams(location.search).get("img_index"));
	const playing: PlayingVideo = {
		duration: videoEl.duration,
		slideIndex: imgIndex > 0 ? imgIndex - 1 : undefined,
	};
	const pageCode = codeFromPath(location.pathname);
	const linkCode = codeFromPath(videoEl.closest("a[href]")?.getAttribute("href"));
	return videoLookup.get(pageCode, playing) ?? videoLookup.get(linkCode, playing);
}
