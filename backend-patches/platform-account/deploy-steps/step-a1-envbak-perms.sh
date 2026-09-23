#!/usr/bin/env bash
# Step A1: make .env backup files beside running services on 181 readable by root only.
# Default is --check (lists, changes nothing). --apply needs the owner's explicit yes.
set -euo pipefail
HOST="${HOST:-mcm-api-new}"
MODE="${1:---check}"
ROOTS="/var/www/prod /opt"

FIND='find '"$ROOTS"' -maxdepth 3 -type f -name ".env.bak*" -perm /o+r,g+r 2>/dev/null'
echo "host: $(ssh -o BatchMode=yes "$HOST" hostname)"
ssh -o BatchMode=yes "$HOST" "$FIND -printf '%m %u:%g %p\n'" | sort -k3 > /tmp/envbak-check.txt
N=$(wc -l < /tmp/envbak-check.txt)
echo "world- or group-readable .env.bak files: $N"
cat /tmp/envbak-check.txt
# Control: the same search must find the live .env files, which we do not touch.
C=$(ssh -o BatchMode=yes "$HOST" "find $ROOTS -maxdepth 3 -type f -name '.env' 2>/dev/null | wc -l")
echo "control: live .env files found by the same walk: $C (must be > 0)"
[ "$C" -gt 0 ] || { echo "control failed; refusing"; exit 2; }

case "$MODE" in
  --check) echo "check only; nothing changed"; exit 0 ;;
  --apply)
    [ "$N" -gt 0 ] || { echo "nothing to do"; exit 0; }
    ssh -o BatchMode=yes "$HOST" "$FIND -print0 | xargs -0 -r chmod 0600 --"
    R=$(ssh -o BatchMode=yes "$HOST" "$FIND | wc -l")
    echo "after apply, still readable: $R (must be 0)"
    [ "$R" -eq 0 ] ;;
  *) echo "usage: $0 [--check|--apply]"; exit 1 ;;
esac
