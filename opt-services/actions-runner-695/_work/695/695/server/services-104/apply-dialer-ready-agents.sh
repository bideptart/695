#!/usr/bin/env bash
#
# MCM_DIALER_READY_AGENTS_V1 (13 Oct 2026) - Progressive / Predictive dial one
# lead at a time for each agent who has JOINED the campaign and is READY.
#
# The owner's report: "if any agent join a progressive campaign the call are
# going to all leads ... if one agent join the campaign the call are going to
# only one lead then its connected and completed to continue the other leads
# one by one, same as for other agents".
#
# What happened (13 Oct, "Test Progressive Campaign" 6ace01d14aa780d3f1bb72b2,
# 2 members): the dialer held agents 1000 and 7242 and rang both leads while
# the portal said "You're off duty - press Ready" and "Agents free 0 of 2".
# campaign-api's DialerEngine.loadAgents judged a person free from ONE row,
# their Agent row on this campaign's queue. That row says Available from the
# moment the campaign is created (a new queue member starts Available) and
# after every Join / ring-claim write, none of which looks at duty; Leave only
# sends the roster DELETE (campaign_event_logs), which the engine never read.
# The portal's duty (header chip, the campaign's Ready / Not ready) is read
# from ALL the person's queue rows, newest row winning when they disagree -
# so the engine and the screen disagreed (the "[duty] rows disagree" lines).
#
# The fix, in the dialer only (Progressive / Predictive; Inbound and Preview
# boards are untouched). An agent is counted free only when ALL hold:
#   1. joined: on this campaign's roster (Join / auto-join INSERT, Leave DELETE)
#   2. Ready as the portal shows it: every Agent row of theirs on the company's
#      queues, the portal's own dutyOfRow, newest row wins; on duty, not
#      stopped after missed calls, no parked break / off-duty change
#   3. a phone registered on the switch (MCM_DIALER_LIVE_PHONE_V1, unchanged)
#   4. not on a call or ringing on ANY queue row, not held for a call, and past
#      their wrap-up (newest call end on any row, or a call this engine saw
#      end, plus the wrap-up seconds)
# Lines = such agents minus the calls already outstanding (unchanged pacing).
# Also: one seat per person when a queue holds two Agent rows for one login,
# and Leave now removes the person from every roster row of the campaign.
# Fail safe: if the roster or the duty rows cannot be read, nobody on that
# campaign is dialled for that tick (logged once a minute).
#
# What --apply changes (everything backed up first):
#   - /var/www/prod/campaign-api/dist/mcm-ready-agents.cjs   (new helper)
#   - /var/www/prod/campaign-api/dist/src/index.js          (4 edits, 2 modules)
#   - pm2 restart campaign-api
# Nothing in the database is written by this script.
#
# Usage, as root, ideally when no campaign call is in progress (the dialer
# rebuilds its live board on restart):
#   bash server/services-104/apply-dialer-ready-agents.sh            # dry run
#   bash server/services-104/apply-dialer-ready-agents.sh --apply
#   bash server/services-104/apply-dialer-ready-agents.sh --rollback
#
# Rollback order: this is the newest patch on the bundle. Its --rollback takes
# exactly its own 4 edits out (whatever was applied before or after it), and
# only if that is impossible falls back to its backup, refusing when a later
# patch would be lost. The OLDER patches' rollbacks restore a backup taken
# before this patch and so remove it too: roll this one back first, i.e.
#   apply-dialer-ready-agents.sh --rollback, then apply-script-answers.sh,
#   then apply-campaign-callbacks.sh, then apply-dialer-live-phone.sh
# (or re-run this --apply after rolling an older one back).
#
# A rebuild of campaign-api's dist removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/dialer-ready-agents"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-ready-agents.cjs"
MARK=MCM_DIALER_READY_AGENTS_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback]" >&2; exit 2;; esac

online() {
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='campaign-api'][0])"
}
errlog() {
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env'].get('pm_err_log_path','') for p in json.load(sys.stdin) if p['name']=='campaign-api'][0])"
}
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }

# Restart, wait for the first dialer ticks, and check: online, and no new
# "tick failed" (a broken require or a crash inside loadAgents is caught by the
# engine and logged per tick, not a process crash).
restart_and_check() {
  local log size new
  log=$(errlog || true)
  size=0; [ -n "$log" ] && [ -f "$log" ] && size=$(stat -c %s "$log")
  pm2 restart campaign-api >/dev/null
  sleep 15
  STATUS=$(online)
  echo "   campaign-api: $STATUS"
  [ "$STATUS" = "online" ] || return 1
  if [ -n "$log" ] && [ -f "$log" ]; then
    new=$(tail -c +"$((size + 1))" "$log" 2>/dev/null | grep -E "\[dialer\].*tick failed|mcm-ready-agents" | grep -v "nobody is dialled for this tick" | head -5 || true)
    if [ -n "$new" ]; then
      echo "   the dialer logged errors after the restart:"; echo "$new" | sed 's/^/     /'
      return 1
    fi
    echo "   no dialer tick errors in the first ticks"
    # Not a fault of the patch, but it means nobody is dialled: say so loudly.
    new=$(tail -c +"$((size + 1))" "$log" 2>/dev/null | grep "nobody is dialled for this tick" | head -3 || true)
    if [ -n "$new" ]; then
      echo "   WARNING - the dialer cannot read the join roster or duty, so it dials nobody (fail safe):"
      echo "$new" | sed 's/^/     /'
      echo "   Fix the read, or roll back: bash $0 --rollback"
    fi
  fi
  return 0
}

if [ "$MODE" = "--rollback" ]; then
  if ! grep -q "$MARK" "$BUNDLE"; then
    echo "The bundle does not carry $MARK - nothing to roll back."
    [ -f "$HELPER" ] && rm -f "$HELPER" && echo "Removed the unused helper $HELPER."
    exit 0
  fi
  TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
  cp -p "$BUNDLE" "$TMP/index.js"
  if python3 "$SRC/patch_bundle.py" "$TMP/index.js" "$HELPER" --revert && node --check "$TMP/index.js"; then
    cp -p "$BUNDLE" "$BUNDLE.bak-readyagents-before-rollback-$STAMP"
    cp -p "$TMP/index.js" "$BUNDLE"
    echo "   took the 4 edits out (current bundle kept as $BUNDLE.bak-readyagents-before-rollback-$STAMP)"
  else
    echo "   the edits cannot be taken out exactly - falling back to the backup"
    B=""
    for f in $(ls -t "$BUNDLE".bak-readyagents-2* 2>/dev/null); do
      grep -q "$MARK" "$f" || { B="$f"; break; }
    done
    [ -n "$B" ] || { echo "No backup without $MARK found - nothing changed."; exit 1; }
    LATER=$(comm -23 <(markers "$BUNDLE") <(markers "$B") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "STOPPING: restoring $B would also drop patches applied after this one:"
      echo "$LATER" | sed 's/^/   /'
      echo "Roll those back first, then run this again. Nothing changed."
      exit 1
    fi
    cp -p "$BUNDLE" "$BUNDLE.bak-readyagents-before-rollback-$STAMP"
    cp -p "$B" "$BUNDLE"
    node --check "$BUNDLE"
    echo "   restored $B"
  fi
  grep -q "$MARK" "$BUNDLE" || rm -f "$HELPER"
  pm2 restart campaign-api >/dev/null
  sleep 8
  echo "campaign-api: $(online) - $MARK rolled back"
  exit 0
fi

echo "== tests (the helper's rules; the real DialerEngine from a patched COPY of the bundle, fake database)"
if node --test "$SRC/test/ready-agents.test.cjs" "$SRC/test/engine.test.cjs" > "/tmp/mcm-ready-agents-tests-$STAMP.log" 2>&1; then
  echo "   pass ($(grep -cE '^ok ' "/tmp/mcm-ready-agents-tests-$STAMP.log") tests, $(grep -E '^# skipped' "/tmp/mcm-ready-agents-tests-$STAMP.log" | awk '{print $3}') skipped)"
  rm -f "/tmp/mcm-ready-agents-tests-$STAMP.log"
else
  echo "   FAILED - nothing changed. See /tmp/mcm-ready-agents-tests-$STAMP.log"; exit 1
fi

echo "== bundle"
echo "   patches on it now: $(markers "$BUNDLE" | tr '\n' ' ')"
BUNDLE_DONE=0
if grep -q "$MARK" "$BUNDLE"; then
  echo "   already patched"; BUNDLE_DONE=1
else
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check
fi

echo "== helper"
if [ ! -f "$HELPER" ]; then
  echo "   not installed - --apply installs it"
elif cmp -s "$SRC/mcm-ready-agents.cjs" "$HELPER"; then
  echo "   installed and up to date"
else
  echo "   installed, differs from this kit - --apply replaces it"
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

if [ $BUNDLE_DONE = 1 ]; then
  if cmp -s "$SRC/mcm-ready-agents.cjs" "$HELPER"; then
    echo; echo "Nothing to do - already applied, helper up to date."; exit 0
  fi
  echo "== update the helper only (bundle already patched - not touched)"
  [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-readyagents-$STAMP" && echo "   backup: $HELPER.bak-readyagents-$STAMP"
  install -m 0644 "$SRC/mcm-ready-agents.cjs" "$HELPER.new"
  node -e "require('$HELPER.new')" || { echo "   the new helper does not load - nothing changed"; rm -f "$HELPER.new"; exit 1; }
  mv -f "$HELPER.new" "$HELPER"
  if ! restart_and_check; then
    echo "   restoring the previous helper"
    [ -f "$HELPER.bak-readyagents-$STAMP" ] && cp -p "$HELPER.bak-readyagents-$STAMP" "$HELPER"
    pm2 restart campaign-api >/dev/null; sleep 8; echo "   campaign-api: $(online)"; exit 1
  fi
  echo; echo "Done - helper updated."; exit 0
fi

echo "== apply"
cp -p "$BUNDLE" "$BUNDLE.bak-readyagents-$STAMP"
echo "   backup: $BUNDLE.bak-readyagents-$STAMP"
[ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-readyagents-$STAMP"
install -m 0644 "$SRC/mcm-ready-agents.cjs" "$HELPER"
node -e "require('$HELPER')" || { echo "   the helper does not load - nothing changed"; rm -f "$HELPER"; exit 1; }
python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
if ! node --check "$BUNDLE"; then
  echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-readyagents-$STAMP" "$BUNDLE"; rm -f "$HELPER"; exit 1
fi
if ! restart_and_check; then
  echo "   rolling back"; bash "$0" --rollback; exit 1
fi
echo
echo "Done. Watch it work:  pm2 logs campaign-api --lines 0 | grep -E 'MCM_DIALER_READY_AGENTS_V1|holding agent'"
echo "Each agent's reason is logged once when it changes (not joined / off duty /"
echo "on a break / joined and Ready). Undo: bash $0 --rollback"
