#!/bin/sh
# Install or update Spotify Soloist from Spotify's own download server.
# A download that does not run is thrown away and the installed one stays.
set -eu
URL=https://soloist-builds.spotifycdn.com/soloist_release_arm64.tar.gz
DIR="$HOME/interface-helper"
[ "$(uname -m)" = aarch64 ] || { echo "Soloist here is for 64-bit Pi OS only"; exit 1; }
mkdir -p "$DIR"
TMP="$(mktemp -d "$DIR/.soloist.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL --proto '=https' --proto-redir '=https' --retry 5 --retry-delay 20 --retry-all-errors --max-time 600 -o "$TMP/soloist.tar.gz" "$URL"
tar -xzf "$TMP/soloist.tar.gz" -C "$TMP" --no-same-owner soloist
chmod 755 "$TMP/soloist"
NEW="$("$TMP/soloist" --version)"
if cmp -s "$TMP/soloist" "$DIR/soloist"; then
  echo "already current: $NEW"
  exit 0
fi
mv -f "$TMP/soloist" "$DIR/soloist"
echo "installed: $NEW"
systemctl --user try-restart interface-spotify.service
