#!/usr/bin/env bash
# Undo patch_integration_health.py, and prove the undo.
#
# Restores the newest .bak-integration-health-* beside the target and then
# checks three things rather than trusting the copy:
#   1. the health marker is gone from the restored file
#   2. the original anchor is back, exactly once
#   3. node --check still passes
#
# Default is --check: it reports what it WOULD restore and touches nothing.
#
#   ./rollback-integration-health.sh                 # report only
#   ./rollback-integration-health.sh --apply
#   ./rollback-integration-health.sh --apply --path /some/other/file.js
set -euo pipefail

TARGET="/var/www/prod/crm-integration-api/dist/src/index.js"
APPLY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --check) APPLY=0 ;;
    --path)  TARGET="$2"; shift ;;
    *) echo "unknown argument: $1" >&2; exit 64 ;;
  esac
  shift
done

if [ ! -f "$TARGET" ]; then
  echo "MISSING  $TARGET" >&2
  exit 2
fi

BACKUP="$(ls -1t "$TARGET".bak-integration-health-* 2>/dev/null | head -1 || true)"
if [ -z "$BACKUP" ]; then
  echo "NO BACKUP  nothing named $TARGET.bak-integration-health-* exists; refusing to guess" >&2
  exit 3
fi

echo "target    $TARGET"
echo "backup    $BACKUP"
echo "md5now    $(md5sum "$TARGET" | cut -d' ' -f1)"
echo "md5backup $(md5sum "$BACKUP" | cut -d' ' -f1)"

# PHASE ONE - RC2 phase 4. Everything that could refuse is checked HERE, before
# a single byte is restored. This used to copy first and prove afterwards, so a
# backup that did not parse was discovered with it already installed.
if grep -q "token_expired" "$BACKUP"; then
  echo "REFUSED   the backup itself carries the health marker; it is not a pre-patch copy" >&2
  exit 4
fi

if ! grep -q 'is_connected: { \$literal: true }' "$BACKUP"; then
  echo "REFUSED   the backup does not carry the original \$literal projection, so it" >&2
  echo "          is not the file this patch was taken from. Nothing was touched." >&2
  exit 4
fi

# `node --check` reads the EXTENSION, and `.bak-integration-health-<stamp>` is
# not one it knows, so the candidate is probed under a `.js` name in a scratch
# directory - never beside the target.
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
cp -p "$BACKUP" "$SCRATCH/probe.js"
if ! node --check "$SCRATCH/probe.js" 2>/dev/null; then
  echo "REFUSED   the backup does not parse. Nothing was touched." >&2
  exit 5
fi
echo "phase one  the backup exists, is pre-patch, and parses"

if [ "$APPLY" -ne 1 ]; then
  echo "WOULD RESTORE  re-run with --apply to write"
  exit 0
fi

# Keep a copy of the patched file too, so a rollback is itself reversible.
PRE="$TARGET.bak-prerollback-$(date +%Y%m%d-%H%M%S)"
cp -p "$TARGET" "$PRE"
cp -p "$BACKUP" "$TARGET"

FAIL=0
if grep -q "token_expired" "$TARGET"; then
  echo "PROOF FAIL  the marker is still present after restoring"; FAIL=1
else
  echo "proof 1/3  marker token_expired is gone"
fi

ANCHORS="$(grep -c 'is_connected: { \$literal: true }' "$TARGET" || true)"
if [ "$ANCHORS" = "1" ]; then
  echo "proof 2/3  the original \$literal projection is back, exactly once"
else
  echo "PROOF FAIL  expected the original projection exactly once, found $ANCHORS"; FAIL=1
fi

if node --check "$TARGET" 2>/dev/null; then
  echo "proof 3/3  node --check passes on the restored file"
else
  echo "PROOF FAIL  node --check rejected the restored file"; FAIL=1
fi

echo "md5after  $(md5sum "$TARGET" | cut -d' ' -f1)"
echo "prerollback copy kept at $PRE"

if [ "$FAIL" -ne 0 ]; then
  echo "ROLLBACK NOT PROVEN" >&2
  exit 5
fi
echo "ROLLED BACK AND PROVEN"
echo "NOTE      pm2 restart crm-integration-api is a separate, owner-approved step"
