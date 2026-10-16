#!/usr/bin/env bash
# Media path traversal fix for 695 (MCM_MEDIA_PATH_FIX_V1). Design and logic:
# docs/MEDIA-PATH-FIX.md.
#
# default-api forwards /api/media/... path segments to media-api as a URL path;
# "../" (also sent as %2F, %2e, %5c or a backslash) collapses there and the
# bucket key leaves the caller's company folder. The public /direct route
# (types fax, video_recording) made that a no-login read of any recording.
#
# Two independent parts, each with its own apply and restore:
#   nginx-interim  one include in the 695api server block: /api/media/ paths
#                  carrying %2e %2f %5c %25 .. or \ get 400 at nginx.
#   app            default-api dist: one validator on every media read, upload
#                  and delete route; media-api path built per segment with
#                  encodeURIComponent; /default needs a real user session.
#
#   bash server/services-104/apply-media-path-fix.sh                      # = --check: copies only, all tests, nothing live
#   bash server/services-104/apply-media-path-fix.sh --check
#   bash server/services-104/apply-media-path-fix.sh --apply --mode nginx-interim
#   bash server/services-104/apply-media-path-fix.sh --apply --mode app
#   bash server/services-104/apply-media-path-fix.sh --restore <STAMP>   # the stamp --apply printed
#
# nginx-interim: backs up 695-api.conf, adds the include, nginx -t, reload,
# self-probes (made-up names only); on any failure the file is put back and
# nginx reloaded again. app: backs up the dist files, patches, node --check,
# pm2 restart default-api, self-probes, auto-restore on failure.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$HERE/media-path-fix"
MARK=MCM_MEDIA_PATH_FIX_V1

NGX_CONF=/etc/nginx/sites-available/695-api.conf
NGX_SNIP=/etc/nginx/snippets/695-media-path-guard.conf
API_HOST=695api.mycountrymobile.com

APP=/var/www/prod/default-api
DIST="$APP/dist"
APP_FILES=(routers/mediaRoute.js controllers/Media/MediaController.js)
APP_HELPER=helpers/mediaPathGuard.js

# Made-up names. They cannot exist: an all-zero company uuid and a probe name.
ZERO=00000000-0000-4000-8000-000000000000
PROBE=mcmprobe-nonexistent-mediafix

say() { printf '%s\n' "$*"; }
TMPD="$(mktemp -d)"; trap 'rm -rf "$TMPD"' EXIT

# ---------------------------------------------------------------- probes
# Through the local nginx with the real Host/SNI, so the 695api block answers.
probe_nginx() { # method target -> status
  curl -sk --path-as-is -o "$TMPD/probe.body" -w '%{http_code}' -X "$1" --max-time 20 \
    --resolve "$API_HOST:443:127.0.0.1" --request-target "$2" "https://$API_HOST/" || true
}
probe_app() { # method target [extra curl args] -> status (straight to default-api)
  local m="$1" t="$2"; shift 2
  curl -s --path-as-is -o "$TMPD/probe.body" -w '%{http_code}' -X "$m" --max-time 20 "$@" \
    --request-target "$t" "http://127.0.0.1:3000/" || true
}
NORMAL_PROBES=(
  "GET /api/media/direct/$ZERO/fax/$PROBE.pdf"
  "GET /api/media/$ZERO/greeting/$PROBE.mp3"
  "GET /api/media/default/recording/$PROBE.mp3"
  "POST /api/user/list"
)
TRAVERSAL_PROBES=(
  "GET /api/media/direct/$ZERO/fax/..%2F..%2F$PROBE%2Frecording%2F$PROBE.wav"
  "GET /api/media/direct/$ZERO/fax/%2e%2e%2f%2e%2e%2f$PROBE%2frecording%2f$PROBE.wav"
  "GET /api/media/default/recording/..%2F..%2F$PROBE%2Frecording%2F$PROBE.wav"
  "GET /api/media/$ZERO/greeting/..%2F..%2F$PROBE%2Fgreeting%2F$PROBE.mp3"
)
record_probes() { # fn outfile
  local fn="$1" out="$2" p; : > "$out"
  for p in "${NORMAL_PROBES[@]}"; do printf '%s\t%s\n' "$p" "$($fn ${p%% *} "${p#* }")" >> "$out"; done
}

# ---------------------------------------------------------------- nginx-interim
nginx_gates() {
  say "gate: replay of 14 days of nginx /api/media requests against the rule (offline)"
  if python3 -I "$PKG/test/replay_nginx_logs.py" > "$TMPD/replay.txt"; then sed 's/^/  /' "$TMPD/replay.txt"
  else sed 's/^/  /' "$TMPD/replay.txt"; say "GATE FAILED: a served request would be blocked"; return 1; fi
  say "gate: nginx -t on a full copy of /etc/nginx with the include added"
  bash "$PKG/test/nginx-copy-t.sh" "$PKG" "$TMPD/ngx" || { say "GATE FAILED: nginx -t on the copy"; return 1; }
  say "  exact diff of $NGX_CONF:"; sed 's/^/    /' "$TMPD/ngx/695-api.conf.diff"
}

nginx_container() {
  if ! command -v docker >"$TMPD/which.txt" 2>&1; then say "  docker missing - container test SKIPPED"; return 0; fi
  say "container: throwaway nginx:1.24.0, copy config, stub upstreams, no network"
  python3 -I "$PKG/test/replay_nginx_logs.py" --raw-out "$TMPD/raw.tsv" > "$TMPD/replay.out"
  local rc=0
  bash "$PKG/test/nginx-container-test.sh" "$TMPD/ngx/695-api.conf.patched" "$PKG/nginx/695-media-path-guard.conf" \
    /etc/nginx/conf.d/695-cors-map.conf "$TMPD/raw.tsv" || rc=1
  say "container negative control: the UNPATCHED config must fail the traversal cases"
  # Derive a genuinely unpatched config: strip our include if it is already live.
  grep -v 'MCM_MEDIA_PATH_FIX_V1\|695-media-path-guard.conf' "$NGX_CONF" > "$TMPD/unpatched.conf"
  if bash "$PKG/test/nginx-container-test.sh" "$TMPD/unpatched.conf" "$PKG/nginx/695-media-path-guard.conf" \
       /etc/nginx/conf.d/695-cors-map.conf > "$TMPD/neg.out" 2>&1; then
    say "  NEGATIVE CONTROL FAILED - unpatched config passed the traversal cases"; rc=1
  else
    say "  ok - unpatched: $(grep -c '^  FAIL' "$TMPD/neg.out") traversal cases reach the upstream (as expected)"
  fi
  rm -f "$TMPD/raw.tsv"
  return $rc
}

nginx_restore() { # stamp
  local stamp="$1"
  [ -f "$NGX_CONF.bak-mediafix-$stamp" ] || { say "no backup $NGX_CONF.bak-mediafix-$stamp"; return 1; }
  cp -p "$NGX_CONF.bak-mediafix-$stamp" "$NGX_CONF"
  if [ -f "$NGX_SNIP.added-mediafix-$stamp" ]; then rm -f "$NGX_SNIP" "$NGX_SNIP.added-mediafix-$stamp"; fi
  if nginx -t 2>"$TMPD/t.err"; then systemctl reload nginx; say "nginx config restored from $stamp and reloaded."
  else say "RESTORED FILE FAILS nginx -t - NOT reloaded:"; cat "$TMPD/t.err"; return 1; fi
}

nginx_apply() {
  [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
  if grep -q "$MARK" "$NGX_CONF"; then say "nginx-interim already installed ($MARK in $NGX_CONF)."; exit 0; fi
  if [ -e "$NGX_SNIP" ] && ! grep -q "$MARK" "$NGX_SNIP"; then say "REFUSED: $NGX_SNIP exists and is not ours"; exit 1; fi
  nginx_gates || exit 1
  nginx -t 2>"$TMPD/t0.err" || { say "REFUSED: live nginx -t already fails before any change:"; cat "$TMPD/t0.err"; exit 1; }
  record_probes probe_nginx "$TMPD/before.tsv"
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  cp -p "$NGX_CONF" "$NGX_CONF.bak-mediafix-$STAMP"
  if [ ! -e "$NGX_SNIP" ]; then touch "$NGX_SNIP.added-mediafix-$STAMP"; fi
  install -m 644 "$PKG/nginx/695-media-path-guard.conf" "$NGX_SNIP"
  if ! python3 "$PKG/nginx/patch_nginx.py" "$NGX_CONF" "$NGX_SNIP" || ! nginx -t 2>"$TMPD/t1.err"; then
    say "PATCH OR nginx -t FAILED - putting the file back. nginx was NOT reloaded."; cat "$TMPD/t1.err" 2>/dev/null || true
    cp -p "$NGX_CONF.bak-mediafix-$STAMP" "$NGX_CONF"
    [ -f "$NGX_SNIP.added-mediafix-$STAMP" ] && rm -f "$NGX_SNIP" "$NGX_SNIP.added-mediafix-$STAMP"
    exit 1
  fi
  systemctl reload nginx; sleep 2
  local ok=1 p st
  say "self-probes after reload (made-up names only):"
  for p in "${TRAVERSAL_PROBES[@]}"; do
    st="$(probe_nginx ${p%% *} "${p#* }")"; say "  traversal  ${p%% *} <shape ${p:4:40}...>  -> $st (want 400)"
    [ "$st" = 400 ] || ok=0
  done
  record_probes probe_nginx "$TMPD/after.tsv"
  while IFS=$'\t' read -r p before; do
    st="$(awk -F'\t' -v k="$p" '$1==k{print $2}' "$TMPD/after.tsv")"
    say "  normal     $p  before=$before after=$st"; [ "$st" = "$before" ] || ok=0
  done < "$TMPD/before.tsv"
  if [ "$ok" = 1 ]; then
    say "INSTALLED nginx-interim $STAMP."
    say "Undo: bash $HERE/apply-media-path-fix.sh --restore $STAMP"
  else
    say "SELF-PROBE FAILED - restoring $STAMP and reloading."
    nginx_restore "$STAMP"; exit 1
  fi
}

# ---------------------------------------------------------------- app
app_syntax() { local f; for f in "${APP_FILES[@]}" "$APP_HELPER"; do node --check "$1/$f" || return 1; done; }
app_present() { [ -f "$PKG/app/patch_dist.py" ]; }

app_check() {
  if ! app_present; then say "app part: not in this kit yet (nginx-interim only)."; return 0; fi
  bash "$PKG/test/app-check.sh" "$PKG" "$DIST"
}

app_healthy() { # the API answers and refuses a traversal before media-api
  local code
  for _ in $(seq 1 30); do
    code="$(probe_app POST /api/user/list)"
    [ "$code" = 401 ] && return 0; sleep 1
  done; return 1
}

app_restore() { # stamp
  local stamp="$1" f found=0
  for f in "${APP_FILES[@]}"; do
    if [ -f "$DIST/$f.bak-mediafix-$stamp" ]; then cp -p "$DIST/$f.bak-mediafix-$stamp" "$DIST/$f"; found=1; fi
  done
  if [ -f "$DIST/$APP_HELPER.added-mediafix-$stamp" ]; then rm -f "$DIST/$APP_HELPER" "$DIST/$APP_HELPER.added-mediafix-$stamp"; fi
  return $((1 - found))
}

app_apply() {
  app_present || { say "app part is not in this kit yet."; exit 1; }
  [ "$(id -u)" = 0 ] || { say "run as root"; exit 1; }
  if grep -q "$MARK" "$DIST/routers/mediaRoute.js"; then say "app part already installed."; exit 0; fi
  app_check || { say "CHECK FAILED - nothing changed."; exit 1; }
  local before_direct; before_direct="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  for f in "${APP_FILES[@]}"; do cp -p "$DIST/$f" "$DIST/$f.bak-mediafix-$STAMP"; done
  [ -f "$DIST/$APP_HELPER" ] || touch "$DIST/$APP_HELPER.added-mediafix-$STAMP"
  if ! python3 "$PKG/app/patch_dist.py" "$DIST" || ! app_syntax "$DIST"; then
    say "PATCH OR node --check FAILED - putting the files back. Nothing was restarted."
    app_restore "$STAMP"; exit 1
  fi
  pm2 restart default-api >"$TMPD/pm2.log" 2>&1
  local ok=1 st p
  if ! app_healthy; then ok=0; say "default-api did not come back (POST /api/user/list != 401)"; fi
  if [ "$ok" = 1 ]; then
    say "self-probes straight to default-api :3000 (made-up names; bypasses nginx):"
    for p in "${TRAVERSAL_PROBES[@]}"; do
      st="$(probe_app ${p%% *} "${p#* }")"; say "  traversal  -> $st (want 400)"; [ "$st" = 400 ] || ok=0
    done
    st="$(probe_app GET "/api/media/direct/$ZERO/fax/$PROBE.pdf")"
    say "  normal direct fax probe before=$before_direct after=$st"; [ "$st" = "$before_direct" ] || ok=0
    st="$(probe_app GET "/api/media/default/recording/$PROBE.mp3")"; say "  default without token -> $st (want 401)"; [ "$st" = 401 ] || ok=0
    st="$(probe_app GET "/api/media/$ZERO/greeting/$PROBE.mp3")"; say "  company route without token -> $st (want 401)"; [ "$st" = 401 ] || ok=0
  fi
  if [ "$ok" = 1 ]; then
    say "INSTALLED app $STAMP."; say "Undo: bash $HERE/apply-media-path-fix.sh --restore $STAMP"
  else
    say "SELF-PROBE FAILED - restoring $STAMP and restarting default-api."
    app_restore "$STAMP"; pm2 restart default-api >"$TMPD/pm2.log" 2>&1
    app_healthy && say "Restored and healthy." || say "STILL NOT HEALTHY - check: pm2 logs default-api"
    exit 1
  fi
}

# ---------------------------------------------------------------- main
ACTION="${1:---check}"; MODE=""
if [ "${2:-}" = "--mode" ]; then MODE="${3:-}"; fi
case "$ACTION" in
  check|--check)
    say "== nginx-interim (copies only) =="
    nginx_gates || { say "CHECK FAILED (nginx gates)"; exit 1; }
    nginx_container || { say "CHECK FAILED (nginx container)"; exit 1; }
    say "== app (copies only) =="
    app_check || { say "CHECK FAILED (app)"; exit 1; }
    say "CHECK OK - copies patched and tested. Nothing live was changed."
    ;;
  --apply)
    case "$MODE" in
      nginx-interim) nginx_apply ;;
      app) app_apply ;;
      *) say "usage: $0 --apply --mode nginx-interim|app"; exit 2 ;;
    esac ;;
  --restore)
    STAMP="${2:?give the stamp printed by --apply}"; did=0
    if [ -f "$NGX_CONF.bak-mediafix-$STAMP" ]; then nginx_restore "$STAMP"; did=1; fi
    if app_restore "$STAMP"; then
      pm2 restart default-api >"$TMPD/pm2.log" 2>&1
      app_healthy && say "default-api files restored from $STAMP, restarted, healthy." || { say "restored but not healthy - pm2 logs default-api"; exit 1; }
      did=1
    fi
    [ "$did" = 1 ] || { say "nothing found for stamp $STAMP"; exit 1; } ;;
  *) say "usage: $0 [--check] | --apply --mode nginx-interim|app | --restore <STAMP>"; exit 2 ;;
esac
