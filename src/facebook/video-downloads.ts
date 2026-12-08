import { con } from "~/lib/console";
import { bestDashVideo, downloadDashVideo } from "~/lib/dash-download";
import { saveBytesToFile } from "~/lib/download";
import { downloadAsync } from "~/lib/gm";
import { setButton, VideoButtons } from "~/lib/video-buttons";
import { buildVideoFilename } from "~/lib/video-filename";
import { findVideoId } from "./video-id";
import type { FacebookVideo, VideoStore } from "./video-store";

const VIDEO_TIMEOUT_MS = 5 * 60_000;

// Rough long-edge size of Facebook's ready-made MP4s: the DASH tracks are only worth it if bigger.
const HD_SIZE = 1280;
const SD_SIZE = 640;

// Console text colors (used with %c), to pick the results out of Facebook's noise.
const SAVED = "color: green";
const FAILED = "color: red";

// Facebook's download button (and hotkey): works out which video it is, then saves it.
export class VideoDownloads {
	private readonly buttons = new VideoButtons("facebook", (el, btn) => this.download(el, btn));

	public constructor(private readonly store: VideoStore) {}

	public downloadOnScreen(): void {
		this.buttons.downloadOnScreen();
	}

	private async download(el: HTMLVideoElement, btn?: HTMLElement): Promise<void> {
		this.store.scanPageData();
		const id = findVideoId(el);
		const video = this.store.get(id);
		if (!video || !(video.hdUrl || video.sdUrl || video.dashManifest)) {
			con.print(id
				? `%cfacebook: no download URL seen for video ${id} - try reloading on the video's own page`
				: "%cfacebook: couldn't tell which video this is", FAILED, video);
			setButton(btn, "✗", "Can't download this video - see the console");
			return;
		}

		const name = filenameFor(video);
		setButton(btn, "…", `Downloading ${name}`);
		try {
			await saveVideoAsync(video, name, percent => setButton(btn, `${percent}%`, `Downloading ${name}`));
			setButton(btn, "✓", `Saved ${name}`);
			con.print("%cfacebook: saved %s", SAVED, name);
		}
		catch (err) {
			setButton(btn, "✗", "Download failed - see the console");
			con.print("%cfacebook: download failed: %s", FAILED, name, video, err);
		}
	}
}

// "author - YYYYMMDDHHMMSS - text.mp4"; the video id stands in for a missing author or date.
export function filenameFor({ id, author, createTime, desc = "" }: FacebookVideo): string {
	const name = buildVideoFilename({ author: author ?? "facebook", createTime, desc });
	return author && createTime ? name : name.replace(/\.mp4$/, ` - ${id}.mp4`);
}

// Best quality first: the DASH video + audio muxed here, else the ready-made MP4.
async function saveVideoAsync(video: FacebookVideo, name: string, onPercent: (percent: number) => void): Promise<void> {
	const url = video.hdUrl ?? video.sdUrl;

	if (video.dashManifest) {
		try {
			const best = bestDashVideo(video.dashManifest, video.hdUrl ? HD_SIZE : video.sdUrl ? SD_SIZE : 0);
			if (best) {
				await downloadDashVideo(best, name, ({ loaded, total }) => onPercent(Math.floor(100 * loaded / total)));
				return;
			}
		}
		catch (err) {
			if (!url)
				throw err;
			con.print("facebook: best quality failed, using the standard MP4", err);
		}
	}

	if (!url)
		throw new Error("no MP4 URL");

	try {
		const response = await fetch(url); // no cookies: the video CDN refuses credentialed cross-site requests
		if (!response.ok)
			throw new Error(`HTTP ${response.status}`);
		saveBytesToFile(new Uint8Array(await response.arrayBuffer()), name, "video/mp4");
	}
	catch (err) {
		con.print("facebook: direct fetch failed, trying GM_download", err);
		await downloadAsync({ url, name, timeout: VIDEO_TIMEOUT_MS });
	}
}
