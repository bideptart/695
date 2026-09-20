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
