import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// The site is static files: the home and local pages are prerendered,
			// and a game page (/g/<code>) is drawn in the browser from 200.html.
			// In production the game server (server/index.ts) serves them, so
			// everything is one process on one port.
			adapter: adapter({ fallback: '200.html' })
		})
	],
	server: {
		port: 5199,
		strictPort: true,
		// The game server (server/index.ts, port 5200) answers these, so the
		// site and the server share one origin, as they will in production.
		proxy: {
			'/api': 'http://localhost:5200',
			'/ws': { target: 'ws://localhost:5200', ws: true }
		}
	}
});
