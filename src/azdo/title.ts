// Azure DevOps titles work item pages "User Story 12345: Story title - Boards".
// Drop the "User Story " / "Feature " / "Task " prefix so the tab starts with the number.
const typePrefix = /^(User Story|Feature|Task) (?=\d)/;

export function stripTypePrefix(title: string): string {
	return title.replace(typePrefix, "");
}

// Stripping removes the type from the title, so remember it for the favicon.
export type WorkItemKind = "story" | "feature" | "task";

const kindByType: Record<string, WorkItemKind> = {
	"User Story": "story",
	"Feature": "feature",
	"Task": "task",
};

let currentKind: WorkItemKind = "story";
let strippedTitle: string | undefined;

export function getWorkItemKind(): WorkItemKind {
	return currentKind;
}

let onTitleChange: (() => void) | undefined;

function fixTitle() {
	const title = document.title;
	const match = typePrefix.exec(title);
	if (match) {
		currentKind = kindByType[match[1]];
		document.title = stripTypePrefix(title);
		strippedTitle = document.title;
	} else if (title !== strippedTitle) {
		currentKind = "story"; // a new title that names no type we know
	}
	onTitleChange?.();
}

// The SPA rewrites document.title on every navigation/load, so watch for changes.
// Re-assigning a stripped title no longer matches the prefix, so this can't loop.
export function watchTitle(onChange?: () => void): void {
	onTitleChange = onChange;
	fixTitle();
	new MutationObserver(fixTitle).observe(document, {
		subtree: true,
		childList: true,
		characterData: true,
	});
}
