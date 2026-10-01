#!/usr/bin/env bash
# CREDENTIAL_GATE_V1 rollback for /root/build-portals.sh on 104.131.68.96.
#
# Usage: rollback-credential-gate.sh /root/build-portals.sh.bak-credential-gate-<STAMP>
# The exact backup name is printed by apply-credential-gate.sh when it runs -
# this script does not guess it, by design: naming the wrong backup would
# restore the wrong version of a script two other builds depend on.

set -euo pipefail

LIVE=/root/build-portals.sh
BACKUP="${1:-}"

if [ -z "$BACKUP" ]; then
  echo "usage: $0 /root/build-portals.sh.bak-credential-gate-<STAMP>" >&2
  exit 1
fi
if [ ! -f "$BACKUP" ]; then
  echo "REFUSING: $BACKUP does not exist." >&2
  exit 1
fi

cp -a "$LIVE" "$LIVE.superseded-$(date -u +%Y%m%d-%H%M%S)"
cp -a "$BACKUP" "$LIVE"
bash -n "$LIVE" && echo "restored $BACKUP -> $LIVE, syntax OK"
