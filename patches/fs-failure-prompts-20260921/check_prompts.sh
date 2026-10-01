#!/bin/sh
# Read-only. Run on 181 after any container recreate: does every prompt the handler names resolve to a file?
C=${1:-mcm-freeswitch}; L=/etc/freeswitch/scripts/outbound_call_failure_handler.lua
docker exec "$C" test -f /etc/freeswitch/sounds/en/us/callie/ivr/8000/ivr-call_rejected.wav || { echo "CONTROL FAILED: stock prompts not visible, result below means nothing"; exit 2; }
base=$(docker exec "$C" sed -n 's/^local AUDIO_BASE_PATH = "\(.*\)"/\1/p' $L)
echo "handler base path: $base"; bad=0
for n in $(docker exec "$C" grep -oE 'ivr-[a-z_]+\.mp3' $L | sort -u); do
  w="${n%.mp3}.wav"
  if docker exec "$C" test -f "$base$w" || docker exec "$C" test -f "$base$n"; then echo "BESPOKE  $n"
  else echo "missing  $n"; bad=$((bad+1)); fi
done
echo "$bad bespoke recordings missing (the handler falls back to stock for these)"
