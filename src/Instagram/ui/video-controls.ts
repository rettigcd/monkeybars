import { $ } from "~/lib/dom3";
import { iconButtonCss } from "~/lib/score-buttons";

type Css = Partial<CSSStyleDeclaration>;

const frameSec = 1 / 30; // assumes ~30fps; Instagram doesn't expose the real rate
const speeds = [0.25, 0.5, 1, 2];

export const controlButtonCss: Css = {
	...iconButtonCss,
	width: "auto", height: "auto", padding: "1px 5px", fontSize: "11px", lineHeight: "14px",
	position: "static", background: "rgba(0,0,0,0.65)", color: "white", cursor: "pointer",
	borderRadius: "3px", userSelect: "none",
};

export interface VideoControls {
	el: HTMLElement;     // the button row: previous frame, next frame, speed, capture
	refresh(): void;     // call when the target video changes (re-reads its playback speed)
	closeMenu(): void;   // closes the speed popup
}

// Why a frame capture failed, in words for a toast.
export function describeCaptureError(err: unknown): string {
	return err instanceof DOMException && err.name === "SecurityError"
		? "the video's server doesn't allow reading its frames (CORS)"
		: err instanceof Error ? err.message : String(err);
}

// A compact row of video-inspection buttons: |◀ previous frame, ▶| next frame, speed (click for a popup), 📷 capture.
// The target video is looked up on every click so one row can serve whichever video is current.
export function buildVideoControls(
	getVideo: () => HTMLVideoElement | undefined,
	capture: (video: HTMLVideoElement) => Promise<void>,
): VideoControls {
	const withVideo = (action: (video: HTMLVideoElement) => void) => () => {
		const video = getVideo();
		if (video) action(video);
	};
	const step = (dir: number) => withVideo(video => {
		video.pause();
		video.currentTime = Math.max(0, video.currentTime + dir * frameSec);
	});

	const speedButton = $("span").txt("1x").css(controlButtonCss).attr("title", "Playback speed").el;
	const speedMenu = $("div").css({ position: "absolute", top: "100%", left: "0", marginTop: "2px", display: "none", flexDirection: "column", gap: "1px", zIndex: "1" }).el;
	const speedWrap = $("span").css({ position: "relative" }).withChildren(speedButton, speedMenu).el;

	// Capture phase so a click Instagram swallows still closes the popup; clicks on the speed button itself toggle it.
	const closeOnOutsideClick = (event: Event) => { if (!speedWrap.contains(event.target as Node)) closeMenu(); };
	const closeMenu = () => {
		speedMenu.style.display = "none";
		document.removeEventListener("click", closeOnOutsideClick, true);
	};
	for (const rate of speeds)
		speedMenu.appendChild($("span").txt(`${rate}x`).css(controlButtonCss).on("click", () => {
			const video = getVideo();
			if (video) video.playbackRate = rate;
			speedButton.textContent = `${rate}x`;
			closeMenu();
		}).el);
	speedButton.addEventListener("click", () => {
		if (speedMenu.style.display !== "none") return closeMenu();
		speedMenu.style.display = "flex";
		document.addEventListener("click", closeOnOutsideClick, true);
	});

	const el = $("div").css({ display: "flex", gap: "3px", alignItems: "flex-start" }).withChildren(
		$("span").txt("|◀").css(controlButtonCss).attr("title", "Previous frame").on("click", step(-1)).el,
		$("span").txt("▶|").css(controlButtonCss).attr("title", "Next frame").on("click", step(1)).el,
		speedWrap,
		$("span").txt("📷").css(controlButtonCss).attr("title", "Capture this frame")
			.on("click", withVideo(video => { video.pause(); void capture(video); })).el,
	).el;

	return {
		el,
		closeMenu,
		refresh: () => { speedButton.textContent = `${getVideo()?.playbackRate ?? 1}x`; },
	};
}
