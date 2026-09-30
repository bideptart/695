#!/usr/bin/env bash
#
# Q-2 - install the logout privilege gate on the RUNNING default-api dist.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# It is written for deploy time and needs the owner's explicit approval, per
# occasion, per docs/BUILD-SCOPE.md 4a.
#
# WHAT IT CLOSES
#   POST /api/logout takes `user_uuid` from the request body with no privilege
#   check, and logOutUser destroys sessions on `user_uuid` alone with no company
#   in the clause. Any signed-in user can end any colleague's sessions; a company
#   ADMIN can end sessions in another company. See
#   patch_logout_privilege_gate.py for the full write-up and
#   docs/BUILD-SECURITY-FIXES.md for the evidence.
#
# HOST
#   104.194.8.181 ("181", hostname reliablesite) is the only box that runs this
#   product's API. Addressed by bare IP on purpose: the `mcm-api-new` ssh alias
#   does not authenticate as root from here, the bare host does.
#   142.93.121.121 is RETIRED - never target it.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing and reloads nothing.
#   * --apply patches and syntax-checks but does NOT reload; the service keeps
#     running the old code until you reload deliberately.
#   * --reload is a separate, explicit flag. Nothing restarts without it.
#   * The patcher backs up the file in the same operation that rewrites it, is
#     idempotent, and aborts if the compiled file has drifted.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/controllers/AuthController.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_logout_privilege_gate.py"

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

echo
echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_logout_privilege_gate.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo
  echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_logout_privilege_gate.py --check $F; rm -f /tmp/patch_logout_privilege_gate.py"
  echo
  echo "Dry run only. Re-run with --apply (and then --reload) once the owner has approved."
  exit 0
fi

echo
echo "=== APPLYING (backup is written by the patcher, in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_logout_privilege_gate.py $F
  echo '--- node --check ---'
  node --check $F && echo '    syntax ok'
  rm -f /tmp/patch_logout_privilege_gate.py"

if [ "$RELOAD" = 0 ]; then
  echo
  echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when you are ready, then run the verification below."
  exit 0
fi

echo
echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null
  sleep 4
  pm2 describe default-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"default-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\""

cat <<'CHECKS'

=== VERIFY NOW - attack-plus-control, on 181, with disposable accounts ===
Run backend-patches/default-api/tests/verify-logout-privilege-gate.sh, or by hand:

  ATTACK   ordinary AGENT posts /api/logout {"user_uuid":"<a colleague>"}
           -> MUST be 403 "You can only sign out your own sessions."
           -> and the colleague's session rows MUST be unchanged (count before == after)

  CONTROL  the same person posts {"type":"except_himself","user_uuid":"<their OWN uuid>"}
           -> MUST still succeed and drop only their OTHER sessions, keeping the
              current one. This is the flow the Security screen uses and the whole
              reason user_uuid is accepted at all; if it breaks, roll back.

  CONTROL  a company ADMIN posts {"user_uuid":"<colleague in the SAME company>"}
           -> MUST still succeed.

  ATTACK   a company ADMIN posts {"user_uuid":"<a uuid in ANOTHER company>"}
           -> MUST be 403 "You can only sign out people in your own company."

Delete every disposable account afterwards and prove the deletion with a count.

Rollback: bash rollback-logout-privilege-gate.sh
CHECKS
