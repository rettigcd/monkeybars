import { describe, expect, it } from "vitest";
import { longestIncreasingSubsequence, reconcile } from "./reconcile";

const ids = (s: string) => s.split(" ").filter(Boolean);
const run = (snapshot: string, prefix: string, ended = false) => {
	const { posts, provisional } = reconcile(ids(snapshot), ids(prefix), ended);
	return { posts: posts.join(" "), provisional };
};
const alphabet = "A B C D E F G H I J K L M N O P Q R S T U V W X Y Z";

describe("reconcile", () => {
	it.each([
		["newly saved posts", "A B C D E F", "X Y A B", "X Y A B C D E F", false],
		["unsaved posts", "A B C D E F G", "A C E", "A C E F G", false],
		["older posts discovered", "A B C D", "A B C D E F", "A B C D E F", false],
		["new posts, no anchor", "A B C D", "X Y Z", "X Y Z A B C D", true],
		["no changes", "A B C D E", "A B C", "A B C D E", false],
		["removed first post", "A B C D", "B C", "B C D", false],
		["re-saved old post", "A B C D E F", "E A B", "E A B C D F", false],
		["re-saved post, single anchor", "A B C D E", "X Y E", "X Y E A B C D", true],
		["too many inferred removals", alphabet, "X Y Z", "X Y Z A B C D E F G H I J K L M N O P Q R S T U V W", true],
	])("%s", (_name, snapshot, prefix, expected, provisional) => {
		expect(run(snapshot, prefix)).toEqual({ posts: expected, provisional });
	});

	it("full scan replaces everything", () => {
		expect(run("A B C D", "A C", true)).toEqual({ posts: "A C", provisional: false });
	});

	it("full scan of an empty list empties it", () => {
		expect(run("A B C", "", true)).toEqual({ posts: "", provisional: false });
	});

	it("empty snapshot takes the prefix as-is", () => {
		expect(run("", "A B C")).toEqual({ posts: "A B C", provisional: false });
	});

	it("empty prefix keeps the snapshot", () => {
		expect(run("A B C", "")).toEqual({ posts: "A B C", provisional: true });
	});

	it("duplicate observations do not create duplicates", () => {
		expect(run("A B C D", "A B A B C")).toEqual({ posts: "A B C D", provisional: false });
	});

	it("allows large removals once enough anchors confirm them", () => {
		// 3 posts unsaved at the top, confirmed by 3 anchors.
		expect(run("A B C D E F G", "D E F")).toEqual({ posts: "D E F G", provisional: false });
		// ...but not by 2.
		expect(run("A B C D E F G", "D E")).toEqual({ posts: "D E A B C F G", provisional: true });
	});
});

describe("longestIncreasingSubsequence", () => {
	it.each([
		[[], []],
		[[5], [5]],
		[[3, 1, 2], [1, 2]],
		[[4, 0, 1, 2, 3], [0, 1, 2, 3]],
		[[25, 0, 1], [0, 1]],
	])("%j -> %j", (input, expected) => {
		expect(longestIncreasingSubsequence(input)).toEqual(expected);
	});

	it("finds a longest run when there are several", () => {
		const input = [0, 8, 4, 12, 2, 10, 6, 14];
		const result = longestIncreasingSubsequence(input);
		expect(result).toHaveLength(4);
		result.forEach((v, i) => i > 0 && expect(v).toBeGreaterThan(result[i - 1]));
		// it's a subsequence of the input
		let pos = 0;
		for (const v of result) {
			const at = input.indexOf(v, pos);
			expect(at).toBeGreaterThanOrEqual(0);
			pos = at + 1;
		}
	});
});
