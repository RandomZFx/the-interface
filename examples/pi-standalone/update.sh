#!/bin/sh
# Update this Pi to the latest code. A verified snapshot of the database is taken first.
#   sh update.sh [--dry-run] [--force]     (--force rebuilds when there is nothing new)
set -eu
. "$(dirname "$0")/common.sh"

# All in one function, so the shell has read this file whole before git replaces it.
main() {
  FORCE=0
  for arg in "$@"; do
    case "$arg" in
      --dry-run|-n) DRY_RUN=1 ;;
      --force) FORCE=1 ;;
      *) die "unknown option: $arg" ;;
    esac
  done
  cd "$APP"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || die "files were changed here (git status): commit or undo them first"
  old="$(git rev-parse HEAD)"
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] snapshot the database, git pull --ff-only, install packages, build, restart interface-server"
    return 0
  fi
  if [ -f "$DATA/burrow.sqlite" ]; then
    say "Snapshot"
    sh "$HERE/run.sh" server/snapshot.ts
  fi
  say "New code"
  git pull --ff-only
  if [ "$(git rev-parse HEAD)" = "$old" ] && [ "$FORCE" -eq 0 ]; then say "Already up to date"; return 0; fi
  rm -rf dist.prev
  [ ! -d dist ] || cp -a dist dist.prev
  if ! build_wall; then
    git reset --keep "$old"
    if [ -d dist.prev ]; then rm -rf dist; mv dist.prev dist; fi
    bun install --frozen-lockfile || true
    die "the build failed: the code and pages are back as they were"
  fi
  sudo systemctl restart interface-server.service
  if ! healthy 90; then
    die "the new server does not answer (sudo journalctl -u interface-server -n 50). To go back: cd $APP && git reset --keep $old && bun install && bun x --bun vite build && sudo systemctl restart interface-server  (the snapshot from before is in $DATA/backups/snapshots)"
  fi
  rm -rf dist.prev
  say "The server's own files"
  sh "$APP/examples/pi-helper/install.sh" || echo "The device helper did not update; the server did."
  systemctl --user try-restart interface-helper.service
  say "Updated. The screen loads the new pages after a reboot (or a reload)."
}
main "$@"
exit $?
