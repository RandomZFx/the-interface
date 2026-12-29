# Shared by the scripts here. Not run by itself.
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
DATA="${INTERFACE_DATA:-$HOME/the-interface-data}"
PATH="$PATH:$HOME/.bun/bin"
DRY_RUN=0

say() { printf '== %s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }
run() {
  if [ "$DRY_RUN" -eq 1 ]; then printf '[dry-run] %s\n' "$*"; else "$@"; fi
}
# Wait for the server to answer. $1 = seconds.
healthy() {
  i=0
  while [ "$i" -lt "${1:-60}" ]; do
    curl -fs -o /dev/null http://127.0.0.1:7780/healthz && return 0
    i=$((i + 1)); sleep 1
  done
  return 1
}
# Export KEY=VALUE lines the way systemd reads them: no shell expansion of the values.
load_env() {
  [ -f "$1" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%"$(printf '\r')"}"
    case "$line" in ''|'#'*) continue ;; *=*) ;; *) continue ;; esac
    key="${line%%=*}"; value="${line#*=}"
    case "$value" in
      \'*\') value="${value#?}"; value="${value%?}" ;;
      \"*\") value="${value#?}"; value="${value%?}"; value="$(printf '%s' "$value" | sed 's/\\\(["\\$`]\)/\1/g')" ;;
    esac
    export "$key=$value"
  done < "$1"
}
build_wall() { (cd "$APP" && bun install --frozen-lockfile && bun x --bun vite build); }
