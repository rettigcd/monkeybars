// ==UserScript==
// @name         Employees Phone List
// @namespace    http://tampermonkey.net/
// @version      1
// @description  Tracks Employee info
// @author       Dean Rettig
// @run-at       document-start
// @require      file://C:/[monkeybars]/employee_scan.user.js
// @match        https://intranetapps.tql.com/extensionlist/
// @icon         https://www.google.com/s2/favicons?sz=64&domain=tql.com
// @grant        GM_download
// @grant        GM_openInTab
// @grant        unsafeWindow
// ==/UserScript==

import { groupBy } from "~/lib/sorting";
import { throwExp } from "~/lib/throw";
import { type Employee, type EmployeeDirectory, getEmployeeDictAsync } from "./data-source";
import { ids as activeIds } from "./ids";
import { createPanel } from "./panel";
import { newEmployeeIds, refreshSavedEmployees } from "./roster";
import { store } from "./store";
import { renderTerminatedTable } from "./ui";


declare global {
	var employeeData: EmployeeDirectory | undefined;
	var scanNewAsync: () => Promise<void>;
	var scanEmployeesAsync: (start: number, count?: number) => Promise<void>;
	var showEmployeesByIdAsync: (ids?: number[] | null) => Promise<void>;
	var saveEmployees: (ids:number[]) => Promise<void>;
	var updateTerms: () => Promise<void>;
	var groups: any;

	var ids: any; // I'm to lazy to type these.
}

declare const unsafeWindow: Window;

globalThis.ids = activeIds;

let panel: ReturnType<typeof createPanel>;

// Shows cards for the given employees (from the directory, else the saved list).
async function showEmployeesByIdAsync(ids: number[] | null = null): Promise<void> {
	const saved = store.employees;
	const employees = (ids || activeIds.activeIvyIds)
		.map(id => employeeDirectory()[id] ?? saved.find(x => x.employeeId === String(id)))
		.filter(emp => emp !== undefined);
	await panel.showCardsAsync(employees);
}

// Shows cards for the listed employees with ids in [start, start+count).
async function scanEmployeesAsync(start: number, count = 100): Promise<void> {
	const end = start + count;
	const ids = Object.keys(employeeDirectory()).map(Number).filter(id => id >= start && id < end).sort((a, b) => a - b);
	if (await panel.scanIdsAsync(ids))
		console.log(`${start} .. ${end - 1} complete`);
}

// Scans all employees added since the last scan.
async function scanNewAsync(): Promise<void> {
	const ids = newEmployeeIds(employeeDirectory());
	if (ids.length === 0) {
		console.log(`scanNewAsync: no new employees (last scanned ${store.maxEmployeeId}).`);
		return;
	}
	if (await panel.scanIdsAsync(ids))
		console.log(`scanNewAsync: scanned ${ids.length} employee(s); last scanned is now ${store.maxEmployeeId}.`);
}

function employeeDirectory() : EmployeeDirectory {
	return globalThis.employeeData || throwExp("No employee data available.");
}

// Saves the listed employees, then shows their cards.
async function saveEmployees(ids:number[]): Promise<void> {
	const dir = employeeDirectory();
	for (const id of ids) {
		const emp:Employee|undefined = dir[id];
		if(emp != undefined)
			store.saveEmployee(emp);
	}
	await showEmployeesByIdAsync(ids);
}

// Saved employees found to be newly terminated since the page loaded.
const newlyTerminated: Employee[] = [];

// Refreshes saved employees from the data-source and shows the newly terminated, as a table and as cards.
async function updateTerms(): Promise<void> {
	newlyTerminated.push(...refreshSavedEmployees(employeeDirectory()));
	renderTerminatedTable(newlyTerminated);
	console.log(`updateTerms: ${newlyTerminated.length} employee(s) newly marked terminated.`);
	await panel.showCardsAsync(newlyTerminated);
}

//=============================
//====  Employee-Specific  ====
//=============================

void (async function (): Promise<void> {
	// Runs at document-start, so wait for a body to hold the panel.
	if (document.readyState === "loading")
		await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
	panel = createPanel();

	try {
		globalThis.employeeData = await getEmployeeDictAsync();
	} catch (err) {
		panel.showError("Could not load the employee directory. Reload to retry.");
		throw err;
	}
	newlyTerminated.push(...refreshSavedEmployees(globalThis.employeeData));
	panel.setDirectory(globalThis.employeeData);
	globalThis.scanNewAsync = scanNewAsync;
	globalThis.scanEmployeesAsync = scanEmployeesAsync;
	globalThis.showEmployeesByIdAsync = showEmployeesByIdAsync;
	globalThis.saveEmployees = saveEmployees;
	globalThis.updateTerms = updateTerms;
	globalThis.groups = groupBy<Employee,string>(Object.values(globalThis.employeeData),x=>x.dept);

	(unsafeWindow as any).cmd = {
		scanNewAsync,
		scanEmployeesAsync,
		showEmployeesByIdAsync,
		saveEmployees,
		updateTerms
	};

	function foo(str: string): void {
		queueMicrotask(console.log.bind(console, `%c${str}`, "color:#00c;font-style:italic;font-weight:800;"));
	}

	foo("activeIds = [...]");
	foo("terminatedIds = [...]");
	foo("cmd.scanNewAsync()");
	foo("scanEmployeesAsync(start,count=100);");
	foo("showEmployeesByIdAsync(ids=null);");
	foo("saveEmployees([...])");
	foo("cmd.updateTerms()");

	const lastEmployee = Object.values(globalThis.employeeData).pop();
	foo(`Last employee: ${lastEmployee?.employeeId ?? "?"}, Last scanned:${store.maxEmployeeId}`);

	console.log(`Active employees saved: ${store.activeEmployeeCount}`);

	queueMicrotask(console.log.bind(console, "%cemployee_scan.ts initialized", "background-color:#DFD")); // Last line of file
})();
