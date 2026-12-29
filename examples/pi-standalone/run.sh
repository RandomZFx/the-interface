#!/bin/sh
# Run one of the server's own tools with this Pi's settings, e.g.
#   sh run.sh server/seed.ts --set-secret alex 'a new password'
#   sh run.sh server/snapshot.ts
set -eu
. "$(dirname "$0")/common.sh"
load_env "$DATA/.env"
load_env "$DATA/pi.env"
cd "$APP"
exec bun "$@"
