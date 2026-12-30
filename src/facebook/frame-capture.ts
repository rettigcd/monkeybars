import { con } from "~/lib/console";
import { saveBytesToFile } from "~/lib/download";
import { formatPhotoDate, type KeiblerMetadata, writeJpegMetadata } from "~/lib/image-metadata";
import { formatDateForFilename } from "~/lib/time";
import { showToast } from "~/lib/toast";
import { describeCaptureError } from "~/lib/video-controls";
import { captureVideoFrameJpeg, type VideoFrame } from "~/lib/video-frame";
import { filenameFor } from "./video-downloads";
import { findVideoId } from "./video-id";
import type { FacebookVideo, VideoStore } from "./video-store";

// Saves the frame with the video's author and date when we can tell which video it is, otherwise as a plain JPEG.
export async function captureFrame(store: VideoStore, el: HTMLVideoElement): Promise<void> {
	try {
		store.scanPageData();
		const video = store.get(findVideoId(el));
		const frame = await captureVideoFrameJpeg(el);
		if (video) {
			const name = filenameFor(video).replace(/\.mp4$/, ` ${frame.stamp}.jpg`);
			saveBytesToFile(writeJpegMetadata(frame.jpeg, metadataFor(video, frame)), name, "image/jpeg");
			void showToast(`frame saved: ${name}`, 3000);
			return;
		}
		const name = `facebook ${formatDateForFilename(new Date())} ${frame.stamp}.jpg`;
		saveBytesToFile(frame.jpeg, name, "image/jpeg");
		void showToast(`frame saved WITHOUT video info (couldn't identify this video): ${name}`, 5000);
	}
	catch (err) {
		con.print("facebook: video frame capture failed", err);
		void showToast(`frame capture failed: ${describeCaptureError(err)}`, 5000);
	}
}

export function metadataFor({ author, createTime }: FacebookVideo, { width, height }: Pick<VideoFrame, "width" | "height">): KeiblerMetadata {
	return {
		up: 0,
		...author && { tags: { facebook: [author] } },
		imageSize: { w: width, h: height },
		...createTime && { photoDate: formatPhotoDate(new Date(createTime * 1000)) },
	};
}
