#!/bin/sh
# One-time: allow the helper to restart the Pi's USB ports (usb-ports.rules). Asks for the Pi's password.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
sudo install -m 644 "$HERE/usb-ports.rules" /etc/udev/rules.d/90-interface-usb-ports.rules
sudo udevadm control --reload
sudo udevadm trigger --action=change --subsystem-match=usb
sudo udevadm settle
for p in /sys/bus/usb/devices/*:1.0/*-port*/disable; do
  [ -w "$p" ] && { echo USB-PORTS-READY; exit 0; }
done
echo "The USB ports are still locked. Is $(id -un) in the plugdev group?"
exit 1
