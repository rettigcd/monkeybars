import { $ } from "~/lib/dom3";
import { saveBytesToFile } from "~/lib/download";
import { formatDateForFilename } from "~/lib/time";
import { captureVideoFrameJpeg } from "~/lib/video-frame";
import { identifyPlayingVideo } from "../services/playing-video";
import { pageOwnerName } from "../services/instaDom";
import { showToast } from "./toast";
import { buildVideoControls, describeCaptureError } from "./video-controls";

const minVideoWidth = 150;   // ignore tiny videos (icons, previews)
const topInset = 24;         // keeps clear of a story's progress segments
const hideDelayMs = 300;     // grace period so moving from the video onto the bar doesn't flicker
const maxZ = "2147483000";

// Saves the frame with the post's metadata when we can tell which post/story it is, otherwise as a plain JPEG.
async function captureFrame(video: HTMLVideoElement): Promise<void> {
	try {
		const media = identifyPlayingVideo(video);
		if (media) {
			const name = await media.saveVideoFrameAsync(video);
			void showToast(`frame saved: ${name}`, 3000);
			return;
		}
		const frame = await captureVideoFrameJpeg(video);
		const name = `${pageOwnerName || "instagram"} ${formatDateForFilename(new Date())} ${frame.stamp}.jpg`;
		saveBytesToFile(frame.jpeg, name, "image/jpeg");
		void showToast(`frame saved WITHOUT post info (couldn't identify this video): ${name}`, 5000);
	} catch (err) {
		console.error("video frame capture failed", err);
		void showToast(`frame capture failed: ${describeCaptureError(err)}`, 5000);
	}
}

// Instagram's own <video> players (post pop-ups, stories, highlights, collections) get the same
// inspection buttons as the gallery player: one shared button bar that floats over whichever
// video the mouse is on. The video is found by position (elementsFromPoint) because Instagram
// stacks its own click-catching layers over the top of it.
export function startPageVideoControls(): void {
	let current: HTMLVideoElement | undefined;
	let bar: HTMLElement | undefined;
	let controls: ReturnType<typeof buildVideoControls> | undefined;
	let hideTimer: number | undefined;
	let mouse = { x: -1, y: -1 };
	let frame = 0;

	function ensureBar(): HTMLElement {
		if (bar) return bar;
		controls = buildVideoControls(() => current, captureFrame);
		bar = $("div")
			.css({ position: "fixed", zIndex: maxZ, display: "none", transform: "translateX(-50%)" })
			.withChildren(controls.el).el;
		// Keep our clicks away from Instagram (pausing, muting, advancing the story).
		for (const type of ["pointerdown", "mousedown", "mouseup", "click", "dblclick"])
			bar.addEventListener(type, event => event.stopPropagation());
		document.body.appendChild(bar);
		return bar;
	}

	function show(video: HTMLVideoElement): void {
		const el = ensureBar();
		if (current !== video) {
			controls!.closeMenu();
			current = video;
			controls!.refresh();
		}
		window.clearTimeout(hideTimer);
		hideTimer = undefined;
		el.style.display = "block";
		place();
	}

	function hide(): void {
		if (bar) bar.style.display = "none";
		controls?.closeMenu();
		current = undefined;
	}

	// Centers the bar near the top of the video (clamped to what's visible).
	function place(): void {
		if (!bar || !current) return;
		if (!current.isConnected) return hide();
		const rect = current.getBoundingClientRect();
		bar.style.left = `${rect.left + rect.width / 2}px`;
		bar.style.top = `${Math.max(rect.top, 0) + topInset}px`;
	}

	// The biggest visible <video> whose on-screen rectangle contains the point. Done by rectangle, not
	// elementsFromPoint, because Instagram's video elements can be pointer-events:none (invisible to hit-testing).
	// "Biggest" because stories also render smaller neighbor cards.
	function videoAt(x: number, y: number): HTMLVideoElement | undefined {
		let best: HTMLVideoElement | undefined, bestArea = 0;
		for (const video of document.querySelectorAll("video")) {
			if (video.closest("#galleryPanel")) continue; // the gallery's player has its own buttons
			const { left, right, top, bottom, width, height } = video.getBoundingClientRect();
			if (width < minVideoWidth || x < left || x > right || y < top || y > bottom) continue;
			if (getComputedStyle(video).visibility === "hidden") continue;
			if (width * height > bestArea) { best = video; bestArea = width * height; }
		}
		return best;
	}

	function onMouseMove(event: MouseEvent): void {
		mouse = { x: event.clientX, y: event.clientY };
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			const stack = document.elementsFromPoint(mouse.x, mouse.y);
			if (bar && stack.includes(bar)) { // on the bar itself: stay put
				window.clearTimeout(hideTimer);
				hideTimer = undefined;
				return;
			}
			const video = videoAt(mouse.x, mouse.y);
			if (video) show(video);
			else if (current && hideTimer === undefined)
				hideTimer = window.setTimeout(() => { hideTimer = undefined; hide(); }, hideDelayMs);
		});
	}

	document.addEventListener("mousemove", onMouseMove, true);
	window.addEventListener("scroll", place, true);
	window.addEventListener("resize", place);
}
