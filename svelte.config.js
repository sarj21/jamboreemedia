import adapter from '@sveltejs/adapter-vercel';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const config = {
	preprocess: vitePreprocess(),

	kit: {
		// Pin the function runtime as well as the build Node version in
		// package.json. Vercel's newer Node releases can be ahead of what the
		// adapter supports, and an explicit runtime keeps the build working.
		adapter: adapter({ runtime: 'nodejs24.x' }),
		version: {
			// Poll for new deploys so already-open tabs pick them up instead of
			// running against a route manifest whose chunks no longer exist.
			// This unit is milliseconds.
			pollInterval: 60_000
		}
	}
};

export default config;