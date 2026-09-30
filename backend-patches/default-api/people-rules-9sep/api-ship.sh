#!/usr/bin/env bash
# Build default-api from the shared source tree (tsc && tsc-alias), ship only the files that
# changed for this work, verify the alias pass, load-check them on the box, restart, verify.
# Usage: api-ship.sh build|diff|ship|verify
set -euo pipefail
SRC=/root/UCAAS/mcm-repos/default-api
SCR=/tmp/claude-0/-root-mycountrymobile-web/4a836743-9abd-4ebe-b184-a1c8e2107b2e/scratchpad
OUT=$SCR/api-stage
# 17 Sep 2026: the unified backend is mcm-api-new (104.194.8.181). It is not on
# 142.93.121.121 (mcm-new) - that box is the PBX deployment, nothing to do with unified.
HOST=mcm-api-new
DIST_ROOT=/var/www/prod/default-api
FILES=${FILES:-$SCR/api-ship-files.txt}   # relative dist paths to ship, one per line
case "${1:-}" in
  build)
    cd $SRC && rm -rf $OUT && npx tsc -p . --outDir $OUT/dist && npx tsc-alias -p tsconfig.json --outDir $OUT/dist && mkdir -p $OUT/migrations && cp migrations/202609091*-*.js migrations/20260909200000-add-supervisor-system-role.js migrations/20260909201000-group-admins-without-groups-become-agents.js $OUT/migrations/
    if grep -rln 'require("@/' $OUT | head -3 | grep -q .; then echo "ABORT: unresolved @/ aliases in build"; exit 1; fi
    echo "built $(find $OUT -name '*.js' | wc -l) files, aliases resolved";;
  diff)
    # which built files differ from what the box runs (limited to the list)
    while read rel; do
      loc=$(md5sum "$OUT/$rel" | cut -c1-8); rem=$(ssh -n $HOST "md5sum $DIST_ROOT/$rel 2>/dev/null | cut -c1-8" || true)
      printf "%-60s local=%s remote=%s %s\n" "$rel" "$loc" "${rem:-absent}" "$([ "$loc" = "$rem" ] && echo same || echo CHANGED)"
    done < $FILES;;
  ship)
    STAMP=$(date +%Y%m%d-%H%M%S)
    tar czf $SCR/api-ship-$STAMP.tgz -C $OUT -T $FILES
    # backup + extract on the box in one ssh, files travel on stdin
    ssh $HOST "set -e; cd $DIST_ROOT; mkdir -p /root/mcm-patches-09sep/default-api-bak-$STAMP; while read rel; do [ -f \"\$rel\" ] && install -D \"\$rel\" \"/root/mcm-patches-09sep/default-api-bak-$STAMP/\$rel\" || true; done < <(tar tzf - ); " < $SCR/api-ship-$STAMP.tgz
    ssh $HOST "cd $DIST_ROOT && tar xzf -" < $SCR/api-ship-$STAMP.tgz
    echo "shipped; backup under /root/mcm-patches-09sep/default-api-bak-$STAMP"
    # load-check every shipped module before restarting
    ssh $HOST "cd /var/www/prod/default-api && node -e '$(while read rel; do printf 'require(\"./%s\");' "$rel"; done < $FILES) console.log(\"load-check ok\")'"
    ssh $HOST "pm2 restart default-api --update-env >/dev/null && sleep 3 && pm2 jlist | python3 -c \"import sys,json;[print(p['name'],p['pm2_env']['status'],p['pm2_env'].get('restart_time')) for p in json.load(sys.stdin) if p['name']=='default-api']\"";;
  verify)
    ssh $HOST "ps -o lstart= -p \$(pgrep -f 'default-api/dist/app.js' | head -1); ls -l --time-style=+%Y-%m-%d_%H:%M:%S $DIST_ROOT/dist/helpers/roleGuard.js $DIST_ROOT/dist/middlewares/WorkdayPermissionGuard.js $DIST_ROOT/dist/services/AdminScopeService.js; pm2 logs default-api --lines 30 --nostream 2>/dev/null | grep -iE 'error|listen|permissionGuard' | tail -8";;
  *) echo "usage: $0 build|diff|ship|verify"; exit 2;;
esac
