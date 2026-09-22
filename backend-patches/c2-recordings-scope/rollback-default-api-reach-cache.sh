#!/usr/bin/env bash
# Undo the queue-reach cache on default-api. TWO PHASES, in this order.
#
# PHASE 1 touches no file at all:
#     pm2 set default-api:MCM_REACH_CACHE_MS 0     (or put it in the .env)
#     pm2 restart default-api
#   The reach is looked up once per request again, exactly as before the change.
#   Try this FIRST. It is instant, it is reversible, and it needs no backup.
#
# PHASE 2 is this script: restore the file itself. It verifies the backup's md5
# against the position the patcher was written for, refuses a file that does not
# carry the marker, and refuses a file it was not written for.
set -euo pipefail

ROOT="${1:-/var/www/prod/default-api/dist}"
FILE="services/RecordingScopeService.js"
MARKER="MCM_REACH_CACHE_V1"
ORIGINAL_MD5="62cc05ee5fd90425ae06f5c4ad9623ff"

say() { printf '%s\n' "$*"; }

say "phase 1 reminder: MCM_REACH_CACHE_MS=0 and a restart undo the behaviour"
say "                  without restoring anything. Do that before this script."
say ""
# The patcher also READS services/TenantApiService.js, to prove the hot path is
# the one whose cost was measured. It never writes it, so there is nothing to
# restore there and this script deliberately leaves it alone.
say "services/TenantApiService.js: read by the patcher, never written. Nothing"
say "                              to restore; its own rollback owns it."

target="$ROOT/$FILE"
if [ ! -f "$target" ]; then
  say "REFUSED: $target is not there"; exit 1
fi
if ! grep -q "$MARKER" "$target"; then
  say "nothing to do: $FILE does not carry $MARKER"; exit 0
fi

newest=""
for candidate in "$target".bak-reachcache-*; do
  [ -e "$candidate" ] || continue
  newest="$candidate"
done
if [ -z "$newest" ]; then
  say "REFUSED: no $FILE.bak-reachcache-* backup to restore"; exit 1
fi

have="$(md5sum "$newest" | awk '{print $1}')"
if [ "$have" != "$ORIGINAL_MD5" ]; then
  say "REFUSED: backup md5 $have is not the expected original $ORIGINAL_MD5"
  say "         this script will not put unknown bytes onto a live service"
  exit 1
fi

cp -p "$newest" "$target"
now="$(md5sum "$target" | awk '{print $1}')"
say "restored $FILE from $(basename "$newest")"
say "now md5 $now"
[ "$now" = "$ORIGINAL_MD5" ] || { say "REFUSED: restore did not produce the original"; exit 1; }
say "restart default-api, then watch 60 seconds of pm2 logs."
