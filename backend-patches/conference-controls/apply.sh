#!/usr/bin/env bash
# Conference controls: mute / hold ONE person, and a member ceiling the server enforces.
# Two services on one host. esl-manager first - it fails closed - then socket-api.
#
#   MCM_TARGET_HOST=root@104.194.8.181 bash apply.sh            # check only - changes NOTHING
#   MCM_TARGET_HOST=root@104.194.8.181 bash apply.sh --apply    # install + restart both
#
# The owner's developer runs this, with the owner's approval, never during another deploy.
set -euo pipefail
HOST=${MCM_TARGET_HOST:?name the host explicitly - e.g. root@104.194.8.181. No default, on purpose}
ESL=${MCM_ESL_BUNDLE:-/opt/esl-manager/lib/index.js}
SOCK=${MCM_SOCKET_BUNDLE:-/var/www/prod/socket-api/dist/src/index.js}
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
say() { printf '\n== %s ==\n' "$1"; }

say "1. the decision, unit-tested here (node)"
node "$HERE/tests/conf_member_controls.test.cjs" | tail -1

say "2. fetch both live bundles from $HOST (read-only) and dry-run the patches on copies"
scp -q "$HOST:$ESL" "$WORK/esl.js"; scp -q "$HOST:$SOCK" "$WORK/sock.js"
echo "   esl-manager md5 $(md5sum "$WORK/esl.js" | cut -c1-12)   socket-api md5 $(md5sum "$WORK/sock.js" | cut -c1-12)"
python3 "$HERE/patch_esl_manager_conf_member_controls.py" --check "$WORK/esl.js"  | sed "s|$WORK/||"
python3 "$HERE/patch_socket_api_conf_member_controls.py"  --check "$WORK/sock.js" | sed "s|$WORK/||"
say "3. apply to the COPIES and syntax-check them - outer file and inner module"
python3 "$HERE/patch_esl_manager_conf_member_controls.py" "$WORK/esl.js"  | sed "s|$WORK/||" | head -2
python3 "$HERE/patch_socket_api_conf_member_controls.py"  "$WORK/sock.js" | sed "s|$WORK/||" | head -3

if [ $APPLY = 0 ]; then
  say "checked - NOTHING was changed on $HOST"
  echo "   Re-run with --apply to install. It restarts esl-manager (in the live call path) and"
  echo "   socket-api (every browser socket reconnects). Choose a quiet moment."
  exit 0
fi

say "4. install on $HOST - each patch backs up first and restores its backup if a check fails"
scp -q "$HERE/patch_esl_manager_conf_member_controls.py" "$HERE/patch_socket_api_conf_member_controls.py" "$HOST:/tmp/"
ssh "$HOST" "set -e
  python3 /tmp/patch_esl_manager_conf_member_controls.py $ESL
  systemctl restart esl-manager; sleep 3; systemctl is-active esl-manager
  python3 /tmp/patch_socket_api_conf_member_controls.py $SOCK
  pm2 restart socket-api >/dev/null; sleep 3; pm2 describe socket-api | grep -m1 -i status
  rm -f /tmp/patch_esl_manager_conf_member_controls.py /tmp/patch_socket_api_conf_member_controls.py"

say "5. is each RUNNING process newer than its file?"
ssh "$HOST" "echo \"   esl-manager file:    \$(stat -c '%y' $ESL | cut -c1-19)\"; echo \"   esl-manager process: \$(systemctl show esl-manager -p ActiveEnterTimestamp --value)\"; echo \"   socket-api file:     \$(stat -c '%y' $SOCK | cut -c1-19)\""

say "DONE - installed, NOT yet proven. The proof is a three-way call: see README.md"
echo "   Roll back: on $HOST, copy the newest *.bak-confctl-* over each bundle and restart both services."
