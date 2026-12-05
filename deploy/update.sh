#!/usr/bin/env bash
# On the Nest box: pull the latest main, rebuild the site, restart.
# Games in progress are in memory, so a restart ends them.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
bun install --frozen-lockfile
bun run build
systemctl restart c4oc
systemctl --no-pager status c4oc | head -5
