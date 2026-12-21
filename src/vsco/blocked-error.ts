import { openInTab } from "~/lib/gm";

// Cloudflare blocks: 429 = rate limit, 403/503 = challenge (Cloudflare sets cf-mitigated: challenge).

export type BlockKind = "rate-limit" | "challenge";

// ---- Request history: lets a block report say what we were doing when Cloudflare tripped. ----

interface RequestRecord { time: number; status: number; kind: string; }

const maxHistory = 2000;
const runGapMs = 2 * 60_000; // a pause longer than this starts a new "run" of requests
const history: RequestRecord[] = [];
let totalRequests = 0;
const pageLoadTime = Date.now();

function classifyUrl(url: string): string {
	if (url.includes("/api/3.0/medias/profile")) return "api-profile";
	if (url.includes("/collection/")) return "collection";
	if (url.endsWith("/gallery")) return "gallery";
	return "other";
}

function recordRequest(resp: Response): void {
	++totalRequests;
	history.push({ time: Date.now(), status: resp.status, kind: classifyUrl(resp.url) });
	if (history.length > maxHistory) history.shift();
}

export interface RequestStats {
	sincePageLoadMin: number;
	totalRequests: number;
	lastMinute: number;
	last10Minutes: number;
	runRequests: number;        // requests in the current run (incl. the blocked one)
	runDurationSec: number;
	runAvgIntervalMs: number;
	idleBeforeRunMin: number | null; // quiet time before this run started (null = first run this page load)
	byKind: Record<string, number>;  // current run, by URL type
	recentStatuses: string;          // last few "kind:status"
}

export function getRequestStats(now: number = Date.now()): RequestStats {
	let runStart = history.length - 1;
	while (runStart > 0 && history[runStart]!.time - history[runStart - 1]!.time <= runGapMs)
		--runStart;
	const run = history.slice(Math.max(runStart, 0));
	const first = run[0], last = run[run.length - 1];
	const prior = runStart > 0 ? history[runStart - 1] : undefined;
	const byKind: Record<string, number> = {};
	for (const r of run) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
	const durationMs = first && last ? last.time - first.time : 0;
	return {
		sincePageLoadMin: round1((now - pageLoadTime) / 60_000),
		totalRequests,
		lastMinute: history.filter(r => now - r.time <= 60_000).length,
		last10Minutes: history.filter(r => now - r.time <= 600_000).length,
		runRequests: run.length,
		runDurationSec: round1(durationMs / 1000),
		runAvgIntervalMs: run.length > 1 ? Math.round(durationMs / (run.length - 1)) : 0,
		idleBeforeRunMin: first && prior ? round1((first.time - prior.time) / 60_000) : null,
		byKind,
		recentStatuses: history.slice(-5).map(r => `${r.kind}:${r.status}`).join(", "),
	};
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// Pulls the challenge type out of Cloudflare's "Just a moment" page (window._cf_chl_opt = {... cType: 'managed' ...}).
export function parseChallengeBody(html: string): string {
	const cType = /cType\s*:\s*['"]([^'"]+)['"]/.exec(html)?.[1];
	const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
	return [cType && `cType=${cType}`, title && `title="${title}"`].filter(Boolean).join(" ") || "no challenge markers in body";
}

export class BlockedError extends Error {
	constructor(
		public readonly kind: BlockKind,
		public readonly status: number,
		public readonly retryAfter: string | null, // raw Retry-After header
		public readonly url: string,
		public readonly cfMitigated: string | null,
		public readonly cfRay: string | null = null,
		public readonly stats: RequestStats | null = null,
		public readonly bodyInfo: Promise<string> = Promise.resolve("body not read"),
		public readonly pageUrl: string = url, // a page the user can open in a tab to solve the challenge
	) {
		super(`${kind === "rate-limit" ? "Rate limit" : "Challenge"} (HTTP ${status}) on ${url}`);
		this.name = "BlockedError";
	}
}

// pageUrl: a normal browsable page for the request (e.g. the user's gallery) - API urls can't be opened usefully in a tab.
export function throwIfBlocked(resp: Response, pageUrl?: string): void {
	recordRequest(resp);
	const { status } = resp;
	if (status !== 429 && status !== 403 && status !== 503)
		return;
	let bodyInfo: Promise<string>;
	try {
		bodyInfo = resp.clone().text().then(parseChallengeBody, err => `body unreadable: ${err}`);
	} catch { bodyInfo = Promise.resolve("body unreadable"); }
	throw new BlockedError(
		status === 429 ? "rate-limit" : "challenge",
		status,
		resp.headers.get("Retry-After"),
		resp.url,
		resp.headers.get("cf-mitigated"),
		resp.headers.get("cf-ray"),
		getRequestStats(),
		bodyInfo,
		pageUrl ?? resp.url,
	);
}

// Retry-After is either seconds or an HTTP date.
export function describeRetryAfter(value: string | null): string {
	if (value === null || value.trim() === "")
		return "not provided";
	const trimmed = value.trim();
	const seconds = /^\d+$/.test(trimmed)
		? Number(trimmed)
		: Math.round((Date.parse(trimmed) - Date.now()) / 1000);
	if (Number.isNaN(seconds))
		return `"${trimmed}"`;
	const minutes = seconds >= 60 ? ` (~${Math.round(seconds / 60)} min)` : "";
	return `${seconds} seconds${minutes}`;
}

export function formatDiagnostics(err: BlockedError, bodyInfo: string): string[] {
	const s = err.stats;
	if (!s) return [];
	const kinds = Object.entries(s.byKind).map(([k, n]) => `${k}=${n}`).join(" ");
	return [
		`cf-ray: ${err.cfRay ?? "none"}; ${bodyInfo}`,
		`Run: ${s.runRequests} requests in ${s.runDurationSec}s (avg ${s.runAvgIntervalMs} ms apart) [${kinds}]`,
		`Idle before run: ${s.idleBeforeRunMin === null ? "n/a (first run since page load)" : s.idleBeforeRunMin + " min"}`,
		`Last 1 min: ${s.lastMinute}, last 10 min: ${s.last10Minutes}, since page load (${s.sincePageLoadMin} min): ${s.totalRequests}`,
		`Recent: ${s.recentStatuses}`,
	];
}

export async function reportBlocked(err: BlockedError): Promise<void> {
	const what = err.kind === "rate-limit"
		? "Cloudflare rate limit triggered"
		: "Cloudflare challenge triggered";
	const lines = [
		`${what} - scan stopped.`,
		`HTTP ${err.status}${err.cfMitigated ? `, cf-mitigated: ${err.cfMitigated}` : ""}`,
		`Retry-After: ${describeRetryAfter(err.retryAfter)}`,
		`URL: ${err.url}`,
	];
	const bodyInfo = await err.bodyInfo.catch(() => "body unreadable");
	const diagnostics = formatDiagnostics(err, bodyInfo);
	console.error([...lines, ...diagnostics].join("\n"));
	const openIt = confirm([
		...lines, ...diagnostics, "",
		`OK = open ${err.pageUrl} in a new tab to solve the challenge, then rescan.`,
		"Cancel = close.",
	].join("\n"));
	if (openIt) openInTab(err.pageUrl);
}
