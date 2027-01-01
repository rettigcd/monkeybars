import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

export default defineConfig({
	// as in build.mjs: an imported .svg is its source text
	plugins: [{
		name: "svg-text",
		enforce: "pre",
		load(id) {
			if (id.endsWith(".svg"))
				return `export default ${JSON.stringify(readFileSync(id, "utf8"))};`;
		},
	}],
	test: {
		environment: "happy-dom",
	},
	resolve: {
		alias: {
			"~": new URL("./src", import.meta.url).pathname
		}
	}
});
