import { CachedPersistentArray, SyncedPersistentDict } from "~/lib/storage";
import { type Employee } from "./data-source";

const maxEmployeeKey = "maxEmployeeId";

// Fields of an Employee that we persist to localStorage.
export const savedEmployeeFields = [
	"employeeId","firstName","lastName","nickName","location",
	"mobilePhone","startDate","lastWorkDate","dept","statusCode",
] as const satisfies readonly (keyof Employee)[];

function pick<T, K extends keyof T>( obj: T, keys: readonly K[] ): Pick<T, K> {
	return Object.fromEntries(
		keys.map(key => [key, obj[key]])
	) as Pick<T, K>;
}

// Stores: GoodIDs & maxEmployeeID
export const store = {

	saveEmployee(employee:Employee){
		employee = pick(employee,savedEmployeeFields);
		employeeRepo.update(employee.employeeId,x=>Object.assign(x,employee));
	},

	// Kept out of savedEmployeeFields so that refreshing from the directory preserves it.
	markPhotoMissing(employeeId: string): void {
		if (employeeRepo.containsKey(employeeId))
			employeeRepo.update(employeeId, x => { x.photoMissing = true; });
	},

	// Saves the employee if needed and records their score.  Like photoMissing, it survives refreshes from the directory.
	setScore(employee: Employee, score: number): void {
		this.saveEmployee(employee);
		employeeRepo.update(employee.employeeId, x => { x.score = score; });
	},

	getScore(employeeId: string): number | undefined {
		return employeeRepo.containsKey(employeeId) ? employeeRepo.get(employeeId).score : undefined;
	},

	// Removes employees from the saved list.
	unsave(employeeIds: string[]): void {
		employeeIds.forEach(id => employeeRepo.remove(id));
	},

	isSaved(employeeId: string): boolean {
		return employeeRepo.containsKey(employeeId);
	},

	isPhotoMissing(employeeId: string): boolean {
		return employeeRepo.containsKey(employeeId) && employeeRepo.get(employeeId).photoMissing === true;
	},

	// Everything worth archiving.  Read through the repo, so changes not yet written to localStorage are included.
	backupData() {
		return {
			employees: Object.fromEntries(employeeRepo.entries()),
			maxEmployeeId: localStorage[maxEmployeeKey] as string | undefined,
			goods: localStorage.goods as string | undefined,
		};
	},

	get employees(): Employee[] {
		return employeeRepo.values();
	},

	saveGoodId(id: number): void {
		goodIds.add(String(id));
		console.log("savenum", id);
	},

	set maxEmployeeId(id: number) {
		localStorage[maxEmployeeKey] = String(id);
	},

	get maxEmployeeId(): number {
		return Number(localStorage[maxEmployeeKey] || 0);
	},

	get activeEmployeeCount(): number {
		return employeeRepo.values().filter(x => x.statusCode === "ACT").length;
	},
};

const goodIds = new CachedPersistentArray("goods");
const employeeRepo = new SyncedPersistentDict<Employee>("employees");
