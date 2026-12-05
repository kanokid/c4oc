# Deploying c4oc

This app has two parts in one process:

- the static SvelteKit site (built to `build/`)
- the Bun game server (`server/index.ts`) for `POST /api/games`, `GET /ws`, and `GET /health`

For production, run the Bun server as a long-running process. It serves the built site and the realtime game backend on the same port.

> **Note:** game state is stored in memory. Restarting the server ends in-progress games.

## Requirements

- [Bun](https://bun.sh) installed on the server
- A Linux host for the backend (VPS/EC2/Nest/etc.)
- A domain name if you want public HTTPS/WSS access

## Install

```bash
git clone https://github.com/kanokid/c4oc.git
cd c4oc
bun install --frozen-lockfile
bun run build
```

## Configuration

The backend reads these environment variables (`server/index.ts`):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5200` | Port the server listens on |
| `HOST` | `0.0.0.0` | Address to bind to (`0.0.0.0` for all interfaces) |
| `ORIGIN` | *(unset)* | Allowed WebSocket origin. Set this to your frontend origin (for example `https://c4oc.kanokid.xyz`). When set, WebSocket upgrades from other origins are rejected. |

Example:

```bash
PORT=3000 HOST=0.0.0.0 ORIGIN=https://c4oc.kanokid.xyz bun run start
```

`ORIGIN` should be the **frontend page origin** (where users load the site), not the backend URL.

## Run manually

```bash
PORT=3000 HOST=0.0.0.0 ORIGIN=https://c4oc.kanokid.xyz bun run start
```

Health check:

```bash
curl http://localhost:3000/health
```

## Run as a systemd service

Use systemd to keep the server running and start it on boot.

Create `/etc/systemd/system/c4oc.service` (adjust paths, user, and origin for your machine):

```ini
[Unit]
Description=c4oc
After=network-online.target
Wants=network-online.target

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/c4oc
ExecStart=/home/ubuntu/.bun/bin/bun server/index.ts
Environment=PORT=3000
Environment=HOST=0.0.0.0
Environment=ORIGIN=https://c4oc.kanokid.xyz
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Then enable and start it:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now c4oc
```

Useful commands:

```bash
sudo systemctl status c4oc      # service status
sudo journalctl -u c4oc -f       # live logs
sudo systemctl restart c4oc      # restart after deploy/config change
sudo systemctl stop c4oc
```

A template is also available at [`deploy/c4oc.service`](./deploy/c4oc.service).

## Expose with Cloudflare Tunnel

A Cloudflare Tunnel is a good way to expose the backend over HTTPS/WSS without opening the app port publicly. This is useful when the frontend is on Vercel (HTTPS) and the backend runs on a separate host.

### 1. Install `cloudflared` (Ubuntu/Debian)

```bash
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared
```

### 2. Authenticate and create a tunnel

```bash
cloudflared tunnel login
cloudflared tunnel create c4oc
```

`cloudflared tunnel create` prints a tunnel ID and writes credentials to `~/.cloudflared/<TUNNEL-ID>.json`.

### 3. Configure the tunnel

Create `~/.cloudflared/config.yml`:

```yaml
tunnel: <TUNNEL-ID>
credentials-file: /home/ubuntu/.cloudflared/<TUNNEL-ID>.json

ingress:
  - hostname: api.c4oc.kanokid.xyz
    service: http://localhost:3000
  - service: http_status:404
```

Replace `<TUNNEL-ID>`, the credentials path, and the hostname with your values.

### 4. Route DNS

```bash
cloudflared tunnel route dns c4oc api.c4oc.kanokid.xyz
```

This creates the DNS record in Cloudflare for the tunnel hostname (typically a CNAME to `<TUNNEL-ID>.cfargotunnel.com`).

If an old `A`/`AAAA` record exists for the same name, remove/replace it so the tunnel record is the active one.

### 5. Run the tunnel

Test it first:

```bash
cloudflared tunnel run c4oc
```

Then install it as a service:

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared
```

If you used a config in `~/.cloudflared/`, copy it (and credentials) to the location expected by the service, or install with an explicit config path:

```bash
sudo mkdir -p /etc/cloudflared
sudo cp ~/.cloudflared/config.yml /etc/cloudflared/config.yml
sudo cp ~/.cloudflared/<TUNNEL-ID>.json /etc/cloudflared/
# update credentials-file path in /etc/cloudflared/config.yml if needed
sudo cloudflared --config /etc/cloudflared/config.yml service install
sudo systemctl enable --now cloudflared
```

## Vercel frontend + separate backend

This codebase currently assumes the frontend and backend are on the **same origin**:

- `src/routes/+page.svelte` creates games with `fetch('/api/games')`
- `src/lib/net/connection.svelte.ts` connects to `ws(s)://location.host/ws`

If you deploy the static frontend to Vercel and the backend to `https://api.c4oc.kanokid.xyz`, you need one of these setups:

1. **Same-origin proxy (no app code changes).** Route `/api/*` and `/ws` on the frontend domain to the backend. Make sure WebSocket upgrades are proxied.
2. **Separate backend domain (code changes required).** Make the frontend use configurable backend URLs (for example `PUBLIC_API_BASE` and `PUBLIC_WS_BASE` Vercel env vars), and add CORS handling for `POST /api/games` on the backend. Also set backend `ORIGIN` to the frontend origin.

When using a separate backend domain, make sure:

- the backend is reachable over `https://` and `wss://`
- backend `ORIGIN` matches the frontend origin
- the Vercel app is redeployed after changing frontend env vars

## Updating

On the server:

```bash
cd ~/c4oc
git pull --ff-only
bun install --frozen-lockfile
bun run build
sudo systemctl restart c4oc
```

The `deploy/update.sh` script shows the same basic flow (adjust it for your paths/service setup).
