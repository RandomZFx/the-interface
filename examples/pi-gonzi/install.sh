#!/bin/sh
# Install Gonzi's ears on the kitchen Pi for the desktop user (no sudo). Run on the Pi from this folder.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p ~/gonzi-ears ~/.config/systemd/user
cp "$HERE/gonzi_ears.py" ~/gonzi-ears/
cp "$HERE/gonzi-ears.service" ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now gonzi-ears.service
systemctl --user restart gonzi-ears.service
echo GONZI-EARS-INSTALLED
