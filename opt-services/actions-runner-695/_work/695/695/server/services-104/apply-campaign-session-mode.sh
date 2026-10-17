#!/usr/bin/env bash
#
# MCM_CAMPAIGN_SESSION_MODE_V1 (17 Oct 2026) - "Protected" campaign sessions.
#
# An agent who joins a campaign picks "Blended" or "Protected". Protected:
# calls to the agent's OWN number from OUTSIDE callers go to the agent's own
# voicemail while the session lasts. The portal (already built) calls
#   POST /api/user/campaign-session  {mode: "protected"|"off", campaign_id}
# when the session starts / changes / ends, and repeats "protected" every
# 5 minutes. A 404/405 tells the portal "kit not installed".
#
# Two parts:
#   gateway   default-api (/var/www/prod/default-api/dist)
#             - dist/mcm-campaign-session.js            (new handler module)
#             - dist/routers/userRoute.js               (2 lines after the
#               update-status route: same AuthMiddleware, mounted at /api/user)
#             Writes ONLY the token's own users row (req.auth.uuid) and ONLY
#             call_forwarding.campaign_session = {mode, campaign_id,
#             until: now+900, set_at}; "off" removes it only for the same
#             campaign_id. One transaction, SELECT ... FOR UPDATE, the row's
#             storage format (JSON object / JSON string) kept, every other key
#             kept. pm2 restart default-api.
#   dialplan  fs-xml-api (/opt/fs-xml-api-1.2.5)
#             - campaign_session.py                     (new helper module)
#             - dialplan_service.py                     (2 edits: guarded
#               import above person_call_plan; the rule after the presence
#               DND/Busy checks, before the block list)
#             An outside caller on the DID path (caller set), not internal, not
#             a priority caller, while the session's `until` is in the future
#             -> the person's own voicemail ("protected campaign session").
#             Transfers (no caller), colleagues (internal) and priority callers
#             still ring; queue and campaign deliveries never reach
#             person_call_plan. pm2 restart fs-xml-api.
# Nothing in any database is written by this script.
#
# Usage, as root (the restarts take a few seconds each; calls in progress are
# not affected, a call or API request STARTING in those seconds may fail):
#   bash server/services-104/apply-campaign-session-mode.sh                    # dry run, both parts
#   bash server/services-104/apply-campaign-session-mode.sh --apply            # dialplan, then gateway
#   bash server/services-104/apply-campaign-session-mode.sh --apply gateway    # one part
#   bash server/services-104/apply-campaign-session-mode.sh --rollback         # gateway, then dialplan
#   bash server/services-104/apply-campaign-session-mode.sh --rollback dialplan
#
# Rollback order and other patches:
#   - --rollback takes out exactly this kit's edits (patcher --revert) and
#     removes its helper module; only when that is impossible does it restore
#     this kit's newest backup without the marker, and it refuses when that
#     backup would drop a later patch (a marker in the live file not in it).
#   - The parts are independent. Without the gateway, nothing writes a session
#     and the rule never fires; without the dialplan, the stored key is inert.
#     Rows keep an expired campaign_session key after a rollback (harmless:
#     only the dialplan reads it, and it is judged by `until`).
#   - Earlier patches on the same files (MCM_DND_PRIORITY,
#     MCM_INBOUND_CAMPAIGN_V1, MCM_LOGIN_SIP_AFTER_OTP_V1 ...) are anchors or
#     neighbours, not edits. A patch applied AFTER this one whose own rollback
#     restores a backup taken before it removes this one too: re-run --apply.
#   - A rebuild of default-api's dist, or a dialplan_service.py dropped in from
#     elsewhere, removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/campaign-session-mode"
MARK=MCM_CAMPAIGN_SESSION_MODE_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

GW_APP=/var/www/prod/default-api
GW_DIST="$GW_APP/dist"
ROUTER="$GW_DIST/routers/userRoute.js"
HELPER="$GW_DIST/mcm-campaign-session.js"
GW_SVC=default-api
GW_LOCAL=http://127.0.0.1:3000
API_HOST="${MCM_API_HOST:-695api.mycountrymobile.com}"
ROUTE=/api/user/campaign-session

DP_APP=/opt/fs-xml-api-1.2.5
DP="$DP_APP/dialplan_service.py"
DP_MOD="$DP_APP/campaign_session.py"
DP_SVC=fs-xml-api
DP_URL=http://127.0.0.1:9000

MODE="${1:-}"
case "$MODE" in
  --apply|--rollback) shift ;;
  ""|gateway|dialplan) MODE="" ;;
  -h|--help) sed -n '2,60p' "$0"; exit 0 ;;
  *) echo "Usage: $0 [--apply|--rollback] [gateway] [dialplan]" >&2; exit 2 ;;
esac
PARTS="${*:-gateway dialplan}"
WANT_GW=0; WANT_DP=0
for p in $PARTS; do
  case "$p" in gateway) WANT_GW=1 ;; dialplan) WANT_DP=1 ;; *) echo "Unknown part: $p (gateway|dialplan)" >&2; exit 2 ;; esac
done

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ $WANT_GW = 0 ] || [ -f "$ROUTER" ] || { echo "No $ROUTER - is default-api installed here?" >&2; exit 1; }
[ $WANT_DP = 0 ] || [ -f "$DP" ] || { echo "No $DP - is fs-xml-api installed here?" >&2; exit 1; }
for f in campaign_session.py patch_dialplan.py patch_gateway.py mcm-campaign-session.js package.json \
         tests/campaign_session_test.py tests/dialplan_plan_test.py tests/handler.test.cjs tests/router.test.cjs; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done

TMPROOT="${TMPDIR:-/tmp}"
WORK=$(mktemp -d "$TMPROOT/mcm-session-mode.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# ── shared helpers ─────────────────────────────────────────────────────────
pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { if [ -n "$1" ] && [ -f "$1" ]; then stat -c %s "$1"; else echo 0; fi; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
markers() { grep -oE 'MCM_[A-Z0-9_]+' "$1" 2>/dev/null | sort -u || true; }
same_owner_install() { # src dest (dest exists or ref given)  - keeps dest's mode/owner/group
  local src=$1 dest=$2 ref=${3:-$2}
  install -m "$(stat -c %a "$ref")" -o "$(stat -c %u "$ref")" -g "$(stat -c %g "$ref")" "$src" "$dest"
}
newest_backup_without_mark() { # file
  local f
  for f in $(ls -t "$1".bak-sessionmode-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}
later_markers() { # live backup -> markers in live but not in backup (other than ours)
  comm -23 <(markers "$1") <(markers "$2") | grep -v "^$MARK\$" || true
}
run_patch() { # patcher file mode -> prints indented, fails when the patcher refuses
  local out rc=0
  out=$(python3 "$1" "$2" "$3" 2>&1) || rc=$?
  printf '%s\n' "$out" | sed 's/^ */   /'
  return $rc
}
code_of() { curl -s -o /dev/null -m 8 -w '%{http_code}' -X POST "$1" 2>/dev/null || true; }

restart_ok() { # name seconds -> online and not restarting on its own
  local name=$1 wait=$2 before after
  pm2 restart "$name" >/dev/null
  sleep 2
  before=$(pm2_field "$name" restarts)
  sleep "$wait"
  after=$(pm2_field "$name" restarts)
  STATUS=$(pm2_field "$name" status)
  echo "   $name: $STATUS (restarts $before -> $after)"
  [ "$STATUS" = online ] && [ "$before" = "$after" ]
}

# ── gateway ────────────────────────────────────────────────────────────────
gw_wait_code() { # url want tries
  local url=$1 want=$2 tries=${3:-30} code=""
  for _ in $(seq 1 "$tries"); do
    code=$(code_of "$url")
    [ "$code" = "$want" ] && { echo "$code"; return 0; }
    sleep 1
  done
  echo "${code:-none}"; return 1
}

gw_healthy_installed() {
  local code
  code=$(gw_wait_code "$GW_LOCAL$ROUTE" 401 30) || { echo "   local POST $ROUTE without a token: $code (want 401)"; return 1; }
  echo "   local POST $ROUTE without a token: $code"
  code=$(code_of "$GW_LOCAL/api/user/update-status")
  [ "$code" = 401 ] || { echo "   local POST /api/user/update-status without a token: $code (want 401)"; return 1; }
  code=$(gw_wait_code "https://$API_HOST$ROUTE" 401 5) || { echo "   https://$API_HOST$ROUTE without a token: $code (want 401, not 404)"; return 1; }
  echo "   https://$API_HOST$ROUTE without a token: $code (through nginx)"
}

gw_healthy_removed() {
  local code
  code=$(gw_wait_code "$GW_LOCAL/api/user/update-status" 401 30) || { echo "   local update-status: $code (want 401)"; return 1; }
  code=$(code_of "$GW_LOCAL$ROUTE")
  echo "   local POST $ROUTE: $code (404 = route gone)"
  [ "$code" = 404 ]
}

gw_tests() {
  echo "== gateway: tests (on a copy of default-api/dist; nothing live is touched)"
  local base="$ROUTER" app="$WORK/gw/app" log="$WORK/gw-tests.log"
  if grep -q "$MARK" "$ROUTER"; then
    base=$(newest_backup_without_mark "$ROUTER") || { echo "   live router is patched and no pre-patch backup was found - tests need an unpatched copy"; return 1; }
    echo "   live router is already patched; testing from $base"
  fi
  mkdir -p "$app"
  cp -a "$GW_DIST" "$app/dist"
  ln -s "$GW_APP/node_modules" "$app/node_modules"
  [ -d "$GW_APP/vendor" ] && ln -s "$GW_APP/vendor" "$app/vendor"
  cp -p "$base" "$app/dist/routers/userRoute.js"
  rm -f "$app/dist/mcm-campaign-session.js"
  cp -p "$KIT/mcm-campaign-session.js" "$app/dist/mcm-campaign-session.js"
  run_patch "$KIT/patch_gateway.py" "$app/dist/routers/userRoute.js" --apply || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  node --check "$app/dist/routers/userRoute.js" && node --check "$app/dist/mcm-campaign-session.js" \
    || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  if MCM_SESSION_HANDLER="$app/dist/mcm-campaign-session.js" timeout 120 node --test "$KIT/tests/handler.test.cjs" >"$log" 2>&1; then
    echo "   handler (fake database): $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
  else
    cp "$log" "$TMPROOT/mcm-session-mode-gw-tests-$STAMP.log"
    echo "   handler tests FAILED - nothing changed. See $TMPROOT/mcm-session-mode-gw-tests-$STAMP.log"; return 1
  fi
  if MCM_APP_DIR="$app" timeout 180 node --test "$KIT/tests/router.test.cjs" >"$log" 2>&1; then
    echo "   patched router (express, no token -> 401): $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
  else
    cp "$log" "$TMPROOT/mcm-session-mode-gw-tests-$STAMP.log"
    echo "   router tests FAILED - nothing changed. See $TMPROOT/mcm-session-mode-gw-tests-$STAMP.log"; return 1
  fi
  cp -p "$app/dist/routers/userRoute.js" "$WORK/gw-rev.js"
  python3 "$KIT/patch_gateway.py" "$WORK/gw-rev.js" --revert >/dev/null
  cmp -s "$WORK/gw-rev.js" "$base" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$app/dist/routers/userRoute.js" "$WORK/gw-twice.js"
  if python3 "$KIT/patch_gateway.py" "$WORK/gw-twice.js" --apply >/dev/null; then
    echo "   a second --apply was not refused - nothing changed"; return 1
  fi
  cmp -s "$WORK/gw-twice.js" "$app/dist/routers/userRoute.js" && echo "   a second --apply is refused and changes nothing" \
    || { echo "   a second --apply changed the file - nothing changed"; return 1; }
}

gw_live_check() {
  echo "== gateway: checks against the live files (read only)"
  echo "   markers in userRoute.js now: $(markers "$ROUTER" | tr '\n' ' ')"
  if grep -q "$MARK" "$ROUTER"; then
    echo "   userRoute.js: already patched"
  else
    python3 "$KIT/patch_gateway.py" "$ROUTER" --check
  fi
  if [ ! -f "$HELPER" ]; then echo "   mcm-campaign-session.js: not installed - --apply installs it"
  elif cmp -s "$KIT/mcm-campaign-session.js" "$HELPER"; then echo "   mcm-campaign-session.js: installed and up to date"
  else echo "   mcm-campaign-session.js: installed, differs from this kit - --apply replaces it"; fi
  echo "   $GW_SVC: $(pm2_field "$GW_SVC" status)"
  echo "   local POST $ROUTE without a token now: $(code_of "$GW_LOCAL$ROUTE") (404 before install, 401 after)"
  echo "   https://$API_HOST$ROUTE without a token now: $(code_of "https://$API_HOST$ROUTE")"
}

gw_rollback() {
  echo "== gateway: rollback"
  if ! grep -q "$MARK" "$ROUTER"; then
    echo "   userRoute.js does not carry $MARK - nothing to take out"
    if [ -f "$HELPER" ]; then cp -p "$HELPER" "$HELPER.bak-sessionmode-before-rollback-$STAMP"; rm -f "$HELPER"; echo "   removed the unused $HELPER"; fi
    return 0
  fi
  cp -p "$ROUTER" "$WORK/router-rb.js"
  if python3 "$KIT/patch_gateway.py" "$WORK/router-rb.js" --revert && node --check "$WORK/router-rb.js"; then
    cp -p "$ROUTER" "$ROUTER.bak-sessionmode-before-rollback-$STAMP"
    same_owner_install "$WORK/router-rb.js" "$ROUTER"
    echo "   took the 2 lines out (current file kept as $ROUTER.bak-sessionmode-before-rollback-$STAMP)"
  else
    local b later
    b=$(newest_backup_without_mark "$ROUTER") || { echo "   cannot take the lines out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$ROUTER" "$b")
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; fi
    cp -p "$ROUTER" "$ROUTER.bak-sessionmode-before-rollback-$STAMP"
    cp -p "$b" "$ROUTER"; node --check "$ROUTER"
    echo "   restored $b"
  fi
  if [ -f "$HELPER" ]; then cp -p "$HELPER" "$HELPER.bak-sessionmode-before-rollback-$STAMP"; rm -f "$HELPER"; fi
  if restart_ok "$GW_SVC" 4 && gw_healthy_removed; then
    echo "   gateway: $MARK rolled back"
    return 0
  fi
  echo "   $GW_SVC did not come back cleanly after the rollback - putting the patched files back"
  cp -p "$ROUTER.bak-sessionmode-before-rollback-$STAMP" "$ROUTER"
  [ -f "$HELPER.bak-sessionmode-before-rollback-$STAMP" ] && cp -p "$HELPER.bak-sessionmode-before-rollback-$STAMP" "$HELPER"
  restart_ok "$GW_SVC" 4 || true
  return 1
}

gw_apply() {
  echo "== gateway: install"
  local err size
  if grep -q "$MARK" "$ROUTER"; then
    if [ -f "$HELPER" ] && cmp -s "$KIT/mcm-campaign-session.js" "$HELPER"; then
      echo "   already patched and up to date"; gw_healthy_installed || true; return 0
    fi
    echo "   router already patched - refreshing mcm-campaign-session.js only"
    [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-sessionmode-$STAMP"
    same_owner_install "$KIT/mcm-campaign-session.js" "$HELPER.new" "$ROUTER"
    node --check "$HELPER.new" || { rm -f "$HELPER.new"; echo "   the new handler does not parse - nothing changed"; return 1; }
    mv -f "$HELPER.new" "$HELPER"
    if restart_ok "$GW_SVC" 4 && gw_healthy_installed; then return 0; fi
    echo "   restoring the previous handler"
    if [ -f "$HELPER.bak-sessionmode-$STAMP" ]; then cp -p "$HELPER.bak-sessionmode-$STAMP" "$HELPER"; fi
    restart_ok "$GW_SVC" 4 || true
    return 1
  fi
  cp -p "$ROUTER" "$ROUTER.bak-sessionmode-$STAMP"; echo "   backup: $ROUTER.bak-sessionmode-$STAMP"
  [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-sessionmode-$STAMP"
  cp -p "$ROUTER" "$WORK/router-live.js"
  run_patch "$KIT/patch_gateway.py" "$WORK/router-live.js" --apply || { echo "   the patcher refused the live router - nothing changed"; rm -f "$ROUTER.bak-sessionmode-$STAMP"; return 1; }
  node --check "$WORK/router-live.js" || { echo "   the patched router does not parse - nothing changed"; return 1; }
  same_owner_install "$KIT/mcm-campaign-session.js" "$HELPER" "$ROUTER"
  node --check "$HELPER" || { rm -f "$HELPER"; echo "   the handler does not parse - nothing changed"; return 1; }
  same_owner_install "$WORK/router-live.js" "$ROUTER"
  err=$(pm2_field "$GW_SVC" err); size=$(log_size "$err")
  if restart_ok "$GW_SVC" 4 && gw_healthy_installed; then
    if new_lines "$err" "$size" | grep -q "mcm-campaign-session"; then
      echo "   default-api logged an error naming the handler:"; new_lines "$err" "$size" | grep "mcm-campaign-session" | head -3 | sed 's/^/     /'
    else
      return 0
    fi
  fi
  echo "   $GW_SVC failed after the install - rolling the gateway back"
  new_lines "$err" "$size" | tail -6 | sed 's/^/     /'
  gw_rollback || true
  return 1
}

# ── dialplan ───────────────────────────────────────────────────────────────
real_errors() { new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; }

dp_signature() { # dir test [args]
  local dir=$1 test=$2 out rc=0; shift 2
  out=$(cd "$dir" && timeout 180 python3 -B "$test" "$@" 2>&1) || rc=$?
  printf 'exit=%s\n' "$rc"
  printf '%s\n' "$out" | grep -E '^(FAIL|ERROR):|^  FAIL ' | sort || true
}

dp_tests() {
  echo "== dialplan: tests (on copies; nothing live is touched)"
  local base="$DP" log="$WORK/dp-tests.log" d t name before after
  if grep -q "$MARK" "$DP"; then
    base=$(newest_backup_without_mark "$DP") || { echo "   live is patched and no pre-patch backup was found - tests need an unpatched copy"; return 1; }
    echo "   live is already patched; testing from $base"
  fi
  for d in before after; do
    mkdir -p "$WORK/$d"
    cp -a "$DP_APP"/*.py "$WORK/$d/"
    rm -f "$WORK/$d/campaign_session.py"
    cp -p "$base" "$WORK/$d/dialplan_service.py"
    [ -d "$DP_APP/templates" ] && cp -a "$DP_APP/templates" "$WORK/$d/" || true
  done
  run_patch "$KIT/patch_dialplan.py" "$WORK/after/dialplan_service.py" --apply || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  cp -p "$KIT/campaign_session.py" "$WORK/after/"
  python3 -m py_compile "$WORK/after/dialplan_service.py" "$WORK/after/campaign_session.py" \
    || { echo "   the patched copy does not compile - nothing changed"; return 1; }
  if (cd "$WORK/after" && timeout 120 python3 -B "$KIT/tests/campaign_session_test.py") >"$log" 2>&1; then
    echo "   campaign_session_test.py: $(grep -E '^Ran ' "$log") - $(tail -1 "$log")"
  else
    cp "$log" "$TMPROOT/mcm-session-mode-dp-tests-$STAMP.log"
    echo "   campaign_session_test.py FAILED - nothing changed. See $TMPROOT/mcm-session-mode-dp-tests-$STAMP.log"; return 1
  fi
  cp -p "$KIT/tests/dialplan_plan_test.py" "$WORK/after/mcm_session_plan_check.py"
  if (cd "$WORK/after" && timeout 120 python3 -B mcm_session_plan_check.py) >"$log" 2>&1; then
    echo "   dialplan_plan_test.py (patched person_call_plan): $(grep -E '^Ran ' "$log") - $(tail -1 "$log")"
  else
    cp "$log" "$TMPROOT/mcm-session-mode-dp-tests-$STAMP.log"
    echo "   dialplan_plan_test.py FAILED - nothing changed. See $TMPROOT/mcm-session-mode-dp-tests-$STAMP.log"; return 1
  fi
  rm -f "$WORK/after/mcm_session_plan_check.py"
  # The patch must change no other test's result (some fail today already;
  # what matters is that the set of failures is the same).
  for t in "$WORK/before"/*_test.py; do
    name=$(basename "$t")
    before=$(dp_signature "$WORK/before" "$name"); after=$(dp_signature "$WORK/after" "$name")
    if [ "$before" != "$after" ]; then
      echo "   $name: DIFFERENT after the patch - nothing changed"; diff <(echo "$before") <(echo "$after") || true; return 1
    fi
    if grep -q -- '"--plan"' "$t"; then
      before=$(dp_signature "$WORK/before" "$name" --plan); after=$(dp_signature "$WORK/after" "$name" --plan)
      if [ "$before" != "$after" ]; then
        echo "   $name --plan: DIFFERENT after the patch - nothing changed"; diff <(echo "$before") <(echo "$after") || true; return 1
      fi
      echo "   $name (+ --plan): unchanged ($(head -1 <<<"$after"))"
    else
      echo "   $name: unchanged ($(head -1 <<<"$after"))"
    fi
  done
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-rev.py"
  python3 "$KIT/patch_dialplan.py" "$WORK/dp-rev.py" --revert >/dev/null
  cmp -s "$WORK/dp-rev.py" "$base" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-twice.py"
  if python3 "$KIT/patch_dialplan.py" "$WORK/dp-twice.py" --apply >/dev/null; then
    echo "   a second --apply was not refused - nothing changed"; return 1
  fi
  cmp -s "$WORK/dp-twice.py" "$WORK/after/dialplan_service.py" && echo "   a second --apply is refused and changes nothing" \
    || { echo "   a second --apply changed the file - nothing changed"; return 1; }
}

dp_live_check() {
  echo "== dialplan: checks against the live files (read only)"
  if grep -q "$MARK" "$DP"; then
    echo "   dialplan_service.py: already patched"
  else
    python3 "$KIT/patch_dialplan.py" "$DP" --check
  fi
  if [ ! -f "$DP_MOD" ]; then echo "   campaign_session.py: not installed - --apply installs it"
  elif cmp -s "$KIT/campaign_session.py" "$DP_MOD"; then echo "   campaign_session.py: installed and up to date"
  else echo "   campaign_session.py: differs from this kit - --apply replaces it"; fi
  echo "   other patches in the live file: $(markers "$DP" | grep -v "^$MARK$" | tr '\n' ' ')"
  if curl -fsS -m 3 "$DP_URL/health" >/dev/null; then echo "   $DP_SVC answers on $DP_URL"; else echo "   WARNING: $DP_SVC does not answer on $DP_URL right now"; fi
}

dp_healthy() { # err size
  curl -fsS -m 3 "$DP_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  if real_errors "$1" "$2"; then echo "   $DP_SVC logged a Python error after the restart"; return 1; fi
  if new_lines "$1" "$2" | grep -q "campaign_session.py not loaded"; then echo "   the dialplan could not load campaign_session.py"; return 1; fi
  (cd "$DP_APP" && python3 -B -c "import campaign_session, sys; sys.exit(0 if campaign_session.MARK == '$MARK' else 1)") \
    || { echo "   campaign_session.py does not import from $DP_APP"; return 1; }
  echo "   $DP_SVC healthy; campaign_session.py imports from $DP_APP"
}

dp_rollback() {
  echo "== dialplan: rollback"
  local err size b later
  if ! grep -q "$MARK" "$DP"; then
    echo "   not patched - nothing to take out"
    [ -f "$DP_MOD" ] && { cp -p "$DP_MOD" "$DP_MOD.bak-sessionmode-before-rollback-$STAMP"; rm -f "$DP_MOD"; echo "   removed the unused $DP_MOD"; }
    return 0
  fi
  cp -p "$DP" "$WORK/dp-rb.py"
  if python3 "$KIT/patch_dialplan.py" "$WORK/dp-rb.py" --revert && python3 -m py_compile "$WORK/dp-rb.py"; then
    cp -p "$DP" "$DP.bak-sessionmode-before-rollback-$STAMP"
    same_owner_install "$WORK/dp-rb.py" "$DP"
    echo "   took the 2 edits out (current file kept as $DP.bak-sessionmode-before-rollback-$STAMP)"
  else
    b=$(newest_backup_without_mark "$DP") || { echo "   cannot take the edits out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$DP" "$b")
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; fi
    cp -p "$DP" "$DP.bak-sessionmode-before-rollback-$STAMP"; cp -p "$b" "$DP"; echo "   restored $b"
  fi
  [ -f "$DP_MOD" ] && { cp -p "$DP_MOD" "$DP_MOD.bak-sessionmode-before-rollback-$STAMP"; rm -f "$DP_MOD"; }
  err=$(pm2_field "$DP_SVC" err); size=$(log_size "$err")
  if restart_ok "$DP_SVC" 4 && curl -fsS -m 3 "$DP_URL/health" >/dev/null && ! real_errors "$err" "$size"; then
    echo "   dialplan: $MARK rolled back"
    return 0
  fi
  echo "   $DP_SVC did not come back cleanly after the rollback - putting the patched files back"
  new_lines "$err" "$size" | tail -5 | sed 's/^/     /'
  cp -p "$DP.bak-sessionmode-before-rollback-$STAMP" "$DP"
  [ -f "$DP_MOD.bak-sessionmode-before-rollback-$STAMP" ] && cp -p "$DP_MOD.bak-sessionmode-before-rollback-$STAMP" "$DP_MOD"
  restart_ok "$DP_SVC" 4 || true
  return 1
}

dp_apply() {
  echo "== dialplan: install"
  local err size
  if grep -q "$MARK" "$DP"; then
    if cmp -s "$KIT/campaign_session.py" "$DP_MOD"; then
      echo "   already patched and up to date"; curl -fsS -m 3 "$DP_URL/health" >/dev/null && echo "   $DP_SVC answers"; return 0
    fi
    echo "   already patched - refreshing campaign_session.py only"
    [ -f "$DP_MOD" ] && cp -p "$DP_MOD" "$DP_MOD.bak-sessionmode-$STAMP"
    same_owner_install "$KIT/campaign_session.py" "$DP_MOD" "$DP"
  else
    cp -p "$DP" "$DP.bak-sessionmode-$STAMP"; echo "   backup: $DP.bak-sessionmode-$STAMP"
    [ -f "$DP_MOD" ] && cp -p "$DP_MOD" "$DP_MOD.bak-sessionmode-$STAMP"
    cp -p "$DP" "$WORK/dp-live.py"
    run_patch "$KIT/patch_dialplan.py" "$WORK/dp-live.py" --apply || { echo "   the patcher refused the live file - nothing changed"; rm -f "$DP.bak-sessionmode-$STAMP"; return 1; }
    python3 -m py_compile "$WORK/dp-live.py" || { echo "   the patched file does not compile - nothing changed"; return 1; }
    same_owner_install "$KIT/campaign_session.py" "$DP_MOD" "$DP"
    python3 -m py_compile "$DP_MOD" || { rm -f "$DP_MOD"; echo "   campaign_session.py does not compile - nothing changed"; return 1; }
    same_owner_install "$WORK/dp-live.py" "$DP"
  fi
  echo "   calls up right now: $(docker exec mcm-freeswitch fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' || echo unknown)"
  err=$(pm2_field "$DP_SVC" err); size=$(log_size "$err")
  if restart_ok "$DP_SVC" 4 && dp_healthy "$err" "$size"; then
    return 0
  fi
  echo "   $DP_SVC failed after the install - restoring"
  new_lines "$err" "$size" | tail -8 | sed 's/^/     /'
  if [ -f "$DP.bak-sessionmode-$STAMP" ]; then
    dp_rollback || { cp -p "$DP.bak-sessionmode-$STAMP" "$DP"; rm -f "$DP_MOD"; restart_ok "$DP_SVC" 4 || true; }
  else
    if [ -f "$DP_MOD.bak-sessionmode-$STAMP" ]; then cp -p "$DP_MOD.bak-sessionmode-$STAMP" "$DP_MOD"; fi
    restart_ok "$DP_SVC" 4 || true
  fi
  return 1
}

# ── main ───────────────────────────────────────────────────────────────────
if [ "$MODE" = "--rollback" ]; then
  rc=0
  if [ $WANT_GW = 1 ]; then gw_rollback || rc=1; fi
  if [ $WANT_DP = 1 ]; then dp_rollback || rc=1; fi
  echo
  [ $rc = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback did not finish cleanly - read the lines above."
  exit $rc
fi

if [ $WANT_DP = 1 ]; then dp_tests || exit 1; fi
if [ $WANT_GW = 1 ]; then gw_tests || exit 1; fi
if [ $WANT_DP = 1 ]; then dp_live_check; fi
if [ $WANT_GW = 1 ]; then gw_live_check; fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply (both parts: dialplan first, then gateway)."
  exit 0
fi

# Apply: the dialplan first, so that by the time the portal sees 200 from the
# gateway, a Protected session already protects.
if [ $WANT_DP = 1 ]; then
  dp_apply || { echo; echo "Dialplan install failed and was undone; the gateway was not touched."; exit 1; }
fi
if [ $WANT_GW = 1 ]; then
  if ! gw_apply; then
    echo; echo "Gateway install failed and was undone."
    [ $WANT_DP = 1 ] && echo "The dialplan part stays installed (inert without the gateway). Undo it with: bash $0 --rollback dialplan"
    exit 1
  fi
fi
echo
echo "Done ($PARTS). Test it:"
echo "  1. As an agent, join a campaign and pick Protected (the portal calls $ROUTE)."
echo "     Check:  grep -a '$MARK' /root/.pm2/logs/$GW_SVC-out.log | tail -3"
echo "  2. From an outside phone (or another 695 tenant), dial that agent's own number:"
echo "     it goes to the agent's voicemail. Check:"
echo "     grep -a 'protected campaign session' /root/.pm2/logs/$DP_SVC-out.log | tail -3"
echo "  3. A colleague dialling the extension, a transfer, a priority caller and campaign"
echo "     calls still ring. Leave the campaign (or pick Blended): calls ring again."
echo "Undo: bash $0 --rollback [gateway|dialplan]"
