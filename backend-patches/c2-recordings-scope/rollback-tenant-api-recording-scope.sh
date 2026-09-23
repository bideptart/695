#!/bin/bash
# COVERS: patch_tenant_api_recording_scope.py
#
# Undo the C2 recording-scope patch on tenant-api's compiled dist.
#
# It refuses rather than guesses: a file that does not carry the marker its
# patcher writes is left alone, and a backup whose md5 is not the expected
# original is not restored over a live file.
#
# Usage: rollback-tenant-api-recording-scope.sh [/var/www/prod/tenant-api/dist]
set -u

ROOT="${1:-/var/www/prod/tenant-api/dist}"
MARKER="MCM_RECORDING_SCOPE_V1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

EDITED=("$ROOT/middlewares/TenantAuthMiddleware.js" "$ROOT/repositories/CallListRepository.js" "$ROOT/routers/api.js")
ADDED=("$ROOT/utils/recordingScope.js" "$ROOT/utils/tenantRecordingScope.js" "$ROOT/utils/recordingRowHandler.js")

# md5 of the live originals read from 104.194.8.181. One SET per file, because
# CallListRepository.js has two accepted bases: the 21 Sep read and the 22 Sep
# 11:55:26 read that carries the peer's self_only clause. No hash is deleted.
declare -A ORIGINAL
ORIGINAL["TenantAuthMiddleware.js"]="c163590ec9ebda5265fe1082d3ba325c"
ORIGINAL["CallListRepository.js"]="018c9bfc17970ce8bdbe86dd783aca03 c5ed107eacb8cbc37483487ca08c39cb"
ORIGINAL["api.js"]="aeb73ddae0b79504cbbef0cb0e0af088"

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
  matched=0
  for one in $want; do [ "$have" = "$one" ] && matched=1; done
  if [ "$matched" -ne 1 ]; then
    echo "REFUSED $base: backup md5 $have is none of the accepted originals: $want"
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

echo "Now restart tenant-api and watch its log for 60 seconds."
echo "(The python patcher's own --rollback in $HERE does the same thing.)"
exit $status
