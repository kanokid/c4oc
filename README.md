# c4oc

Connect 4 with a focus on feel: a pixel-rendered board, tactile motion, and instant link-based multiplayer.

## What it is

`c4oc` is a small SvelteKit + Bun app for playing Connect 4:

- **Play a friend by link** — create a game, share a short `/g/<code>` URL, and play in real time.
- **Local practice** — play both sides on one device at `/local`.
- **Game options** — optional clocks (no clock, per-move, or total time + increment).
- **Live game flow** — rematch at the same link, running series score, spectators, and reconnect handling.

The game rules live in shared code (`src/lib/game/rules.ts`) so the client and server agree on every move.

## Status

The project is actively being built. See [`PLAN.md`](./PLAN.md) for the product direction and milestones (polish, accounts, ranked play are planned).

## Tech

- **Frontend:** SvelteKit + TypeScript
- **Rendering:** WebGL2 board renderer (`src/lib/render/board.gl.ts`)
- **Realtime server:** Bun WebSocket server (`server/index.ts`) that owns game state and validates moves
- **Package/runtime:** Bun

## Development

Install dependencies:

```bash
bun install
```

Run the app in development (site + game server together):

```bash
bun run dev
```

This starts:

- Vite dev server for the site (default `http://localhost:5199`)
- Bun game server on `http://localhost:5200`

Vite proxies `/api` and `/ws` to the game server, so the browser uses a single origin during development.

Useful variants:

```bash
bun run dev:site    # Vite only
bun run dev:server  # game server only (watch mode)
```

## Build and run

Build the static site:

```bash
bun run build
```

Run the production server (serves the built site and WebSocket/game API):

```bash
bun run start
```

## Checks and tests

```bash
bun run check
bun run test
```

## Configuration

The server reads these environment variables:

- `PORT` — HTTP/WebSocket port (default: `5200`)
- `HOST` — bind address (default: `0.0.0.0`)
- `ORIGIN` — if set, only WebSocket upgrades from this origin are accepted (recommended in production)

## Deployment

In production, `server/index.ts` serves both:

- the built SvelteKit site from `build/`
- the game API (`POST /api/games`) and WebSocket endpoint (`/ws`)

That means a single process/port can host the whole app.

The `deploy/` directory contains example deployment files:

- [`deploy/c4oc.service`](./deploy/c4oc.service) — example systemd unit
- [`deploy/update.sh`](./deploy/update.sh) — pull, rebuild, restart script

Note: game state is currently in memory, so restarting the server ends in-progress games.

## Project layout

```text
src/                  SvelteKit app (routes, components, rendering, game client)
server/               Bun game server and authoritative game logic
scripts/              local dev helper
tests/                game/rules tests
deploy/               deployment examples
static/               static assets
PLAN.md               product/implementation plan
```

## License

No license file is currently included in this repository.
