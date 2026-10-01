#!/usr/bin/env bash
#
# Q-2 - install the logout privilege gate on the RUNNING default-api dist of the
# NEW backend.
#
# *** NOT APPLIED. As shipped, this script has never been run with --apply. ***
# The apply step needs the owner's explicit approval, per occasion.
#
# HOST - READ THIS, THE BOX MOVED
#   Backend, Unified only : 104.131.68.96   hostname "Unified-Backend"
#   104.194.8.181         : NO LONGER THE BACKEND. SSH to it is refused.
#   142.93.121.121        : RETIRED long before that.
# Everything the board and the handover register say about 181 has to be
# re-measured here before it is believed.
#
# WHAT IT CLOSES
#   POST /api/logout (authRoute.js:169, mounted at app.use("/api", authRoute))
#   takes `user_uuid` from the request body. `logoutValidation` makes that field
#   REQUIRED and checks nothing else about it, there is no privilege middleware
#   on the route, and the static logOutUser destroys sessions on `user_uuid`
#   alone with no company in the clause. Any signed-in user can end any
#   colleague's sessions; a company ADMIN can end sessions in another company.
#   See patch_logout_privilege_gate_v2.py for the full write-up and the evidence.
#
# THIS IS HALF OF THE FIX
#   Q-2 was deployed to 181 on 19 Sep 2026 as a dist patch only, never committed
#   to source. The migration to this box rebuilt from source and the gate
#   vanished with nobody told. This script is CONTAINMENT and it takes effect on
#   restart. The durable half is the source commit - see
#   backend-patches/default-api/source/q2-logout-gate-20260929.patch. Applying
#   this and skipping that recreates exactly the failure that put Q-2 back on
#   the board.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing and reloads
#     nothing. (Board P0-21: --check is the default.)
#   * --apply patches and syntax-checks but does NOT reload; the service keeps
#     running the old code until you reload deliberately.
#   * --reload is a separate, explicit flag. Nothing restarts without it.
#   * The patcher backs the file up in the same operation that rewrites it, puts
#     the PRE-PATCH md5 in the backup's name, is idempotent, and aborts if the
#     compiled file has drifted. A refusal is the anchor check working - do not
#     force past it, re-read the live handler instead.
#
set -euo pipefail

HOST="${HOST:-root@104.131.68.96}"
F=/var/www/prod/default-api/dist/controllers/AuthController.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_logout_privilege_gate_v2.py"

# Measured on 104.131.68.96 on 29 Sep 2026, and predicted by a local apply
# against a byte-identical copy. If the "before" does not match, the box has
# changed since this was written: stop and re-measure.
EXPECT_BEFORE_MD5=39501334bec15b1592356b11a700c1d8
EXPECT_AFTER_MD5=1ed918ab74d8e2bf1d341a7aca51b1fe

MODE=check
RELOAD=0
for a in "$@"; do
  case "$a" in
    --check)  MODE=check ;;
    --apply)  MODE=apply ;;
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"
echo "file: $F"
ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F"
echo "expected before: $EXPECT_BEFORE_MD5"
echo "expected after:  $EXPECT_AFTER_MD5"

echo
echo "=== markers before (.bak and .candidate excluded; a zero needs a control) ==="
ssh "$HOST" "cd /var/www/prod/default-api/dist
  for m in MCM_LOGOUT_PRIVILEGE_GATE_V1 isPrivileged logOutUser deleteDIDNumber; do
    printf '  %-30s %s\n' \"\$m\" \"\$(grep -rl \"\$m\" --include=*.js . 2>/dev/null | grep -v -e '\.bak' -e '\.candidate' | wc -l)\"
  done
  printf '  %-30s %s\n' 'MCM_INVENTED_CONTROL_ZZZ' \"\$(grep -rl 'MCM_INVENTED_CONTROL_ZZZ' --include=*.js . 2>/dev/null | grep -v -e '\.bak' -e '\.candidate' | wc -l)\""

echo
echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_logout_privilege_gate_v2.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo
  echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_logout_privilege_gate_v2.py $F; rm -f /tmp/patch_logout_privilege_gate_v2.py"
  echo
  echo "Dry run only. Re-run with --apply (and then --reload) once the owner has approved."
  exit 0
fi

echo
echo "=== APPLYING (backup is written by the patcher, in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_logout_privilege_gate_v2.py --apply $F
  echo '--- node --check on the written .js ---'
  node --check $F && echo '    syntax ok'
  echo '--- NOTE: never run node --check on the .bak-... file. node picks the'
  echo '    module format from the EXTENSION, so it answers ERR_UNKNOWN_FILE_EXTENSION'
  echo '    and the backup reads as corrupt when it is fine. ---'
  rm -f /tmp/patch_logout_privilege_gate_v2.py"

if [ "$RELOAD" = 0 ]; then
  echo
  echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when you are ready, then run the verification below."
  exit 0
fi

echo
echo "=== RELOAD ==="
echo "NOTE ON SUPERVISION ON THIS BOX: default-api runs under pm2. fs-xml-api also"
echo "runs under pm2 (systemctl is-enabled answers not-found), and FreeSWITCH is a"
echo "Docker container. A systemctl check here returns a literally-true, misleading"
echo "answer. Only default-api is touched by this script."
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null
  sleep 4
  pm2 describe default-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"default-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\""

cat <<'CHECKS'

=== VERIFY NOW - attack-plus-control, on 104.131.68.96, with disposable accounts ===

  CONTROL  the person posts {"type":"except_himself","user_uuid":"<their OWN uuid>"}
           -> MUST still succeed and drop only their OTHER sessions, keeping the
              current one. This is the flow the Security screen uses and the whole
              reason user_uuid is accepted at all; if it breaks, roll back.

  ATTACK   an ordinary AGENT posts /api/logout {"type":"all","user_uuid":"<a colleague>"}
           -> MUST be 403 "You can only sign out your own sessions."
           -> and the colleague's session rows MUST be unchanged (count before == after)

  CONTROL  a company ADMIN posts {"type":"all","user_uuid":"<colleague in the SAME company>"}
           -> MUST still succeed. Without this control a 403 might just mean the
              endpoint is broken.

  ATTACK   a company ADMIN posts {"type":"all","user_uuid":"<a uuid in ANOTHER company>"}
           -> MUST be 403 "You can only sign out people in your own company."

Use disposable test accounts and delete them afterwards, proving the deletion with
a count. Never a real customer's credentials, PIN or role.

Rollback: bash rollback-logout-privilege-gate-unified.sh
CHECKS
