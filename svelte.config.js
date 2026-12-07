import adapterAuto from '@sveltejs/adapter-auto';
import adapterNode from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const useNodeAdapter =
	process.env.BUILD_ADAPTER === 'node' ||
	(!process.env.VERCEL && process.env.BUILD_ADAPTER !== 'auto');

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// vitePreprocess needed for <style> processing in Svelte components
	preprocess: vitePreprocess(),

	kit: {
		adapter: useNodeAdapter ? adapterNode({ out: 'build' }) : adapterAuto(),
		version: {
			pollInterval: 60000
		}
	},

	vitePlugin: {
		dynamicCompileOptions: ({ filename }) =>
			filename.includes('node_modules') ? undefined : { runes: true }
	}
};

export default config;
