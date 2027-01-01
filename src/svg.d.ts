// Imported as their source text (see build.mjs and vitest.config)
declare module "*.svg" {
	const text: string;
	export default text;
}
