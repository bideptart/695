#!/usr/bin/env bash
#
# MCM_SMART_LISTS_V1 (19 Oct 2026) - Smart lists (Leads > "New smart list").
#
# Before: contact/group/add accepted groupMode "SMART" and any filterCriteria
# object and stored them, but nothing ever evaluated the criteria, so a smart
# list had no members. After: the rule is validated, and its members are
# MATERIALISED - the list's id is written to / removed from each matching
# contact's groupMeta, exactly the field a static list uses. Every reader that
# already understands lists (Leads list counts, contact/list?groupId, the
# contact-lead list, export, and campaign-api's lead assignment, which reads
# groupMeta straight from Mongo) works unchanged.
#
# Rule: filterCriteria = { match: "all"|"any", rules: [ {field, op, value} ] },
# at most 20 rules, unknown fields / operators refused with 422. Fields: name,
# phone_country_code, email_domain, company, city, state, zipcode, country,
# source, tag, consent, gender, created, created_days_ago, is_vip, is_dnc,
# is_blocked. (The contact model has no custom fields, so none are offered.)
# A list holds at most 50,000 people (more = 422 "Narrow the rule").
#
# Two parts:
#   contact   contact-api (/var/www/prod/contact-api/dist)
#             - dist/mcm-smart-lists.cjs                (new helper module)
#             - dist/src/index.js                       (1 edit in routes/api.ts,
#               after the contact/group/delete route: install line + 2 routes)
#             New: POST /api/v1/contact/group/smart/preview {type, filterCriteria}
#                  POST /api/v1/contact/group/smart/refresh {groupId}
#             Changed for groupMode SMART only: contact/group/add validates the
#             rule, saves through the original code, then writes membership.
#             Kept fresh: a read of one list (contact/list with groupId,
#             contact-lead/list, export) or of the company's lists (group/list)
#             refreshes a smart list older than 10 minutes, or one marked stale
#             by a contact write in this process (create / update / delete /
#             tag / phone / sync / CRM webhooks) and older than 1 minute; a read
#             waits at most 8 s. NOT hooked: CSV/XLSX uploads (processed by the
#             separate queue worker process) and campaign-api's direct reads -
#             those catch up on the next read or an explicit refresh.
#             pm2 restart contact-api.
#   gateway   default-api (/var/www/prod/default-api/dist)
#             - dist/routers/contactRoute.js            (1 edit after /group/delete:
#               forwarders POST /api/contact/group/smart/preview (AuthMiddleware)
#               and /refresh (AuthMiddleware + contact.action.edit, shadow mode))
#             pm2 restart default-api.
# Static lists, system lists (DEFAULT, HUBSPOT, ...) and every other route are
# unchanged (the tests run the original and the patched code side by side).
# Nothing in any database is written by this script; after --apply, contact-api
# writes groupMeta / smartRefreshedAt / smartStale / smartMatchCount for smart
# lists only (there are none today).
#
# Usage, as root (each restart takes a few seconds; a request arriving in
# those seconds may fail):
#   bash server/services-104/apply-smart-lists.sh                     # dry run, both parts
#   bash server/services-104/apply-smart-lists.sh --apply             # contact, then gateway
#   bash server/services-104/apply-smart-lists.sh --apply contact     # one part
#   bash server/services-104/apply-smart-lists.sh --rollback          # gateway, then contact
#   bash server/services-104/apply-smart-lists.sh --rollback gateway
#
# Rollback: takes out exactly this kit's edits (patcher --revert) and removes
# the helper; only when that is impossible does it restore this kit's newest
# backup without the marker, refusing when that would drop a later patch.
# Contacts keep the groupMeta entries of smart lists made while installed
# (they become ordinary static members of those lists).
# A rebuild of contact-api's or default-api's dist removes the patch: --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/smart-lists"
MARK=MCM_SMART_LISTS_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
API_HOST="${MCM_API_HOST:-695api.mycountrymobile.com}"

CA_APP=/var/www/prod/contact-api
CA_BUNDLE="$CA_APP/dist/src/index.js"
CA_HELPER="$CA_APP/dist/mcm-smart-lists.cjs"
CA_SVC=contact-api
CA_ROUTES="/api/v1/contact/group/smart/preview /api/v1/contact/group/smart/refresh"

GW_APP=/var/www/prod/default-api
GW_DIST="$GW_APP/dist"
GW_ROUTER="$GW_DIST/routers/contactRoute.js"
GW_SVC=default-api
GW_LOCAL=http://127.0.0.1:3000
GW_ROUTES="/api/contact/group/smart/preview /api/contact/group/smart/refresh"

MODE="${1:-}"
case "$MODE" in
  --apply|--rollback) shift ;;
  ""|contact|gateway) MODE="" ;;
  -h|--help) sed -n '2,72p' "$0"; exit 0 ;;
  *) echo "Usage: $0 [--apply|--rollback] [contact] [gateway]" >&2; exit 2 ;;
esac
PARTS="${*:-contact gateway}"
WANT_CA=0; WANT_GW=0
for p in $PARTS; do
  case "$p" in contact) WANT_CA=1 ;; gateway) WANT_GW=1 ;; *) echo "Unknown part: $p (contact|gateway)" >&2; exit 2 ;; esac
done

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ $WANT_CA = 0 ] || [ -f "$CA_BUNDLE" ] || { echo "No $CA_BUNDLE - is contact-api installed here?" >&2; exit 1; }
[ $WANT_GW = 0 ] || [ -f "$GW_ROUTER" ] || { echo "No $GW_ROUTER - is default-api installed here?" >&2; exit 1; }
for f in mcm-smart-lists.cjs patch_contact_api.py patch_gateway.py package.json \
         tests/harness.cjs tests/fake-db.cjs tests/rules.test.cjs tests/bundle.test.cjs tests/gateway.test.cjs; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done

TMPROOT="${TMPDIR:-/tmp}"
WORK=$(mktemp -d "$TMPROOT/mcm-smart-lists.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# ── shared helpers ─────────────────────────────────────────────────────────
pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path',''),'out':e.get('pm_out_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { if [ -n "$1" ] && [ -f "$1" ]; then stat -c %s "$1"; else echo 0; fi; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
markers() { grep -oE 'MCM_[A-Z0-9_]+_V[0-9]+' "$1" 2>/dev/null | sort -u || true; }
same_owner_install() { # src dest [ref] - keeps ref's mode/owner/group
  local src=$1 dest=$2 ref=${3:-$2}
  install -m "$(stat -c %a "$ref")" -o "$(stat -c %u "$ref")" -g "$(stat -c %g "$ref")" "$src" "$dest"
}
newest_backup_without_mark() { # file
  local f
  for f in $(ls -t "$1".bak-smartlists-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}
later_markers() { comm -23 <(markers "$1") <(markers "$2") | grep -v "^$MARK\$" || true; }
run_patch() { # cmd... -> indented output, fails when the patcher refuses
  local out rc=0
  out=$("$@" 2>&1) || rc=$?
  printf '%s\n' "$out" | sed 's/^ */   /'
  return $rc
}
code_of() { curl -s -o /dev/null -m 8 -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "$1" 2>/dev/null || true; }
wait_code() { # url want tries
  local url=$1 want=$2 tries=${3:-30} code=""
  for _ in $(seq 1 "$tries"); do
    code=$(code_of "$url")
    [ "$code" = "$want" ] && { echo "$code"; return 0; }
    sleep 1
  done
  echo "${code:-none}"; return 1
}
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
# contact-api's port, read quietly (never printed). contact-api answers 403 to
# any Host but "localhost" / 10.0.x (InternalServerCall), so the checks call it
# the way default-api does: http://localhost:<port>.
ca_local() { local port; port=$(sed -n 's/^PORT=//p' "$CA_APP/.env" 2>/dev/null | tr -d "\"' \r" | head -1); echo "http://localhost:${port:-0}"; }

# ── contact (contact-api) ─────────────────────────────────────────────────
ca_copy() { # dir bundle -> an app copy at dir/app with node_modules linked
  mkdir -p "$1/app/dist/src"
  ln -s "$CA_APP/node_modules" "$1/app/node_modules"
  cp -p "$2" "$1/app/dist/src/index.js"
}

ca_tests() {
  echo "== contact: tests (copies of contact-api's bundle, a fake database; nothing live is touched)"
  local base="$CA_BUNDLE" log="$WORK/ca-tests.log" env
  if grep -q "$MARK" "$CA_BUNDLE"; then
    base=$(newest_backup_without_mark "$CA_BUNDLE") || { echo "   live bundle is patched and no pre-patch backup was found - tests need an unpatched copy"; return 1; }
    echo "   live bundle is already patched; testing from $base"
  fi
  ca_copy "$WORK/ca" "$base"
  ca_copy "$WORK/ca-orig" "$base"
  mkdir -p "$WORK/ca-cwd"   # no .env here: the bundle's dotenv finds nothing
  cp -p "$KIT/mcm-smart-lists.cjs" "$WORK/ca/app/dist/mcm-smart-lists.cjs"
  run_patch python3 "$KIT/patch_contact_api.py" "$WORK/ca/app/dist/src/index.js" "$WORK/ca/app/dist/mcm-smart-lists.cjs" --apply \
    || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  node --check "$WORK/ca/app/dist/src/index.js" && node --check "$WORK/ca/app/dist/mcm-smart-lists.cjs" \
    || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  node "$KIT/tests/harness.cjs" "$WORK/ca/app/dist/src/index.js" "$WORK/ca/app/dist/src/harness.js"
  node "$KIT/tests/harness.cjs" "$base" "$WORK/ca-orig/app/dist/src/harness.js"
  env=(env -u DB_CONNECTION_STR -u TENANT_DB_HOST REDIS_ENABLED=false NATS_ENABLED=false MCM_APP_DIR="$WORK/ca/app" MCM_ORIG_APP_DIR="$WORK/ca-orig/app" MCM_HELPER="$WORK/ca/app/dist/mcm-smart-lists.cjs")
  if (cd "$WORK/ca-cwd" && "${env[@]}" timeout 120 node --test "$KIT/tests/rules.test.cjs") >"$log" 2>&1; then
    echo "   rules (validation + Mongo filters, sift): $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
  else
    cp "$log" "$TMPROOT/mcm-smart-lists-tests-$STAMP.log"
    echo "   rule tests FAILED - nothing changed. See $TMPROOT/mcm-smart-lists-tests-$STAMP.log"; return 1
  fi
  if (cd "$WORK/ca-cwd" && "${env[@]}" timeout 300 node --test "$KIT/tests/bundle.test.cjs") >"$log" 2>&1; then
    echo "   real routes/controller/repository, patched vs original (static lists identical, smart lists, 401s, cap): $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
  else
    cp "$log" "$TMPROOT/mcm-smart-lists-tests-$STAMP.log"
    echo "   bundle tests FAILED - nothing changed. See $TMPROOT/mcm-smart-lists-tests-$STAMP.log"; return 1
  fi
  cp -p "$WORK/ca/app/dist/src/index.js" "$WORK/ca-rev.js"
  python3 "$KIT/patch_contact_api.py" "$WORK/ca-rev.js" "$WORK/ca/app/dist/mcm-smart-lists.cjs" --revert >/dev/null
  cmp -s "$WORK/ca-rev.js" "$base" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$WORK/ca/app/dist/src/index.js" "$WORK/ca-twice.js"
  if python3 "$KIT/patch_contact_api.py" "$WORK/ca-twice.js" "$WORK/ca/app/dist/mcm-smart-lists.cjs" --apply >/dev/null; then
    echo "   a second --apply was not refused - nothing changed"; return 1
  fi
  cmp -s "$WORK/ca-twice.js" "$WORK/ca/app/dist/src/index.js" && echo "   a second --apply is refused and changes nothing" \
    || { echo "   a second --apply changed the file - nothing changed"; return 1; }
}

ca_live_check() {
  echo "== contact: checks against the live files (read only)"
  echo "   markers in the bundle now: $(markers "$CA_BUNDLE" | tr '\n' ' ')"
  if grep -q "$MARK" "$CA_BUNDLE"; then
    echo "   dist/src/index.js: already patched"
  else
    run_patch python3 "$KIT/patch_contact_api.py" "$CA_BUNDLE" "$CA_HELPER" --check || return 1
  fi
  if [ ! -f "$CA_HELPER" ]; then echo "   mcm-smart-lists.cjs: not installed - --apply installs it"
  elif cmp -s "$KIT/mcm-smart-lists.cjs" "$CA_HELPER"; then echo "   mcm-smart-lists.cjs: installed and up to date"
  else echo "   mcm-smart-lists.cjs: installed, differs from this kit - --apply replaces it"; fi
  echo "   $CA_SVC: $(pm2_field "$CA_SVC" status)"
  local r base; base=$(ca_local)
  for r in $CA_ROUTES; do echo "   local contact-api POST $r without headers now: $(code_of "$base$r") (404 before install, 401 after)"; done
}

ca_healthy() { # out-log size err-log size  -> online, DB connected, kit loaded, routes 401
  local out=$1 osize=$2 err=$3 esize=$4 r code base i
  base=$(ca_local)
  for i in $(seq 1 30); do
    new_lines "$out" "$osize" | grep -q "MongoDB main base connection established" && break
    sleep 1
  done
  if ! new_lines "$out" "$osize" | grep -q "MongoDB main base connection established"; then
    echo "   contact-api did not log 'MongoDB main base connection established' within 30 s"; return 1
  fi
  echo "   MongoDB connected (contact-api logged it after the restart)"
  if [ -f "$CA_HELPER" ]; then
    new_lines "$out" "$osize" | grep -q "\[$MARK\] installed" || { echo "   the kit did not log '[$MARK] installed'"; return 1; }
    echo "   $(new_lines "$out" "$osize" | grep -a "\[$MARK\] installed" | tail -1 | sed 's/^.*\[/[/')"
  fi
  if new_lines "$err" "$esize" | grep -qE "Startup failed|mcm-smart-lists|$MARK"; then
    echo "   contact-api logged an error after the restart:"; new_lines "$err" "$esize" | grep -E "Startup failed|mcm-smart-lists|$MARK" | head -3 | sed 's/^/     /'
    return 1
  fi
  code=$(wait_code "$base/api/v1/contact/group/list" 401 20) || { echo "   local POST contact/group/list without headers: $code (want 401)"; return 1; }
  echo "   local POST contact/group/list without headers: $code (existing route still answers)"
  return 0
}

ca_routes_installed() {
  local r code base; base=$(ca_local)
  for r in $CA_ROUTES; do
    code=$(wait_code "$base$r" 401 10) || { echo "   local contact-api POST $r without headers: $code (want 401, not 404)"; return 1; }
    echo "   local contact-api POST $r without headers: $code"
  done
}

ca_routes_removed() {
  local r code base; base=$(ca_local)
  for r in $CA_ROUTES; do
    code=$(code_of "$base$r"); echo "   local contact-api POST $r: $code (404 = route gone)"
    [ "$code" = 404 ] || return 1
  done
}

ca_rollback() {
  echo "== contact: rollback"
  local out osize err esize b later
  if ! grep -q "$MARK" "$CA_BUNDLE"; then
    echo "   the bundle does not carry $MARK - nothing to take out"
    if [ -f "$CA_HELPER" ]; then cp -p "$CA_HELPER" "$CA_HELPER.bak-smartlists-before-rollback-$STAMP"; rm -f "$CA_HELPER"; echo "   removed the unused $CA_HELPER"; fi
    return 0
  fi
  cp -p "$CA_BUNDLE" "$WORK/ca-rb.js"
  if python3 "$KIT/patch_contact_api.py" "$WORK/ca-rb.js" "$CA_HELPER" --revert >/dev/null && node --check "$WORK/ca-rb.js" && ! grep -q "$MARK" "$WORK/ca-rb.js"; then
    cp -p "$CA_BUNDLE" "$CA_BUNDLE.bak-smartlists-before-rollback-$STAMP"
    same_owner_install "$WORK/ca-rb.js" "$CA_BUNDLE"
    echo "   took the edit out (current bundle kept as $CA_BUNDLE.bak-smartlists-before-rollback-$STAMP)"
  else
    b=$(newest_backup_without_mark "$CA_BUNDLE") || { echo "   cannot take the edit out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$CA_BUNDLE" "$b")
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; fi
    cp -p "$CA_BUNDLE" "$CA_BUNDLE.bak-smartlists-before-rollback-$STAMP"
    cp -p "$b" "$CA_BUNDLE"; node --check "$CA_BUNDLE"
    echo "   restored $b"
  fi
  if [ -f "$CA_HELPER" ]; then cp -p "$CA_HELPER" "$CA_HELPER.bak-smartlists-before-rollback-$STAMP"; rm -f "$CA_HELPER"; fi
  out=$(pm2_field "$CA_SVC" out); osize=$(log_size "$out"); err=$(pm2_field "$CA_SVC" err); esize=$(log_size "$err")
  if restart_ok "$CA_SVC" 5 && ca_healthy "$out" "$osize" "$err" "$esize" && ca_routes_removed; then
    echo "   contact: $MARK rolled back"
    return 0
  fi
  echo "   $CA_SVC did not come back cleanly after the rollback - putting the patched files back"
  cp -p "$CA_BUNDLE.bak-smartlists-before-rollback-$STAMP" "$CA_BUNDLE"
  [ -f "$CA_HELPER.bak-smartlists-before-rollback-$STAMP" ] && cp -p "$CA_HELPER.bak-smartlists-before-rollback-$STAMP" "$CA_HELPER"
  restart_ok "$CA_SVC" 5 || true
  return 1
}

ca_apply() {
  echo "== contact: install"
  local out osize err esize
  if grep -q "$MARK" "$CA_BUNDLE"; then
    if [ -f "$CA_HELPER" ] && cmp -s "$KIT/mcm-smart-lists.cjs" "$CA_HELPER"; then
      echo "   already patched and up to date"; ca_routes_installed || true; return 0
    fi
    echo "   bundle already patched - refreshing mcm-smart-lists.cjs only"
    [ -f "$CA_HELPER" ] && cp -p "$CA_HELPER" "$CA_HELPER.bak-smartlists-$STAMP"
    same_owner_install "$KIT/mcm-smart-lists.cjs" "$CA_HELPER.new" "$CA_BUNDLE"
    node --check "$CA_HELPER.new" || { rm -f "$CA_HELPER.new"; echo "   the new helper does not parse - nothing changed"; return 1; }
    mv -f "$CA_HELPER.new" "$CA_HELPER"
    out=$(pm2_field "$CA_SVC" out); osize=$(log_size "$out"); err=$(pm2_field "$CA_SVC" err); esize=$(log_size "$err")
    if restart_ok "$CA_SVC" 5 && ca_healthy "$out" "$osize" "$err" "$esize" && ca_routes_installed; then return 0; fi
    echo "   restoring the previous helper"
    [ -f "$CA_HELPER.bak-smartlists-$STAMP" ] && cp -p "$CA_HELPER.bak-smartlists-$STAMP" "$CA_HELPER"
    restart_ok "$CA_SVC" 5 || true
    return 1
  fi
  cp -p "$CA_BUNDLE" "$CA_BUNDLE.bak-smartlists-$STAMP"; echo "   backup: $CA_BUNDLE.bak-smartlists-$STAMP"
  [ -f "$CA_HELPER" ] && cp -p "$CA_HELPER" "$CA_HELPER.bak-smartlists-$STAMP"
  cp -p "$CA_BUNDLE" "$WORK/ca-live.js"
  run_patch python3 "$KIT/patch_contact_api.py" "$WORK/ca-live.js" "$CA_HELPER" --apply \
    || { echo "   the patcher refused the live bundle - nothing changed"; rm -f "$CA_BUNDLE.bak-smartlists-$STAMP"; return 1; }
  node --check "$WORK/ca-live.js" || { echo "   the patched bundle does not parse - nothing changed"; return 1; }
  same_owner_install "$KIT/mcm-smart-lists.cjs" "$CA_HELPER" "$CA_BUNDLE"
  (cd "$CA_APP" && node -e "require('$CA_HELPER')") || { rm -f "$CA_HELPER"; echo "   the helper does not load from $CA_APP - nothing changed"; return 1; }
  same_owner_install "$WORK/ca-live.js" "$CA_BUNDLE"
  out=$(pm2_field "$CA_SVC" out); osize=$(log_size "$out"); err=$(pm2_field "$CA_SVC" err); esize=$(log_size "$err")
  if restart_ok "$CA_SVC" 5 && ca_healthy "$out" "$osize" "$err" "$esize" && ca_routes_installed; then
    return 0
  fi
  echo "   $CA_SVC failed after the install - rolling contact-api back"
  new_lines "$err" "$esize" | tail -6 | sed 's/^/     /'
  ca_rollback || { cp -p "$CA_BUNDLE.bak-smartlists-$STAMP" "$CA_BUNDLE"; rm -f "$CA_HELPER"; restart_ok "$CA_SVC" 5 || true; }
  return 1
}

# ── gateway (default-api) ─────────────────────────────────────────────────
gw_tests() {
  echo "== gateway: tests (on a copy of default-api/dist; nothing live is touched)"
  local base="$GW_ROUTER" app="$WORK/gw/app" log="$WORK/gw-tests.log"
  if grep -q "$MARK" "$GW_ROUTER"; then
    base=$(newest_backup_without_mark "$GW_ROUTER") || { echo "   live router is patched and no pre-patch backup was found - tests need an unpatched copy"; return 1; }
    echo "   live router is already patched; testing from $base"
  fi
  mkdir -p "$app"
  cp -a "$GW_DIST" "$app/dist"
  ln -s "$GW_APP/node_modules" "$app/node_modules"
  [ -d "$GW_APP/vendor" ] && ln -s "$GW_APP/vendor" "$app/vendor"
  cp -p "$base" "$app/dist/routers/contactRoute.js"
  run_patch python3 "$KIT/patch_gateway.py" "$app/dist/routers/contactRoute.js" --apply || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  node --check "$app/dist/routers/contactRoute.js" || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  if MCM_GW_APP_DIR="$app" timeout 180 node --test "$KIT/tests/gateway.test.cjs" >"$log" 2>&1; then
    echo "   patched router (express; auth first; forwarders; no token -> 401): $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
  else
    cp "$log" "$TMPROOT/mcm-smart-lists-gw-tests-$STAMP.log"
    echo "   gateway tests FAILED - nothing changed. See $TMPROOT/mcm-smart-lists-gw-tests-$STAMP.log"; return 1
  fi
  cp -p "$app/dist/routers/contactRoute.js" "$WORK/gw-rev.js"
  python3 "$KIT/patch_gateway.py" "$WORK/gw-rev.js" --revert >/dev/null
  cmp -s "$WORK/gw-rev.js" "$base" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$app/dist/routers/contactRoute.js" "$WORK/gw-twice.js"
  if python3 "$KIT/patch_gateway.py" "$WORK/gw-twice.js" --apply >/dev/null; then
    echo "   a second --apply was not refused - nothing changed"; return 1
  fi
  cmp -s "$WORK/gw-twice.js" "$app/dist/routers/contactRoute.js" && echo "   a second --apply is refused and changes nothing" \
    || { echo "   a second --apply changed the file - nothing changed"; return 1; }
}

gw_live_check() {
  echo "== gateway: checks against the live files (read only)"
  echo "   markers in contactRoute.js now: $(markers "$GW_ROUTER" | tr '\n' ' ')"
  if grep -q "$MARK" "$GW_ROUTER"; then
    echo "   contactRoute.js: already patched"
  else
    run_patch python3 "$KIT/patch_gateway.py" "$GW_ROUTER" --check || return 1
  fi
  echo "   $GW_SVC: $(pm2_field "$GW_SVC" status)"
  local r
  for r in $GW_ROUTES; do
    echo "   local POST $r without a token now: $(code_of "$GW_LOCAL$r") (404 before install, 401 after)"
    echo "   https://$API_HOST$r without a token now: $(code_of "https://$API_HOST$r")"
  done
}

gw_healthy_installed() {
  local code r
  code=$(wait_code "$GW_LOCAL/api/contact/group/list" 401 30) || { echo "   local POST /api/contact/group/list without a token: $code (want 401)"; return 1; }
  echo "   local POST /api/contact/group/list without a token: $code (existing route still answers)"
  for r in $GW_ROUTES; do
    code=$(wait_code "$GW_LOCAL$r" 401 10) || { echo "   local POST $r without a token: $code (want 401)"; return 1; }
    echo "   local POST $r without a token: $code"
    code=$(wait_code "https://$API_HOST$r" 401 5) || { echo "   https://$API_HOST$r without a token: $code (want 401, not 404)"; return 1; }
    echo "   https://$API_HOST$r without a token: $code (through nginx)"
  done
}

gw_healthy_removed() {
  local code r
  code=$(wait_code "$GW_LOCAL/api/contact/group/list" 401 30) || { echo "   local group/list: $code (want 401)"; return 1; }
  for r in $GW_ROUTES; do
    code=$(code_of "$GW_LOCAL$r"); echo "   local POST $r: $code (404 = route gone)"
    [ "$code" = 404 ] || return 1
  done
}

gw_rollback() {
  echo "== gateway: rollback"
  local b later
  if ! grep -q "$MARK" "$GW_ROUTER"; then
    echo "   contactRoute.js does not carry $MARK - nothing to take out"; return 0
  fi
  cp -p "$GW_ROUTER" "$WORK/gw-rb.js"
  if python3 "$KIT/patch_gateway.py" "$WORK/gw-rb.js" --revert >/dev/null && node --check "$WORK/gw-rb.js"; then
    cp -p "$GW_ROUTER" "$GW_ROUTER.bak-smartlists-before-rollback-$STAMP"
    same_owner_install "$WORK/gw-rb.js" "$GW_ROUTER"
    echo "   took the forwarders out (current file kept as $GW_ROUTER.bak-smartlists-before-rollback-$STAMP)"
  else
    b=$(newest_backup_without_mark "$GW_ROUTER") || { echo "   cannot take the lines out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$GW_ROUTER" "$b")
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; fi
    cp -p "$GW_ROUTER" "$GW_ROUTER.bak-smartlists-before-rollback-$STAMP"
    cp -p "$b" "$GW_ROUTER"; node --check "$GW_ROUTER"
    echo "   restored $b"
  fi
  if restart_ok "$GW_SVC" 4 && gw_healthy_removed; then
    echo "   gateway: $MARK rolled back"
    return 0
  fi
  echo "   $GW_SVC did not come back cleanly after the rollback - putting the patched file back"
  cp -p "$GW_ROUTER.bak-smartlists-before-rollback-$STAMP" "$GW_ROUTER"
  restart_ok "$GW_SVC" 4 || true
  return 1
}

gw_apply() {
  echo "== gateway: install"
  local err size
  if grep -q "$MARK" "$GW_ROUTER"; then
    echo "   already patched"; gw_healthy_installed || true; return 0
  fi
  cp -p "$GW_ROUTER" "$GW_ROUTER.bak-smartlists-$STAMP"; echo "   backup: $GW_ROUTER.bak-smartlists-$STAMP"
  cp -p "$GW_ROUTER" "$WORK/gw-live.js"
  run_patch python3 "$KIT/patch_gateway.py" "$WORK/gw-live.js" --apply || { echo "   the patcher refused the live router - nothing changed"; rm -f "$GW_ROUTER.bak-smartlists-$STAMP"; return 1; }
  node --check "$WORK/gw-live.js" || { echo "   the patched router does not parse - nothing changed"; return 1; }
  same_owner_install "$WORK/gw-live.js" "$GW_ROUTER"
  err=$(pm2_field "$GW_SVC" err); size=$(log_size "$err")
  if restart_ok "$GW_SVC" 4 && gw_healthy_installed; then
    if new_lines "$err" "$size" | grep -q "contactRoute"; then
      echo "   default-api logged an error naming contactRoute:"; new_lines "$err" "$size" | grep "contactRoute" | head -3 | sed 's/^/     /'
    else
      return 0
    fi
  fi
  echo "   $GW_SVC failed after the install - rolling the gateway back"
  new_lines "$err" "$size" | tail -6 | sed 's/^/     /'
  gw_rollback || { cp -p "$GW_ROUTER.bak-smartlists-$STAMP" "$GW_ROUTER"; restart_ok "$GW_SVC" 4 || true; }
  return 1
}

# ── main ───────────────────────────────────────────────────────────────────
if [ "$MODE" = "--rollback" ]; then
  rc=0
  if [ $WANT_GW = 1 ]; then gw_rollback || rc=1; fi
  if [ $WANT_CA = 1 ]; then ca_rollback || rc=1; fi
  echo
  [ $rc = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback did not finish cleanly - read the lines above."
  exit $rc
fi

if [ $WANT_CA = 1 ]; then ca_tests || exit 1; fi
if [ $WANT_GW = 1 ]; then gw_tests || exit 1; fi
if [ $WANT_CA = 1 ]; then ca_live_check || exit 1; fi
if [ $WANT_GW = 1 ]; then gw_live_check || exit 1; fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply (both parts: contact first, then gateway)."
  exit 0
fi

# contact-api first, so that by the time the gateway forwards, the routes exist.
if [ $WANT_CA = 1 ]; then
  ca_apply || { echo; echo "contact-api install failed and was undone; the gateway was not touched."; exit 1; }
fi
if [ $WANT_GW = 1 ]; then
  if ! gw_apply; then
    echo; echo "Gateway install failed and was undone."
    [ $WANT_CA = 1 ] && echo "The contact-api part stays installed (smart lists save and refresh; preview/refresh are not reachable from the portal). Undo it with: bash $0 --rollback contact"
    exit 1
  fi
fi
echo
echo "Done ($PARTS). Test it (as a company admin in the portal, or with a token):"
echo "  1. POST https://$API_HOST/api/contact/group/smart/preview"
echo "       {\"type\":\"LEAD\",\"filterCriteria\":{\"match\":\"all\",\"rules\":[{\"field\":\"city\",\"op\":\"eq\",\"value\":\"London\"}]}}"
echo "     -> {success, data:{count, cap, tooMany, sample:[{_id,name,phone(masked),type}]}}"
echo "  2. POST https://$API_HOST/api/contact/group/upsert  {groupName, type:\"LEAD\", groupMode:\"SMART\", filterCriteria}"
echo "     -> data.smart = {added, removed, total}; the list shows those people in Leads and in the campaign wizard."
echo "  3. POST https://$API_HOST/api/contact/group/smart/refresh {groupId} -> {groupId, added, removed, total, refreshedAt}"
echo "  Logs: grep -a '$MARK' /root/.pm2/logs/$CA_SVC-out.log | tail -5"
echo "Undo: bash $0 --rollback [contact|gateway]"
