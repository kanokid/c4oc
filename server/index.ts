import type { ServerWebSocket } from 'bun';
import { Game } from './game.ts';
import {
	CODE_ALPHABET,
	cleanName,
	isClockId,
	isCode,
	isPid,
	type ClientMessage,
	type CreateResponse,
	type ServerMessage
} from '../src/lib/game/protocol.ts';

/* The game server: games live here, in memory, keyed by their link's code.

   POST /api/games      make a game, answer its code
   GET  /ws?code&pid    a player's or watcher's live connection to a game
   GET  /health         for the host's checks

   In development Vite forwards /api and /ws here, so the site and the
   server share an origin. In production (Hack Club Nest) the reverse proxy
   does the same. */

const PORT = Number(process.env.PORT ?? 5200);
/** If set, WebSocket connections must come from this origin. */
const ORIGIN = process.env.ORIGIN;
const MAX_GAMES = 20_000;
/** Forget a game nobody is connected to after this long without activity. */
const IDLE_MS = 2 * 60 * 60 * 1000;

type SocketData = { code: string; pid: string };
type Socket = ServerWebSocket<SocketData>;

const games = new Map<string, Game>();
const sockets = new Map<string, Set<Socket>>();

function send(ws: Socket, message: ServerMessage) {
	ws.send(JSON.stringify(message));
}

function broadcast(code: string) {
	const game = games.get(code);
	if (!game) return;
	for (const ws of sockets.get(code) ?? []) send(ws, { t: 'state', s: game.snapshot(ws.data.pid) });
}

function newCode(): string {
	for (;;) {
		const bytes = crypto.getRandomValues(new Uint8Array(5));
		const code = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
		if (!games.has(code)) return code;
	}
}

async function create(req: Request): Promise<Response> {
	if (Number(req.headers.get('content-length') ?? 0) > 1024) return new Response('Too large', { status: 413 });
	if (games.size >= MAX_GAMES) return new Response('Too many games right now', { status: 503 });
	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return new Response('Bad JSON', { status: 400 });
	}
	const { pid, name, clock } = (body ?? {}) as Record<string, unknown>;
	const clean = cleanName(name);
	if (!isPid(pid) || !clean || !isClockId(clock)) return new Response('Bad request', { status: 400 });

	const code = newCode();
	const game = new Game(code, clock, { pid, name: clean }, {
		now: Date.now,
		random: Math.random,
		setTimer: (ms, fn) => setTimeout(fn, ms),
		clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
		changed: () => broadcast(code)
	});
	games.set(code, game);
	sockets.set(code, new Set());
	return Response.json({ code } satisfies CreateResponse);
}

function parse(raw: string | Buffer): ClientMessage | null {
	try {
		const msg = JSON.parse(String(raw));
		if (!msg || typeof msg !== 'object') return null;
		switch (msg.t) {
			case 'join':
				return { t: 'join', name: cleanName(msg.name) };
			case 'move':
				return Number.isInteger(msg.col) && Number.isInteger(msg.ply) ? { t: 'move', col: msg.col, ply: msg.ply } : null;
			case 'rematch':
			case 'claim':
				return { t: msg.t };
		}
	} catch {
		// fall through
	}
	return null;
}

const server = Bun.serve<SocketData>({
	port: PORT,
	async fetch(req, server) {
		const url = new URL(req.url);
		if (url.pathname === '/ws') {
			if (ORIGIN && req.headers.get('origin') !== ORIGIN) return new Response('Forbidden', { status: 403 });
			const code = url.searchParams.get('code');
			const pid = url.searchParams.get('pid');
			if (!isCode(code) || !isPid(pid)) return new Response('Bad request', { status: 400 });
			if (server.upgrade(req, { data: { code, pid } })) return undefined;
			return new Response('Expected a WebSocket', { status: 426 });
		}
		if (url.pathname === '/api/games' && req.method === 'POST') return create(req);
		if (url.pathname === '/health') return new Response('ok');
		return new Response('Not found', { status: 404 });
	},
	websocket: {
		maxPayloadLength: 1024,
		idleTimeout: 60,
		open(ws) {
			const game = games.get(ws.data.code);
			if (!game) {
				send(ws, { t: 'error', code: 'not-found', message: 'This game does not exist (or has ended and been cleared away).' });
				ws.close(4404, 'not found');
				return;
			}
			sockets.get(game.code)!.add(ws);
			game.connect(ws.data.pid);
		},
		message(ws, raw) {
			const game = games.get(ws.data.code);
			const msg = parse(raw);
			if (!game || !msg) return;
			const { pid } = ws.data;
			const refusal =
				msg.t === 'join'
					? game.join(pid, msg.name)
					: msg.t === 'move'
						? game.move(pid, msg.col, msg.ply)
						: msg.t === 'rematch'
							? game.requestRematch(pid)
							: game.claim(pid);
			if (refusal) {
				send(ws, { t: 'error', code: 'invalid', message: refusal.error });
				// Put them right, in case they acted on a stale view.
				send(ws, { t: 'state', s: game.snapshot(pid) });
			}
		},
		close(ws) {
			const game = games.get(ws.data.code);
			sockets.get(ws.data.code)?.delete(ws);
			game?.disconnect(ws.data.pid);
		}
	}
});

// Clear away games nobody has been in for a while.
setInterval(() => {
	const now = Date.now();
	for (const [code, game] of games) {
		if (game.sockets === 0 && now - game.lastActive > IDLE_MS) {
			game.dispose();
			games.delete(code);
			sockets.delete(code);
		}
	}
}, 60_000);

console.log(`c4oc game server on http://localhost:${server.port}`);
