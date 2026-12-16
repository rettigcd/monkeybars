import { describe, expect, it, vi } from "vitest";
import { getWorkItemKind, watchTitle } from "./title";

describe("watchTitle", () => {
	it("keeps the work item type through later page changes", async () => {
		const onChange = vi.fn();
		document.title = "Task 573198 Some title";
		watchTitle(onChange);
		expect(document.title).toBe("573198 Some title");

		onChange.mockClear();
		document.body.appendChild(document.createElement("div"));
		await vi.waitFor(() => expect(onChange).toHaveBeenCalled());

		expect(getWorkItemKind()).toBe("task");
	});
});
