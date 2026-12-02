// Runs vitest from an upper-case drive letter on Windows.
// VS Code terminals can start in "c:\..." while Node resolves modules as "C:\...". 
// Vitest then loads itself twice and every test file fails with "Vitest failed to find the current suite".
// Usage: node test.mjs [vitest args]   (npm test / npm run test:watch)
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cwd = here.replace(/^[a-z]:/, d => d.toUpperCase());
const cli = path.join(cwd, "node_modules", "vitest", "vitest.mjs");

const { status } = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(status ?? 1);
