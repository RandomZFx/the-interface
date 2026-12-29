#!/bin/sh
# Install The Interface's Pi helper and speaker services for the desktop user (no sudo).
# Run on the Pi from this folder: sh install.sh
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p ~/interface-helper ~/.config/systemd/user ~/.config/wireplumber/wireplumber.conf.d
cp "$HERE"/interface_helper.py "$HERE"/media.py "$HERE"/raise_window.py "$HERE"/spotify-*.sh ~/interface-helper/
rm -rf ~/interface-helper/youtube-extension
cp -r "$HERE/youtube-extension" ~/interface-helper/
cp "$HERE"/interface-*.service "$HERE"/interface-*.timer ~/.config/systemd/user/
if ! cmp -s "$HERE/no-headphone-jack.conf" ~/.config/wireplumber/wireplumber.conf.d/no-headphone-jack.conf; then
  cp "$HERE/no-headphone-jack.conf" ~/.config/wireplumber/wireplumber.conf.d/
  systemctl --user restart wireplumber.service
fi
systemctl --user daemon-reload
systemctl --user enable interface-helper.service
# Restarted, not just started: a helper already running would keep the old files.
systemctl --user restart interface-helper.service
# Spotify: Soloist comes from Spotify itself, and starts once its key is saved (spotify-key.sh).
if sh ~/interface-helper/spotify-update.sh; then
  systemctl --user enable --now interface-spotify-update.timer
  systemctl --user is-enabled --quiet interface-spotify.service || echo "Spotify waits for its key: sh ~/interface-helper/spotify-key.sh"
else
  echo "Spotify Soloist did not install"
fi
# Other speakers: only those whose program is installed (the one-time sudo setup installs them).
[ -x /usr/bin/shairport-sync ] && systemctl --user enable --now interface-airplay.service || echo "AirPlay waits for shairport-sync"
[ -x /usr/bin/bt-agent ] && systemctl --user enable --now interface-btagent.service || echo "Phone pairing waits for bluez-tools"
echo HELPER-INSTALLED
