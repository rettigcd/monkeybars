export type PhotoResult =
	| { status: "ok"; blob: Blob }
	| { status: "missing" }	// the server answered: there is no photo
	| { status: "error" };	// timeout, network, server error... try again next time

export function photoUrl(employeeId: number | string): string {
	return `https://intranetapps.tql.com/api/photo/photos/${employeeId}`;
}

// The photo if the browser already has it, without contacting the server.  Null if not.
export async function cachedPhotoAsync(employeeId: number | string): Promise<Blob | null> {
	try {
		// Answers 504 when not cached.  Any age of cached copy is accepted.
		const resp = await fetch(photoUrl(employeeId), { cache: "only-if-cached", mode: "same-origin" });
		if (!resp.ok || resp.redirected) return null;
		const blob = await resp.blob();
		return blob.type.startsWith("image/") && blob.size > 0 ? blob : null;
	} catch {
		return null;
	}
}

export async function fetchPhotoAsync(employeeId: number | string, timeoutMs = 5000): Promise<PhotoResult> {
	try {
		const resp = await fetch(photoUrl(employeeId), { signal: AbortSignal.timeout(timeoutMs) });
		// A redirect is likely a sign-in page, which says nothing about the photo.
		if (resp.redirected) return { status: "error" };
		if (resp.status === 404) return { status: "missing" };
		if (!resp.ok) return { status: "error" };
		const blob = await resp.blob();
		return blob.type.startsWith("image/") && blob.size > 0
			? { status: "ok", blob }
			: { status: "missing" };
	} catch {
		return { status: "error" };
	}
}
