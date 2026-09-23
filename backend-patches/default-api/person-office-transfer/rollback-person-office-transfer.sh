#!/usr/bin/env bash
# Undo patch_person_office_transfer.py, and PROVE the undo.
#
# What "prove" means here: the rolled-back router is compared byte for byte
# against the backup the patch took, and the script fails if they differ. A
# rollback that says "done" without comparing is a rollback nobody has tested.
#
# Usage:
#   bash rollback-person-office-transfer.sh [ROOT] [--apply]
#
# --check is the DEFAULT. Without --apply nothing is written; the script reports
# what it would restore and what the md5s are.
#
# ROOT defaults to the current directory and must hold `dist/`. On
# 104.194.8.181 that is /var/www/prod/default-api.
#
# The two NEW files are REMOVED rather than restored: they did not exist before
# the patch, so leaving them behind would mean "rolled back" and "no trace of
# it" were different states. The router is restored from its backup.
#
# Removing the files does NOT take the route out of a running process. node
# caches modules, so a restart is a separate act needing the owner's approval.
#
# TWO PHASES - RC2 phase 4. The router was restored and the two files removed in
# one pass, so a backup that did not parse was found with it already installed.
# Phase one now checks the backup exists, parses and is pre-patch, and phase two
# moves nothing unless it does.

set -euo pipefail

ROOT="${1:-.}"
[ "${ROOT}" = "--apply" ] && ROOT="."
APPLY=0
for arg in "$@"; do [ "$arg" = "--apply" ] && APPLY=1; done

DIST="$ROOT/dist"
ROUTE="$DIST/routers/userRoute.js"
HELPER="$DIST/helpers/personOfficeTransfer.js"
CONTROLLER="$DIST/controllers/PersonOfficeTransferController.js"

[ -f "$ROUTE" ] || { echo "REFUSING: $ROUTE not found - is ROOT the default-api root?" >&2; exit 2; }

if [ "$APPLY" = "1" ]; then echo "mode: APPLY"; else echo "mode: CHECK (default - nothing is written)"; fi

# The most recent backup this patch took. Newest wins, so repeated applies roll
# back to the state immediately before the last one.
BACKUP="$(ls -1t "$ROUTE".bak-person-office-transfer-* 2>/dev/null | head -1 || true)"

if [ -z "$BACKUP" ]; then
  if grep -q "MCM_PERSON_OFFICE_TRANSFER_V1" "$ROUTE"; then
    echo "REFUSING: the router is patched but no backup was found." >&2
    echo "Rolling back by editing the patched file would be guessing at what was there." >&2
    exit 2
  fi
  echo "$ROUTE: not patched, and no backup. Nothing to roll back."
else
  echo "$ROUTE"
  echo "  now:    $(md5sum "$ROUTE" | cut -d' ' -f1)"
  echo "  backup: $(md5sum "$BACKUP" | cut -d' ' -f1)  ($(basename "$BACKUP"))"

  # PHASE ONE. `node --check` reads the EXTENSION, and
  # `.bak-person-office-transfer-<stamp>` is not one it knows, so the candidate
  # is probed under a `.js` name in a scratch directory - never beside the
  # router it is about to replace.
  SCRATCH="$(mktemp -d)"
  trap 'rm -rf "$SCRATCH"' EXIT
  cp -p "$BACKUP" "$SCRATCH/probe.js"
  if ! node --check "$SCRATCH/probe.js" >/dev/null 2>&1; then
    echo "  REFUSING: the backup does not parse. Nothing was restored or removed." >&2
    exit 2
  fi
  if grep -q "MCM_PERSON_OFFICE_TRANSFER_V1" "$BACKUP"; then
    echo "  REFUSING: the backup itself carries the marker, so it is not a" >&2
    echo "  pre-patch copy. Nothing was restored or removed." >&2
    exit 2
  fi
  echo "  phase one: the backup exists, is pre-patch and parses"

  if [ "$APPLY" = "1" ]; then
    cp -p "$BACKUP" "$ROUTE"
    node --check "$ROUTE"
    # THE PROOF. Not "it ran without error" - the bytes match the backup.
    if cmp -s "$ROUTE" "$BACKUP"; then
      echo "  restored, and byte-identical to the backup: $(md5sum "$ROUTE" | cut -d' ' -f1)"
    else
      echo "  FAILED: the restored file does not match the backup" >&2
      exit 1
    fi
    if grep -q "MCM_PERSON_OFFICE_TRANSFER_V1" "$ROUTE"; then
      echo "  FAILED: the marker is still present after rollback" >&2
      exit 1
    fi
    echo "  and the marker is gone."
  else
    echo "  would restore from the backup above"
  fi
fi

for f in "$HELPER" "$CONTROLLER"; do
  if [ -f "$f" ]; then
    echo "$f"
    echo "  md5: $(md5sum "$f" | cut -d' ' -f1)"
    if [ "$APPLY" = "1" ]; then
      rm -f "$f"
      [ -f "$f" ] && { echo "  FAILED: still present after removal" >&2; exit 1; }
      echo "  removed (it did not exist before the patch)"
    else
      echo "  would remove (it did not exist before the patch)"
    fi
  else
    echo "$f: absent already"
  fi
done

if [ "$APPLY" = "1" ]; then
  echo
  echo "Rolled back, and the undo was checked rather than assumed."
  echo "The route is still loaded in any RUNNING default-api process until it is"
  echo "restarted, which is a separate act needing the owner's approval."
else
  echo
  echo "Nothing was written. Re-run with --apply to roll back."
fi
