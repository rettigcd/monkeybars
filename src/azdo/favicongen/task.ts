// Clipboard-with-check glyph in Azure DevOps' Task yellow, transparent background.
const taskSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="geometricPrecision"><path fill="#F2CB1D" fill-rule="evenodd" d="M3 3h5V1h8v2h5v20H3zM7 12l-2 2 5 5 9-9-2-2-7 7zM8 5v2h8V5z"/><path fill="none" stroke="#333" stroke-width="1.5" stroke-linejoin="round" d="M3 3h5V1h8v2h5v20H3z"/></svg>`;

export function setTaskFavicon(): string {
	document
		.querySelectorAll(
			'link[rel="icon"], link[rel="shortcut icon"]'
		)
		.forEach(link => link.remove());

	const link = document.createElement("link");
	link.rel = "icon";
	link.type = "image/svg+xml";
	link.href = "data:image/svg+xml," + encodeURIComponent(taskSvg);

	document.head.appendChild(link);

	return taskSvg;
}
