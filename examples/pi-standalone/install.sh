#!/bin/sh
# Install The Interface, server and all, on this Raspberry Pi (64-bit). Safe to run again.
# Run as the desktop user (not with sudo), from a clone of the repository:
#   sh examples/pi-standalone/install.sh [--dry-run] [--seed] [--no-helper] [--server-url http://192.168.4.2:7780]
#   --seed        start a fresh household (only when there is no database yet); skip it if you will run migrate.sh
#   --server-url  the old server, whose page the device helpers keep accepting so you can switch back
set -eu
. "$(dirname "$0")/common.sh"

SEED=0 HELPER=1 OLD_URL="http://192.168.4.2:7780"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run|-n) DRY_RUN=1 ;;
    --seed) SEED=1 ;;
    --no-helper) HELPER=0 ;;
    --server-url) [ $# -gt 1 ] || die "--server-url needs an address"; OLD_URL="${2%/}"; shift ;;
    --help|-h) sed -n '2,7p' "$0"; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
  shift
done

# A dry run says what is wrong and goes on, so it can be read on any machine.
need() { if [ "$DRY_RUN" -eq 1 ]; then echo "[dry-run] would stop: $*"; else die "$*"; fi; }
[ "$(id -u)" -ne 0 ] || need "run this as the desktop user, not root: it asks for sudo where it must"
[ "$(uname -m)" = aarch64 ] || need "this needs a 64-bit Raspberry Pi OS (uname -m says $(uname -m))"
[ "$(getconf LONG_BIT)" = 64 ] || need "the programs on this system are 32-bit: install the 64-bit Raspberry Pi OS"
case "$APP$DATA" in *[[:space:]]*|*'|'*|*'&'*) need "the folders must have no spaces, | or & in their names: $APP and $DATA" ;; esac
[ "$(ps -p 1 -o comm= 2>/dev/null)" = systemd ] || need "this needs systemd"

say "The Interface in $APP, its data in $DATA"

say "Programs the install needs"
missing=""
for p in curl unzip git; do command -v "$p" >/dev/null 2>&1 || missing="$missing $p"; done
if [ -n "$missing" ]; then run sudo apt-get update; run sudo apt-get install -y $missing; fi

say "Bun"
if ! command -v bun >/dev/null 2>&1; then
  run sh -c 'curl -fsSL https://bun.sh/install | bash'
fi
if [ "$DRY_RUN" -eq 0 ]; then
  bun --version >/dev/null || die "Bun does not run on this Pi"
  BUN="$(command -v bun)"
else
  BUN="$HOME/.bun/bin/bun"
fi

say "Packages and the wall's pages (a few minutes on a Pi 4)"
if [ "$DRY_RUN" -eq 1 ]; then echo "[dry-run] bun install --frozen-lockfile && bun x --bun vite build"; else build_wall; fi

say "Settings in $DATA"
run mkdir -p "$DATA"
run chmod 700 "$DATA"
if [ ! -f "$DATA/.env" ]; then
  tz="$(timedatectl show -p Timezone --value 2>/dev/null || true)"
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] write $DATA/.env (time zone ${tz:-America/Chicago}, wall networks private)"
  else
    (umask 077; printf "BURROW_TZ='%s'\nBURROW_WALL_NETS='127.0.0.1,::1,private'\n" "${tz:-America/Chicago}" > "$DATA/.env")
  fi
fi
# pi.env is this script's: what is true of the Pi whatever server the rest came from.
if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] write $DATA/pi.env (database, uploads, port 7780, demo mode off)"
else
  (umask 077; cat > "$DATA/pi.env" <<ENV
# Written by install.sh each time: put your own settings in .env.
BURROW_DB=$DATA/burrow.sqlite
BURROW_MEDIA=$DATA/media
BURROW_PENSIEVE_CACHE=$DATA/pensieve-cache
BURROW_BACKUP=$DATA/backups/snapshots
BURROW_HOST=0.0.0.0
BURROW_PORT=7780
BURROW_DEMO_MODE=off
NODE_ENV=production
ENV
  )
fi

if [ "$SEED" -eq 1 ]; then
  if [ -f "$DATA/burrow.sqlite" ]; then
    say "There is a database already: not seeding"
  else
    say "A fresh household (names from $DATA/family.local.json or data/family.local.json, else the sample family)"
    run sh "$HERE/run.sh" server/seed.ts
  fi
fi

say "The server, started on every boot"
if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] write /etc/systemd/system/interface-server.service (user $(id -un)), enable and restart it"
else
  sed -e "s|@USER@|$(id -un)|g" -e "s|@APP@|$APP|g" -e "s|@DATA@|$DATA|g" -e "s|@BUN@|$BUN|g" \
    "$HERE/interface-server.service" | sudo tee /etc/systemd/system/interface-server.service >/dev/null
fi
run sudo systemctl daemon-reload
run sudo systemctl enable interface-server.service
run sudo systemctl restart interface-server.service

say "The device helpers accept the page this Pi serves itself"
# Drop-ins, so running pi-helper's or pi-gonzi's own install again keeps them.
ORIGINS="http://localhost:7780,http://127.0.0.1:7780,$OLD_URL"
for unit in interface-helper gonzi-ears gonzi-wake; do
  dir="$HOME/.config/systemd/user/$unit.service.d"
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] write $dir/standalone.conf with INTERFACE_ORIGINS=$ORIGINS"
  else
    mkdir -p "$dir"
    printf '[Service]\nEnvironment=INTERFACE_ORIGINS=%s\n' "$ORIGINS" > "$dir/standalone.conf"
  fi
done
if [ "$HELPER" -eq 1 ]; then
  run sh "$APP/examples/pi-helper/install.sh"
fi
run systemctl --user daemon-reload
# Only those already running take the new setting; none that is not installed is started.
run systemctl --user try-restart interface-helper.service gonzi-ears.service gonzi-wake.service

if [ "$DRY_RUN" -eq 0 ]; then
  healthy 90 || die "the server did not answer: sudo journalctl -u interface-server -n 50"
fi
say "Installed. The screen still shows what it did before."
echo "Next: sh $HERE/migrate.sh user@your-server   (bring the family's data over)"
echo "Then: sh $HERE/kiosk.sh                      (point the screen at this Pi)"
