#!/usr/bin/env bash
# Signed media links + greeting/IVR/queue guards for 695 (MCM_MEDIA_SIGNED_LINKS_V1).
# Design, logic flow, env names, the --roles guide: docs/MEDIA-SIGNED-LINKS.md.
#
# Part 1  /api/media/direct/:uuid/{fax|video_recording}/:file_name is public (the
#         carrier and the meeting viewer have no session) and its names are
#         guessable. Links now carry ?exp=&sig= (HMAC-SHA256 over company, type,
#         file, expiry; secret MEDIA_LINK_SECRET). sms-api signs the fax URL it
#         hands the carrier and every fax link it returns; video-api signs the
#         recording links it returns; default-api verifies. A link's sig is
#         masked in every log that can hold it (nginx access log, default-api
#         and sms-api request logs, video-api request log).
# Part 2  D  RequirePermission on /api/tenant/ivr/upsert and /api/call-queue/save
#         E  RequirePermission on the /api/tenant/greeting/* writes
#         F  voice-upload-base64 applies the storage quota; tenant-api's
#            createGreeting no longer answers 200 when the insert failed
#         G  /api/ai-bot-login needs PRIVATE_CALL_SECRET, a loopback peer, no nginx
#
#   bash server/services-104/apply-media-signed-links.sh                  # = --check: copies only, nothing live
#   bash server/services-104/apply-media-signed-links.sh --apply          # THE DEFAULT RELEASE: links in grace (log),
#                                                                         #   D/E guards report-only; nothing is refused
#                                                                         #   except a present-but-invalid signature and G
#   bash server/services-104/apply-media-signed-links.sh --apply --perm-enforce   # explicit: D/E guards enforce at once
#   bash server/services-104/apply-media-signed-links.sh --enforce-links  # later, explicit: refuse unsigned links
#   bash server/services-104/apply-media-signed-links.sh --grace-links    # back to log mode
#   bash server/services-104/apply-media-signed-links.sh --enforce-perms  # later, explicit: D/E guards refuse
#   bash server/services-104/apply-media-signed-links.sh --report-perms   # back to report-only
#   bash server/services-104/apply-media-signed-links.sh --roles          # read-only: which roles hold the new keys
#   bash server/services-104/apply-media-signed-links.sh --restore <STAMP>
#
# --apply, one window, in this order, each step gated on the one before:
#   0  nginx: masked access-log format for the 695api block (nginx -t, reload, probe)
#   1  MEDIA_LINK_SECRET (generated here, never printed) into the default-api,
#      sms-api and video-api .env, each left root:root 0600; MEDIA_LINK_MODE=log,
#      GREET_PERMISSION_MODE=report
#   2  tenant-api   3  default-api (the verifier)   4  sms-api   5  video-api
# Each service step: backup (*.bak-medialinks-<STAMP>), patch, node --check,
# pm2 restart of that service only, then the HEALTH GATE before the next one:
#   pm2 online (<= 40 s), its own probe answers as before (<= 40 s), then
#   STABLE_WAIT=30 s online with no restart, and no new crash line in its
#   pm2 error log compared with the 30 s before the restart.
# Any failure stops, restores every file and env from the stamp, reloads /
# restarts what was touched, and exits 1.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$HERE/media-signed-links"
MARK=MCM_MEDIA_SIGNED_LINKS_V1
PROD=/var/www/prod
# test hook: test/restore-sim.sh sources this file as a library on a sandbox copy
if [ "${MCM_MEDIA_LINKS_LIB:-}" = 1 ] && [ -n "${MCM_TEST_PROD_ROOT:-}" ]; then PROD="$MCM_TEST_PROD_ROOT"; fi
IMG=mcr.microsoft.com/playwright:v1.55.0-noble
API_HOST=695api.mycountrymobile.com
NGX_ROOT=/etc/nginx
if [ "${MCM_MEDIA_LINKS_LIB:-}" = 1 ] && [ -n "${MCM_TEST_NGX_ROOT:-}" ]; then NGX_ROOT="$MCM_TEST_NGX_ROOT"; fi
NGX_CONF=$NGX_ROOT/sites-available/695-api.conf
NGX_SNIP=$NGX_ROOT/conf.d/695-media-link-log.conf
ACCESS_LOG=/var/log/nginx/access.log
STABLE_WAIT=30      # seconds a restarted service must stay online, restart-free and crash-free
BASELINE_WAIT=30    # seconds of its error log watched before the restart, to compare with

DA=$PROD/default-api; TA=$PROD/tenant-api; SA=$PROD/sms-api; VA=$PROD/video-api
DA_FILES=(routers/mediaRoute.js routers/tenantRoute.js routers/callQueueRoute.js controllers/Tenant/TenantController.js controllers/AuthController.js helpers/requestLogRedaction.js)
DA_HELPERS=(helpers/mediaLinkToken.js helpers/mcmSecurityRound.js)
TA_FILES=(controllers/IvrFilesController.js)
ENV_SECRET_FILES=("$DA/.env" "$SA/.env" "$VA/.env")

ZERO=00000000-0000-4000-8000-000000000000
PROBE=mcmprobe-nonexistent-medialinks

say() { printf '%s\n' "$*"; }
TMPD="$(mktemp -d)"; CNAME="mcm-medialinks-check-$$"
cleanup() { docker rm -f "$CNAME" >"$TMPD/rm.log" 2>&1 || true; rm -rf "$TMPD"; }
trap cleanup EXIT

# ------------------------------------------------------------------ probes
probe_app() { # method target [curl args] -> status, straight to default-api
  local m="$1" t="$2"; shift 2
  curl -s --path-as-is -o "$TMPD/probe.body" -w '%{http_code}' -X "$m" --max-time 20 "$@" --request-target "$t" "http://127.0.0.1:3000/" || true
}
probe_nginx() { # method target -> status, through the local nginx with the real Host/SNI
  curl -sk --path-as-is -o "$TMPD/probe.body" -w '%{http_code}' -X "$1" --max-time 20 \
    --resolve "$API_HOST:443:127.0.0.1" --request-target "$2" "https://$API_HOST/" || true
}
port_up() { # port -> 0 when something answers HTTP there
  local c; c="$(curl -s -o "$TMPD/up.body" -w '%{http_code}' --max-time 5 "http://127.0.0.1:$1/" || true)"; [ -n "$c" ] && [ "$c" != 000 ]
}
wait_port() { for _ in $(seq 1 40); do port_up "$1" && return 0; sleep 1; done; return 1; }
da_healthy() { for _ in $(seq 1 40); do [ "$(probe_app POST /api/user/list)" = 401 ] && return 0; sleep 1; done; return 1; }
pm2_online() { # name -> 0 when online and not restart-looping for 6 s
  local a b
  a="$(pm2 jlist 2>"$TMPD/pm2.err" | python3 -c 'import json,sys;n=sys.argv[1];print(next((str(p["pm2_env"]["status"])+" "+str(p["pm2_env"]["restart_time"]) for p in json.load(sys.stdin) if p["name"]==n),"missing"))' "$1")"
  sleep 6
  b="$(pm2 jlist 2>"$TMPD/pm2.err" | python3 -c 'import json,sys;n=sys.argv[1];print(next((str(p["pm2_env"]["status"])+" "+str(p["pm2_env"]["restart_time"]) for p in json.load(sys.stdin) if p["name"]==n),"missing"))' "$1")"
  [ "${b%% *}" = online ] && [ "$a" = "$b" ]
}
# A signed made-up link, minted with the INSTALLED helper of <service dir> and
# the secret in that service's .env (read in-process, never printed).
signed_target() { # service_dir helper_rel type name [now_offset_seconds]
  node -e '
    const fs=require("fs"); const L=require(process.argv[1]);
    const env={}; for (const l of fs.readFileSync(process.argv[2],"utf8").split(/\r?\n/)) { const m=l.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/); if(m) env[m[1]]=m[2].trim().replace(/^["\x27]|["\x27]$/g,""); }
    const u=L.signDirectUrl("http://h.invalid/api/media/direct/"+process.argv[3]+"/"+process.argv[4]+"/"+process.argv[5], { env, now: Date.now()+1000*Number(process.argv[6]||0) });
    process.stdout.write(u.replace("http://h.invalid",""));' "$1/dist/$2" "$1/.env" "$ZERO" "$3" "$4" "${5:-0}"
}

# ------------------------------------------------------------------ health gate
pm2_field() { # name field -> value from pm2 jlist (status, restart_time, pm_err_log_path)
  pm2 jlist 2>"$TMPD/pm2.err" | python3 -c 'import json,sys
n,f=sys.argv[1],sys.argv[2]
for p in json.load(sys.stdin):
    if p["name"]==n:
        print(p["pm2_env"].get(f,"")); break
else: print("missing")' "$1" "$2"
}
svc_port() { case "$1" in tenant-api) echo 3001;; default-api) echo 3000;; sms-api) echo 3004;; video-api) echo 3010;; esac; }
svc_probe() { # name -> HTTP status of that service's own probe (made-up path / no session)
  case "$1" in
    default-api) probe_app POST /api/user/list ;;
    *) curl -s -o "$TMPD/sp.body" -w '%{http_code}' --max-time 10 "http://127.0.0.1:$(svc_port "$1")/__mcm_medialinks_probe" || true ;;
  esac
}
CRASH_RE='TypeError|ReferenceError|SyntaxError|RangeError|Cannot find module|MODULE_NOT_FOUND|is not a function|is not defined|Unhandled|uncaught'
OURS_RE='mediaLinkToken|mcmSecurityRound|MCM_MEDIA_SIGNED_LINKS|IvrFilesController|requestLogRedaction'
errlog_size() { local f; f="$(pm2_field "$1" pm_err_log_path)"; [ -f "$f" ] && stat -c %s "$f" || echo 0; }
errlog_since() { # name offset -> the bytes written to its pm2 error log since offset
  local f; f="$(pm2_field "$1" pm_err_log_path)"; [ -f "$f" ] || return 0
  local now; now="$(stat -c %s "$f")"; [ "$now" -lt "$2" ] && { cat "$f"; return 0; }   # rotated
  tail -c +"$(( $2 + 1 ))" "$f"
}
count_re() { { grep -Ec "$1" || true; }; }
pre_restart_baseline() { # name -> sets BASE_CRASH (crash lines in BASELINE_WAIT s before the restart)
  local o; o="$(errlog_size "$1")"; sleep "$BASELINE_WAIT"
  BASE_CRASH="$(errlog_since "$1" "$o" | count_re "$CRASH_RE")"
}
health_gate() { # name want_probe_status err_offset -> 0 when the service passed every gate
  local n="$1" want="$2" off="$3" st rt0 rt new crash ours
  for _ in $(seq 1 40); do [ "$(pm2_field "$n" status)" = online ] && break; sleep 1; done
  [ "$(pm2_field "$n" status)" = online ] || { say "    gate: $n not online after 40 s"; return 1; }
  for _ in $(seq 1 40); do st="$(svc_probe "$n")"; [ "$st" = "$want" ] && break; sleep 1; done
  [ "$st" = "$want" ] || { say "    gate: $n probe answers $st, before it answered $want"; return 1; }
  say "    gate: $n online, probe $st (as before); watching it for ${STABLE_WAIT} s ..."
  rt0="$(pm2_field "$n" restart_time)"
  for _ in $(seq 1 $(( STABLE_WAIT / 5 ))); do
    sleep 5; rt="$(pm2_field "$n" restart_time)"
    [ "$(pm2_field "$n" status)" = online ] && [ "$rt" = "$rt0" ] || { say "    gate: $n restarted or went down during the watch"; return 1; }
  done
  errlog_since "$n" "$off" > "$TMPD/err.$n"
  new="$(count_re '.' < "$TMPD/err.$n")"; crash="$(count_re "$CRASH_RE" < "$TMPD/err.$n")"; ours="$(count_re "$OURS_RE" < "$TMPD/err.$n")"
  if [ "$ours" -gt 0 ] || [ "$crash" -gt "${BASE_CRASH:-0}" ]; then
    say "    gate: $n error log since the restart: $new lines, $crash crash-type (baseline ${BASE_CRASH:-0}), $ours naming this kit's files - FAILED"
    return 1
  fi
  say "    gate: $n passed (error log since the restart: $new lines, $crash crash-type, baseline ${BASE_CRASH:-0}, none from this kit)"
}
restart_gated() { # stamp name -> baseline, restart, gate; restores everything on failure
  local stp="$1" n="$2" off
  say "  [$(date -u +%H:%M:%S)] $n: ${BASELINE_WAIT} s baseline of its error log, then pm2 restart"
  pre_restart_baseline "$n"; off="$(errlog_size "$n")"
  pm2 restart "$n" >"$TMPD/pm2.log" 2>&1 || fail_restore "$stp" "pm2 restart $n"
  health_gate "$n" "${BEFORE_PROBE[$n]}" "$off" || fail_restore "$stp" "$n health gate"
}

# ------------------------------------------------------------------ check (copies only)
copy_dists() { # -> $TMPD/{patched,orig}/<svc>/dist
  local s
  for s in default-api tenant-api sms-api video-api; do
    mkdir -p "$TMPD/patched/$s" "$TMPD/orig/$s"
    cp -a "$PROD/$s/dist" "$TMPD/patched/$s/dist" && cp -a "$PROD/$s/dist" "$TMPD/orig/$s/dist" || return 1
  done
}
markers() { grep -oh 'MCM_[A-Z0-9_]*' "$@" 2>"$TMPD/grep.err" | sort | uniq -c | sort -k2; }

run_in_box() { # svc distdir -- cmd...   (throwaway container, no network, read-only mounts)
  local svc="$1" dist="$2"; shift 3
  local extra=()
  [ "$svc" = default-api ] && extra=(-v "$DA/vendor:/w/vendor:ro" -v "$DA/node_modules:/var/www/prod/default-api/node_modules:ro")
  docker run --rm --name "$CNAME" --network none --memory 1g --cpus 1 -e NODE_PATH=/w/node_modules \
    -v "$dist:/w/dist:ro" -v "$PROD/$svc/node_modules:/w/node_modules:ro" -v "$HERE:/k:ro" "${extra[@]}" -w /w "$IMG" "$@" 2>&1 \
    | grep -v '^\s*at ' ; return "${PIPESTATUS[0]}"
}

run_in_box_logs() { # like run_in_box, with a writable tmpfs where the loggers write (<dist>/../logs)
  local svc="$1" dist="$2"; shift 3
  local extra=()
  [ "$svc" = default-api ] && extra=(-v "$DA/vendor:/w/vendor:ro")
  docker run --rm --name "$CNAME" --network none --memory 1g --cpus 1 --tmpfs /w/logs -e NODE_PATH=/w/node_modules \
    -v "$dist:/w/dist:ro" -v "$PROD/$svc/node_modules:/w/node_modules:ro" -v "$HERE:/k:ro" "${extra[@]}" -w /w "$IMG" "$@" 2>&1 \
    | grep -v '^\s*at ' ; return "${PIPESTATUS[0]}"
}

do_check() {
  say "== copies of the live dists (default-api, tenant-api, sms-api, video-api) =="
  copy_dists || { say "  copy failed"; return 1; }
  local P="$TMPD/patched" O="$TMPD/orig" f rc=0
  for f in "${DA_FILES[@]}"; do grep -q "$MARK" "$DA/dist/$f" && { say "  live $f already carries $MARK - nothing to check (installed?)"; return 1; }; done
  markers "${DA_FILES[@]/#/$O/default-api/dist/}" > "$TMPD/m.da.before"
  markers "$O/tenant-api/dist/${TA_FILES[0]}" "$O/sms-api/dist/src/index.js" "$O/video-api/dist/src/index.js" > "$TMPD/m.other.before"
  say "== patch the copies =="
  local svc
  for svc in default-api tenant-api sms-api video-api; do
    if python3 "$PKG/$svc/patch_${svc/-/_}.py" "$P/$svc/dist" > "$TMPD/p.out" 2>&1; then sed 's/^/  /' "$TMPD/p.out"
    else sed 's/^/  /' "$TMPD/p.out"; say "  PATCH OF THE $svc COPY FAILED (an anchor moved?)"; return 1; fi
  done
  say "  node --check:"
  for f in "${DA_FILES[@]}" "${DA_HELPERS[@]}"; do node --check "$P/default-api/dist/$f" || return 1; done
  for f in "$P/tenant-api/dist/${TA_FILES[0]}" "$P/sms-api/dist/src/index.js" "$P/video-api/dist/src/index.js" \
           "$P/sms-api/dist/src/mediaLinkToken.js" "$P/video-api/dist/src/mediaLinkToken.js"; do node --check "$f" || return 1; done
  say "    ok"
  say "  patchers refuse a second run:"
  python3 "$PKG/default-api/patch_default_api.py" "$P/default-api/dist" 2>"$TMPD/r1" && { say "  FAIL default-api"; rc=1; }
  python3 "$PKG/tenant-api/patch_tenant_api.py" "$P/tenant-api/dist" 2>"$TMPD/r2" && { say "  FAIL tenant-api"; rc=1; }
  python3 "$PKG/sms-api/patch_sms_api.py" "$P/sms-api/dist" 2>"$TMPD/r3" && { say "  FAIL sms-api"; rc=1; }
  python3 "$PKG/video-api/patch_video_api.py" "$P/video-api/dist" 2>"$TMPD/r4" && { say "  FAIL video-api"; rc=1; }
  [ $rc = 0 ] && say "    ok"
  say "  the three helper copies are byte-identical:"
  [ "$(sha256sum "$P/default-api/dist/helpers/mediaLinkToken.js" "$P/sms-api/dist/src/mediaLinkToken.js" "$P/video-api/dist/src/mediaLinkToken.js" | awk '{print $1}' | sort -u | wc -l)" = 1 ] && say "    ok" || { say "    FAIL"; rc=1; }
  say "  other kits' markers intact (every marker before is still there, same count):"
  markers "${DA_FILES[@]/#/$P/default-api/dist/}" | grep -v "$MARK" > "$TMPD/m.da.after" || true
  markers "$P/tenant-api/dist/${TA_FILES[0]}" "$P/sms-api/dist/src/index.js" "$P/video-api/dist/src/index.js" | grep -v "$MARK" > "$TMPD/m.other.after" || true
  if diff "$TMPD/m.da.before" "$TMPD/m.da.after" >"$TMPD/md" && diff "$TMPD/m.other.before" "$TMPD/m.other.after" >>"$TMPD/md"; then
    say "    ok ($(awk '{s+=$1} END{print s+0}' "$TMPD/m.da.before" "$TMPD/m.other.before") marker hits kept: $(awk '{print $2}' "$TMPD/m.da.before" "$TMPD/m.other.before" | sort -u | tr '\n' ' '))"
  else say "    FAIL:"; sed 's/^/      /' "$TMPD/md"; rc=1; fi
  say "  lines changed per file (copy vs live):"
  for f in "${DA_FILES[@]}"; do say "    default-api/$f  +$(diff "$O/default-api/dist/$f" "$P/default-api/dist/$f" | grep -c '^>')"; done
  say "    tenant-api/${TA_FILES[0]}  +$(diff "$O/tenant-api/dist/${TA_FILES[0]}" "$P/tenant-api/dist/${TA_FILES[0]}" | grep -c '^>')"
  say "    sms-api/src/index.js  3 modules re-encoded (FaxRepository, FaxController, requestLogRedaction)"
  say "    video-api/src/index.js  2 modules re-encoded (MeetingRepository 2 links, Logger)"

  say "== unit tests (pure) =="
  node "$PKG/test/token-unit.cjs" "$P/default-api/dist/helpers/mediaLinkToken.js" > "$TMPD/u1" 2>&1 || rc=1; grep -E 'FAIL|result' "$TMPD/u1" | sed 's/^/  /'
  node "$PKG/test/security-unit.cjs" "$P/default-api/dist/helpers/mcmSecurityRound.js" > "$TMPD/u2" 2>&1 || rc=1; grep -E 'FAIL|result' "$TMPD/u2" | sed 's/^/  /'
  say "  the log-redaction pattern is the same in the helper and in the two requestLogRedaction rules:"
  local rx; rx="$(tr -d '\n' < "$PKG/lib/sig_rule_regex.txt")"
  if [ "$(node -e 'process.stdout.write(String(require(process.argv[1]).SIG_IN_TEXT))' "$P/default-api/dist/helpers/mediaLinkToken.js")" = "$rx" ] \
     && grep -qF "$rx" "$P/default-api/dist/helpers/requestLogRedaction.js" && grep -qF "$(printf '%s' "$rx" | python3 -c 'import json,sys;print(json.dumps(sys.stdin.read())[1:-1])')" "$P/sms-api/dist/src/index.js"; then say "    ok"
  else say "    FAIL"; rc=1; fi

  if ! docker image inspect "$IMG" >"$TMPD/img.json" 2>&1; then
    say "container image $IMG missing - route tests cannot run. CHECK INCOMPLETE."; return 1
  fi
  say "== route tests in a throwaway container (--network none, read-only copies) =="
  local t
  for t in "log" "enforce"; do
    say "  default-api patched, MEDIA_LINK_MODE=$t:"
    run_in_box default-api "$P/default-api/dist" -- node /k/media-signed-links/test/default-api-test.cjs /w/dist --expect patched --mode $t > "$TMPD/t.out" || rc=1
    grep -E 'FAIL|result' "$TMPD/t.out" | sed 's/^/    /'
  done
  say "  default-api patched, GREET_PERMISSION_MODE=report:"
  run_in_box default-api "$P/default-api/dist" -- node /k/media-signed-links/test/default-api-test.cjs /w/dist --expect patched --perm-report > "$TMPD/t.out" || rc=1
  grep -E 'FAIL|result' "$TMPD/t.out" | sed 's/^/    /'
  say "  NEGATIVE CONTROL default-api UNPATCHED (the security assertions must fail):"
  run_in_box default-api "$O/default-api/dist" -- node /k/media-signed-links/test/default-api-test.cjs /w/dist --expect unpatched --mode enforce > "$TMPD/t.out" || rc=1
  grep -E 'result' "$TMPD/t.out" | sed 's/^/    /'
  for s in tenant-api sms-api video-api; do
    say "  $s patched / unpatched:"
    run_in_box $s "$P/$s/dist" -- node /k/media-signed-links/test/$s-test.cjs /w/dist --expect patched > "$TMPD/t.out" || rc=1
    grep -E 'FAIL|result' "$TMPD/t.out" | sed 's/^/    /'
    run_in_box $s "$O/$s/dist" -- node /k/media-signed-links/test/$s-test.cjs /w/dist --expect unpatched > "$TMPD/t.out" || rc=1
    grep -E 'result' "$TMPD/t.out" | sed 's/^/    (negative control) /'
  done

  say "== a link's sig never reaches a request log (real loggers, container, tmpfs logs) =="
  for s in default-api sms-api video-api; do
    run_in_box_logs $s "$P/$s/dist" -- node /k/media-signed-links/test/log-redaction-test.cjs $s /w/dist --expect patched > "$TMPD/t.out" || rc=1
    grep -E 'FAIL|result' "$TMPD/t.out" | sed 's/^/  /'
    run_in_box_logs $s "$O/$s/dist" -- node /k/media-signed-links/test/log-redaction-test.cjs $s /w/dist --expect unpatched > "$TMPD/t.out" || rc=1
    grep -E 'result' "$TMPD/t.out" | sed 's/^/  (negative control) /'
  done
  say "== nginx access log masks sig (nginx -t on a full copy; nginx:1.24.0 container) =="
  bash "$PKG/test/nginx-log-test.sh" "$PKG" > "$TMPD/n.out" 2>&1 || rc=1
  sed 's/^/  /' "$TMPD/n.out"

  if [ -f "$HERE/media-path-fix/app/patch_dist.py" ]; then
    say "== together with MCM_MEDIA_PATH_FIX_V1 (fix/media-path-traversal app mode), both orders =="
    if grep -q MCM_MEDIA_PATH_FIX_V1 "$DA/dist/routers/mediaRoute.js"; then
      say "  path fix already live: the live copy above already includes it."
    else
      mkdir -p "$TMPD/ord"; cp -a "$DA/dist" "$TMPD/ord/a"; cp -a "$DA/dist" "$TMPD/ord/b"
      python3 "$HERE/media-path-fix/app/patch_dist.py" "$TMPD/ord/a" >"$TMPD/o1" && python3 "$PKG/default-api/patch_default_api.py" "$TMPD/ord/a" >>"$TMPD/o1" || { say "  FAIL path-fix then signed-links"; rc=1; }
      python3 "$PKG/default-api/patch_default_api.py" "$TMPD/ord/b" >"$TMPD/o2" && python3 "$HERE/media-path-fix/app/patch_dist.py" "$TMPD/ord/b" >>"$TMPD/o2" || { say "  FAIL signed-links then path-fix"; rc=1; }
      if diff -r -q "$TMPD/ord/a" "$TMPD/ord/b" >"$TMPD/od"; then say "  both orders give byte-identical dists: ok"; else say "  FAIL: orders differ"; rc=1; fi
      run_in_box default-api "$TMPD/ord/a" -- node /k/media-signed-links/test/default-api-test.cjs /w/dist --expect patched --mode log > "$TMPD/t.out" || rc=1
      grep -E 'FAIL|result' "$TMPD/t.out" | sed 's/^/  this kit on the combined dist: /'
      run_in_box default-api "$TMPD/ord/a" -- node /k/media-path-fix/test/app-stub-test.cjs /w/dist --expect patched > "$TMPD/t.out" || rc=1
      grep -E 'FAIL|result' "$TMPD/t.out" | sed 's/^/  path-fix route test on the combined dist: /'
      run_in_box default-api "$TMPD/ord/a" -- node /k/media-path-fix/test/guard-unit.cjs /w/dist > "$TMPD/t.out" || rc=1
      tail -1 "$TMPD/t.out" | sed 's/^/  path-fix guard unit on the combined dist: /'
    fi
  fi

  say "== backup / restore / env ownership / health-gate logic on a sandbox =="
  if bash "$PKG/test/restore-sim.sh" "$HERE/apply-media-signed-links.sh" > "$TMPD/rs.out" 2>&1; then sed 's/^/  /' "$TMPD/rs.out"
  else sed 's/^/  /' "$TMPD/rs.out"; rc=1; fi

  say "== env plan (names only) =="
  for f in "${ENV_SECRET_FILES[@]}"; do
    if grep -q '^MEDIA_LINK_SECRET=' "$f"; then say "  $f: MEDIA_LINK_SECRET present (will be reused if all three match)"; else say "  $f: MEDIA_LINK_SECRET to be added"; fi
  done
  say "  $DA/.env: MEDIA_LINK_MODE=log and GREET_PERMISSION_MODE=report to be added (the default release)"
  say "  the three files will be left root:root 0600 (today: $(stat -c '%U:%G %a' "${ENV_SECRET_FILES[@]}" | sort -u | tr '\n' ' '))"
  say "  nginx: $NGX_SNIP to be added, one access_log line in the 695api block of $NGX_CONF"
  return $rc
}

# ------------------------------------------------------------------ apply
backup() { # stamp file...
  local st="$1" f; shift
  for f in "$@"; do if [ -e "$f" ]; then cp -p "$f" "$f.bak-medialinks-$st"; fi; done
}
mark_added() { # stamp file... (records that a file did not exist before)
  local st="$1" f; shift
  for f in "$@"; do [ -e "$f" ] || touch "$f.added-medialinks-$st"; done
}
svc_of() { # path -> which service (or nginx) a file belongs to
  case "$1" in $DA/*) echo default-api;; $TA/*) echo tenant-api;; $SA/*) echo sms-api;; $VA/*) echo video-api;; $NGX_ROOT/*) echo nginx;; esac
}
restore_stamp() { # stamp -> restores files and env, writes the services touched into $TMPD/touched
  local st="$1" f
  : > "$TMPD/touched"
  while IFS= read -r f; do
    cp -p "$f" "${f%.bak-medialinks-$st}"; rm -f "$f"; svc_of "$f" >> "$TMPD/touched"
  done < <({ find "$DA" "$TA" "$SA" "$VA" -maxdepth 4 \( -name node_modules -o -name 'dist.*' \) -prune -o -name "*.bak-medialinks-$st" -print
             find "$NGX_ROOT/sites-available" "$NGX_ROOT/conf.d" -maxdepth 1 -name "*.bak-medialinks-$st" -print; } 2>"$TMPD/find.err")
  while IFS= read -r f; do
    rm -f "${f%.added-medialinks-$st}" "$f"; svc_of "$f" >> "$TMPD/touched"
  done < <({ find "$DA" "$TA" "$SA" "$VA" -maxdepth 4 \( -name node_modules -o -name 'dist.*' \) -prune -o -name "*.added-medialinks-$st" -print
             find "$NGX_ROOT/sites-available" "$NGX_ROOT/conf.d" -maxdepth 1 -name "*.added-medialinks-$st" -print; } 2>"$TMPD/find2.err")
  sort -u -o "$TMPD/touched" "$TMPD/touched"
}
restart_touched() { # in the apply order
  local s
  if grep -qx nginx "$TMPD/touched"; then
    if nginx -t 2>"$TMPD/t.err"; then systemctl reload nginx && say "  nginx reloaded"; else say "  RESTORED nginx config FAILS nginx -t - NOT reloaded:"; cat "$TMPD/t.err"; fi
  fi
  for s in tenant-api default-api sms-api video-api; do
    grep -qx "$s" "$TMPD/touched" || continue
    pm2 restart "$s" >"$TMPD/pm2.log" 2>&1 && say "  restarted $s"
  done
  if grep -qx default-api "$TMPD/touched"; then da_healthy && say "  default-api healthy" || say "  default-api NOT healthy - check: pm2 logs default-api"; fi
}
fail_restore() { # stamp message
  say "FAILED: $2"; say "restoring $1 ..."
  restore_stamp "$1"; restart_touched; exit 1
}

nginx_files_step() { # stamp -> backup, snippet, one access_log line (no reload here)
  local st="$1"
  backup "$st" "$NGX_CONF"; mark_added "$st" "$NGX_SNIP"
  install -m 644 "$PKG/nginx/695-media-link-log.conf" "$NGX_SNIP"
  python3 "$PKG/nginx/patch_nginx_log.py" "$NGX_CONF"
}
lock_env() { # file -> root:root 0600 (the secret is root-only)
  chown root:root "$1" && chmod 600 "$1"
}
env_secret_step() { # stamp
  local st="$1" have=() f v
  for f in "${ENV_SECRET_FILES[@]}"; do
    v="$(sed -n 's/^MEDIA_LINK_SECRET=//p' "$f" | tail -1)"; have+=("$(printf '%s' "$v" | sha256sum | cut -c1-16)")
  done
  local empty; empty="$(printf '' | sha256sum | cut -c1-16)"
  local uniq; uniq="$(printf '%s\n' "${have[@]}" | { grep -v "^$empty$" || true; } | sort -u | wc -l)"
  [ "$uniq" -gt 1 ] && fail_restore "$st" "MEDIA_LINK_SECRET differs between the .env files - fix by hand first (values not shown)"
  local secret
  if [ "$uniq" = 1 ]; then
    secret="$(for f in "${ENV_SECRET_FILES[@]}"; do sed -n 's/^MEDIA_LINK_SECRET=//p' "$f" | tail -1; done | { grep -v '^$' || true; } | head -1)"
    say "  reusing the existing MEDIA_LINK_SECRET (not shown)"
  else
    secret="$(python3 -c 'import secrets;print(secrets.token_hex(32))')"
    say "  generated a new MEDIA_LINK_SECRET (64 hex, not shown)"
  fi
  backup "$st" "${ENV_SECRET_FILES[@]}"
  for f in "${ENV_SECRET_FILES[@]}"; do
    if ! grep -q '^MEDIA_LINK_SECRET=' "$f"; then
      [ -n "$(tail -c1 "$f")" ] && printf '\n' >> "$f"
      printf '# %s %s\nMEDIA_LINK_SECRET=%s\n' "$MARK" "$st" "$secret" >> "$f"
    fi
  done
  if ! grep -q '^MEDIA_LINK_MODE=' "$DA/.env"; then printf 'MEDIA_LINK_MODE=log\n' >> "$DA/.env"; fi
  if [ "${PERM_REPORT:-1}" = 1 ]; then
    if ! grep -q '^GREET_PERMISSION_MODE=' "$DA/.env"; then printf 'GREET_PERMISSION_MODE=report\n' >> "$DA/.env"; fi
  fi
  unset secret
  for f in "${ENV_SECRET_FILES[@]}"; do lock_env "$f" || fail_restore "$st" "could not make $f root:root 0600"; done
  say "  MEDIA_LINK_SECRET in the default-api, sms-api, video-api .env, each now $(stat -c '%U:%G %a' "${ENV_SECRET_FILES[@]}" | sort -u | tr '\n' ' ')"
  say "  MEDIA_LINK_MODE=$(sed -n 's/^MEDIA_LINK_MODE=//p' "$DA/.env" | tail -1), GREET_PERMISSION_MODE=$(sed -n 's/^GREET_PERMISSION_MODE=//p' "$DA/.env" | tail -1)$( [ "${PERM_REPORT:-1}" = 1 ] || printf ' (unset: the D/E guards follow PERMISSION_ENFORCE)')"
}

declare -A BEFORE_PROBE
do_apply() {
  [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
  if grep -q "$MARK" "$DA/dist/routers/mediaRoute.js"; then say "already installed ($MARK in default-api mediaRoute.js)."; exit 0; fi
  grep -q "$MARK" "$NGX_CONF" && { say "REFUSED: $NGX_CONF already carries $MARK but the services do not - partial install, restore it first"; exit 1; }
  local s; for s in tenant-api default-api sms-api video-api; do pm2_online "$s" || { say "REFUSED: $s is not steadily online before the change"; exit 1; }; done
  nginx -t 2>"$TMPD/t0.err" || { say "REFUSED: live nginx -t already fails:"; cat "$TMPD/t0.err"; exit 1; }
  do_check || { say "CHECK FAILED - nothing changed."; exit 1; }
  # before-probes (made-up names), one per service + the media route
  for s in tenant-api default-api sms-api video-api; do BEFORE_PROBE[$s]="$(svc_probe "$s")"; done
  local b_fax b_vid b_ngx
  b_fax="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
  b_vid="$(probe_app GET "/api/media/direct/$ZERO/video_recording/$PROBE.webm")"
  b_ngx="$(probe_nginx GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
  say "before: probes tenant-api=${BEFORE_PROBE[tenant-api]} default-api=${BEFORE_PROBE[default-api]} sms-api=${BEFORE_PROBE[sms-api]} video-api=${BEFORE_PROBE[video-api]};"
  say "        unsigned made-up fax -> $b_fax, video -> $b_vid, fax via nginx -> $b_ngx"
  say "        D/E guards: $( [ "${PERM_REPORT:-1}" = 1 ] && echo 'REPORT-ONLY (default)' || echo 'ENFORCE (--perm-enforce)'); links: grace (log)"
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

  say "== step 0/5 [$(date -u +%H:%M:%S)]: nginx access log masks a link's sig ($STAMP) =="
  nginx_files_step "$STAMP" || fail_restore "$STAMP" "nginx patch"
  nginx -t 2>"$TMPD/t1.err" || { cat "$TMPD/t1.err"; fail_restore "$STAMP" "nginx -t after the patch"; }
  systemctl reload nginx || fail_restore "$STAMP" "nginx reload"; sleep 2
  local fake; fake="$(python3 -c 'import secrets;print(secrets.token_hex(32))')"   # not a signature: random
  local st; st="$(probe_nginx GET "/api/media/direct/$ZERO/fax/$PROBE.pdf?exp=1000000000&sig=$fake")"
  sleep 1
  if tail -n 2000 "$ACCESS_LOG" | grep -F "$PROBE.pdf?exp=1000000000&sig=*****" >"$TMPD/ng.line" && ! tail -n 2000 "$ACCESS_LOG" | grep -qF "$fake"; then
    say "  probe through nginx -> $st; its access-log line has sig=***** and not the value: ok"
  else fail_restore "$STAMP" "nginx access log did not mask the probe's sig"; fi
  [ "$st" = "$b_ngx" ] || fail_restore "$STAMP" "nginx probe answers $st, before $b_ngx"

  say "== step 1/5 [$(date -u +%H:%M:%S)]: secret into env =="
  env_secret_step "$STAMP"

  say "== step 2/5 [$(date -u +%H:%M:%S)]: tenant-api (createGreeting answers no false 200) =="
  backup "$STAMP" "${TA_FILES[@]/#/$TA/dist/}"
  python3 "$PKG/tenant-api/patch_tenant_api.py" "$TA/dist" && node --check "$TA/dist/${TA_FILES[0]}" || fail_restore "$STAMP" "tenant-api patch"
  restart_gated "$STAMP" tenant-api

  say "== step 3/5 [$(date -u +%H:%M:%S)]: default-api verifier (grace) + D/E (report) + F + G + log redaction =="
  backup "$STAMP" "${DA_FILES[@]/#/$DA/dist/}"; mark_added "$STAMP" "${DA_HELPERS[@]/#/$DA/dist/}"
  python3 "$PKG/default-api/patch_default_api.py" "$DA/dist" || fail_restore "$STAMP" "default-api patch"
  for f in "${DA_FILES[@]}" "${DA_HELPERS[@]}"; do node --check "$DA/dist/$f" || fail_restore "$STAMP" "node --check $f"; done
  restart_gated "$STAMP" default-api
  local ok=1 sgn
  st="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"; say "  unsigned made-up fax -> $st (want $b_fax: grace)"; [ "$st" = "$b_fax" ] || ok=0
  sgn="$(signed_target "$DA" helpers/mediaLinkToken.js fax "$PROBE.pdf")"
  st="$(probe_app GET "$sgn")"; say "  signed made-up fax -> $st (want $b_fax: passes the gate)"; [ "$st" = "$b_fax" ] || ok=0
  st="$(probe_nginx GET "$sgn")"; say "  signed made-up fax via nginx -> $st (want $b_ngx)"; [ "$st" = "$b_ngx" ] || ok=0
  st="$(probe_app GET "${sgn%?????}00000")"; say "  tampered signature -> $st (want 403)"; [ "$st" = 403 ] || ok=0
  st="$(probe_app GET "$(signed_target "$DA" helpers/mediaLinkToken.js fax "$PROBE.pdf" -90000)")"; say "  expired signature -> $st (want 403)"; [ "$st" = 403 ] || ok=0
  st="$(probe_app POST /api/ai-bot-login -H 'content-type: application/json' --data '{"company_uuid":"'"$ZERO"'","token":"mcmprobe-wrong","sessionId":"'"$PROBE"'"}')"
  say "  ai-bot-login with a wrong token -> $st (want 403)"; [ "$st" = 403 ] || ok=0
  st="$(probe_app POST /api/tenant/ivr/upsert -H 'content-type: application/json' --data '{}')"; say "  ivr/upsert without a session -> $st (want 401)"; [ "$st" = 401 ] || ok=0
  local rawsig="${sgn##*sig=}"; sleep 1
  if [ -n "$rawsig" ] && cat "$DA"/logs/requests-"$(date -u +%Y-%m-%d)".log 2>"$TMPD/rl.err" | grep -qF "$rawsig"; then say "  default-api request log holds the probe's raw sig - FAILED"; ok=0
  else say "  default-api request log: the probe's sig is not in it (masked)"; fi
  if tail -n 2000 "$ACCESS_LOG" | grep -qF "$rawsig"; then say "  nginx access log holds the probe's raw sig - FAILED"; ok=0; fi
  unset rawsig
  [ "$ok" = 1 ] || fail_restore "$STAMP" "default-api self-probe"

  say "== step 4/5 [$(date -u +%H:%M:%S)]: sms-api (signs fax links; its log masks sig) =="
  backup "$STAMP" "$SA/dist/src/index.js"; mark_added "$STAMP" "$SA/dist/src/mediaLinkToken.js"
  python3 "$PKG/sms-api/patch_sms_api.py" "$SA/dist" && node --check "$SA/dist/src/index.js" || fail_restore "$STAMP" "sms-api patch"
  restart_gated "$STAMP" sms-api
  st="$(probe_app GET "$(signed_target "$SA" src/mediaLinkToken.js fax "$PROBE.pdf")")"; say "  link signed with sms-api's helper and secret -> $st (want $b_fax)"; [ "$st" = "$b_fax" ] || fail_restore "$STAMP" "sms-api signer probe"

  say "== step 5/5 [$(date -u +%H:%M:%S)]: video-api (signs recording links; its log masks sig) =="
  backup "$STAMP" "$VA/dist/src/index.js"; mark_added "$STAMP" "$VA/dist/src/mediaLinkToken.js"
  python3 "$PKG/video-api/patch_video_api.py" "$VA/dist" && node --check "$VA/dist/src/index.js" || fail_restore "$STAMP" "video-api patch"
  restart_gated "$STAMP" video-api
  st="$(probe_app GET "$(signed_target "$VA" src/mediaLinkToken.js video_recording "$PROBE.webm")")"; say "  link signed with video-api's helper and secret -> $st (want $b_vid)"; [ "$st" = "$b_vid" ] || fail_restore "$STAMP" "video-api signer probe"

  say "INSTALLED $STAMP [$(date -u +%H:%M:%S)]: links in grace (MEDIA_LINK_MODE=log), D/E $( [ "${PERM_REPORT:-1}" = 1 ] && echo 'report-only' || echo 'enforcing')."
  say "Undo:     bash $HERE/apply-media-signed-links.sh --restore $STAMP"
  say "Later, each on its own and explicitly: --enforce-links (refuse unsigned links), --enforce-perms (D/E refuse)."
}

# ------------------------------------------------------------------ enforce / grace
unsigned_report() {
  say "unsigned-link use logged by default-api (type, client family, path):"
  { cat ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log 2>"$TMPD/l.err" || true; } \
    | grep -o '\[MEDIA_LINK_UNSIGNED\] type=[a-z_]* ua=[^ ]* via=[a-z]*' | sort | uniq -c | sed 's/^/  /' || true
  { cat ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log 2>"$TMPD/l.err" || true; } \
    | grep -o '\[MEDIA_LINK_REFUSED\] type=[a-z_]* reason=[a-z_]*' | sort | uniq -c | sed 's/^/  refused: /' || true
}
perm_report() { # what the report-mode D/E guards would have refused: role and key only
  say "D/E 'would have refused' lines in default-api's logs (role, key - nothing else):"
  { cat ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log 2>"$TMPD/l.err" || true; } \
    | grep 'would have refused' | grep -oE '"role":"[^"]*"|"key":"(settings\.action\.greeting|phone_system_action\.action)\.[a-z]+"' \
    | paste -d' ' - - | sort | uniq -c | sed 's/^/  /' || true
}
set_env_mode() { # name value probe-kind
  [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
  grep -q "$MARK" "$DA/dist/routers/mediaRoute.js" || { say "not installed"; exit 1; }
  local name="$1" want="$2" st; st="$(date -u +%Y%m%dT%H%M%SZ)"
  cp -p "$DA/.env" "$DA/.env.bak-medialinks-mode-$st"
  if grep -q "^$name=" "$DA/.env"; then sed -i "s/^$name=.*/$name=$want/" "$DA/.env"; else printf '%s=%s\n' "$name" "$want" >> "$DA/.env"; fi
  lock_env "$DA/.env"
  BEFORE_PROBE[default-api]="$(svc_probe default-api)"
  local off; pre_restart_baseline default-api; off="$(errlog_size default-api)"
  pm2 restart default-api >"$TMPD/pm2.log" 2>&1
  local ok=1 got sgn
  health_gate default-api "${BEFORE_PROBE[default-api]}" "$off" || ok=0
  if [ $ok = 1 ] && [ "$name" = MEDIA_LINK_MODE ]; then
    got="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
    sgn="$(probe_app GET "$(signed_target "$DA" helpers/mediaLinkToken.js fax "$PROBE.pdf")")"
    say "  unsigned made-up fax -> $got, signed -> $sgn"
    if [ "$want" = enforce ]; then { [ "$got" = 401 ] && [ "$sgn" != 401 ] && [ "$sgn" != 403 ]; } || ok=0; else [ "$got" != 401 ] || ok=0; fi
  fi
  if [ $ok = 1 ]; then say "$name=$want is live. Undo: cp -p $DA/.env.bak-medialinks-mode-$st $DA/.env && pm2 restart default-api"
  else say "GATE OR PROBE FAILED - putting $name back"; cp -p "$DA/.env.bak-medialinks-mode-$st" "$DA/.env"; pm2 restart default-api >"$TMPD/pm2.log" 2>&1; da_healthy && say "restored, healthy" || say "restored, NOT healthy - pm2 logs default-api"; exit 1; fi
}

# ------------------------------------------------------------------ roles (read-only)
do_roles() { python3 -I "$PKG/tools/role_impact.py" "$DA/.env"; }

# ------------------------------------------------------------------ main
if [ "${MCM_MEDIA_LINKS_LIB:-}" = 1 ]; then return 0 2>"$TMPD/ret.err" || exit 0; fi
case "${1:---check}" in
  check|--check) if do_check; then say "CHECK OK - copies patched and tested. Nothing live was changed."; else say "CHECK FAILED"; exit 1; fi ;;
  --apply)
    PERM_REPORT=1
    case "${2:-}" in
      "") ;;
      --perm-enforce) PERM_REPORT=0 ;;
      --perm-report) PERM_REPORT=1 ;;   # the default, accepted for clarity
      *) say "usage: $0 --apply [--perm-enforce]"; exit 2 ;;
    esac
    do_apply ;;
  --enforce-links|--enforce) unsigned_report; set_env_mode MEDIA_LINK_MODE enforce ;;
  --grace-links|--grace) set_env_mode MEDIA_LINK_MODE log ;;
  --enforce-perms) perm_report; set_env_mode GREET_PERMISSION_MODE enforce ;;
  --report-perms) set_env_mode GREET_PERMISSION_MODE report ;;
  --roles) do_roles ;;
  --restore)
    [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
    STAMP="${2:?give the stamp printed by --apply}"
    restore_stamp "$STAMP"
    [ -s "$TMPD/touched" ] || { say "nothing found for stamp $STAMP"; exit 1; }
    say "restored files of: $(tr '\n' ' ' < "$TMPD/touched")"; restart_touched ;;
  *) say "usage: $0 [--check] | --apply [--perm-enforce] | --enforce-links | --grace-links | --enforce-perms | --report-perms | --roles | --restore <STAMP>"; exit 2 ;;
esac
