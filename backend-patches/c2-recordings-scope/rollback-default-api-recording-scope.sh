#!/bin/bash
# COVERS: patch_default_api_recording_scope.py
#
# Undo the C2 recording-scope patch on default-api's compiled dist.
#
# It refuses rather than guesses: a file that does not carry the marker its
# patcher writes is left alone, and a backup whose md5 is not the expected
# original is not restored over a live file.
#
# Usage: rollback-default-api-recording-scope.sh [/var/www/prod/default-api/dist]
set -u

ROOT="${1:-/var/www/prod/default-api/dist}"
MARKER="MCM_RECORDING_SCOPE_V1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# The files the patcher edits in place, and the ones it adds.
EDITED=("$ROOT/routers/mediaRoute.js" "$ROOT/services/TenantApiService.js")
ADDED=("$ROOT/helpers/recordingScope.js" "$ROOT/services/RecordingScopeService.js" "$ROOT/middlewares/RecordingScopeGuard.js")

# md5 of the live originals read from 104.194.8.181 on 21 Sep 2026.
declare -A ORIGINAL
ORIGINAL["mediaRoute.js"]="460c4100ae346bbf650509a31f8d818e"
ORIGINAL["TenantApiService.js"]="4e12491549d4f16622cdbd3f34e25424"

if [ ! -d "$ROOT" ]; then
  echo "REFUSED: $ROOT is not a directory"
  exit 2
fi

status=0
for f in "${EDITED[@]}"; do
  base="$(basename "$f")"
  if [ ! -f "$f" ]; then
    echo "skip $base: not present"
    continue
  fi
  if ! grep -q "$MARKER" "$f"; then
    echo "skip $base: does not carry $MARKER, so this patch is not on it"
    continue
  fi
  newest="$(ls -1 "$f".bak-recscope-* 2>/dev/null | sort | tail -n 1)"
  if [ -z "$newest" ]; then
    echo "REFUSED $base: no .bak-recscope-* backup to restore"
    status=1
    continue
  fi
  have="$(md5sum "$newest" | cut -d' ' -f1)"
  want="${ORIGINAL[$base]}"
  if [ "$have" != "$want" ]; then
    echo "REFUSED $base: backup md5 $have is not the expected original $want"
    status=1
    continue
  fi
  cp -p "$newest" "$f"
  echo "restored $base from $(basename "$newest")"
done

for f in "${ADDED[@]}"; do
  if [ -f "$f" ]; then
    rm -f "$f"
    echo "removed $(basename "$f")"
  fi
done

echo "Now restart default-api and watch its log for 60 seconds."
echo "(The python patcher's own --rollback in $HERE does the same thing.)"
exit $status
