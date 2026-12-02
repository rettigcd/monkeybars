import { type Employee, type EmployeeDirectory } from "./data-source";
import { store } from "./store";

// Updates every saved record from the directory.  Someone no longer listed is marked
// terminated, keeping the rest of their record.  Returns the newly terminated.
export function refreshSavedEmployees(dir: EmployeeDirectory): Employee[] {
	// An empty directory means a bad load, not that everyone left.
	if (Object.keys(dir).length === 0) return [];

	const terminated: Employee[] = [];
	for (const saved of store.employees) {
		const wasTerminated = saved.statusCode === "TERM";
		const updated: Employee = dir[saved.employeeId] ?? { ...saved, statusCode: "TERM" };
		store.saveEmployee(updated);
		if (!wasTerminated && updated.statusCode === "TERM")
			terminated.push(updated);
	}
	return terminated;
}

// IDs of employees added since the last scan, lowest first.
export function newEmployeeIds(dir: EmployeeDirectory): number[] {
	const last = store.maxEmployeeId;
	return Object.keys(dir).map(Number).filter(id => id > last).sort((a, b) => a - b);
}
