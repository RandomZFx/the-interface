#!/bin/sh
# Why does YouTube stutter? Run this on the Pi while a video is playing:
#   sh youtube-check.sh
# It only reads, and prints what is needed to tell heat, power, memory and a busy processor apart.
echo "── power and heat (throttled=0x0 is good)"
vcgencmd get_throttled 2>/dev/null
vcgencmd measure_temp 2>/dev/null
echo "── memory (MB)"
free -m
echo "── load, on $(nproc) cores"
cat /proc/loadavg
echo "── busiest programs, over 5 seconds (100 is one whole core)"
top -b -n 2 -d 5 -w 200 | awk '/^top -/ { turn++ } turn == 2' | sed -n '7,19p' | cut -c1-200
echo "── which browser is which"
for pid in $(pgrep -f chromium); do
  line="$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null)"
  case "$line" in *interface-youtube*) who=YouTube ;; *) who=wall ;; esac
  case "$line" in *--type=*) kind="$(printf '%s' "$line" | sed 's/.*--type=\([a-z-]*\).*/\1/')" ;; *) kind=main ;; esac
  echo "$pid $who $kind"
done
echo "── browser version and the Pi's own browser settings"
chromium --version 2>/dev/null
cat /etc/chromium.d/* 2>/dev/null | grep -v '^[[:space:]]*#' | grep .
echo "── seconds YouTube took to open, last few times"
journalctl --user -u interface-helper -g 'window up after' -n 5 -o short --no-pager 2>/dev/null
