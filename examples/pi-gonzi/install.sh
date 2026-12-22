#!/bin/sh
# Install Gonzi's ears and the Hey Gonzi listener for the desktop user (no sudo).
# Run on the Pi from this folder.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p ~/gonzi-ears/models ~/.config/systemd/user
cp "$HERE/gonzi_ears.py" "$HERE/gonzi_duck.py" "$HERE/gonzi_wake.py" "$HERE/gonzi_voices.py" ~/gonzi-ears/
cp "$HERE/gonzi-ears.service" "$HERE/gonzi-wake.service" ~/.config/systemd/user/
if [ -f "$HERE/models/hey_gonzi.onnx" ]; then
  cp "$HERE/models/hey_gonzi.onnx" ~/gonzi-ears/models/
fi
if [ ! -x "$HOME/gonzi-ears/venv/bin/python" ]; then
  python3 -m venv "$HOME/gonzi-ears/venv"
fi
"$HOME/gonzi-ears/venv/bin/pip" install -q --upgrade pip
# Wheels only: numpy 1.x has no cp313 aarch64 wheel and compiling it on the Pi takes forever.
"$HOME/gonzi-ears/venv/bin/pip" install -q --only-binary=:all: numpy onnxruntime
"$HOME/gonzi-ears/venv/bin/pip" install -q openwakeword==0.4.0
systemctl --user daemon-reload
systemctl --user enable --now gonzi-ears.service
systemctl --user restart gonzi-ears.service
if [ -f "$HOME/gonzi-ears/models/hey_gonzi.onnx" ]; then
  systemctl --user enable --now gonzi-wake.service
  systemctl --user restart gonzi-wake.service
  echo GONZI-WAKE-INSTALLED
else
  echo "Hey Gonzi waits for models/hey_gonzi.onnx (training on ZimaOS)."
fi
# Echo cancellation, so "Hey Gonzi" is heard while he talks: made from the first USB microphone.
MIC="$(pw-cli ls Node | grep -o 'alsa_input\.usb[^"]*' | head -1 || true)"
if [ -n "$MIC" ]; then
  sed "s|@MIC@|$MIC|" "$HERE/gonzi-echo.conf" > ~/gonzi-ears/gonzi-echo.conf
  cp "$HERE/gonzi-echo.service" ~/.config/systemd/user/
  systemctl --user daemon-reload
  systemctl --user enable --now gonzi-echo.service
  systemctl --user restart gonzi-echo.service
  echo GONZI-ECHO-INSTALLED
fi
echo GONZI-EARS-INSTALLED
