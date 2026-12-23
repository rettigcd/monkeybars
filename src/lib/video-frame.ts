import { throwExp } from "./throw";

export type VideoFrame = {
	jpeg: Uint8Array;
	width: number;
	height: number;
	stamp: string; // playback position, e.g. "0m12.4s" - for file names
};

// Draws the video's current frame onto a canvas and encodes it as a JPEG.
// Throws (e.g. SecurityError) if the browser won't let us read the frame back -
// a cross-origin video without CORS taints the canvas. blob: videos are fine.
export async function captureVideoFrameJpeg(video: HTMLVideoElement): Promise<VideoFrame> {
	if (!video.videoWidth)
		throw new Error("video has not loaded yet");
	const canvas = document.createElement("canvas");
	canvas.width = video.videoWidth;
	canvas.height = video.videoHeight;
	const context = canvas.getContext("2d") ?? throwExp("no 2d canvas context");
	context.drawImage(video, 0, 0, canvas.width, canvas.height);
	const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.95)); // throws SecurityError if tainted
	if (!blob)
		throw new Error("could not encode frame");
	const t = video.currentTime;
	return {
		jpeg: new Uint8Array(await blob.arrayBuffer()),
		width: canvas.width,
		height: canvas.height,
		stamp: `${Math.floor(t / 60)}m${(t % 60).toFixed(1)}s`,
	};
}
