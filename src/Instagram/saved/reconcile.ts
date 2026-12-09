// Pure merge logic for the Saved > All Posts tracker. No DOM or storage access.
//
// Rule: trust Instagram for the prefix observed continuously from the top of the list,
// and keep the stored part that hasn't been observed yet.

export type ReconcileResult = {
	posts: string[];
	// True when deletions were possible but not safe to infer yet (see reconcile).
	provisional: boolean;
};

export function dedupe(ids: readonly string[]): string[] {
	return [...new Set(ids)];
}

// Merges a prefix observed continuously from the top of the list into the
// list stored at session start (snapshot). Both are newest-saved first.
//
// ended: the prefix reached the end of the list, so it IS the whole list.
//
// Otherwise:
//  - Anchors are prefix posts that are also in the snapshot. The longest run of anchors
//    whose snapshot order is unchanged are posts that stayed put; other anchors were re-saved.
//  - Snapshot posts before the last stayed-put anchor that are missing from the prefix were unsaved.
//  - Deletions are only inferred with at least 2 stayed-put anchors, and never more deletions than
//    anchors. With a single anchor, "older posts were unsaved" and "an old post was re-saved to the
//    top" look identical. As the prefix grows, real deletions eventually pass this check.
export function reconcile(snapshot: readonly string[], prefix: readonly string[], ended: boolean): ReconcileResult {
	const observed = dedupe(prefix);
	if (ended)
		return { posts: observed, provisional: false };

	const stored = dedupe(snapshot);
	const inObserved = new Set(observed);
	const storedIndex = new Map(stored.map((id, i) => [id, i]));

	const anchorIndexes = observed
		.filter(id => storedIndex.has(id))
		.map(id => storedIndex.get(id)!);
	const stayed = longestIncreasingSubsequence(anchorIndexes);

	const notObserved = (id: string) => !inObserved.has(id);
	const keepEverything = (): ReconcileResult => ({
		posts: [...observed, ...stored.filter(notObserved)],
		// Nothing left to reconcile if the snapshot was empty or fully covered.
		provisional: stored.some(notObserved),
	});

	if (stayed.length < 2)
		return keepEverything();

	const lastAnchor = stayed[stayed.length - 1];
	const removals = stored.slice(0, lastAnchor).filter(notObserved).length;
	if (removals > stayed.length)
		return keepEverything();

	return {
		posts: [...observed, ...stored.slice(lastAnchor + 1).filter(notObserved)],
		provisional: false,
	};
}

// Returns the values of a longest strictly increasing subsequence (O(n log n)).
export function longestIncreasingSubsequence(values: readonly number[]): number[] {
	const tailIdx: number[] = []; // tailIdx[k] = index (into values) of smallest tail of an increasing run of length k+1
	const prevIdx: number[] = new Array(values.length);

	for (let i = 0; i < values.length; ++i) {
		const v = values[i];
		let lo = 0, hi = tailIdx.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (values[tailIdx[mid]] < v) lo = mid + 1;
			else hi = mid;
		}
		prevIdx[i] = lo > 0 ? tailIdx[lo - 1] : -1;
		tailIdx[lo] = i;
	}

	const result: number[] = [];
	for (let i = tailIdx.length ? tailIdx[tailIdx.length - 1] : -1; i >= 0; i = prevIdx[i])
		result.push(values[i]);
	return result.reverse();
}
