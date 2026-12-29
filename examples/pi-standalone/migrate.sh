#!/bin/sh
# Bring the family's data from the old server to this Pi: database, uploads, family file and settings.
#   sh migrate.sh user@192.168.4.2       copy from the running server over SSH (it keeps running)
#   sh migrate.sh --file export.tar.gz   use a file already made by server-pack.sh
# Add --dry-run to see the steps. What the Pi holds now is moved into backups/, never deleted.
set -eu
. "$(dirname "$0")/common.sh"

TARGET="" FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run|-n) DRY_RUN=1 ;;
    --file) [ $# -gt 1 ] || die "--file needs a file"; FILE="$2"; shift ;;
    --help|-h) sed -n '2,5p' "$0"; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) TARGET="$1" ;;
  esac
  shift
done
[ -n "$TARGET$FILE" ] || die "say where from: sh migrate.sh user@server"
if [ "$DRY_RUN" -eq 0 ]; then
  [ -f "$DATA/pi.env" ] || die "run install.sh first"
fi

WORK="" REMOTE="" STOPPED=0
SSH_OPTS="-o ControlMaster=auto -o ControlPath=$HOME/.ssh/interface-%C -o ControlPersist=300"
cleanup() {
  [ "$STOPPED" -eq 0 ] || sudo systemctl start interface-server.service || true
  [ -z "$REMOTE" ] || ssh $SSH_OPTS "$TARGET" "rm -rf '$REMOTE'" || echo "Remove $REMOTE on the server by hand: it holds family data." >&2
  [ -z "$WORK" ] || rm -rf "$WORK"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

if [ "$DRY_RUN" -eq 1 ]; then
  if [ -z "$FILE" ]; then
    echo "[dry-run] copy server-pack.sh and pack.ts to $TARGET"
    echo "[dry-run] ssh $TARGET sudo sh server-pack.sh export.tar.gz, and copy it here"
  fi
  echo "[dry-run] stop interface-server, move this Pi's data to $DATA/backups/before-migrate-<time>/, restore, start it"
  exit 0
fi

mkdir -p "$DATA" "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
WORK="$(mktemp -d "$DATA/.migrate.XXXXXX")"
if [ -z "$FILE" ]; then
  say "Packing on $TARGET (it may ask for your password there)"
  REMOTE="$(ssh $SSH_OPTS "$TARGET" 'mktemp -d')"
  case "$REMOTE" in /*) ;; *) REMOTE=""; die "could not make a folder on the server" ;; esac
  scp -q $SSH_OPTS "$HERE/server-pack.sh" "$HERE/pack.ts" "$TARGET:$REMOTE/"
  ssh -t $SSH_OPTS "$TARGET" "sudo sh '$REMOTE/server-pack.sh' '$REMOTE/export.tar.gz'"
  scp -q $SSH_OPTS "$TARGET:$REMOTE/export.tar.gz" "$WORK/export.tar.gz"
  FILE="$WORK/export.tar.gz"
fi

say "Unpacking"
if tar -tzf "$FILE" | grep -qE '^/|(^|/)\.\.(/|$)'; then die "the file holds paths that leave its folder"; fi
mkdir "$WORK/pack"
tar -xzf "$FILE" -C "$WORK/pack" --no-same-owner

say "Putting it in place"
STOPPED=1
sudo systemctl stop interface-server.service
bun "$HERE/restore.ts" "$WORK/pack" "$DATA"
sudo systemctl start interface-server.service
STOPPED=0
healthy 90 || die "the server did not answer: sudo journalctl -u interface-server -n 50 (your old data is in $DATA/backups)"
say "Done. Look at http://localhost:7780/panel, then: sh $HERE/kiosk.sh"
