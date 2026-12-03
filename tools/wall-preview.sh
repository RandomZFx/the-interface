#!/bin/sh
# See and work on the kitchen wall from a desk: your local client code, the live house's data.
#   BURROW_LIVE=http://<house>:7780 WALL_PI=<ssh host> bun run preview:wall
# Opens http://localhost:5178/panel. Edits under client/src show at once; nothing reaches the kitchen until it is deployed.
# Taps are real: they change the live house. WALL_PI (optional) brings the Pi's Settings helper here over SSH.
set -e
cd "$(dirname "$0")/.."
if [ -n "$WALL_PI" ]; then
  ssh -N -o BatchMode=yes -o ExitOnForwardFailure=yes -L 127.0.0.1:7781:127.0.0.1:7781 "$WALL_PI" &
  TUNNEL=$!
  trap 'kill $TUNNEL 2>/dev/null' EXIT INT TERM
fi
bunx --bun vite --host localhost --port 5178 --strictPort
