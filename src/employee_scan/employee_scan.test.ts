import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Employee, type EmployeeDirectory } from "./data-source";
import { cachedPhotoAsync, fetchPhotoAsync } from "./photo";
import { newEmployeeIds, refreshSavedEmployees } from "./roster";
import { type SortOrder, sortBy } from "./sort";
import { store } from "./store";

function emp(id: string, extra: Partial<Employee> = {}): Employee {
	return { employeeId: id, firstName: "F", lastName: "L", nickName: "", location: "A", startDate: "2020-01-01T00:00:00", dept: "D", statusCode: "ACT", ...extra };
}

describe("roster", () => {
	beforeEach(() => localStorage.clear());

	it("updates moves and marks the vanished or terminated", () => {
		["1", "2", "3"].forEach(id => store.saveEmployee(emp(id)));
		store.markPhotoMissing("1");
		const dir: EmployeeDirectory = { "1": emp("1", { location: "B", dept: "E" }), "2": emp("2", { statusCode: "TERM" }) };

		expect(refreshSavedEmployees(dir).map(e => e.employeeId)).toEqual(["2", "3"]);

		const saved = Object.fromEntries(store.employees.map(e => [e.employeeId, e]));
		expect(saved["1"]).toMatchObject({ location: "B", dept: "E", statusCode: "ACT" });
		expect(saved["3"]).toMatchObject({ location: "A", statusCode: "TERM" });
		expect(store.isPhotoMissing("1")).toBe(true);
		expect(refreshSavedEmployees(dir)).toEqual([]);
		expect(refreshSavedEmployees({})).toEqual([]);
	});

	it("does not create a record when marking an unsaved photo missing", () => {
		const before = store.employees.length;
		store.markPhotoMissing("999");
		expect(store.employees.length).toBe(before);
	});

	it("backs up records, including ones not yet written to localStorage", () => {
		store.maxEmployeeId = 42;
		store.saveEmployee(emp("501"));
		const data = store.backupData();
		expect(data.employees["501"]).toMatchObject({ firstName: "F" });
		expect(data.maxEmployeeId).toBe("42");
	});

	it("lists new ids in order", () => {
		store.maxEmployeeId = 5;
		expect(newEmployeeIds({ "9": emp("9"), "4": emp("4"), "7": emp("7") })).toEqual([7, 9]);
	});
});

describe("fetchPhotoAsync", () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([
		[200, "image/jpeg", "ok"],
		[404, "text/html", "missing"],
		[200, "application/json", "missing"],
		[500, "text/html", "error"],
	])("%i %s is %s", async (status, type, expected) => {
		vi.stubGlobal("fetch", async () => ({ status, ok: status < 300, redirected: false, blob: async () => new Blob(["x"], { type }) }));
		expect((await fetchPhotoAsync(1)).status).toBe(expected);
	});

	it("treats a network failure as an error", async () => {
		vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
		expect((await fetchPhotoAsync(1)).status).toBe("error");
	});
});

describe("cachedPhotoAsync", () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([
		[200, "image/jpeg", true],
		[504, "text/plain", false],
		[200, "text/html", false],
	])("%i %s is a hit: %s", async (status, type, hit) => {
		const fetchMock = vi.fn(async () => ({ status, ok: status < 300, redirected: false, blob: async () => new Blob(["x"], { type }) }));
		vi.stubGlobal("fetch", fetchMock);
		expect((await cachedPhotoAsync(1)) !== null).toBe(hit);
		expect(fetchMock).toHaveBeenCalledWith(expect.any(String), { cache: "only-if-cached", mode: "same-origin" });
	});
});

describe("sortBy", () => {
	const people = [
		emp("1", { lastName: "Young", location: "I10" }),
		emp("2", { lastName: "", firstName: "", location: "" }),
		emp("3", { lastName: "Adams", firstName: "Zed", location: "I2" }),
		emp("4", { lastName: "Adams", firstName: "Amy", location: "I2" }),
		emp("5", { statusCode: "TERM", lastWorkDate: "2025-01-01T00:00:00" }),
		emp("6", { statusCode: "TERM", lastWorkDate: "1900-01-01T00:00:00" }),
		emp("7", { statusCode: "TERM", lastWorkDate: "2026-01-01T00:00:00" }),
		emp("8", { lastName: "Zane", score: 0 }),
		emp("9", { lastName: "Zane", firstName: "B", score: 9 }),
	];

	it.each<[SortOrder, string]>([
		["id", "123489567"],
		["name", "431982567"],
		["location", "984312567"],
		["termDate", "756123489"],
		["score", "984312567"],
	])("%s", (order, expected) => {
		expect(sortBy(people, order).map(e => e.employeeId).join("")).toBe(expected);
	});
});

describe("score", () => {
	beforeEach(() => localStorage.clear());

	it("saves the employee and keeps the score through a directory refresh", () => {
		expect(store.getScore("7")).toBeUndefined();
		store.setScore(emp("7"), 0);
		expect(store.isSaved("7")).toBe(true);
		expect(store.getScore("7")).toBe(0);

		refreshSavedEmployees({ "7": emp("7", { location: "B" }) });
		expect(store.getScore("7")).toBe(0);
		expect(store.employees[0].location).toBe("B");
	});
});

describe("unsave", () => {
	it("removes only the listed employees", () => {
		store.setScore(emp("101"), 0);
		store.setScore(emp("102"), 5);
		store.setScore(emp("103"), 0);
		const mine = () => store.employees.filter(x => ["101", "102", "103"].includes(x.employeeId));
		expect(mine().filter(x => x.score === 0).map(x => x.employeeId).sort()).toEqual(["101", "103"]);

		store.unsave(["101", "103"]);
		expect(mine().map(x => x.employeeId)).toEqual(["102"]);
		expect(store.isSaved("101")).toBe(false);
	});
});
