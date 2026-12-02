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

import { delayAsync } from "~/lib/async";
import { groupBy } from "~/lib/sorting";
import { throwExp } from "~/lib/throw";
import { type Employee, type EmployeeDirectory, getEmployeeDictAsync } from "./data-source";
import { ids as activeIds } from "./ids";
import { createPanel } from "./panel";
import { refreshSavedEmployees } from "./roster";
import { store } from "./store";
import { appendEmployeeAsync, clearEmployees, renderEmployeeTable, renderTerminatedTable } from "./ui";


declare global {
	var employeeData: EmployeeDirectory | undefined;
	var scanNewAsync: () => Promise<void>;
	var scanEmployeesAsync: (start: number, count?: number) => Promise<void>;
	var showEmployeesByIdAsync: (ids?: number[] | null) => Promise<void>;
	var saveEmployees: (ids:number[]) => void;
	var table: () => void;
	var updateTerms: () => void;
	var groups: any;

	var ids: any; // I'm to lazy to type these.
}

declare const unsafeWindow: Window;

globalThis.ids = activeIds;

// Displays Employees from the DataSource (json)
async function showEmployeesByIdAsync(ids: number[] | null = null): Promise<void> {
	ids = ids || activeIds.activeIvyIds;
	clearEmployees();
	for (const id of ids) {
		const emp:Employee|undefined = globalThis.employeeData?.[id];
		await appendEmployeeAsync(id,emp);
		await delayAsync(250);
	}
}

// Displays Employees from the DataSource (json)
async function scanEmployeesAsync(start: number, count = 100): Promise<void> {
	clearEmployees();
	const end = start + count;
	for (let employeeId = start; employeeId < end; ++employeeId) {
		if (globalThis.employeeData?.[employeeId] === undefined) continue;
		if (store.maxEmployeeId < employeeId) store.maxEmployeeId = employeeId;
		const emp:Employee|undefined = employeeDirectory()[employeeId];
		await appendEmployeeAsync(employeeId,emp);
		await delayAsync(400);
		console.debug("employee added");
	}
	console.log(`${start} .. ${start + count - 1} complete`);
}

// Scans employees added since the last scan: from store.maxEmployeeId+1 through the
// last employee in the directory, then records that last id as the new maxEmployeeId.
async function scanNewAsync(): Promise<void> {
	const ids = Object.keys(employeeDirectory()).map(Number).filter(n => !Number.isNaN(n));
	const last = Math.max(...ids);
	const start = store.maxEmployeeId + 1;
	if (last < start) {
		console.log(`scanNewAsync: no new employees (last scanned ${store.maxEmployeeId}, last in list ${last}).`);
		return;
	}
	await scanEmployeesAsync(start, last - start + 1);
	store.maxEmployeeId = last;
	console.log(`scanNewAsync: scanned ${start} .. ${last}; last scanned is now ${last}.`);
}

function employeeDirectory() : EmployeeDirectory {
	return globalThis.employeeData || throwExp("No employee data available.");
}

function saveEmployees(ids:number[]){
	const dir = employeeDirectory();
	for (const id of ids) {
		const emp:Employee|undefined = dir[id];
		if(emp != undefined)
			store.saveEmployee(emp);
	}
}

// Renders a table of all employees saved to localStorage.
function table(): void {
	renderEmployeeTable(store.employees);
}

// Saved employees found to be newly terminated since the page loaded.
const newlyTerminated: Employee[] = [];

// Refreshes saved employees from the data-source and lists the newly terminated in a table.
function updateTerms(): void {
	newlyTerminated.push(...refreshSavedEmployees(employeeDirectory()));
	renderTerminatedTable(newlyTerminated);
	console.log(`updateTerms: ${newlyTerminated.length} employee(s) newly marked terminated.`);
}

//=============================
//====  Employee-Specific  ====
//=============================

void (async function (): Promise<void> {
	// Runs at document-start, so wait for a body to hold the panel.
	if (document.readyState === "loading")
		await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
	const panel = createPanel();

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
	globalThis.table = table;
	globalThis.updateTerms = updateTerms;
	globalThis.groups = groupBy<Employee,string>(Object.values(globalThis.employeeData),x=>x.dept);

	(unsafeWindow as any).cmd = {
		scanNewAsync,
		scanEmployeesAsync,
		showEmployeesByIdAsync,
		saveEmployees,
		table,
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
	foo("table()");
	foo("cmd.updateTerms()");

	const lastEmployee = Object.values(globalThis.employeeData).pop();
	foo(`Last employee: ${lastEmployee?.employeeId ?? "?"}, Last scanned:${store.maxEmployeeId}`);

	console.log(`Active employees saved: ${store.activeEmployeeCount}`);

	queueMicrotask(console.log.bind(console, "%cemployee_scan.ts initialized", "background-color:#DFD")); // Last line of file
})();
