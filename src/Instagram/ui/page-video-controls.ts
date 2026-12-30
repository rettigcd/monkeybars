import { saveBytesToFile } from "~/lib/download";
import { startPageVideoControls } from "~/lib/page-video-controls";
import { formatDateForFilename } from "~/lib/time";
import { showToast } from "~/lib/toast";
import { describeCaptureError } from "~/lib/video-controls";
import { captureVideoFrameJpeg } from "~/lib/video-frame";
import { identifyPlayingVideo } from "../services/playing-video";
import { pageOwnerName } from "../services/instaDom";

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

// Post pop-ups, stories, highlights and collections. The gallery's player has its own buttons.
export function startInstagramVideoControls(): void {
	startPageVideoControls({ capture: captureFrame, ignoreWithin: "#galleryPanel" });
}
