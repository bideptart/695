#!/usr/bin/env bash
# Enforce the third transfer rule on the switch: a call WE dialled, handed on to
# an outside number (company_calling_permissions.transfers.allow_outbound_call_external).
#
#   MCM_TARGET_HOST=root@104.194.8.181 bash apply-transfer-dialled-external.sh            # check only
#   MCM_TARGET_HOST=root@104.194.8.181 bash apply-transfer-dialled-external.sh --apply    # install
#
# Without --apply it changes NOTHING anywhere: it fetches the live file, patches a
# local copy, compiles it and runs the tests, and says what it would do.
#
# The owner's developer runs this, with the owner's approval, and never while
# another deploy is running. Builders do not deploy.
set -euo pipefail

HOST=${MCM_TARGET_HOST:?name the host explicitly - e.g. root@104.194.8.181. There is no default on purpose: five findings on this project were evidenced against the wrong machine}
DIR=${MCM_FS_XML_DIR:-/opt/fs-xml-api-1.2.5}
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d)
APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
say() { printf '\n== %s ==\n' "$1"; }
trap 'rm -rf "$WORK"' EXIT

say "1. fetch the live service from $HOST (read-only)"
scp -q "$HOST:$DIR/dialplan_service.py" "$WORK/dialplan_service.py"
echo "   $(wc -l < "$WORK/dialplan_service.py") lines, md5 $(md5sum "$WORK/dialplan_service.py" | cut -c1-12)"

say "2. control: the tests must FAIL against the unpatched file"
if grep -q "def dialled_call_external_transfer_allowed(" "$WORK/dialplan_service.py"; then
  echo "   already applied on $HOST - nothing to do."; exit 0
fi
if python3 "$HERE/test_transfer_dialled_external.py" "$WORK/dialplan_service.py" >/dev/null 2>&1; then
  echo "   STOPPING: the tests pass against the UNPATCHED file, so they prove nothing."; exit 1
fi
echo "   fails as it should"

say "3. patch a local copy, compile it, test it"
cp "$WORK/dialplan_service.py" "$WORK/patched.py"
python3 "$HERE/patch_transfer_dialled_external.py" "$WORK/patched.py"
python3 -m py_compile "$WORK/patched.py"
python3 "$HERE/test_transfer_dialled_external.py" "$WORK/patched.py"
python3 "$HERE/test_holidays.py" "$WORK/patched.py"          # a neighbour, to catch collateral damage
echo "   lines added: $(( $(wc -l < "$WORK/patched.py") - $(wc -l < "$WORK/dialplan_service.py") ))"

if [ $APPLY = 0 ]; then
  say "checked - NOTHING was changed on $HOST"
  echo "   Re-run with --apply to install. It restarts fs-xml-api, which answers every"
  echo "   dialplan lookup, so choose a quiet moment."
  exit 0
fi

say "4. has the live file moved since step 1?"
NOW=$(ssh "$HOST" "md5sum $DIR/dialplan_service.py" | cut -c1-32)
[ "$NOW" = "$(md5sum "$WORK/dialplan_service.py" | cut -c1-32)" ] || { echo "   STOPPING: someone changed the live file while this ran. Start again."; exit 1; }
echo "   unchanged"

say "5. back up, install, restart"
scp -q "$WORK/patched.py" "$HOST:$DIR/dialplan_service.py.new"
ssh "$HOST" "set -e; cd $DIR
  cp -p dialplan_service.py dialplan_service.py.bak-dialledxfer-$STAMP
  python3 -m py_compile dialplan_service.py.new
  mv dialplan_service.py.new dialplan_service.py
  systemctl restart fs-xml-api; sleep 3; systemctl is-active fs-xml-api"

say "6. is the RUNNING process newer than the file? (a patch on disk is not a patch in the process)"
ssh "$HOST" "echo \"   file:    \$(stat -c '%y' $DIR/dialplan_service.py | cut -c1-19)\"; echo \"   process: \$(systemctl show fs-xml-api -p ActiveEnterTimestamp --value)\""

say "DONE - installed, NOT yet proven"
echo "   Proof is a phone call - see README-transfer-dialled-external.md."
echo "   Roll back:"
echo "     ssh $HOST 'cd $DIR && cp -p dialplan_service.py.bak-dialledxfer-$STAMP dialplan_service.py && systemctl restart fs-xml-api'"
