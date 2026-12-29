#!/bin/sh
# Runs on the old server (migrate.sh sends it there): a consistent copy of The Interface's data while it runs.
#   sudo sh server-pack.sh <out.tar.gz>     (pack.ts beside this script)
set -eu
OUT="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="${INTERFACE_SERVER_DATA:-/DATA/AppData/the-interface-data}"
NAME="${INTERFACE_CONTAINER:-the-interface}"
STAGE="$DATA/.pi-migrate"

[ -d "$DATA" ] || { echo "no data folder at $DATA" >&2; exit 1; }
[ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" = true ] ||
  { echo "start The Interface on the server first (container $NAME)" >&2; exit 1; }
trap 'rm -rf "$STAGE"' EXIT INT TERM
rm -rf "$STAGE"
mkdir -p "$STAGE"
chmod 700 "$STAGE"
cp "$HERE/pack.ts" "$STAGE/pack.ts"
# The container writes into its own data folder, as its own user.
owner="$(docker exec "$NAME" sh -c 'echo "$(id -u):$(id -g)"')"
chown -R "$owner" "$STAGE"
docker exec "$NAME" bun /app/var/.pi-migrate/pack.ts /app/var/.pi-migrate/out
umask 077
tar -C "$STAGE/out" -czf "$OUT" .
# It holds the family's data and keys: the person who asked, and no one else.
[ -z "${SUDO_USER:-}" ] || chown "$SUDO_USER" "$OUT"
echo PACKED
