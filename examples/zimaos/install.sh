#!/bin/sh
# One-time install of The Interface as a ZimaOS app. Run with sudo on the ZimaOS box:
#   sudo sh examples/zimaos/install.sh
# Needs the image already built: docker build -t the-interface:latest .
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
APP=/var/lib/casaos/apps/the-interface
DATA=/DATA/AppData/the-interface-data

mkdir -p "$APP" "$DATA"
cp "$HERE/docker-compose.yml" "$APP/docker-compose.yml"
touch "$DATA/.env"
chown 1000:1000 "$DATA" "$DATA/.env"
chmod 0775 "$DATA"

# The first deploy ran as a plain compose project; retire it (its demo data stays in its old volume).
docker rm -f the-burrow 2>/dev/null || true

cd "$APP"
docker compose up -d
# Let ZimaOS pick the app up in its dashboard (and ZimaClient).
systemctl restart zimaos-app-management.service
echo INTERFACE-INSTALLED
