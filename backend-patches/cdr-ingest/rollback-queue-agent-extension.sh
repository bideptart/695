#!/usr/bin/env bash
#
# Undo CC-1 part 3: restore /opt/cdr-ingest.py from the backup the patcher
# wrote in the same operation that rewrote it.
#
# Default is --check: shows what it WOULD restore and proves the backup is the
# unpatched shape and compiles. --apply restores. There is no daemon to
# restart - the timer reads the file on its next run.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/opt/cdr-ingest.py
MARKER=MCM_QUEUE_AGENT_EXTENSION_V1

MODE=check
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "=== what is there now ==="
ssh "$HOST" "hostname; date -u
  md5sum $F
  echo -n 'marker in the live file now: '; grep -c $MARKER $F || true
  echo '--- backups from this patch, newest first ---'
  ls -1t $F.bak-queueagentext-* 2>/dev/null | head -5 || echo '  NONE - nothing to roll back to'"

BACKUP=$(ssh "$HOST" "ls -1t $F.bak-queueagentext-* 2>/dev/null | head -1" || true)
if [ -z "$BACKUP" ]; then
  echo; echo "ABORT: no backup from this patch. Nothing to restore." >&2
  echo "Do NOT substitute another .bak-* in /opt: those belong to other cdr-ingest" >&2
  echo "patches (routing record, hide ring legs, missed-call alert) and restoring" >&2
  echo "one would revert their work too." >&2
  exit 1
fi
echo; echo "would restore from: $BACKUP"

echo; echo "=== proving the backup is the UNPATCHED shape ==="
ssh "$HOST" "set -e
  echo -n '  this patch marker in backup (must be 0): '; grep -c $MARKER $BACKUP || true
  echo -n '  queue reader still in backup (must be 1): '; grep -c 'def queue_fields' $BACKUP
  echo -n '  merge still in backup (must be 1): '; grep -c 'def merge_fields' $BACKUP
  echo -n '  backup compiles: '; python3 -m py_compile $BACKUP && echo yes"

if [ "$MODE" = check ]; then
  echo; echo "Dry run only. Re-run with --apply to actually undo."
  exit 0
fi

echo; echo "=== RESTORING ==="
ssh "$HOST" "set -e
  cp -a $F $F.beforerollback-\$(date -u +%Y%m%d-%H%M%S)
  cp -a $BACKUP $F
  python3 -m py_compile $F && echo '  syntax ok'
  echo -n '  marker now (must be 0): '; grep -c $MARKER $F || true
  md5sum $F
  echo '--- one parse-only run to prove the loader still works (writes nothing without --apply) ---'
  python3 $F 2>&1 | tail -10"

echo
echo "Rolled back. Rows written while the patch was live keep the corrected agent;"
echo "that is a better value than the one they would otherwise have had, so nothing"
echo "needs undoing in the database."
