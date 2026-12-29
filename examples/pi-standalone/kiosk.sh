#!/bin/sh
# Point the kitchen screen at this Pi's own server, or back at the old one.
#   sh kiosk.sh [--dry-run] [--back] [--server-url http://192.168.4.2:7780]
# It changes the address in the kiosk you already have, keeping a copy of each file it edits.
set -eu
. "$(dirname "$0")/common.sh"

OLD_URL="http://192.168.4.2:7780" NEW_URL="http://localhost:7780" BACK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run|-n) DRY_RUN=1 ;;
    --back) BACK=1 ;;
    --server-url) [ $# -gt 1 ] || die "--server-url needs an address"; OLD_URL="${2%/}"; shift ;;
    --help|-h) sed -n '2,4p' "$0"; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
  shift
done
FROM="$OLD_URL" TO="$NEW_URL"
[ "$BACK" -eq 0 ] || { FROM="$NEW_URL"; TO="$OLD_URL"; }

# Where a Pi desktop starts things. Never the browser's own profile, which also remembers addresses.
launchers() {
  for f in "$HOME"/.config/labwc/autostart "$HOME"/.config/wayfire.ini "$HOME"/.config/autostart/*.desktop \
    "$HOME"/.config/lxsession/*/autostart "$HOME"/.config/systemd/user/*.service "$HOME"/*.sh "$HOME"/.local/bin/*.sh; do
    [ -f "$f" ] && printf '%s\n' "$f"
  done
}
pattern="$(printf '%s' "$FROM" | sed 's/[.[\*^$]/\\&/g')"
found=0 already=0
stamp="$(date +%Y%m%d-%H%M%S)"
old_ifs="$IFS"; IFS='
'
for f in $(launchers); do
  if grep -q "$pattern" "$f"; then
    found=1
    say "$f: $FROM -> $TO"
    if [ "$DRY_RUN" -eq 0 ]; then
      mkdir -p "$DATA/backups/kiosk"
      cp -p "$f" "$DATA/backups/kiosk/$stamp-$(basename "$f")"
      sed "/INTERFACE_ORIGINS/!s|$pattern|$TO|g" "$f" > "$f.new" && cat "$f.new" > "$f" && rm "$f.new"
    fi
  elif grep -v INTERFACE_ORIGINS "$f" | grep -q "$TO"; then
    already=1
  fi
done
IFS="$old_ifs"

if [ "$found" -eq 1 ]; then
  run systemctl --user daemon-reload
  say "Done. Reboot to see it: sudo reboot"
elif [ "$already" -eq 1 ]; then
  say "The kiosk already points at $TO"
elif [ "$BACK" -eq 1 ]; then
  die "no kiosk file holds $FROM"
elif pgrep -af 'chromium.*--kiosk' 2>/dev/null | grep -qv interface-youtube; then
  echo "A kiosk is running, but its address was not found in the usual places:"
  pgrep -af 'chromium.*--kiosk' | grep -v -- '--type=' | grep -v interface-youtube || true
  die "change its address to $NEW_URL/panel?voice=1 by hand, or give --server-url with the address it uses now"
else
  say "This Pi has no kiosk yet: installing interface-kiosk.service"
  run mkdir -p "$HOME/.config/systemd/user"
  run cp "$HERE/interface-kiosk.service" "$HOME/.config/systemd/user/"
  run systemctl --user daemon-reload
  run systemctl --user enable interface-kiosk.service
  say "Done. The desktop must sign in by itself (sudo raspi-config: System, Boot, Desktop Autologin). Then: sudo reboot"
fi
