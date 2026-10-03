#!/usr/bin/env bash
# Call Park, round 3: extension lock, ring-back that keeps the caller parked,
# and the park report.
#
#   bash server/services-104/apply-park-round3.sh
#
# Run it yourself, when nobody is mid-call. Every step builds and checks first,
# asks before it changes anything live, backs up, and puts the old version back
# if the service does not come up.
#
#   1. esl-manager (esl-park/patch_esl_park_v3.py)
#        - a parked call that times out rings the parker's phones; if nobody
#          answers or no phone is registered, the caller STAYS in the slot and
#          the parker is rung again (PARK_RETRY_SECONDS, default 60), up to
#          PARK_RETURN_ATTEMPTS (default 4). Only then does the caller reach
#          the parker's voicemail. Before, one failed ring sent them there.
#        - once socket-api stamps the asker (step 2), the leg being parked must
#          be the asker's own.
#   2. socket-api, rebuilt from its source (esl-park/patch_socket_src_park_lock.py)
#        - park-call takes the tenant and the extension from the login token.
#      The source is /root/UCAAS/mcm-repos/socket-api. It is rebuilt with the
#      conference change that was applied to the build on 2 Oct, and must then
#      be the running code module for module (bundle_same.py) before the lock
#      is added. If anybody has changed the running build since, this step
#      stops and changes nothing.
#      Restarting socket-api makes every open browser reconnect (a few seconds).
#   3. park-report (park-report/park_report.py), a new read-only service on
#      127.0.0.1:9101 behind https://695api.mycountrymobile.com/api/park/ ,
#      which the Call Park page's Report tab reads.
#
# Steps 1 and 2 belong together: the lock in 2 is what turns on the owner
# check in 1. Step 3 is independent.
#
# To back out (stamps are printed as each step runs):
#   esl-manager: cp -a /opt/esl-manager/lib/index.js.bak-park3-<stamp> /opt/esl-manager/lib/index.js
#                cp -a /opt/esl-manager/src.bak-park3-<stamp>/. /opt/esl-manager/src/ && pm2 restart esl-manager
#   socket-api:  cp -a /var/www/prod/socket-api/dist/src/index.js.bak-park3-<stamp> /var/www/prod/socket-api/dist/src/index.js
#                pm2 restart socket-api
#   park-report: pm2 delete park-report; cp -a /etc/nginx/sites-enabled/695-api.conf.bak-park3-<stamp> \
#                /etc/nginx/sites-enabled/695-api.conf && nginx -t && systemctl reload nginx
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d /tmp/park-round3.XXXXXX)
trap 'rm -rf "$WORK"' EXIT
SAME="$HERE/esl-park/bundle_same.py"

confirm() {
  read -r -p "$1 [y/N] " ans
  case "${ans:-N}" in y | Y | yes | YES | Yes) return 0 ;; *) return 1 ;; esac
}
pm2_status() {
  pm2 jlist | python3 -c "import json,sys; print(next((p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='$1'),'missing'))"
}
transpile_only() {
  python3 - "$1" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path).read()
text = text.replace("const ForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin');\n", "")
text = re.sub(r"new ForkTsCheckerWebpackPlugin\([^)]*\),?", "", text, flags=re.S)
if "transpileOnly" not in text:
    text = text.replace("loader: 'ts-loader',\n", "loader: 'ts-loader',\n        options: { transpileOnly: true },\n", 1)
open(path, "w").write(text)
PY
}

echo "=== calls in progress right now ==="
docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || echo "  (could not query FreeSWITCH)"

# ---------------------------------------------------------------- 1 ----------
echo
echo "=== 1. esl-manager: ring-back and owner check ==="
ESL=/opt/esl-manager
if grep -q MCM_PARK_RETURN "$ESL/src/controllers/CallController.ts"; then
  echo "  already installed"
else
  mkdir -p "$WORK/esl"
  cp -a "$ESL/src" "$ESL/package.json" "$ESL/tsconfig.json" "$ESL/webpack.config.js" "$WORK/esl/"
  find "$WORK/esl/src" -name '*.bak*' -delete
  ln -s "$ESL/node_modules" "$WORK/esl/node_modules"
  transpile_only "$WORK/esl/webpack.config.js"
  (cd "$WORK/esl" && npx webpack --mode=production >"$WORK/esl.log" 2>&1) || { tail -20 "$WORK/esl.log"; echo "baseline build FAILED - nothing changed"; exit 1; }
  echo -n "  source vs running build: "
  python3 "$SAME" prod "$WORK/esl/lib/index.js" "$ESL/lib/index.js" || { echo "  the running build has changes its source does not - step 1 NOT done"; exit 1; }
  python3 "$HERE/esl-park/patch_esl_park_v3.py" "$WORK/esl"
  (cd "$WORK/esl" && npx webpack --mode=production >"$WORK/esl.log" 2>&1) || { tail -20 "$WORK/esl.log"; echo "build FAILED - nothing changed"; exit 1; }
  node --check "$WORK/esl/lib/index.js"
  grep -qF "MCM_PARK_RETURN" "$WORK/esl/src/controllers/CallController.ts"
  if confirm "Install the new esl-manager and restart it?"; then
    cp -a "$ESL/lib/index.js" "$ESL/lib/index.js.bak-park3-$STAMP"
    cp -a "$ESL/src" "$ESL/src.bak-park3-$STAMP"
    echo "  backup: $ESL/lib/index.js.bak-park3-$STAMP, $ESL/src.bak-park3-$STAMP"
    python3 "$HERE/esl-park/patch_esl_park_v3.py" "$ESL"
    install -m 644 -o "$(stat -c %u "$ESL/lib/index.js")" -g "$(stat -c %g "$ESL/lib/index.js")" "$WORK/esl/lib/index.js" "$ESL/lib/index.js"
    pm2 restart esl-manager >/dev/null
    sleep 6
    if [ "$(pm2_status esl-manager)" != "online" ]; then
      echo "  esl-manager did not come back - restoring"
      cp -a "$ESL/lib/index.js.bak-park3-$STAMP" "$ESL/lib/index.js"
      cp -a "$ESL/src.bak-park3-$STAMP/." "$ESL/src/"
      pm2 restart esl-manager >/dev/null
      exit 1
    fi
    echo "  esl-manager: online"
  else
    echo "  skipped"
  fi
fi

# ---------------------------------------------------------------- 2 ----------
echo
echo "=== 2. socket-api: lock Park to the login ==="
SOCK_SRC=/root/UCAAS/mcm-repos/socket-api
SOCK_LIVE=/var/www/prod/socket-api/dist/src/index.js
if grep -qF "MCM_PARK_LOCK" "$SOCK_LIVE"; then
  echo "  already installed"
else
  mkdir -p "$WORK/sock"
  cp -a "$SOCK_SRC/src" "$SOCK_SRC/package.json" "$SOCK_SRC/tsconfig.json" "$SOCK_SRC/webpack.config.js" "$WORK/sock/"
  ln -s "$SOCK_SRC/node_modules" "$WORK/sock/node_modules"
  python3 "$HERE/esl-park/patch_socket_src_park_lock.py" "$WORK/sock" --baseline
  (cd "$WORK/sock" && npx webpack --config webpack.config.js >"$WORK/sock.log" 2>&1) || { tail -20 "$WORK/sock.log"; echo "baseline build FAILED - nothing changed"; exit 1; }
  echo -n "  source (+ conference change) vs running build: "
  python3 "$SAME" eval "$WORK/sock/dist/src/index.js" "$SOCK_LIVE" || { echo "  the running socket-api differs from its source - step 2 NOT done"; exit 1; }
  python3 "$HERE/esl-park/patch_socket_src_park_lock.py" "$WORK/sock"
  (cd "$WORK/sock" && npx webpack --config webpack.config.js >"$WORK/sock.log" 2>&1) || { tail -20 "$WORK/sock.log"; echo "build FAILED - nothing changed"; exit 1; }
  node --check "$WORK/sock/dist/src/index.js"
  grep -qF "MCM_PARK_LOCK" "$WORK/sock/dist/src/index.js"
  if confirm "Install the new socket-api and restart it (browsers reconnect)?"; then
    cp -a "$SOCK_LIVE" "$SOCK_LIVE.bak-park3-$STAMP"
    echo "  backup: $SOCK_LIVE.bak-park3-$STAMP"
    install -m 644 "$WORK/sock/dist/src/index.js" "$SOCK_LIVE"
    pm2 restart socket-api >/dev/null
    sleep 6
    if [ "$(pm2_status socket-api)" != "online" ]; then
      echo "  socket-api did not come back - restoring"
      cp -a "$SOCK_LIVE.bak-park3-$STAMP" "$SOCK_LIVE"
      pm2 restart socket-api >/dev/null
      exit 1
    fi
    echo "  socket-api: online"
  else
    echo "  skipped"
  fi
fi

# ---------------------------------------------------------------- 3 ----------
echo
echo "=== 3. park report service ==="
NGINX=/etc/nginx/sites-enabled/695-api.conf
python3 -m py_compile "$HERE/park-report/park_report.py"
if confirm "Install the park report service (port 9101) and its nginx location?"; then
  mkdir -p /opt/park-report
  install -m 644 "$HERE/park-report/park_report.py" /opt/park-report/park_report.py
  if [ "$(pm2_status park-report)" = "missing" ]; then
    pm2 start /opt/park-report/park_report.py --name park-report --interpreter python3 --cwd /opt/park-report >/dev/null
  else
    pm2 restart park-report >/dev/null
  fi
  sleep 3
  CODE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9101/api/park/report || true)
  if [ "$CODE" != "401" ]; then
    echo "  park-report did not answer as expected (HTTP $CODE) - stopping it"
    pm2 delete park-report >/dev/null || true
    exit 1
  fi
  echo "  park-report: answering (401 without a login, as it should)"
  if grep -q "location /api/park/" "$NGINX"; then
    echo "  nginx location already present"
  else
    cp -a "$NGINX" "$NGINX.bak-park3-$STAMP"
    echo "  backup: $NGINX.bak-park3-$STAMP"
    python3 - "$NGINX" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
anchor = "    location /api/internal/recording-control/ {"
block = """    # Call Park report (server/services-104/park-report), read-only.
    location /api/park/ {
        if ($request_method = OPTIONS) { return 204; }
        proxy_pass http://127.0.0.1:9101;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

"""
if text.count(anchor) != 1:
    raise SystemExit("695-api.conf does not look as expected; nginx NOT changed")
open(path, "w").write(text.replace(anchor, block + anchor))
PY
    if ! nginx -t >/dev/null 2>&1; then
      echo "  nginx config test FAILED - restoring"
      cp -a "$NGINX.bak-park3-$STAMP" "$NGINX"
      exit 1
    fi
    systemctl reload nginx
  fi
  CODE=$(curl -s -o /dev/null -w '%{http_code}' https://695api.mycountrymobile.com/api/park/report || true)
  echo "  https://695api.mycountrymobile.com/api/park/report -> HTTP $CODE (401 = working, needs a login)"
  pm2 save >/dev/null
else
  echo "  skipped"
fi

echo
echo "Done. Then: open Call Park > Report. Park a call and leave it 2 minutes:"
echo "your phone should ring showing 'Parked: <caller>'. Not answering leaves the"
echo "caller in the slot and rings again a minute later."
echo "  grep -a 'Park:' /root/.pm2/logs/esl-manager-out.log | tail"
