#!/usr/bin/env bash
# MCM_MEDIA_SIGNED_LINKS_V1 - the apply script's own functions, run on a SANDBOX:
#   1. env / backup / patch / restore: copies of the four dists, dummy .env files
#      (owned 1001:1001, mode 0640 like a CI-written file), a copy of the nginx
#      695-api.conf. After the env step the three .env files must be root:root
#      0600; a second env step must reuse the secret; restoring the two stamps
#      newest first must give a tree byte-identical to pristine, with the
#      original owner and mode back.
#   2. the health gate, with pm2 and the service probe replaced by stand-ins:
#      a steady service passes; one that restarts during the watch, one whose
#      error log gains a crash line, and one whose log names this kit's files
#      all fail; a crash rate equal to the baseline passes.
# No pm2, no network, nothing live. No real secret is read.
# usage: restore-sim.sh <apply-media-signed-links.sh>
set -euo pipefail
SCRIPT="$1"
[ "$(id -u)" = 0 ] || { echo "  restore-sim needs root (chown); skipped"; exit 1; }
SB="$(mktemp -d)"; trap 'rm -rf "$SB"' EXIT
for s in default-api tenant-api sms-api video-api; do
  mkdir -p "$SB/prod/$s"; cp -a "/var/www/prod/$s/dist" "$SB/prod/$s/dist"
  printf 'PORT=1\nPRIVATE_CALL_SECRET=dummy-not-a-real-value\n' > "$SB/prod/$s/.env"
done
printf 'LAST_LINE_WITHOUT_NEWLINE=1' > "$SB/prod/video-api/.env"
for s in default-api tenant-api sms-api video-api; do chown 1001:1001 "$SB/prod/$s/.env"; chmod 640 "$SB/prod/$s/.env"; done
mkdir -p "$SB/ngx/sites-available" "$SB/ngx/conf.d"; cp -p /etc/nginx/sites-available/695-api.conf "$SB/ngx/sites-available/"
mkdir -p "$SB/pristine"; cp -a "$SB/prod/." "$SB/pristine/prod/"; cp -a "$SB/ngx/." "$SB/pristine/ngx/"
export MCM_MEDIA_LINKS_LIB=1 MCM_TEST_PROD_ROOT="$SB/prod" MCM_TEST_NGX_ROOT="$SB/ngx"
# shellcheck disable=SC1090
. "$SCRIPT"
trap 'rm -rf "$SB" "$TMPD"' EXIT
fail_restore() { say "fail_restore: $2"; exit 1; }
ST1=20990101T000000Z; ST2=20990101T000001Z
nginx_files_step "$ST1" > "$SB/log"
grep -q 'access_log /var/log/nginx/access.log mcm_masked;' "$NGX_CONF" && [ -f "$NGX_SNIP" ] || { echo "FAIL nginx files step"; exit 1; }
env_secret_step "$ST1" >> "$SB/log"
backup "$ST1" "${TA_FILES[@]/#/$TA/dist/}"; python3 "$PKG/tenant-api/patch_tenant_api.py" "$TA/dist" >> "$SB/log"
backup "$ST1" "${DA_FILES[@]/#/$DA/dist/}"; mark_added "$ST1" "${DA_HELPERS[@]/#/$DA/dist/}"; python3 "$PKG/default-api/patch_default_api.py" "$DA/dist" >> "$SB/log"
backup "$ST1" "$SA/dist/src/index.js" "$VA/dist/src/index.js"; mark_added "$ST1" "$SA/dist/src/mediaLinkToken.js" "$VA/dist/src/mediaLinkToken.js"
python3 "$PKG/sms-api/patch_sms_api.py" "$SA/dist" >> "$SB/log"; python3 "$PKG/video-api/patch_video_api.py" "$VA/dist" >> "$SB/log"
h() { sed -n 's/^MEDIA_LINK_SECRET=//p' "$1" | sha256sum; }
[ "$(h "$DA/.env")" = "$(h "$SA/.env")" ] && [ "$(h "$SA/.env")" = "$(h "$VA/.env")" ] && [ -n "$(sed -n 's/^MEDIA_LINK_SECRET=//p' "$DA/.env")" ] || { echo "FAIL secret not identical in the three env files"; exit 1; }
[ "$(grep -c 'LAST_LINE_WITHOUT_NEWLINE=1MEDIA' "$VA/.env" || true)" = 0 ] || { echo "FAIL env line joined"; exit 1; }
modes="$(stat -c '%U:%G %a' "$DA/.env" "$SA/.env" "$VA/.env" | sort -u)"
[ "$modes" = "root:root 600" ] || { echo "FAIL env owner/mode after apply: $modes"; exit 1; }
[ "$(stat -c '%u:%g %a' "$TA/.env")" = "1001:1001 640" ] || { echo "FAIL tenant-api .env was touched"; exit 1; }
grep -q '^MEDIA_LINK_MODE=log$' "$DA/.env" && grep -q '^GREET_PERMISSION_MODE=report$' "$DA/.env" || { echo "FAIL default release lines missing"; exit 1; }
env_secret_step "$ST2" >> "$SB/log"
[ "$(grep -c '^MEDIA_LINK_SECRET=' "$DA/.env")" = 1 ] && grep -q 'reusing the existing' "$SB/log" || { echo "FAIL second env step did not reuse the secret"; exit 1; }
echo "  env: secret identical in default-api/sms-api/video-api .env, each root:root 600 (tenant-api untouched); MEDIA_LINK_MODE=log + GREET_PERMISSION_MODE=report; second run reuses: ok"
restore_stamp "$ST2"; restore_stamp "$ST1"
echo "  the restore would reload/restart: $(tr '\n' ' ' < "$TMPD/touched")"
if diff -r "$SB/prod" "$SB/pristine/prod" > "$SB/diff" && diff -r "$SB/ngx" "$SB/pristine/ngx" >> "$SB/diff"; then :
else echo "  restore-sim FAIL:"; head -20 "$SB/diff"; exit 1; fi
for s in default-api sms-api video-api; do
  [ "$(stat -c '%u:%g %a' "$SB/prod/$s/.env")" = "1001:1001 640" ] || { echo "FAIL $s .env owner/mode not restored"; exit 1; }
done
echo "  restore-sim: sandbox (dists, env, nginx) byte-identical to pristine, owner and mode restored: ok"

# ---- 2. the health gate with stand-ins
STABLE_WAIT=5; BASELINE_WAIT=1
STATE="$SB/pm2.state"; ERRLOG="$SB/err.log"; : > "$ERRLOG"
pm2() { [ "$1" = jlist ] && python3 -c 'import json,sys;st,rt=open(sys.argv[1]).read().split();print(json.dumps([{"name":"svc","pm2_env":{"status":st,"restart_time":int(rt),"pm_err_log_path":sys.argv[2]}}]))' "$STATE" "$ERRLOG"; }
svc_probe() { echo 404; }
run_gate() { # label expect action [baseline crash count]
  local label="$1" expect="$2" action="$3" off rc
  echo "online 7" > "$STATE"; BASE_CRASH="${4:-0}"; off="$(stat -c %s "$ERRLOG")"
  ( sleep 2; eval "$action" ) &
  if health_gate svc 404 "$off" > "$SB/gate.out" 2>&1; then rc=pass; else rc=fail; fi
  wait
  if [ "$rc" = "$expect" ]; then echo "  gate: $label -> $rc (as expected)"; else echo "  gate FAIL: $label -> $rc, wanted $expect"; sed 's/^/    /' "$SB/gate.out"; exit 1; fi
}
run_gate "steady service" pass ":"
run_gate "restarts during the watch" fail "echo 'online 8' > '$STATE'"
run_gate "goes down during the watch" fail "echo 'errored 7' > '$STATE'"
run_gate "a new TypeError in its error log" fail "echo 'TypeError: x is not a function' >> '$ERRLOG'"
run_gate "a log line naming this kit's file" fail "echo 'Error at mcmSecurityRound.js:12' >> '$ERRLOG'"
run_gate "one crash line, baseline also one" pass "echo 'TypeError: old noise' >> '$ERRLOG'" 1
run_gate "plain warnings only" pass "echo 'warn: slow query' >> '$ERRLOG'"
echo "  health-gate logic: ok (watch ${STABLE_WAIT} s in the sim; ${BASELINE_WAIT} s baseline; live values 30 s / 30 s)"
