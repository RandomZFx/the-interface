#!/bin/sh
# Install The Interface's Pi helper and speaker services for the desktop user (no sudo).
# Run on the Pi from this folder: sh install.sh
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p ~/interface-helper ~/.config/systemd/user
cp "$HERE/interface_helper.py" ~/interface-helper/
cp "$HERE"/interface-*.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now interface-helper.service
# Speakers: only those whose program is installed (the one-time sudo setup installs them).
[ -x /usr/bin/librespot ] && systemctl --user enable --now interface-spotify.service || echo "Spotify Connect waits for raspotify"
[ -x /usr/bin/shairport-sync ] && systemctl --user enable --now interface-airplay.service || echo "AirPlay waits for shairport-sync"
[ -x /usr/bin/bt-agent ] && systemctl --user enable --now interface-btagent.service || echo "Phone pairing waits for bluez-tools"
echo HELPER-INSTALLED
