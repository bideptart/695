#!/usr/bin/env bash
#
# Undo the Q-2 logout privilege gate on the running default-api dist of the NEW
# backend (104.131.68.96, "Unified-Backend").
#
# HOW IT PROVES ITS OWN UNDO
#   The patcher names each backup
#       AuthController.js.bak-logoutgate-<stamp>-md5-<PRE-PATCH md5>
#   so the md5 the file MUST have after restoring is carried in the backup's own
#   filename. This script parses that md5 out of the name and asserts the
#   restored file matches it. "I copied a file back" is not evidence; "the bytes
#   are the bytes that were there before the patch" is.
#
# The patch touches ONE file and adds ONE contiguous block. There is no schema
# change, no migration, and nothing to undo anywhere else.
#
# node --check is run on the restored .js path only. NEVER on the .bak-... file:
# node decides module format from the EXTENSION, so checking the backup answers
# ERR_UNKNOWN_FILE_EXTENSION and a perfectly good backup reads as corrupt.
#
set -euo pipefail

HOST="${HOST:-root@104.131.68.96}"
F=/var/www/prod/default-api/dist/controllers/AuthController.js
RELOAD=0
for a in "$@"; do
  case "$a" in
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "=== target ==="
ssh "$HOST" "hostname; date -u"

echo
echo "=== backups available ==="
ssh "$HOST" "ls -1t $F.bak-logoutgate-* 2>/dev/null || { echo 'NO BACKUP FOUND - the patch was never applied here, or the backup was removed'; exit 1; }"

echo
echo "=== restoring the newest backup, and proving the restore ==="
ssh "$HOST" "set -e
  B=\$(ls -1t $F.bak-logoutgate-* | head -1)
  echo \"restoring: \$B\"
  EXPECT=\${B##*-md5-}
  case \"\$EXPECT\" in
    [0-9a-f][0-9a-f]*) : ;;
    *) echo \"ABORT: this backup's name carries no -md5-<hash> suffix, so the restore cannot be proved. Backup was written by an older patcher. Verify by hand.\"; exit 1 ;;
  esac
  echo \"md5 promised by the backup's own name: \$EXPECT\"
  echo -n 'md5 of the backup file itself:        '; md5sum \$B | cut -d' ' -f1
  echo -n 'md5 of the live file before restore:  '; md5sum $F | cut -d' ' -f1
  cp -p \$B $F
  GOT=\$(md5sum $F | cut -d' ' -f1)
  echo \"md5 of the live file after restore:   \$GOT\"
  if [ \"\$GOT\" != \"\$EXPECT\" ]; then
    echo 'ABORT: the restored file does not match the md5 in the backup filename. Do NOT reload.'
    exit 1
  fi
  echo '    RESTORE PROVED: the live bytes are the pre-patch bytes.'
  node --check $F && echo '    syntax ok'
  echo '--- marker must now be GONE (0); the control must still be there ---'
  echo -n '  MCM_LOGOUT_PRIVILEGE_GATE_V1: '; grep -c 'MCM_LOGOUT_PRIVILEGE_GATE_V1' $F || true
  echo -n '  control logOutUser:           '; grep -c 'logOutUser' $F"

if [ "$RELOAD" = 0 ]; then
  echo
  echo "RESTORED BUT NOT RELOADED. Re-run with --reload to put it back in the running process."
  echo "(default-api is supervised by pm2 on this box, not systemd.)"
  exit 0
fi

echo
echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null
  sleep 4
  pm2 describe default-api | grep -iE 'status|uptime' | head -2"

echo
echo "After rollback the hole is OPEN again, and Q-2 goes back to OPEN on the board."
echo "Confirm the rollback by re-running the CONTROL only - a person signing out their"
echo "own other devices. Do NOT re-run the attack."
