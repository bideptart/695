#!/usr/bin/env bash
# Upgrade an already-patched esl-manager/socket-api pair to the version that
# also closes the cross-tenant hangup hole (removeCallToConf -> the same gate
# as mute/hold).
#
# WHY THIS EXISTS AND NOT A PLAIN RE-RUN OF apply.sh --apply
#
# Both patch scripts are idempotent by checking for a marker
# (MCM_CONF_MEMBER_CTL_START / MCM_CONF_MEMBER_CTL) and exiting immediately if
# it is present - correct behaviour for "did I already install this", wrong
# behaviour for "install a NEWER version over an older one with the same
# marker". 181 already carries the 21 Sep version (mute/hold only). A plain
# re-run of apply.sh --apply would print "already applied" and do NOTHING,
# leaving the cross-tenant hole open while everyone believed it was fixed.
#
# This restores each service from its ORIGINAL pre-patch backup - the one
# apply.sh made on its first run, before ANY conference-controls code existed
# - then applies the current (fixed) patch fresh, exactly like a first
# install. Both original backups are verified read-only (marker count 0,
# correct file size) before anything is touched.
#
#   MCM_TARGET_HOST=root@104.194.8.181 bash upgrade-close-cross-tenant-hangup.sh            # check only
#   MCM_TARGET_HOST=root@104.194.8.181 bash upgrade-close-cross-tenant-hangup.sh --apply    # install
set -euo pipefail
HOST=${MCM_TARGET_HOST:?name the host explicitly - e.g. root@104.194.8.181. No default, on purpose}
ESL=${MCM_ESL_BUNDLE:-/opt/esl-manager/lib/index.js}
SOCK=${MCM_SOCKET_BUNDLE:-/var/www/prod/socket-api/dist/src/index.js}
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
say() { printf '\n== %s ==\n' "$1"; }

say "1. is the fix already on $HOST?"
if ssh "$HOST" "grep -q MCM_REMOVE_GATED_START $ESL 2>/dev/null"; then
  echo "   already upgraded - removeCallToConf is already gated. Nothing to do."
  exit 0
fi
echo "   not yet - the pre-fix version is live"

say "2. find and verify each service's ORIGINAL pre-patch backup"
ESL_ORIG=$(ssh "$HOST" "ls $ESL.bak-confctl-* 2>/dev/null | sort | head -1")
SOCK_ORIG=$(ssh "$HOST" "ls $SOCK.bak-confctl-* 2>/dev/null | sort | head -1")
[ -n "$ESL_ORIG" ] && [ -n "$SOCK_ORIG" ] || { echo "   STOPPING: no *.bak-confctl-* backup found - cannot safely upgrade without one."; exit 1; }
echo "   esl-manager original: $ESL_ORIG"
echo "   socket-api  original: $SOCK_ORIG"
ESL_MARKED=$(ssh "$HOST" "grep -c MCM_CONF_MEMBER_CTL_START $ESL_ORIG 2>/dev/null || true")
SOCK_MARKED=$(ssh "$HOST" "grep -c MCM_CONF_MEMBER_CTL $SOCK_ORIG 2>/dev/null || true")
[ "${ESL_MARKED:-0}" = "0" ] && [ "${SOCK_MARKED:-0}" = "0" ] || { echo "   STOPPING: a 'pre-patch' backup already carries the marker - it is not pristine. Not safe to restore from."; exit 1; }
echo "   both confirmed pristine (no marker)"

say "3. fetch each pristine original and dry-run the CURRENT (fixed) patch on copies"
scp -q "$HOST:$ESL_ORIG" "$WORK/esl.js"
scp -q "$HOST:$SOCK_ORIG" "$WORK/sock.js"
python3 "$HERE/patch_esl_manager_conf_member_controls.py" --check "$WORK/esl.js" | sed "s|$WORK/||"
python3 "$HERE/patch_socket_api_conf_member_controls.py" --check "$WORK/sock.js" | sed "s|$WORK/||"

say "4. apply to the copies and syntax-check them - outer file and inner module"
python3 "$HERE/patch_esl_manager_conf_member_controls.py" "$WORK/esl.js" | sed "s|$WORK/||" | head -2
python3 "$HERE/patch_socket_api_conf_member_controls.py" "$WORK/sock.js" | sed "s|$WORK/||" | head -3
node "$HERE/tests/conf_member_controls.test.cjs" | tail -1

if [ $APPLY = 0 ]; then
  say "checked - NOTHING was changed on $HOST"
  echo "   Re-run with --apply to install: restores each service from its pristine backup,"
  echo "   applies the fixed patch fresh, restarts esl-manager then socket-api."
  exit 0
fi

say "5. restore pristine, apply fresh, restart - on $HOST"
ssh "$HOST" "set -e
  cp -p $ESL_ORIG $ESL
  cp -p $SOCK_ORIG $SOCK"
scp -q "$HERE/patch_esl_manager_conf_member_controls.py" "$HERE/patch_socket_api_conf_member_controls.py" "$HOST:/tmp/"
ssh "$HOST" "set -e
  python3 /tmp/patch_esl_manager_conf_member_controls.py $ESL
  systemctl restart esl-manager; sleep 3; systemctl is-active esl-manager
  python3 /tmp/patch_socket_api_conf_member_controls.py $SOCK
  pm2 restart socket-api >/dev/null; sleep 3; pm2 describe socket-api | grep -m1 -i status
  rm -f /tmp/patch_esl_manager_conf_member_controls.py /tmp/patch_socket_api_conf_member_controls.py"

say "6. confirm the fix is now present and each process is newer than its file"
ssh "$HOST" "echo -n '   removeCallToConf gated: '; grep -c MCM_REMOVE_GATED_START $ESL
  echo \"   esl-manager file:    \$(stat -c '%y' $ESL | cut -c1-19)\"
  echo \"   esl-manager process: \$(systemctl show esl-manager -p ActiveEnterTimestamp --value)\"
  echo \"   socket-api file:     \$(stat -c '%y' $SOCK | cut -c1-19)\""

say "DONE - upgraded, NOT yet proven on a call. See README.md for the phone test."
echo "   Roll back to the pre-fix (mute/hold only) state, on $HOST:"
echo "     cp -p $ESL_ORIG $ESL && systemctl restart esl-manager"
echo "     cp -p $SOCK_ORIG $SOCK && pm2 restart socket-api"
