#!/bin/sh
# Save the Soloist API key (typed at a hidden prompt) and turn the Spotify speaker on.
# The key comes from https://developer.spotify.com/dashboard/soloist
set -eu
"$HOME/interface-helper/soloist" setup-api-key
systemctl --user enable interface-spotify.service
systemctl --user restart interface-spotify.service
sleep 5
if systemctl --user is-active --quiet interface-spotify.service; then
  echo 'The speaker is on. In Spotify, pick "The Interface" and play a song.'
  echo 'Spotify checks the key only then: if it will not connect, run this again with a new key.'
else
  echo 'The key was saved but the speaker did not start. Check the key and run this again.'
  exit 1
fi
