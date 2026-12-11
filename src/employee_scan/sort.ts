import { type Employee } from "./data-source";

export const sortOptions = {
	name: "Last name, first name",
	id: "Employee ID",
	termDate: "Termination date",
	location: "Location",
	score: "Score (highest first)",
};
export type SortOrder = keyof typeof sortOptions;

type Compare = (a: Employee, b: Employee) => number;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const byId: Compare = (a, b) => Number(a.employeeId) - Number(b.employeeId);
const terminatedLast: Compare = (a, b) => Number(a.statusCode === "TERM") - Number(b.statusCode === "TERM");

// Alphabetical, with blank values at the end.
function text(get: (e: Employee) => string | undefined): Compare {
	return (a, b) => {
		const x = get(a) || "", y = get(b) || "";
		return Number(!x) - Number(!y) || collator.compare(x, y);
	};
}

const lastName = text(e => e.lastName);
const firstName = text(e => e.firstName);
const byName: Compare = (a, b) => lastName(a, b) || firstName(a, b);

// Last work date of a terminated employee, "" if there isn't a real one.
function termDate(e: Employee): string {
	const date = e.statusCode === "TERM" ? e.lastWorkDate || "" : "";
	return date.startsWith("1900-01-01") ? "" : date;
}

// Highest first; unscored employees after those with a score.
const byScore: Compare = (a, b) => Number(a.score === undefined) - Number(b.score === undefined) || (b.score ?? 0) - (a.score ?? 0);

const comparers: Record<SortOrder, Compare[]> = {
	name: [terminatedLast, byName],
	id: [terminatedLast],
	// terminated first: newest date, then undated; current employees after them
	termDate: [(a, b) => -terminatedLast(a, b), (a, b) => termDate(b).localeCompare(termDate(a))],
	location: [terminatedLast, text(e => e.location), byName],
	score: [terminatedLast, byScore, byName],
};

// Employee ID settles any ties.
export function sortBy(employees: Employee[], order: SortOrder): Employee[] {
	const chain = [...comparers[order], byId];
	return [...employees].sort((a, b) => {
		for (const compare of chain) {
			const diff = compare(a, b);
			if (diff !== 0) return diff;
		}
		return 0;
	});
}
