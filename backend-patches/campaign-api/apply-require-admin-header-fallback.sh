#!/usr/bin/env bash
#
# CC-5 - remove RequireAdmin's second read of the x-user-role header.
#
# *** NOT APPLIED, AND AS OF 2026-09-20 THERE IS NOTHING TO APPLY. ***
# Run with no arguments (a dry run) it reports NOT NEEDED: the live bundle on 181
# has had no header fallback since 9 September 2026. Read the header of
# patch_require_admin_header_fallback.py for the evidence and its controls.
#
# THIS IS HYGIENE, NOT A HOLE. Nobody should schedule this as an urgent deploy.
#   * campaign-api's port 3008 is DROPped from outside 181 by the firewall and is
#     proxied by no loaded nginx server, so there is no public route to it at all.
#   * Every route that uses RequireAdmin mounts Auth in front, and Auth builds
#     req.user.role FROM x-user-role - so the fallback was reading the same byte
#     twice and changed no decision for any caller that could reach it.
# The reason to keep this script is that the SOURCE on 215 still has the fallback,
# so a rebuild of campaign-api would reintroduce it. Run
# tests/verify-require-admin-header-fallback.sh after any campaign-api deploy, and
# run this only if that guard reports the fallback is back.
#
# DO NOT REBUILD CAMPAIGN-API TO SHIP THIS. Its source tree on 215 is on
# feat/outbound-dialer with 24 uncommitted files of another builder's work; a
# rebuild would ship their unfinished code to customers as a side effect of a
# security tidy-up. That is the whole reason this is a dist patch.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). Bare IP on purpose - the
# `mcm-api-new` ssh alias does not authenticate as root from here. 142.93.121.121
# is RETIRED.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#   * --apply patches and syntax-checks but does NOT reload.
#   * --reload is a separate explicit flag.
#   * campaign-api's dist is a WEBPACK BUNDLE. `node --check` on the bundle does
#     not parse inside eval(), so the decoded module is syntax-checked too.
#     Checking only the bundle would be a false pass.
#   * A reload of campaign-api restarts the dialer. Do it deliberately.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/campaign-api/dist/src/index.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_require_admin_header_fallback.py"

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"
echo "file: $F"
ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F"
echo "read from 181 on 2026-09-20: b3638aed96c30ddef3a8bd8ba9a29397"

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_require_admin_header_fallback.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_require_admin_header_fallback.py --check $F --emit-module /tmp/mcm-requireadmin-module.js
    if [ -f /tmp/mcm-requireadmin-module.js ]; then
      echo '--- node --check on the DECODED module ---'
      node --check /tmp/mcm-requireadmin-module.js && echo '    decoded module: syntax ok'
    fi
    rm -f /tmp/mcm-requireadmin-module.js /tmp/patch_require_admin_header_fallback.py"
  echo
  echo "If that said NOT NEEDED, you are done - there is nothing to deploy."
  echo "If it said 'the patch fits', the fallback has been reintroduced by a rebuild;"
  echo "re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_require_admin_header_fallback.py $F --emit-module /tmp/mcm-requireadmin-module.js
  echo '--- node --check: the DECODED module ---'
  node --check /tmp/mcm-requireadmin-module.js && echo '    decoded module: syntax ok'
  echo '--- node --check: the bundle ---'
  node --check $F && echo '    bundle: syntax ok'
  rm -f /tmp/mcm-requireadmin-module.js /tmp/patch_require_admin_header_fallback.py"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready, then run tests/verify-require-admin-header-fallback.sh"
  exit 0
fi

echo; echo "=== RELOAD (this restarts the dialer) ==="
ssh "$HOST" "set -e
  pm2 restart campaign-api >/dev/null
  sleep 4
  pm2 describe campaign-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"campaign-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo -n '--- marker now in the running file: '; grep -c 'MCM_REQUIRE_ADMIN_NO_HEADER_V1' $F"

echo
echo "NOW RUN:  bash backend-patches/campaign-api/tests/verify-require-admin-header-fallback.sh"
echo "Rollback: bash backend-patches/campaign-api/rollback-require-admin-header-fallback.sh --reload"
