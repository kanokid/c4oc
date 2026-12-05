/* `bun run dev`: the game server (restarting on changes) and the site
   together, in one terminal. Ctrl-C stops both. Extra arguments go to Vite,
   e.g. `bun run dev --host` to reach it from a phone on the same Wi-Fi. */

const server = Bun.spawn(['bun', '--watch', 'server/index.ts'], { stdio: ['inherit', 'inherit', 'inherit'] });
// Vite runs under Node (its bundler, rolldown, does not yet run under Bun).
const site = Bun.spawn(['bunx', 'vite', 'dev', ...process.argv.slice(2)], {
	stdio: ['inherit', 'inherit', 'inherit']
});

const stop = () => {
	server.kill();
	site.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

await Promise.race([server.exited, site.exited]);
stop();

export {};
