#!/usr/bin/env bash
#
# MCM_CAMPAIGN_TEAM_LEADS_V1 (19 Oct 2026) - change a campaign's team without
# re-saving the campaign, act on leads from the Leads page, keep an import
# history, and count the leads the dialler holds back for compliance. In
# campaign-api, contact-api's upload worker, and the gateway.
#
# What was wrong (read from the live bundles, 19 Oct 2026):
#   - The only way to change a team was campaign/upsert, which deletes and
#     re-inserts every queue Agent row (each member's duty reset to Available,
#     so somebody on a break was put back on duty) and re-runs lead assignment.
#   - Nothing could reset a lead's attempts, give it an owner, book a callback
#     without a call, hand one chosen lead to an agent, or say per contact where
#     it stands in a campaign - the Leads page buttons say "not live yet".
#   - No upload left a record: the Leads page had no import history.
#   - The dialler held leads back (calling hours, no consent, do-not-call) and
#     only wrote it on the lead; nothing counted it for the compliance report.
#
# What it does:
#   campaign-api (12 edits in 5 modules + helper dist/mcm-campaign-team-leads.cjs)
#     routes (all POST under /api/v1/campaign/, campaign-api's own Auth, company-scoped;
#     owners / supervisors = ADMIN, SUPER-ADMIN, MANAGER, SUB-ADMIN):
#       members/update {campaignId, add:[member], remove:[user_uuid]}   owner/supervisor
#       members/move   {fromCampaignId, toCampaignId, user_uuid}        owner/supervisor
#       members/join-self {campaignId}                                  owner/supervisor
#         campaign.members + queue.members + one Agent row + one Tier row per person,
#         shaped as campaignUpsert builds them; nobody else's seat is touched; no
#         lead re-assignment. A new seat takes the person's duty (On Break / Logged
#         Out) when none of their other seats is on duty. Removing: their Preview
#         holds go back to the pool, a lead IN_PROCESS under them for 10+ minutes
#         goes back to SCHEDULED (a fresher one is a call in progress: left), the
#         callbacks they own in that campaign go to the team, they leave the join
#         roster (as the DELETE event does) and open screens are told. Allowed
#         while PROCESSING. A failure part-way undoes that person's steps; a move
#         adds first and takes the new seat back off if the removal fails.
#       lead/reset-attempts {campaignId?, contactIds?|phones?}           owner/supervisor
#       lead/assign {campaignId, contactIds, user_uuid|extension|clear}  owner/supervisor
#       lead/callback {campaignId, contactId|campaignNumberId, at, owner} owner/supervisor
#       lead/call-now {campaignId, contactId|campaignNumberId}           owner/supervisor
#       lead/campaign-state {campaignId?, contactIds}    + agents, for their own campaigns
#       import/list {page, limit, source?}                              owner/supervisor
#       dnc/prevented-today {timezone?}                                 owner/supervisor
#     lead/upload (LeadRepository.processLeadFile) writes one import_log row.
#     compliance/report gains totals.outsideHours / heldNoConsent / dncBlocked,
#       byCampaign and skipsByDay (every field it had is unchanged).
#     The dialler (claimLeads: do-not-call, no consent, calling hours) and the
#       Preview hand-out (do-not-call, calling hours, consent - sampled every 10
#       min) count each held lead once per reason per campaign day:
#       compliance_skips (unique, TTL 40 days) + compliance_counters ($inc).
#       Fire-and-forget, inside try/catch: the dialler never waits for or sees it.
#   contact-api upload WORKER (dist/src/queues/workers/index.js, 2 edits + the
#     same helper file at contact-api/dist/): the Leads page's contact/upload
#     writes one import_log row per file (the file is read there, not in index.js).
#   gateway (default-api campaignRoute.js): forwards the ten routes above.
#
# What --apply changes (everything backed up first; no database writes by this script):
#   - /var/www/prod/campaign-api/dist/mcm-campaign-team-leads.cjs          (new helper)
#   - /var/www/prod/campaign-api/dist/src/index.js                         (12 edits)
#   - /var/www/prod/contact-api/dist/mcm-campaign-team-leads.cjs           (same helper)
#   - /var/www/prod/contact-api/dist/src/queues/workers/index.js           (2 edits)
#   - /var/www/prod/default-api/dist/routers/campaignRoute.js              (1 insertion)
#   - pm2 restart campaign-api, contact-api (its worker restarts with it), default-api
#     (each only if its part was patched now)
# New collections in the MAIN database on first use: compliance_skips,
# compliance_counters, import_log, with these indexes (created by the helper on
# first use): compliance_skips {campaignId,leadId,day,reason} unique and {at}
# TTL 40 days and {company_uuid,reason,at}; compliance_counters
# {company_uuid,campaignId,day} unique and {company_uuid,day}; import_log
# {company_uuid,at}.
#
# Usage, as root, ideally when no campaign call is in progress and no list is
# being uploaded (the dialler rebuilds its live board on restart; an upload in
# the worker is picked up again by its queue; each restart takes seconds):
#   bash server/services-104/apply-campaign-team-leads.sh                      # dry run: tests + checks
#   bash server/services-104/apply-campaign-team-leads.sh --apply              # all three parts
#   bash server/services-104/apply-campaign-team-leads.sh --apply bundle       # campaign-api only
#   bash server/services-104/apply-campaign-team-leads.sh --rollback           # all three parts
#   parts: bundle contact gateway
#
# Order with the other kits on these files:
#   - MCM_CAMPAIGN_RULES_V1 (apply-campaign-rules.sh, same bundle and gateway):
#     none of these anchors overlaps its anchors; apply and roll back the two in
#     ANY order (all four orders proved on copies of the live files in
#     test/orders.test.cjs, and each kit's tests pass with the other underneath).
#   - MCM_DIALER_READY_AGENTS_V1 and MCM_CAMPAIGN_TARGETED_V1 (dialer part) revert
#     by edit: any order (proved in test/orders.test.cjs).
#   - apply-campaign-callbacks.sh, apply-script-answers.sh,
#     apply-script-answers-report.sh and apply-dialer-live-phone.sh roll back by
#     RESTORING a backup taken before them, which would drop this patch (bundle
#     and, for callbacks / answers-report, the gateway). Roll THIS one back first
#     (or re-run this --apply after rolling an older one back).
#
# A rebuild of campaign-api's, contact-api's or default-api's dist removes the
# patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/campaign-team-leads"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-campaign-team-leads.cjs"
CAPP=/var/www/prod/contact-api
WORKER="$CAPP/dist/src/queues/workers/index.js"
CHELPER="$CAPP/dist/mcm-campaign-team-leads.cjs"
GW=/var/www/prod/default-api/dist/routers/campaignRoute.js
MARK=MCM_CAMPAIGN_TEAM_LEADS_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"
shift || true
PARTS="${*:-bundle contact gateway}"
ROUTES="members/update members/move members/join-self lead/reset-attempts lead/assign lead/callback lead/call-now lead/campaign-state import/list dnc/prevented-today"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback] [bundle] [contact] [gateway]" >&2; exit 2;; esac
for p in $PARTS; do case "$p" in bundle|contact|gateway) ;; *) echo "Unknown part: $p (bundle, contact, gateway)" >&2; exit 2;; esac; done
want() { case " $PARTS " in *" $1 "*) return 0;; *) return 1;; esac; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }
[ -f "$WORKER" ] || { echo "No $WORKER - is contact-api installed here?" >&2; exit 1; }
[ -f "$GW" ] || { echo "No $GW - is default-api installed here?" >&2; exit 1; }

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env'].get('$2','') for p in json.load(sys.stdin) if p['name']=='$1'][0])"
}
online() { pm2_field "$1" status; }
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }
worker_pid() { pgrep -f "node .*$WORKER" | head -1 || true; }
CPORT=$(grep -E '^PORT=' "$APP/.env" 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
CPORT=${CPORT:-3008}
GPORT=$(grep -E '^PORT=' /var/www/prod/default-api/.env 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
GPORT=${GPORT:-3000}

# campaign-api: online, the Main DB connected after this restart, the helper
# loaded (no "routes not registered" line), the new routes there: no sign-in
# -> 401 (not 404); an agent may not change a team (403); import/list and
# dnc/prevented-today answer for a made-up company (read-only, main database).
restart_campaign_api() {
  local out err osize esize code new
  out=$(pm2_field campaign-api pm_out_log_path || true)
  err=$(pm2_field campaign-api pm_err_log_path || true)
  osize=0; [ -n "$out" ] && [ -f "$out" ] && osize=$(stat -c %s "$out")
  esize=0; [ -n "$err" ] && [ -f "$err" ] && esize=$(stat -c %s "$err")
  pm2 restart campaign-api >/dev/null
  for _ in $(seq 1 20); do
    sleep 2
    [ -n "$out" ] && [ -f "$out" ] && tail -c +"$((osize + 1))" "$out" 2>/dev/null | grep -q "Main DB connected" && break
  done
  sleep 3
  STATUS=$(online campaign-api)
  echo "   campaign-api: $STATUS"
  [ "$STATUS" = "online" ] || return 1
  if [ -n "$out" ] && [ -f "$out" ]; then
    if tail -c +"$((osize + 1))" "$out" 2>/dev/null | grep -q "Main DB connected"; then
      echo "   Main DB connected (after this restart)"
    else
      echo "   Main DB connected NOT seen in $out after the restart"; return 1
    fi
  fi
  if [ -n "$err" ] && [ -f "$err" ] && tail -c +"$((esize + 1))" "$err" 2>/dev/null | grep -q "\[$MARK\] routes not registered"; then
    echo "   the helper did not load:"; tail -c +"$((esize + 1))" "$err" | grep "\[$MARK\]" | tail -3 | sed 's/^/      /'; return 1
  fi
  for r in $ROUTES; do
    code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$CPORT/api/v1/campaign/$r" -H 'Content-Type: application/json' -d '{}' || true)
    [ "$code" = "401" ] || { echo "   campaign-api $r, no sign-in -> $code (expected 401)"; return 1; }
  done
  echo "   campaign-api: the 10 routes answer 401 without sign-in"
  local A=(-H 'Content-Type: application/json' -H 'x-db-name: mcm_kit_probe' -H 'x-user-company_uuid: mcm-kit-probe' -H 'x-user-user_uuid: mcm-kit-probe' -H 'x-user-role: AGENT')
  local S=(-H 'Content-Type: application/json' -H 'x-db-name: mcm_kit_probe' -H 'x-user-company_uuid: mcm-kit-probe' -H 'x-user-user_uuid: mcm-kit-probe' -H 'x-user-role: MANAGER')
  code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$CPORT/api/v1/campaign/members/update" "${A[@]}" -d '{}' || true)
  echo "   campaign-api members/update as an agent -> $code"
  [ "$code" = "403" ] || return 1
  for r in import/list dnc/prevented-today; do
    new=$(curl -s -m 10 -X POST "http://127.0.0.1:$CPORT/api/v1/campaign/$r" "${S[@]}" -d '{}' || true)
    echo "   campaign-api $r (made-up company) -> $(echo "$new" | head -c 160)"
    echo "$new" | grep -q '"success":true' || return 1
  done
  return 0
}

# contact-api: online, and its upload worker running again as a NEW process
# that is still up a few seconds later (a syntax error would have killed it).
restart_contact_api() {
  local before after
  before=$(worker_pid)
  pm2 restart contact-api >/dev/null
  for _ in $(seq 1 15); do
    sleep 2
    after=$(worker_pid)
    [ -n "$after" ] && [ "$after" != "$before" ] && break
  done
  sleep 6
  STATUS=$(online contact-api)
  echo "   contact-api: $STATUS"
  [ "$STATUS" = "online" ] || return 1
  after=$(worker_pid)
  if [ -z "$before" ]; then
    echo "   no upload worker was running before (Redis off?) - nothing more to check"
    return 0
  fi
  if [ -z "$after" ] || [ "$after" = "$before" ]; then
    echo "   the upload worker did not come back as a new process"; return 1
  fi
  echo "   upload worker running again (pid $before -> $after)"
  if kill -0 "$before" 2>/dev/null; then
    echo "   the old worker (pid $before, old code) outlived the restart - stopping it"
    kill "$before" 2>/dev/null || true
    sleep 2
    kill -0 "$before" 2>/dev/null && { echo "   pid $before is still running - stop it by hand"; return 1; }
  fi
  ( cd "$CAPP" && node -e "require('$CHELPER')" ) || { echo "   the helper does not load from contact-api"; return 1; }
  return 0
}

restart_gateway() {
  local code
  pm2 restart default-api >/dev/null
  sleep 8
  STATUS=$(online default-api)
  echo "   default-api: $STATUS"
  [ "$STATUS" = "online" ] || return 1
  for r in $ROUTES; do
    code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$GPORT/api/campaign/$r" -H 'Content-Type: application/json' -d '{}' || true)
    [ "$code" = "401" ] || { echo "   gateway /api/campaign/$r, no sign-in -> $code (expected 401)"; return 1; }
  done
  echo "   gateway: the 10 routes answer 401 without sign-in"
  return 0
}

# Take a part's edits out: exactly (revert), else from this kit's own backup -
# refusing when that backup would also drop a patch applied after this one.
# rollback_file <file> <label> <revert command...>
rollback_file() {
  local file="$1" label="$2"; shift 2
  if ! grep -q "$MARK" "$file"; then echo "   $label: does not carry $MARK"; return 0; fi
  local TMP B LATER
  TMP=$(mktemp -d)
  cp -p "$file" "$TMP/f.js"
  if "$@" "$TMP/f.js" >/dev/null && node --check "$TMP/f.js"; then
    cp -p "$file" "$file.bak-teamleads-before-rollback-$STAMP"
    cp -p "$TMP/f.js" "$file"
    echo "   $label: edits taken out (current file kept as $file.bak-teamleads-before-rollback-$STAMP)"
  else
    echo "   $label: the edits cannot be taken out exactly - falling back to the backup"
    B=""
    for f in $(ls -t "$file".bak-teamleads-2* 2>/dev/null); do
      grep -q "$MARK" "$f" || { B="$f"; break; }
    done
    [ -n "$B" ] || { echo "   no backup without $MARK found - $label unchanged"; rm -rf "$TMP"; return 1; }
    LATER=$(comm -23 <(markers "$file") <(markers "$B") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "   STOPPING: restoring $B would also drop patches applied after this one:"
      echo "$LATER" | sed 's/^/      /'
      rm -rf "$TMP"; return 1
    fi
    cp -p "$file" "$file.bak-teamleads-before-rollback-$STAMP"
    cp -p "$B" "$file"
    node --check "$file"
    echo "   $label: restored $B"
  fi
  rm -rf "$TMP"
  return 0
}
rev_bundle() { python3 "$SRC/patch_bundle.py" "$1" "$HELPER" --revert; }
rev_worker() { python3 "$SRC/patch_contact_worker.py" "$1" "$CHELPER" --revert; }
rev_gateway() { python3 "$SRC/patch_gateway.py" "$1" --revert; }
rollback_bundle() { rollback_file "$BUNDLE" "campaign-api bundle" rev_bundle && { grep -q "$MARK" "$BUNDLE" || rm -f "$HELPER"; }; }
rollback_worker() { rollback_file "$WORKER" "contact-api worker" rev_worker && { grep -q "$MARK" "$WORKER" || rm -f "$CHELPER"; }; }
rollback_gateway() { rollback_file "$GW" "gateway" rev_gateway; }

if [ "$MODE" = "--rollback" ]; then
  RC=0
  if want gateway && grep -q "$MARK" "$GW"; then
    if rollback_gateway; then pm2 restart default-api >/dev/null; sleep 8; echo "   default-api: $(online default-api)"; else RC=1; fi
  fi
  if want contact && grep -q "$MARK" "$WORKER"; then
    if rollback_worker; then pm2 restart contact-api >/dev/null; sleep 10; echo "   contact-api: $(online contact-api)"; else RC=1; fi
  elif want contact && [ -f "$CHELPER" ]; then
    rm -f "$CHELPER"; echo "   removed the unused helper $CHELPER"
  fi
  if want bundle && grep -q "$MARK" "$BUNDLE"; then
    if rollback_bundle; then pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"; else RC=1; fi
  elif want bundle && [ -f "$HELPER" ]; then
    rm -f "$HELPER"; echo "   removed the unused helper $HELPER"
  fi
  echo "   (compliance_skips, compliance_counters and import_log rows are kept; they are read by nothing once this is off)"
  [ $RC = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback incomplete - see above."
  exit $RC
fi

LOG="/tmp/mcm-campaign-team-leads-tests-$STAMP.log"
echo "== tests (helper; campaign-api's and contact-api's real modules from patched COPIES, fake databases;"
echo "   the gateway run on a temp copy; the four orders with MCM_CAMPAIGN_RULES_V1 on copies)"
if ( cd "$SRC" && node --test --test-reporter=tap test/helper.test.cjs test/bundle.test.cjs test/routes.test.cjs test/gateway.test.cjs test/orders.test.cjs ) > "$LOG" 2>&1; then
  echo "   pass ($(grep -E '^# pass' "$LOG" | awk '{print $3}') tests, $(grep -E '^# skipped' "$LOG" | awk '{print $3}') skipped)"
  rm -f "$LOG"
else
  echo "   FAILED - nothing changed. See $LOG"; exit 1
fi

BUNDLE_DONE=0; WORKER_DONE=0; GW_DONE=0
if want bundle; then
  echo "== campaign-api bundle"
  echo "   patches on it now: $(markers "$BUNDLE" | tr '\n' ' ')"
  if grep -q "$MARK" "$BUNDLE"; then echo "   already patched"; BUNDLE_DONE=1
  else python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check; fi
  if [ ! -f "$HELPER" ]; then echo "   helper: not installed - --apply installs it"
  elif cmp -s "$SRC/mcm-campaign-team-leads.cjs" "$HELPER"; then echo "   helper: installed and up to date"
  else echo "   helper: installed, differs from this kit - --apply replaces it"; fi
fi
if want contact; then
  echo "== contact-api upload worker"
  echo "   patches on it now: $(markers "$WORKER" | tr '\n' ' ')"
  if grep -q "$MARK" "$WORKER"; then echo "   already patched"; WORKER_DONE=1
  else python3 "$SRC/patch_contact_worker.py" "$WORKER" "$CHELPER" --check; fi
  echo "   worker process now: $(worker_pid || true)"
fi
if want gateway; then
  echo "== gateway (default-api campaign router)"
  if grep -q "$MARK" "$GW"; then echo "   already patched"; GW_DONE=1
  else python3 "$SRC/patch_gateway.py" "$GW" --check; fi
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

# install_helper <dest>: copy, prove it loads; old one kept as a backup
install_helper() {
  local dest="$1"
  [ -f "$dest" ] && cp -p "$dest" "$dest.bak-teamleads-$STAMP"
  install -m 0644 "$SRC/mcm-campaign-team-leads.cjs" "$dest.new"
  node -e "require('$dest.new')" || { echo "   the helper does not load - nothing changed"; rm -f "$dest.new"; return 1; }
  mv -f "$dest.new" "$dest"
}

echo "== apply"
if want bundle; then
  if [ $BUNDLE_DONE = 1 ]; then
    if cmp -s "$SRC/mcm-campaign-team-leads.cjs" "$HELPER"; then
      echo "   bundle: already patched, helper up to date"
    else
      echo "   bundle: already patched - replacing the helper only"
      install_helper "$HELPER" || exit 1
      if ! restart_campaign_api; then
        echo "   restoring the previous helper"
        [ -f "$HELPER.bak-teamleads-$STAMP" ] && cp -p "$HELPER.bak-teamleads-$STAMP" "$HELPER"
        pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"; exit 1
      fi
    fi
  else
    cp -p "$BUNDLE" "$BUNDLE.bak-teamleads-$STAMP"
    echo "   backup: $BUNDLE.bak-teamleads-$STAMP"
    install_helper "$HELPER" || exit 1
    python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
    if ! node --check "$BUNDLE"; then
      echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-teamleads-$STAMP" "$BUNDLE"; rm -f "$HELPER"; exit 1
    fi
    if ! restart_campaign_api; then
      echo "   campaign-api check failed - rolling the bundle back"
      rollback_bundle || true
      pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"
      exit 1
    fi
  fi
fi
if want contact; then
  if [ $WORKER_DONE = 1 ]; then
    if cmp -s "$SRC/mcm-campaign-team-leads.cjs" "$CHELPER"; then
      echo "   contact worker: already patched, helper up to date"
    else
      echo "   contact worker: already patched - replacing the helper only"
      install_helper "$CHELPER" || exit 1
      if ! restart_contact_api; then
        [ -f "$CHELPER.bak-teamleads-$STAMP" ] && cp -p "$CHELPER.bak-teamleads-$STAMP" "$CHELPER"
        pm2 restart contact-api >/dev/null; sleep 10; echo "   contact-api: $(online contact-api)"; exit 1
      fi
    fi
  else
    cp -p "$WORKER" "$WORKER.bak-teamleads-$STAMP"
    echo "   backup: $WORKER.bak-teamleads-$STAMP"
    install_helper "$CHELPER" || exit 1
    python3 "$SRC/patch_contact_worker.py" "$WORKER" "$CHELPER" --apply
    if ! node --check "$WORKER"; then
      echo "   the patched worker does not parse - restoring"; cp -p "$WORKER.bak-teamleads-$STAMP" "$WORKER"; rm -f "$CHELPER"; exit 1
    fi
    if ! restart_contact_api; then
      echo "   contact-api check failed - rolling the worker back"
      rollback_worker || true
      pm2 restart contact-api >/dev/null; sleep 10; echo "   contact-api: $(online contact-api)"
      exit 1
    fi
  fi
fi
if want gateway && [ $GW_DONE = 0 ]; then
  if ! grep -q "$MARK" "$BUNDLE"; then
    echo "   gateway: skipped - campaign-api does not carry $MARK yet (the routes would answer 404)"
  else
    cp -p "$GW" "$GW.bak-teamleads-$STAMP"
    echo "   backup: $GW.bak-teamleads-$STAMP"
    python3 "$SRC/patch_gateway.py" "$GW" --apply
    if ! node --check "$GW"; then
      echo "   the patched router does not parse - restoring"; cp -p "$GW.bak-teamleads-$STAMP" "$GW"; exit 1
    fi
    if ! restart_gateway; then
      echo "   gateway check failed - taking the gateway insertion out"
      rollback_gateway || true
      pm2 restart default-api >/dev/null; sleep 8; echo "   default-api: $(online default-api)"
      exit 1
    fi
  fi
fi
echo
echo "Done. Watch it work:  pm2 logs campaign-api --lines 0 | grep $MARK"
echo "                      pm2 logs contact-api --lines 0 | grep $MARK"
echo "Undo: bash $0 --rollback   (roll this back BEFORE any older campaign-api kit that restores a backup)"
