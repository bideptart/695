#!/usr/bin/env bash
#
# MCM_CAMPAIGN_RULES_V1 (19 Oct 2026) - outcome rules, do-not-call details, a
# secured national-registry sync and template scope, in campaign-api; and the
# gateway lines that let the website reach the new do-not-call routes.
#
# What was wrong (read from the live bundle, 19 Oct 2026):
#   - An outcome (disposition) was a name and nothing more. The outcome editor
#     sends `outcome` and `disposition.parent`, which campaign-api's validator
#     refused ("disposition.parent" is not allowed), so New outcome failed; and
#     the wrap-up save acted on nothing ("do not call again" did nothing).
#   - The Add a number form sends expires_at, which the validator refused, so
#     adding a number from the Do-not-call page failed. No reason, origin or
#     "who added it" was kept, an expiry could not lapse, and a removal left
#     no record.
#   - dnc/sync-ftc (national registry) had no Auth at all.
#   - template/detail read any company's campaign template by id.
#
# What it does (campaign-api, 24 edits in 9 modules + one helper file):
#   1. Outcome rules: outcome { endsLead, stopNumber, addsToDnc, schedulesCallback,
#      retryAfter {period, unit MIN|HOUR|DAY}, rightParty, noteRequired,
#      countsAs SUCCESS|NEUTRAL|FAILURE } stored on the disposition (the editor's
#      own names accepted: outcome.retryAfter.unit min|hr|day, flat retryPeriod /
#      retryUnit / endsLead ...). On notes-disposition/save:
#        noteRequired  422 "A note is required for this outcome" before any write
#        endsLead      every open row of that person in the campaign -> COMPLETED
#        stopNumber    this row only -> COMPLETED (same as endsLead for one number)
#                      (neither when a callback is booked in the same request, or
#                       the outcome itself says a callback is owed)
#        addsToDnc     DncRepository.addNumberToDnc, origin outcome, reason = outcome
#                      name (the existing lead / contact DNC sync follows)
#        retryAfter    startExecutionDate = now + period; an answered (COMPLETED)
#                      lead goes back to SCHEDULED with at least 1 attempt left;
#                      a lead still IN_PROCESS is left alone
#        rightParty / countsAs / outcomeRule  on the call note, for reports
#      A failure in these actions is logged ([MCM_CAMPAIGN_RULES_V1]) and the
#      save still succeeds. A request whose outcome has no rules writes exactly
#      what it wrote before (tested against the original code).
#   2. Do-not-call: reason, origin (manual|agent|upload|registry|sms|outcome),
#      expiresAt, createdByName on new entries (add: manual unless origin:agent;
#      upload; registry; outcome). The dialler's two checks (isNumberInDnc and the
#      campaign-wide phone set) ignore a lapsed entry, and a sweep every 10 min
#      clears the lead / contact flags of a lapsed entry when nothing else blocks
#      the number. Adding a number whose own entry lapsed replaces it. dnc/remove
#      writes dnc_removal_log first (no log, no removal). New routes
#      dnc/removal-log/list and dnc/stats. dnc/list: origin, expiringWithinDays.
#   3. dnc/sync-ftc: Auth + owner/supervisor (ADMIN, SUPER-ADMIN, MANAGER,
#      SUB-ADMIN), last 7 days when no window is sent, runs in the background
#      unless background:false, every run in dnc_sync_log, one at a time.
#      Still US (+1) numbers only, as before.
#   4. template/detail and template/delete: the caller's company only.
#   Gateway (default-api campaignRoute.js): forwards POST /api/campaign/
#      dnc/removal-log/list, dnc/stats, dnc/sync-ftc (it lists routes one by one).
#
# What --apply changes (everything backed up first; no database writes by this script):
#   - /var/www/prod/campaign-api/dist/mcm-campaign-rules.cjs        (new helper)
#   - /var/www/prod/campaign-api/dist/src/index.js                  (24 edits)
#   - /var/www/prod/default-api/dist/routers/campaignRoute.js        (1 insertion)
#   - pm2 restart campaign-api, then default-api (only if the gateway was patched now)
# New collections appear in the main database on first use: dnc_removal_log,
# dnc_sync_log. No index is created.
#
# Usage, as root, ideally when no campaign call is in progress (the dialler
# rebuilds its live board on restart; the gateway restart takes a few seconds):
#   bash server/services-104/apply-campaign-rules.sh                    # dry run: tests + checks
#   bash server/services-104/apply-campaign-rules.sh --apply            # both parts
#   bash server/services-104/apply-campaign-rules.sh --apply bundle     # campaign-api only
#   bash server/services-104/apply-campaign-rules.sh --rollback         # both parts
#
# Rollback order: this is the newest patch on campaign-api's bundle and on the
# gateway router. Its --rollback takes exactly its own edits out (patcher
# --revert), whatever was applied before or after it; only if that is
# impossible does it restore its own backup, refusing when that would drop a
# later patch.
#   - MCM_DIALER_READY_AGENTS_V1 and MCM_CAMPAIGN_TARGETED_V1 (dialer part) also
#     revert by edit: they and this kit can be rolled back in any order (tested
#     on a copy of the live bundle). MCM_CAMPAIGN_DELIVERY_V1 does not touch the
#     bundle (queue service, esl-manager, ready-agents helper).
#   - apply-campaign-callbacks.sh, apply-script-answers.sh,
#     apply-script-answers-report.sh and apply-dialer-live-phone.sh roll back by
#     RESTORING a backup taken before them, which would drop this patch (bundle
#     and, for callbacks / answers-report, the gateway). Roll THIS one back first:
#       apply-campaign-rules.sh --rollback, then (if wanted) apply-campaign-targeted.sh
#       --rollback dialer, apply-campaign-delivery.sh --rollback,
#       apply-dialer-ready-agents.sh --rollback, apply-script-answers-report.sh,
#       apply-script-answers.sh, apply-campaign-callbacks.sh, apply-dialer-live-phone.sh
#     (or re-run this --apply after rolling an older one back).
#
# A rebuild of campaign-api's or default-api's dist removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/campaign-rules"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-campaign-rules.cjs"
GW=/var/www/prod/default-api/dist/routers/campaignRoute.js
MARK=MCM_CAMPAIGN_RULES_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"
shift || true
PARTS="${*:-bundle gateway}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback] [bundle] [gateway]" >&2; exit 2;; esac
for p in $PARTS; do case "$p" in bundle|gateway) ;; *) echo "Unknown part: $p (bundle, gateway)" >&2; exit 2;; esac; done
want() { case " $PARTS " in *" $1 "*) return 0;; *) return 1;; esac; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }
[ -f "$GW" ] || { echo "No $GW - is default-api installed here?" >&2; exit 1; }

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env'].get('$2','') for p in json.load(sys.stdin) if p['name']=='$1'][0])"
}
online() { pm2_field "$1" status; }
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }
CPORT=$(grep -E '^PORT=' "$APP/.env" 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
CPORT=${CPORT:-3008}
GPORT=$(grep -E '^PORT=' /var/www/prod/default-api/.env 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
GPORT=${GPORT:-3000}

# campaign-api: online, the Main DB connected after this restart, and the routes
# there: unauthenticated -> 401 (not 404); an agent may not sync (403); stats
# answers for a made-up company (read-only counts, proves the database answers).
restart_campaign_api() {
  local out size new code
  out=$(pm2_field campaign-api pm_out_log_path || true)
  size=0; [ -n "$out" ] && [ -f "$out" ] && size=$(stat -c %s "$out")
  pm2 restart campaign-api >/dev/null
  for _ in $(seq 1 20); do
    sleep 2
    [ -n "$out" ] && [ -f "$out" ] && tail -c +"$((size + 1))" "$out" 2>/dev/null | grep -q "Main DB connected" && break
  done
  sleep 3
  STATUS=$(online campaign-api)
  echo "   campaign-api: $STATUS"
  [ "$STATUS" = "online" ] || return 1
  if [ -n "$out" ] && [ -f "$out" ]; then
    if tail -c +"$((size + 1))" "$out" 2>/dev/null | grep -q "Main DB connected"; then
      echo "   Main DB connected (after this restart)"
    else
      echo "   Main DB connected NOT seen in $out after the restart"; return 1
    fi
  fi
  for r in dnc/stats dnc/removal-log/list dnc/sync-ftc; do
    code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$CPORT/api/v1/campaign/$r" -H 'Content-Type: application/json' -d '{}' || true)
    echo "   campaign-api $r, no sign-in -> $code"
    [ "$code" = "401" ] || return 1
  done
  local H=(-H 'Content-Type: application/json' -H 'x-db-name: mcm_kit_probe' -H 'x-user-company_uuid: mcm-kit-probe' -H 'x-user-user_uuid: mcm-kit-probe' -H 'x-user-role: AGENT')
  code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$CPORT/api/v1/campaign/dnc/sync-ftc" "${H[@]}" -d '{}' || true)
  echo "   campaign-api dnc/sync-ftc as an agent -> $code"
  [ "$code" = "403" ] || return 1
  new=$(curl -s -m 10 -X POST "http://127.0.0.1:$CPORT/api/v1/campaign/dnc/stats" "${H[@]}" -d '{}' || true)
  echo "   campaign-api dnc/stats (made-up company) -> $(echo "$new" | head -c 200)"
  echo "$new" | grep -q '"success":true' || return 1
  return 0
}

restart_gateway() {
  local code
  pm2 restart default-api >/dev/null
  sleep 8
  STATUS=$(online default-api)
  echo "   default-api: $STATUS"
  [ "$STATUS" = "online" ] || return 1
  for r in dnc/stats dnc/removal-log/list dnc/sync-ftc; do
    code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$GPORT/api/campaign/$r" -H 'Content-Type: application/json' -d '{}' || true)
    echo "   gateway /api/campaign/$r, no sign-in -> $code"
    [ "$code" = "401" ] || return 1
  done
  return 0
}

# Take the bundle edits out: exactly (revert), else from this kit's own backup.
rollback_bundle() {
  if ! grep -q "$MARK" "$BUNDLE"; then echo "   bundle: does not carry $MARK"; return 0; fi
  local TMP B LATER
  TMP=$(mktemp -d)
  cp -p "$BUNDLE" "$TMP/index.js"
  if python3 "$SRC/patch_bundle.py" "$TMP/index.js" "$HELPER" --revert && node --check "$TMP/index.js"; then
    cp -p "$BUNDLE" "$BUNDLE.bak-rules-before-rollback-$STAMP"
    cp -p "$TMP/index.js" "$BUNDLE"
    echo "   bundle: took the 24 edits out (current bundle kept as $BUNDLE.bak-rules-before-rollback-$STAMP)"
  else
    echo "   bundle: the edits cannot be taken out exactly - falling back to the backup"
    B=""
    for f in $(ls -t "$BUNDLE".bak-rules-2* 2>/dev/null); do
      grep -q "$MARK" "$f" || { B="$f"; break; }
    done
    [ -n "$B" ] || { echo "   no backup without $MARK found - bundle unchanged"; rm -rf "$TMP"; return 1; }
    LATER=$(comm -23 <(markers "$BUNDLE") <(markers "$B") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "   STOPPING: restoring $B would also drop patches applied after this one:"
      echo "$LATER" | sed 's/^/      /'
      rm -rf "$TMP"; return 1
    fi
    cp -p "$BUNDLE" "$BUNDLE.bak-rules-before-rollback-$STAMP"
    cp -p "$B" "$BUNDLE"
    node --check "$BUNDLE"
    echo "   bundle: restored $B"
  fi
  rm -rf "$TMP"
  grep -q "$MARK" "$BUNDLE" || rm -f "$HELPER"
  return 0
}

rollback_gateway() {
  if ! grep -q "$MARK" "$GW"; then echo "   gateway: does not carry $MARK"; return 0; fi
  local TMP G
  TMP=$(mktemp -d)
  cp -p "$GW" "$TMP/campaignRoute.js"
  if python3 "$SRC/patch_gateway.py" "$TMP/campaignRoute.js" --revert; then
    cp -p "$GW" "$GW.bak-rules-before-rollback-$STAMP"
    cp -p "$TMP/campaignRoute.js" "$GW"
    echo "   gateway: insertion taken out"
  else
    G=""
    for f in $(ls -t "$GW".bak-rules-2* 2>/dev/null); do
      grep -q "$MARK" "$f" || { G="$f"; break; }
    done
    [ -n "$G" ] || { echo "   no gateway backup without $MARK - unchanged"; rm -rf "$TMP"; return 1; }
    LATER=$(comm -23 <(markers "$GW") <(markers "$G") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "   STOPPING: restoring $G would also drop later gateway patches:"; echo "$LATER" | sed 's/^/      /'
      rm -rf "$TMP"; return 1
    fi
    cp -p "$GW" "$GW.bak-rules-before-rollback-$STAMP"
    cp -p "$G" "$GW"
    node --check "$GW"
    echo "   gateway: restored $G"
  fi
  rm -rf "$TMP"
  return 0
}

if [ "$MODE" = "--rollback" ]; then
  RC=0
  if want gateway && grep -q "$MARK" "$GW"; then
    if rollback_gateway; then pm2 restart default-api >/dev/null; sleep 8; echo "   default-api: $(online default-api)"; else RC=1; fi
  fi
  if want bundle && grep -q "$MARK" "$BUNDLE"; then
    if rollback_bundle; then pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"; else RC=1; fi
  elif want bundle && [ -f "$HELPER" ]; then
    rm -f "$HELPER"; echo "   removed the unused helper $HELPER"
  fi
  [ $RC = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback incomplete - see above."
  exit $RC
fi

LOG="/tmp/mcm-campaign-rules-tests-$STAMP.log"
echo "== tests (helper rules; campaign-api's real modules from a patched COPY of the bundle, fake databases; the gateway on a temp copy)"
if node --test "$SRC/test/helper.test.cjs" "$SRC/test/bundle.test.cjs" "$SRC/test/routes.test.cjs" > "$LOG" 2>&1; then
  echo "   pass ($(grep -E '^# pass' "$LOG" | awk '{print $3}') tests, $(grep -E '^# skipped' "$LOG" | awk '{print $3}') skipped)"
  rm -f "$LOG"
else
  echo "   FAILED - nothing changed. See $LOG"; exit 1
fi

BUNDLE_DONE=0; GW_DONE=0
if want bundle; then
  echo "== campaign-api bundle"
  echo "   patches on it now: $(markers "$BUNDLE" | tr '\n' ' ')"
  if grep -q "$MARK" "$BUNDLE"; then echo "   already patched"; BUNDLE_DONE=1
  else python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check; fi
  echo "== helper"
  if [ ! -f "$HELPER" ]; then echo "   not installed - --apply installs it"
  elif cmp -s "$SRC/mcm-campaign-rules.cjs" "$HELPER"; then echo "   installed and up to date"
  else echo "   installed, differs from this kit - --apply replaces it"; fi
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

echo "== apply"
if want bundle; then
  if [ $BUNDLE_DONE = 1 ]; then
    if cmp -s "$SRC/mcm-campaign-rules.cjs" "$HELPER"; then
      echo "   bundle: already patched, helper up to date"
    else
      echo "   bundle: already patched - replacing the helper only"
      [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-rules-$STAMP" && echo "   backup: $HELPER.bak-rules-$STAMP"
      install -m 0644 "$SRC/mcm-campaign-rules.cjs" "$HELPER.new"
      node -e "require('$HELPER.new')" || { echo "   the new helper does not load - nothing changed"; rm -f "$HELPER.new"; exit 1; }
      mv -f "$HELPER.new" "$HELPER"
      if ! restart_campaign_api; then
        echo "   restoring the previous helper"
        [ -f "$HELPER.bak-rules-$STAMP" ] && cp -p "$HELPER.bak-rules-$STAMP" "$HELPER"
        pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"; exit 1
      fi
    fi
  else
    cp -p "$BUNDLE" "$BUNDLE.bak-rules-$STAMP"
    echo "   backup: $BUNDLE.bak-rules-$STAMP"
    [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-rules-$STAMP"
    install -m 0644 "$SRC/mcm-campaign-rules.cjs" "$HELPER"
    node -e "require('$HELPER')" || { echo "   the helper does not load - nothing changed"; rm -f "$HELPER"; exit 1; }
    python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
    if ! node --check "$BUNDLE"; then
      echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-rules-$STAMP" "$BUNDLE"; rm -f "$HELPER"; exit 1
    fi
    if ! restart_campaign_api; then
      echo "   campaign-api check failed - rolling the bundle back"
      rollback_bundle || true
      pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"
      exit 1
    fi
  fi
fi
if want gateway && [ $GW_DONE = 0 ]; then
  if ! grep -q "$MARK" "$BUNDLE"; then
    echo "   gateway: skipped - campaign-api does not carry $MARK yet (the routes would answer 404)"
  else
    cp -p "$GW" "$GW.bak-rules-$STAMP"
    echo "   backup: $GW.bak-rules-$STAMP"
    python3 "$SRC/patch_gateway.py" "$GW" --apply
    if ! node --check "$GW"; then
      echo "   the patched router does not parse - restoring"; cp -p "$GW.bak-rules-$STAMP" "$GW"; exit 1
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
echo "Done. Watch it work:  pm2 logs campaign-api --lines 0 | grep MCM_CAMPAIGN_RULES_V1"
echo "Undo: bash $0 --rollback   (roll this back BEFORE any older campaign-api kit)"
