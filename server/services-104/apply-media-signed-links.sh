#!/usr/bin/env bash
# Signed media links + greeting/IVR/queue guards for 695 (MCM_MEDIA_SIGNED_LINKS_V1).
# Design and logic flow: docs/MEDIA-SIGNED-LINKS.md.
#
# Part 1  /api/media/direct/:uuid/{fax|video_recording}/:file_name is public (the
#         carrier and the meeting viewer have no session) and its names are
#         guessable. Links now carry ?exp=&sig= (HMAC-SHA256 over company, type,
#         file, expiry; secret MEDIA_LINK_SECRET). sms-api signs the fax URL it
#         hands the carrier and every fax link it returns; video-api signs the
#         recording links it returns; default-api verifies.
#         Grace: MEDIA_LINK_MODE=log (unsigned still served, one log line each);
#         --enforce flips it to refuse unsigned links after one release.
# Part 2  D  RequirePermission on /api/tenant/ivr/upsert and /api/call-queue/save
#         E  RequirePermission on the /api/tenant/greeting/* writes
#         F  voice-upload-base64 applies the storage quota; tenant-api's
#            createGreeting no longer answers 200 when the insert failed
#         G  /api/ai-bot-login needs PRIVATE_CALL_SECRET, a loopback peer, no nginx
#
#   bash server/services-104/apply-media-signed-links.sh                 # = --check: copies only, nothing live
#   bash server/services-104/apply-media-signed-links.sh --check
#   bash server/services-104/apply-media-signed-links.sh --apply         # all services, dependency order
#   bash server/services-104/apply-media-signed-links.sh --apply --perm-report   # same, D/E guards in report mode for a release
#   bash server/services-104/apply-media-signed-links.sh --enforce       # after one release: refuse unsigned links
#   bash server/services-104/apply-media-signed-links.sh --grace         # back to log mode
#   bash server/services-104/apply-media-signed-links.sh --roles         # read-only: which roles hold the new keys
#   bash server/services-104/apply-media-signed-links.sh --restore <STAMP>
#
# --apply order: secret into the three .env files, then the verifiers
# (tenant-api, default-api in log mode), then the signers (sms-api, video-api).
# Each step: backup (*.bak-medialinks-<STAMP>), patch, syntax check, pm2 restart
# of that service only, self-probes with made-up names; any failure restores
# every file and env from the stamp and restarts what was restarted.
# Secrets are generated here, written only to the .env files, never printed.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$HERE/media-signed-links"
MARK=MCM_MEDIA_SIGNED_LINKS_V1
PROD=/var/www/prod
# test hook: test/restore-sim.sh sources this file as a library on a sandbox copy
if [ "${MCM_MEDIA_LINKS_LIB:-}" = 1 ] && [ -n "${MCM_TEST_PROD_ROOT:-}" ]; then PROD="$MCM_TEST_PROD_ROOT"; fi
IMG=mcr.microsoft.com/playwright:v1.55.0-noble
API_HOST=695api.mycountrymobile.com

DA=$PROD/default-api; TA=$PROD/tenant-api; SA=$PROD/sms-api; VA=$PROD/video-api
DA_FILES=(routers/mediaRoute.js routers/tenantRoute.js routers/callQueueRoute.js controllers/Tenant/TenantController.js controllers/AuthController.js)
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
  say "    sms-api/src/index.js  2 modules re-encoded (FaxRepository, FaxController)"
  say "    video-api/src/index.js  1 module re-encoded (MeetingRepository, 2 links)"

  say "== unit tests (pure) =="
  node "$PKG/test/token-unit.cjs" "$P/default-api/dist/helpers/mediaLinkToken.js" > "$TMPD/u1" 2>&1 || rc=1; grep -E 'FAIL|result' "$TMPD/u1" | sed 's/^/  /'
  node "$PKG/test/security-unit.cjs" "$P/default-api/dist/helpers/mcmSecurityRound.js" > "$TMPD/u2" 2>&1 || rc=1; grep -E 'FAIL|result' "$TMPD/u2" | sed 's/^/  /'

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

  say "== backup / restore logic on a sandbox copy (env + all files, two stamps) =="
  if bash "$PKG/test/restore-sim.sh" "$HERE/apply-media-signed-links.sh" > "$TMPD/rs.out" 2>&1; then sed 's/^/  /' "$TMPD/rs.out" | tail -4
  else sed 's/^/  /' "$TMPD/rs.out"; rc=1; fi

  say "== env plan (names only) =="
  for f in "${ENV_SECRET_FILES[@]}"; do
    if grep -q '^MEDIA_LINK_SECRET=' "$f"; then say "  $f: MEDIA_LINK_SECRET present (will be reused if all three match)"; else say "  $f: MEDIA_LINK_SECRET to be added"; fi
  done
  say "  $DA/.env: MEDIA_LINK_MODE=log to be added (grace)"
  return $rc
}

# ------------------------------------------------------------------ apply
backup() { # stamp file...
  local st="$1" f; shift
  for f in "$@"; do [ -e "$f" ] && cp -p "$f" "$f.bak-medialinks-$st"; done
}
mark_added() { # stamp file... (records that a file did not exist before)
  local st="$1" f; shift
  for f in "$@"; do [ -e "$f" ] || touch "$f.added-medialinks-$st"; done
}
restore_stamp() { # stamp -> restores files and env, prints the services touched into $TMPD/touched
  local st="$1" f
  : > "$TMPD/touched"
  while IFS= read -r f; do
    cp -p "$f" "${f%.bak-medialinks-$st}"; rm -f "$f"
    case "$f" in $DA/*) echo default-api;; $TA/*) echo tenant-api;; $SA/*) echo sms-api;; $VA/*) echo video-api;; esac >> "$TMPD/touched"
  done < <(find "$DA" "$TA" "$SA" "$VA" -maxdepth 4 \( -name node_modules -o -name 'dist.*' \) -prune -o -name "*.bak-medialinks-$st" -print 2>"$TMPD/find.err")
  while IFS= read -r f; do
    rm -f "${f%.added-medialinks-$st}" "$f"
    case "$f" in $DA/*) echo default-api;; $TA/*) echo tenant-api;; $SA/*) echo sms-api;; $VA/*) echo video-api;; esac >> "$TMPD/touched"
  done < <(find "$DA" "$TA" "$SA" "$VA" -maxdepth 4 \( -name node_modules -o -name 'dist.*' \) -prune -o -name "*.added-medialinks-$st" -print 2>"$TMPD/find2.err")
  sort -u -o "$TMPD/touched" "$TMPD/touched"
}
restart_touched() {
  local s
  while IFS= read -r s; do [ -n "$s" ] && pm2 restart "$s" >"$TMPD/pm2.log" 2>&1 && say "  restarted $s"; done < "$TMPD/touched"
  if grep -q default-api "$TMPD/touched"; then da_healthy && say "  default-api healthy" || say "  default-api NOT healthy - check: pm2 logs default-api"; fi
}
fail_restore() { # stamp message
  say "FAILED: $2"; say "restoring $1 ..."
  restore_stamp "$1"; restart_touched; exit 1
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
  if [ "${PERM_REPORT:-0}" = 1 ] && ! grep -q '^GREET_PERMISSION_MODE=' "$DA/.env"; then
    printf 'GREET_PERMISSION_MODE=report\n' >> "$DA/.env"; say "  GREET_PERMISSION_MODE=report: the D/E guards log 'would have refused' and let through"
  fi
  unset secret
  say "  MEDIA_LINK_SECRET in default-api, sms-api, video-api .env; MEDIA_LINK_MODE=$(sed -n 's/^MEDIA_LINK_MODE=//p' "$DA/.env" | tail -1) in default-api"
}

do_apply() {
  [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
  if grep -q "$MARK" "$DA/dist/routers/mediaRoute.js"; then say "already installed ($MARK in default-api mediaRoute.js)."; exit 0; fi
  local s; for s in default-api tenant-api sms-api video-api; do pm2_online "$s" || { say "REFUSED: $s is not steadily online before the change"; exit 1; }; done
  do_check || { say "CHECK FAILED - nothing changed."; exit 1; }
  # before-probes (made-up names)
  local b_fax b_vid b_ngx
  b_fax="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
  b_vid="$(probe_app GET "/api/media/direct/$ZERO/video_recording/$PROBE.webm")"
  b_ngx="$(probe_nginx GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
  say "before: unsigned made-up fax -> $b_fax, video -> $b_vid, fax via nginx -> $b_ngx"
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  say "== step 1/4: secret into env ($STAMP) =="
  env_secret_step "$STAMP"

  say "== step 2/4: tenant-api (createGreeting answers no false 200) =="
  backup "$STAMP" "${TA_FILES[@]/#/$TA/dist/}"
  python3 "$PKG/tenant-api/patch_tenant_api.py" "$TA/dist" && node --check "$TA/dist/${TA_FILES[0]}" || fail_restore "$STAMP" "tenant-api patch"
  pm2 restart tenant-api >"$TMPD/pm2.log" 2>&1; wait_port 3001 && pm2_online tenant-api || fail_restore "$STAMP" "tenant-api did not come back"
  say "  tenant-api restarted and online"

  say "== step 3/4: default-api verifier (grace: MEDIA_LINK_MODE=log) + D/E/F/G =="
  backup "$STAMP" "${DA_FILES[@]/#/$DA/dist/}"; mark_added "$STAMP" "${DA_HELPERS[@]/#/$DA/dist/}"
  python3 "$PKG/default-api/patch_default_api.py" "$DA/dist" || fail_restore "$STAMP" "default-api patch"
  for f in "${DA_FILES[@]}" "${DA_HELPERS[@]}"; do node --check "$DA/dist/$f" || fail_restore "$STAMP" "node --check $f"; done
  pm2 restart default-api >"$TMPD/pm2.log" 2>&1
  da_healthy || fail_restore "$STAMP" "default-api did not come back (POST /api/user/list != 401)"
  local ok=1 st sgn
  st="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"; say "  unsigned made-up fax -> $st (want $b_fax: grace)"; [ "$st" = "$b_fax" ] || ok=0
  sgn="$(signed_target "$DA" helpers/mediaLinkToken.js fax "$PROBE.pdf")"
  st="$(probe_app GET "$sgn")"; say "  signed made-up fax -> $st (want $b_fax: passes the gate)"; [ "$st" = "$b_fax" ] || ok=0
  st="$(probe_nginx GET "$sgn")"; say "  signed made-up fax via nginx -> $st (want $b_ngx)"; [ "$st" = "$b_ngx" ] || ok=0
  st="$(probe_app GET "${sgn%?????}00000")"; say "  tampered signature -> $st (want 403)"; [ "$st" = 403 ] || ok=0
  st="$(probe_app GET "$(signed_target "$DA" helpers/mediaLinkToken.js fax "$PROBE.pdf" -90000)")"; say "  expired signature -> $st (want 403)"; [ "$st" = 403 ] || ok=0
  st="$(probe_app POST /api/ai-bot-login -H 'content-type: application/json' --data '{"company_uuid":"'"$ZERO"'","token":"mcmprobe-wrong","sessionId":"'"$PROBE"'"}')"
  say "  ai-bot-login with a wrong token -> $st (want 403)"; [ "$st" = 403 ] || ok=0
  st="$(probe_app POST /api/tenant/ivr/upsert -H 'content-type: application/json' --data '{}')"; say "  ivr/upsert without a session -> $st (want 401)"; [ "$st" = 401 ] || ok=0
  [ "$ok" = 1 ] || fail_restore "$STAMP" "default-api self-probe"

  say "== step 4/4: signers (sms-api, video-api) =="
  backup "$STAMP" "$SA/dist/src/index.js" "$VA/dist/src/index.js"; mark_added "$STAMP" "$SA/dist/src/mediaLinkToken.js" "$VA/dist/src/mediaLinkToken.js"
  python3 "$PKG/sms-api/patch_sms_api.py" "$SA/dist" && node --check "$SA/dist/src/index.js" || fail_restore "$STAMP" "sms-api patch"
  python3 "$PKG/video-api/patch_video_api.py" "$VA/dist" && node --check "$VA/dist/src/index.js" || fail_restore "$STAMP" "video-api patch"
  pm2 restart sms-api >"$TMPD/pm2.log" 2>&1; wait_port 3004 && pm2_online sms-api || fail_restore "$STAMP" "sms-api did not come back"
  pm2 restart video-api >"$TMPD/pm2.log" 2>&1; wait_port 3010 && pm2_online video-api || fail_restore "$STAMP" "video-api did not come back"
  st="$(probe_app GET "$(signed_target "$SA" src/mediaLinkToken.js fax "$PROBE.pdf")")"; say "  link signed with sms-api's helper and secret -> $st (want $b_fax)"; [ "$st" = "$b_fax" ] || ok=0
  st="$(probe_app GET "$(signed_target "$VA" src/mediaLinkToken.js video_recording "$PROBE.webm")")"; say "  link signed with video-api's helper and secret -> $st (want $b_vid)"; [ "$st" = "$b_vid" ] || ok=0
  [ "$ok" = 1 ] || fail_restore "$STAMP" "signer self-probe"

  say "INSTALLED $STAMP (grace: MEDIA_LINK_MODE=log)."
  say "Undo:     bash $HERE/apply-media-signed-links.sh --restore $STAMP"
  say "After one release with no unexpected unsigned use: bash $HERE/apply-media-signed-links.sh --enforce"
}

# ------------------------------------------------------------------ enforce / grace
unsigned_report() {
  say "unsigned-link use logged by default-api since the last restart(s) (type, client family, path):"
  { cat ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log 2>"$TMPD/l.err" || true; } \
    | grep -o '\[MEDIA_LINK_UNSIGNED\] type=[a-z_]* ua=[^ ]* via=[a-z]*' | sort | uniq -c | sed 's/^/  /' || true
  { cat ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log 2>"$TMPD/l.err" || true; } \
    | grep -o '\[MEDIA_LINK_REFUSED\] type=[a-z_]* reason=[a-z_]*' | sort | uniq -c | sed 's/^/  refused: /' || true
}
set_mode() { # log|enforce
  [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
  grep -q "$MARK" "$DA/dist/routers/mediaRoute.js" || { say "not installed"; exit 1; }
  local want="$1" st; st="$(date -u +%Y%m%dT%H%M%SZ)"
  [ "$want" = enforce ] && unsigned_report
  cp -p "$DA/.env" "$DA/.env.bak-medialinks-mode-$st"
  if grep -q '^MEDIA_LINK_MODE=' "$DA/.env"; then sed -i "s/^MEDIA_LINK_MODE=.*/MEDIA_LINK_MODE=$want/" "$DA/.env"; else printf 'MEDIA_LINK_MODE=%s\n' "$want" >> "$DA/.env"; fi
  pm2 restart default-api >"$TMPD/pm2.log" 2>&1
  local ok=1 got sgn
  da_healthy || ok=0
  if [ $ok = 1 ]; then
    got="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
    sgn="$(probe_app GET "$(signed_target "$DA" helpers/mediaLinkToken.js fax "$PROBE.pdf")")"
    say "  unsigned made-up fax -> $got, signed -> $sgn"
    if [ "$want" = enforce ]; then [ "$got" = 401 ] && [ "$sgn" != 401 ] && [ "$sgn" != 403 ] || ok=0; else [ "$got" != 401 ] || ok=0; fi
  fi
  if [ $ok = 1 ]; then say "MEDIA_LINK_MODE=$want is live. Undo: cp -p $DA/.env.bak-medialinks-mode-$st $DA/.env && pm2 restart default-api"
  else say "PROBE FAILED - putting MEDIA_LINK_MODE back"; cp -p "$DA/.env.bak-medialinks-mode-$st" "$DA/.env"; pm2 restart default-api >"$TMPD/pm2.log" 2>&1; da_healthy && say "restored, healthy" || say "restored, NOT healthy - pm2 logs default-api"; exit 1; fi
}

# ------------------------------------------------------------------ roles (read-only)
do_roles() { python3 -I "$PKG/tools/role_impact.py" "$DA/.env"; }

# ------------------------------------------------------------------ main
if [ "${MCM_MEDIA_LINKS_LIB:-}" = 1 ]; then return 0 2>"$TMPD/ret.err" || exit 0; fi
case "${1:---check}" in
  check|--check) if do_check; then say "CHECK OK - copies patched and tested. Nothing live was changed."; else say "CHECK FAILED"; exit 1; fi ;;
  --apply) PERM_REPORT=0; [ "${2:-}" = "--perm-report" ] && PERM_REPORT=1; do_apply ;;
  --enforce) set_mode enforce ;;
  --grace) set_mode log ;;
  --roles) do_roles ;;
  --restore)
    [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
    STAMP="${2:?give the stamp printed by --apply}"
    restore_stamp "$STAMP"
    [ -s "$TMPD/touched" ] || { say "nothing found for stamp $STAMP"; exit 1; }
    say "restored files of: $(tr '\n' ' ' < "$TMPD/touched")"; restart_touched ;;
  *) say "usage: $0 [--check] | --apply [--perm-report] | --enforce | --grace | --roles | --restore <STAMP>"; exit 2 ;;
esac
