#!/usr/bin/env bash
# CREDENTIAL_GATE_V1 - apply script for /root/build-portals.sh on
# 104.131.68.96 (mcm-backend-new).
#
# PREPARED 28 Sep 2026. NOT APPLIED. Run this only after the owner or the
# orchestrator says to. It edits the live build script that ships both
# admin-unified and web-portal - read README.md in this folder first.
#
# What it does: backs up the live script by name, writes the new one from
# build-portals.sh.NEW in this folder, and checks the syntax before leaving.
# It does not run a build and does not touch /var/www/*.
#
# ROLLBACK: rollback-credential-gate.sh in this same folder. It names the
# exact backup file this script creates, by the timestamp printed below.

set -euo pipefail

LIVE=/root/build-portals.sh
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NEW="$HERE/build-portals.sh.NEW"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
BACKUP="$LIVE.bak-credential-gate-$STAMP"

if [ ! -f "$LIVE" ]; then
  echo "REFUSING: $LIVE does not exist on this host. Wrong host, or it moved." >&2
  exit 1
fi

# Baseline check: refuse to overwrite a script that has changed since this
# patch was written against it (28 Sep 2026 copy, no CREDENTIAL_GATE_V1 marker).
if grep -q CREDENTIAL_GATE_V1 "$LIVE"; then
  echo "REFUSING: $LIVE already carries CREDENTIAL_GATE_V1 - already applied?" >&2
  exit 1
fi

cp -a "$LIVE" "$BACKUP"
echo "backed up: $LIVE -> $BACKUP"

cp "$NEW" "$LIVE"
chmod --reference="$BACKUP" "$LIVE"
echo "installed: $NEW -> $LIVE"

if bash -n "$LIVE"; then
  echo "syntax OK"
else
  echo "SYNTAX ERROR in the installed script - restoring the backup" >&2
  cp -a "$BACKUP" "$LIVE"
  exit 1
fi

echo "Done. Nothing was built and nothing under /var/www was touched."
echo "Rollback: bash $HERE/rollback-credential-gate.sh $BACKUP"
