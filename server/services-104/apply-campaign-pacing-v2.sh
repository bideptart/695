#!/usr/bin/env bash
#
# MCM_CAMPAIGN_PACING_V2 (28 Oct 2026) - three settings on the campaign
# wizard's Calling rules step, made to really work in campaign-api's dialer.
#
# What the dialer did before (read from the live bundle, 28 Oct 2026):
#   1. Which lead is dialled next - always the same, hard-coded:
#        startExecutionDate, createdAt, _id ascending ("oldest due first")
#        DialerEngine.claimLeads (server-dialled) and
#        CampaignRepository.reserveRealtimeLeadBuffer (an agent's lead buffer:
#        Preview, and Progressive leads taken by hand); the buffer was then
#        handed out by reservedAt, _id.
#   2. Predictive ratio - always adaptive: pacing.computeCallsPerAgent works
#        the ratio out from the answer rate, never above max_calls_per_agent.
#        There was no fixed ratio.
#   3. Hold a free agent before each call - ALREADY in the engine:
#        pacing.reserveAgentsEnabled / reserveAgentsRequired read
#        dialerSetting.reserve_agent_before_dial (unset = on for Progressive,
#        where no free agent means no call; off for Predictive). But the
#        campaign model's dialerSetting is strict and does not declare it, so
#        a save from the website dropped it and it could never be changed.
#
# What --apply changes (campaign-api only; 11 edits in 5 modules + one helper):
#   - CampaignModel / CampaignTemplateModel: declare dialerSetting.lead_order,
#     pacing_mode, reserve_agent_before_dial (no defaults: a campaign saved
#     without them stores nothing new and dials exactly as before).
#   - DialerEngine.claimLeads and the agents' lead buffer sort by lead_order:
#       oldest_due (default; also any missing / unknown value) = the old sort
#       newest          createdAt, _id descending
#       fewest_attempts totalCallAttempts, then the old sort
#     A lead booked for a later time is still held back (the filter is not
#     touched). There is no "highest priority": leads carry no priority field.
#   - The predictive tick: pacing_mode fixed = exactly max_calls_per_agent per
#     free agent; with 5+ live answers and the abandon rate over the cap, 1 per
#     agent until it is back under; no "agents needed" floor. adaptive / unset =
#     the engine's own computeCallsPerAgent, untouched.
#   - The calling-rules answer (GET campaign/calling-rules) carries
#     dialerFeatures { pacingV2, leadOrders, pacingModes, holdAgent }. The
#     website shows the three settings disabled ("needs a server update")
#     until it sees this, so it never offers a setting that does nothing.
#   - pm2 restart campaign-api (about 10-20 s; the dialler rebuilds its live
#     board; leads it held go back to the list on their own).
# Nothing in the database is written by this script. The queue service, the
# switch and esl-manager are not changed: with no hold, a campaign call is
# already offered to the longest-idle joined agent (MCM_CAMPAIGN_TARGETED_V1).
#
# Usage, as root, ideally when no campaign is dialling:
#   bash server/services-104/apply-campaign-pacing-v2.sh               # dry run: tests + checks
#   bash server/services-104/apply-campaign-pacing-v2.sh --apply
#   bash server/services-104/apply-campaign-pacing-v2.sh --rollback
#
# Rollback order: --rollback takes exactly its own 11 edits out (patcher
# --revert), whatever was applied before or after; only if that is impossible
# does it restore its own backup, refusing when that would drop a later patch.
# Kits that roll back by RESTORING an older backup (apply-campaign-callbacks.sh,
# apply-script-answers.sh, apply-script-answers-report.sh,
# apply-dialer-live-phone.sh) would drop this patch: roll THIS one back first,
# or re-run this --apply after them.
# A rebuild of campaign-api's dist removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/campaign-pacing-v2"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-campaign-pacing-v2.cjs"
MARK=MCM_CAMPAIGN_PACING_V2
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback]" >&2; exit 2;; esac
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env'].get('$2','') for p in json.load(sys.stdin) if p['name']=='$1'][0])"
}
online() { pm2_field "$1" status; }
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }
CPORT=$(grep -E '^PORT=' "$APP/.env" 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
CPORT=${CPORT:-3008}
H=(-H 'x-db-name: mcm_kit_probe' -H 'x-user-company_uuid: mcm-kit-probe' -H 'x-user-user_uuid: mcm-kit-probe' -H 'x-user-role: AGENT')

# campaign-api: online, Main DB connected after THIS restart, no dialler tick
# failure since, calling-rules refuses no sign-in (401) and, signed in, says
# whether the server honours the settings (want=yes after apply, no after rollback).
restart_campaign_api() { # want
  local want="$1" out size code body
  out=$(pm2_field campaign-api pm_out_log_path || true)
  err=$(pm2_field campaign-api pm_err_log_path || true)
  size=0; [ -n "$out" ] && [ -f "$out" ] && size=$(stat -c %s "$out")
  esize=0; [ -n "$err" ] && [ -f "$err" ] && esize=$(stat -c %s "$err")
  pm2 restart campaign-api >/dev/null
  for _ in $(seq 1 20); do
    sleep 2
    [ -n "$out" ] && [ -f "$out" ] && tail -c +"$((size + 1))" "$out" 2>/dev/null | grep -q "Main DB connected" && break
  done
  sleep 5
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
  # Only lines the NEW process wrote count. The old one, being stopped, can
  # log a last "tick failed: ... client was closed" in the second it shuts
  # down (28 Oct 2026 10:17:52, before the new process started at 10:17:55):
  # that is the restart, not this patch. pm2 prefixes each line with its time.
  local since=""
  since=$(tail -c +"$((size + 1))" "$out" 2>/dev/null | grep -m1 "Main DB connected" | grep -oE '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}' || true)
  # Let the new engine run a few ticks (first tick 5 s after start, then every 2 s).
  sleep 8
  newer() { awk -v t="$since" '{ ts = substr($0, 1, 19); if (t == "" || ts >= t) print }'; }
  if { [ -n "$out" ] && [ -f "$out" ] && tail -c +"$((size + 1))" "$out" 2>/dev/null | newer | grep -E "tick failed|$MARK.*(Error|error)"; } ||
     { [ -n "$err" ] && [ -f "$err" ] && tail -c +"$((esize + 1))" "$err" 2>/dev/null | newer | grep -E "tick failed|$MARK|Cannot find module"; }; then
    echo "   the dialler logged a failure after the restart (above)"; return 1
  fi
  echo "   no dialler failure from the new process (since ${since:-start})"
  code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$CPORT/api/v1/campaign/calling-rules?country=US" || true)
  echo "   calling-rules, no sign-in -> $code"
  [ "$code" = "401" ] || return 1
  body=$(curl -s -m 10 "http://127.0.0.1:$CPORT/api/v1/campaign/calling-rules?country=US" "${H[@]}" || true)
  echo "   calling-rules (made-up company) -> $(echo "$body" | head -c 160)..."
  echo "$body" | grep -q '"success":true' || return 1
  if [ "$want" = yes ]; then
    echo "$body" | grep -q '"pacingV2":true' || { echo "   dialerFeatures missing from the answer"; return 1; }
    echo "   dialerFeatures: pacingV2 true"
  else
    echo "$body" | grep -q '"pacingV2"' && { echo "   dialerFeatures still in the answer"; return 1; }
    echo "   dialerFeatures: gone (the website shows the settings disabled again)"
  fi
  return 0
}

# Take the bundle edits out: exactly (revert), else from this kit's own backup.
rollback_bundle() {
  if ! grep -q "$MARK" "$BUNDLE"; then echo "   bundle: does not carry $MARK"; return 0; fi
  local TMP B LATER
  TMP=$(mktemp -d)
  cp -p "$BUNDLE" "$TMP/index.js"
  if python3 "$SRC/patch_bundle.py" "$TMP/index.js" "$HELPER" --revert && node --check "$TMP/index.js"; then
    cp -p "$BUNDLE" "$BUNDLE.bak-pacingv2-before-rollback-$STAMP"
    cp -p "$TMP/index.js" "$BUNDLE"
    echo "   bundle: took the 11 edits out (current bundle kept as $BUNDLE.bak-pacingv2-before-rollback-$STAMP)"
  else
    echo "   bundle: the edits cannot be taken out exactly - falling back to the backup"
    B=""
    for f in $(ls -t "$BUNDLE".bak-pacingv2-2* 2>/dev/null); do
      grep -q "$MARK" "$f" || { B="$f"; break; }
    done
    [ -n "$B" ] || { echo "   no backup without $MARK found - bundle unchanged"; rm -rf "$TMP"; return 1; }
    LATER=$(comm -23 <(markers "$BUNDLE") <(markers "$B") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "   STOPPING: restoring $B would also drop patches applied after this one:"
      echo "$LATER" | sed 's/^/      /'
      rm -rf "$TMP"; return 1
    fi
    cp -p "$BUNDLE" "$BUNDLE.bak-pacingv2-before-rollback-$STAMP"
    cp -p "$B" "$BUNDLE"
    node --check "$BUNDLE"
    echo "   bundle: restored $B"
  fi
  rm -rf "$TMP"
  grep -q "$MARK" "$BUNDLE" || rm -f "$HELPER"
  return 0
}

if [ "$MODE" = "--rollback" ]; then
  if grep -q "$MARK" "$BUNDLE"; then
    if rollback_bundle && restart_campaign_api no; then
      echo "$MARK rolled back. Campaigns that saved a lead order / fixed ratio keep the values in the database; the dialler ignores them again."
      exit 0
    fi
    echo "Rollback incomplete - see above."; exit 1
  fi
  [ -f "$HELPER" ] && { rm -f "$HELPER"; echo "   removed the unused helper $HELPER"; }
  echo "$MARK is not installed - nothing to roll back."
  exit 0
fi

LOG="/tmp/mcm-campaign-pacing-v2-tests-$STAMP.log"
echo "== tests (helper rules; campaign-api's real modules from a patched COPY of the bundle, fake databases)"
if node --test --test-timeout=60000 "$SRC/test/helper.test.cjs" "$SRC/test/bundle.test.cjs" > "$LOG" 2>&1; then
  echo "   pass ($(grep -E '^# pass' "$LOG" | awk '{print $3}') tests, $(grep -E '^# skipped' "$LOG" | awk '{print $3}') skipped)"
  rm -f "$LOG"
else
  echo "   FAILED - nothing changed. See $LOG"; exit 1
fi

DONE=0
echo "== campaign-api bundle"
echo "   patches on it now: $(markers "$BUNDLE" | tr '\n' ' ')"
if grep -q "$MARK" "$BUNDLE"; then echo "   already patched"; DONE=1
else
  CHK=$(mktemp -d); cp -p "$BUNDLE" "$CHK/index.js"
  python3 "$SRC/patch_bundle.py" "$CHK/index.js" "$HELPER" --apply >/dev/null
  if node --check "$CHK/index.js" && python3 "$SRC/patch_bundle.py" "$CHK/index.js" "$HELPER" --revert >/dev/null && cmp -s "$CHK/index.js" "$BUNDLE"; then
    echo "   a copy patches, parses, and reverts to the identical file"
  else
    echo "   STOPPING: the patch does not apply and revert cleanly on a copy"; rm -rf "$CHK"; exit 1
  fi
  rm -rf "$CHK"
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check
fi
echo "== helper"
if [ ! -f "$HELPER" ]; then echo "   not installed - --apply installs it"
elif cmp -s "$SRC/mcm-campaign-pacing-v2.cjs" "$HELPER"; then echo "   installed and up to date"
else echo "   installed, differs from this kit - --apply replaces it"; fi
echo "== campaign-api now: $(online campaign-api)"

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

echo "== apply"
if [ $DONE = 1 ]; then
  if cmp -s "$SRC/mcm-campaign-pacing-v2.cjs" "$HELPER"; then
    echo "   already patched, helper up to date - nothing to do"; exit 0
  fi
  echo "   already patched - replacing the helper only"
  [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-pacingv2-$STAMP" && echo "   backup: $HELPER.bak-pacingv2-$STAMP"
  install -m 0644 "$SRC/mcm-campaign-pacing-v2.cjs" "$HELPER.new"
  node -e "require('$HELPER.new')" || { echo "   the new helper does not load - nothing changed"; rm -f "$HELPER.new"; exit 1; }
  mv -f "$HELPER.new" "$HELPER"
  if ! restart_campaign_api yes; then
    echo "   restoring the previous helper"
    [ -f "$HELPER.bak-pacingv2-$STAMP" ] && cp -p "$HELPER.bak-pacingv2-$STAMP" "$HELPER"
    pm2 restart campaign-api >/dev/null; sleep 10; echo "   campaign-api: $(online campaign-api)"; exit 1
  fi
else
  cp -p "$BUNDLE" "$BUNDLE.bak-pacingv2-$STAMP"
  echo "   backup: $BUNDLE.bak-pacingv2-$STAMP"
  [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-pacingv2-$STAMP"
  install -m 0644 "$SRC/mcm-campaign-pacing-v2.cjs" "$HELPER"
  node -e "require('$HELPER')" || { echo "   the helper does not load - nothing changed"; rm -f "$HELPER"; exit 1; }
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
  if ! node --check "$BUNDLE"; then
    echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-pacingv2-$STAMP" "$BUNDLE"; rm -f "$HELPER"; exit 1
  fi
  if ! restart_campaign_api yes; then
    echo "   campaign-api check failed - rolling the bundle back"
    if rollback_bundle; then
      restart_campaign_api no || { pm2 restart campaign-api >/dev/null; sleep 10; }
    else
      cp -p "$BUNDLE.bak-pacingv2-$STAMP" "$BUNDLE"; rm -f "$HELPER"
      pm2 restart campaign-api >/dev/null; sleep 10
    fi
    echo "   campaign-api: $(online campaign-api)"
    exit 1
  fi
fi
echo
echo "Done. Watch it work (one line per campaign and choice, when a campaign uses a non-default order or a fixed ratio):"
echo "   pm2 logs campaign-api --lines 0 | grep $MARK"
echo "Undo: bash $0 --rollback   (roll this back BEFORE any older campaign-api kit that restores a backup)"
