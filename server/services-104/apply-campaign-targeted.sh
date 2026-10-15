#!/usr/bin/env bash
#
# MCM_CAMPAIGN_TARGETED_V1 (15 Oct 2026) - an answered Progressive / Predictive
# lead rings ONLY the agent the dialler dialled it for, and the board says who
# took it.
#
# The owner's report (15 Oct ~07:20-07:28 UTC, tenant 1788355756574, campaign
# "Test Progressive Campaign 3" 6ad0614a7e1b8fc902162b69, queue
# 6ad0614a7e1b8fc902162b56, agents 8706 and 1000): "same lead is getting
# display to all user ... if one user is getting connect to a lead other user
# getting disposition interface ... no proper indication which user has
# picked the call ... call is getting picked automatically".
#
# What the logs show:
#   campaign-api   07:20:35 lead ...b78 holding agent 8706 for sip 6bd50aae...
#                  07:20:37 lead ...b79 holding agent 1000 for sip 31569b45...
#                  (one lead per agent - the dialler was right)
#   queue service  07:20:45 call eee9d159 (= ...b78): "Ringing 2 together:
#                  8706@..., 1000@..." (strategy ring-all; since 15 Oct 03:54
#                  MCM_CAMPAIGN_DELIVERY_V1 puts every campaign member in the
#                  first ring)
#   FreeSWITCH     07:20:45 bridge to 6u3tr29a72 + o216yyfdno (8706's two
#                  browsers) and j9lg1t16mp (1000); all three auto-answer;
#                  07:20:48 j9lg1t16mp (1000) answered, 8706's legs LOSE_RACE
#   esl-manager    07:20:48 "QUEUE CALL BRIDGE DETECTED - Agent: (nobody)"
#   queue service  07:20:46-07:21:20 call 9f234250 (= ...b79, held for 1000):
#                  "Nobody can take it right now - 2 on a call" x34, then
#                  "Ringing 1 together: 8706" - the lead dialled for 1000 went
#                  to 8706, whose screen was still on a wrap-up for the lead
#                  1000 had taken.
#
# The fix, two parts (each backed up, checked and rolled back on its own):
#
#   queue   /opt/queue-agent-service/queue_agent_service.py
#           - a caller in a CAMPAIGN queue rings ONE agent, never ring-all:
#             the agent the dialler held for this lead (the leg's sip_h_X-cid,
#             read once over the event socket, = the hold's call_id in
#             agent_reservations); if that agent cannot take it (gone, or
#             still busy after CAMPAIGN_TARGET_GRACE_SECONDS, default 6, or
#             did not answer the ring) the next free agent of the queue who
#             has JOINED the campaign and has no lead of their own in flight,
#             one at a time; else nobody, and the switch asks again.
#           - a waiting campaign caller claims only the agent it would ring.
#           pm2 restart queue-agent-service
#
#   dialer  /var/www/prod/campaign-api/dist/src/index.js (CampaignLiveState)
#           - the live board names the agent a lead was offered to / bridged
#             to when the switch reports a one-agent offer only in its plural
#             fields (agent_extensions / agent_names). The agents' screens read
#             "Connected to you" / "Connected to Neel Sahani (ext 8706)" from it.
#           pm2 restart campaign-api
#
# esl-manager is not changed: the lead's leg already carries X-cid (buildExports)
# and the hold already carries the same id; nothing else was needed.
# Nothing in the database is written by this script.
#
# Usage, as root, when no campaign call is waiting in a queue (the queue
# service and the dialler restart; a waiting caller keeps hold music):
#
#   bash server/services-104/apply-campaign-targeted.sh                  # dry run (tests + checks)
#   bash server/services-104/apply-campaign-targeted.sh --apply          # both parts
#   bash server/services-104/apply-campaign-targeted.sh --apply queue    # one part (queue|dialer)
#   bash server/services-104/apply-campaign-targeted.sh --rollback       # both parts
#   bash server/services-104/apply-campaign-targeted.sh --rollback dialer
#
# What supersedes what:
#   - MCM_CAMPAIGN_DELIVERY_V1 queue part ("every member of a campaign queue
#     in the first ring") still decides who the queue COULD ring - the
#     /deliverable view the dialler asks before it holds anybody. For an
#     actual caller, this patch then narrows that to ONE agent. Keep
#     DELIVERY installed; this builds on it (it also works without it).
#   - DELIVERY's dialer helper and esl part are untouched.
#
# Rollback order:
#   1. this kit first:  apply-campaign-targeted.sh --rollback  (dialer, then queue)
#   2. then, if wanted, apply-campaign-delivery.sh --rollback, then
#      apply-dialer-ready-agents.sh --rollback, ...
#   Each part's --rollback takes exactly its own edits out (patcher --revert),
#   so it does not depend on what was applied before or after; only if that is
#   impossible does it restore its own backup, refusing when that would drop a
#   later patch. On the queue file DELIVERY and TARGETED are independent (either
#   can be taken out first). On the bundle, a kit whose rollback RESTORES an
#   older backup (rather than reverting by edit) drops this part too: re-run
#   --apply dialer afterwards.
#   - install-phone-bundle.sh copies its own queue_agent_service.py over the
#     live one and removes the queue part: run --apply queue again.
#   - a rebuild of campaign-api's dist removes the dialer part: --apply dialer.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/campaign-targeted"
DELIVERY_KIT="$HERE/campaign-delivery"
MARK=MCM_CAMPAIGN_TARGETED_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

QAS=/opt/queue-agent-service/queue_agent_service.py
QAS_PORT_URL=http://127.0.0.1:9006
CAPI=/var/www/prod/campaign-api
BUNDLE="$CAPI/dist/src/index.js"

MODE="${1:-}"
shift || true
PARTS="${*:-queue dialer}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback] [queue] [dialer]" >&2; exit 2;; esac
for p in $PARTS; do case "$p" in queue|dialer) ;; *) echo "Unknown part: $p (queue, dialer)" >&2; exit 2;; esac; done
want() { case " $PARTS " in *" $1 "*) return 0;; *) return 1;; esac; }

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { [ -n "$1" ] && [ -f "$1" ] && stat -c %s "$1" || echo 0; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
# real_errors LOG SIZE: true when the new log lines carry an exception other
# than the KeyboardInterrupt pm2's restart causes in the OLD Python process
# ("Traceback ... KeyboardInterrupt" is a clean stop - 15 Oct lesson).
real_errors() { new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; }
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }

# restart NAME SECONDS: restart, wait, and require online with no further restart.
restart_ok() {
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

newest_backup_without_mark() { # file
  local f
  for f in $(ls -t "$1".bak-targeted-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}
# restore_backup FILE: the newest backup without this mark, unless it would
# also drop a patch applied after this one.
restore_backup() {
  local file=$1 b later
  b=$(newest_backup_without_mark "$file") || { echo "   no backup of $file without $MARK - nothing changed"; return 1; }
  later=$(comm -23 <(markers "$file") <(markers "$b") | grep -v "^$MARK\$" || true)
  if [ -n "$later" ]; then
    echo "   STOPPING: restoring $b would also drop:"; echo "$later" | sed 's/^/     /'
    echo "   roll those back first. Nothing changed."; return 1
  fi
  cp -p "$file" "$file.bak-targeted-before-rollback-$STAMP"; cp -p "$b" "$file"; echo "   restored $b"
}

# ── queue ──────────────────────────────────────────────────────────────────
queue_check_live() {
  local body
  curl -fsS -m 3 "$QAS_PORT_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  # The lookup the switch makes, for a queue that does not exist: proves the
  # patched request path runs end to end (an unknown queue is not a campaign).
  body=$(curl -sS -m 5 "$QAS_PORT_URL/api/callcenter/queues/mcm-targeted-smoke/agents?strategy=ring-all&call_uuid=00000000-0000-0000-0000-000000000000" || true)
  echo "$body" | grep -q '"agents"' || { echo "   GET .../agents did not answer: $body"; return 1; }
  echo "   GET .../agents answers"
}
queue_apply() {
  echo "== queue: $QAS"
  if grep -q "$MARK" "$QAS"; then echo "   already patched"; queue_check_live || true; return 0; fi
  grep -q MCM_CAMPAIGN_DELIVERY_V1 "$QAS" || echo "   note: MCM_CAMPAIGN_DELIVERY_V1 is not on this file (works without it; the dialler's /deliverable check needs it)"
  local err size
  cp -p "$QAS" "$QAS.bak-targeted-$STAMP"; echo "   backup: $QAS.bak-targeted-$STAMP"
  python3 "$KIT/patch_queue_targeted.py" "$QAS" --apply
  err=$(pm2_field queue-agent-service err); size=$(log_size "$err")
  if restart_ok queue-agent-service 4 && queue_check_live && ! real_errors "$err" "$size"; then
    return 0
  fi
  echo "   queue part failed - restoring"; new_lines "$err" "$size" | tail -5 | sed 's/^/     /'
  cp -p "$QAS.bak-targeted-$STAMP" "$QAS"; restart_ok queue-agent-service 3 || true
  return 1
}
queue_rollback() {
  echo "== queue: rollback"
  if ! grep -q "$MARK" "$QAS"; then echo "   not patched - nothing to do"; return 0; fi
  local tmp; tmp=$(mktemp -d); cp -p "$QAS" "$tmp/q.py"
  if python3 "$KIT/patch_queue_targeted.py" "$tmp/q.py" --revert >/dev/null; then
    cp -p "$QAS" "$QAS.bak-targeted-before-rollback-$STAMP"; cp -p "$tmp/q.py" "$QAS"
    echo "   took the 3 edits out (current file kept as $QAS.bak-targeted-before-rollback-$STAMP)"
  else
    restore_backup "$QAS" || { rm -rf "$tmp"; return 1; }
  fi
  rm -rf "$tmp"
  restart_ok queue-agent-service 4
  curl -fsS -m 3 "$QAS_PORT_URL/health" >/dev/null && echo "   health ok"
}

# ── dialer (campaign-api bundle, CampaignLiveState) ────────────────────────
dialer_check_log() { # LOG SIZE: no new dialer / module errors since the restart
  local new
  new=$(new_lines "$1" "$2" | grep -E "\[dialer\].*(tick failed|board)|CampaignLiveState|SyntaxError|ReferenceError|TypeError" | head -5 || true)
  if [ -n "$new" ]; then echo "   campaign-api logged errors after the restart:"; echo "$new" | sed 's/^/     /'; return 1; fi
  echo "   no dialer errors in the first ticks"
}
dialer_apply() {
  echo "== dialer: $BUNDLE"
  if grep -q "$MARK" "$BUNDLE"; then echo "   already patched"; return 0; fi
  echo "   patches on it now: $(markers "$BUNDLE" | tr '\n' ' ')"
  local err size
  cp -p "$BUNDLE" "$BUNDLE.bak-targeted-$STAMP"; echo "   backup: $BUNDLE.bak-targeted-$STAMP"
  python3 "$KIT/patch_dialer_board.py" "$BUNDLE" --apply
  if ! node --check "$BUNDLE"; then
    echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-targeted-$STAMP" "$BUNDLE"; return 1
  fi
  err=$(pm2_field campaign-api err); size=$(log_size "$err")
  if restart_ok campaign-api 12 && dialer_check_log "$err" "$size"; then
    return 0
  fi
  echo "   dialer part failed - restoring"
  cp -p "$BUNDLE.bak-targeted-$STAMP" "$BUNDLE"; restart_ok campaign-api 8 || true
  return 1
}
dialer_rollback() {
  echo "== dialer: rollback"
  if ! grep -q "$MARK" "$BUNDLE"; then echo "   not patched - nothing to do"; return 0; fi
  local tmp; tmp=$(mktemp -d); cp -p "$BUNDLE" "$tmp/index.js"
  if python3 "$KIT/patch_dialer_board.py" "$tmp/index.js" --revert >/dev/null && node --check "$tmp/index.js"; then
    cp -p "$BUNDLE" "$BUNDLE.bak-targeted-before-rollback-$STAMP"; cp -p "$tmp/index.js" "$BUNDLE"
    echo "   took the edit out (current bundle kept as $BUNDLE.bak-targeted-before-rollback-$STAMP)"
  else
    restore_backup "$BUNDLE" || { rm -rf "$tmp"; return 1; }
    node --check "$BUNDLE"
  fi
  rm -rf "$tmp"
  restart_ok campaign-api 8
}

# ── rollback ───────────────────────────────────────────────────────────────
if [ "$MODE" = "--rollback" ]; then
  rc=0
  # The board first (it only reads what the queue does), then the queue.
  want dialer && { dialer_rollback || rc=1; }
  want queue && { queue_rollback || rc=1; }
  echo; [ $rc = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback finished with problems - see above."
  exit $rc
fi

# ── tests (copies only; nothing live is touched) ───────────────────────────
echo "== tests"
TLOG=/tmp/mcm-campaign-targeted-tests-$STAMP.log
if python3 -m unittest "$KIT/test/test_queue_targeted.py" >"$TLOG" 2>&1 \
   && node --test "$KIT/test/dialer-board.test.cjs" >>"$TLOG" 2>&1; then
  echo "   pass (queue service: $(grep -oE 'Ran [0-9]+ tests' "$TLOG" | head -1)$(grep -oE 'skipped=[0-9]+' "$TLOG" | head -1 | sed 's/^/, /'); dialer: $(grep -E '^# pass' "$TLOG" | awk '{print $3}') passed, $(grep -E '^# skipped' "$TLOG" | awk '{print $3}') skipped)"
  rm -f "$TLOG"
else
  echo "   FAILED - nothing changed. See $TLOG"; exit 1
fi

echo "== checks against the live files (read only)"
if want queue; then
  if grep -q "$MARK" "$QAS"; then echo "   queue: already patched"
  else python3 "$KIT/patch_queue_targeted.py" "$QAS" --check | sed 's/^/   queue: /'; fi
  grep -q MCM_CAMPAIGN_DELIVERY_V1 "$QAS" && echo "   queue: MCM_CAMPAIGN_DELIVERY_V1 present (this builds on it)" \
    || echo "   queue: MCM_CAMPAIGN_DELIVERY_V1 absent - works without it, but install it for the dialler's /deliverable check"
fi
if want dialer; then
  if grep -q "$MARK" "$BUNDLE"; then echo "   dialer: already patched"
  else python3 "$KIT/patch_dialer_board.py" "$BUNDLE" --check | sed 's/^/   dialer: /'; fi
  echo "   dialer: patches on the bundle: $(markers "$BUNDLE" | tr '\n' ' ')"
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply (optionally naming parts: queue dialer)."
  exit 0
fi

rc=0
# The queue first: it is what stops the wrong agent being rung.
want queue && { queue_apply || rc=1; }
want dialer && { dialer_apply || rc=1; }
echo
if [ $rc = 0 ]; then
  echo "Done ($PARTS). Watch it work:"
  echo "  pm2 logs queue-agent-service --lines 0 | grep -E 'campaign delivery|queue lookup'"
  echo "    each answered lead: offered=<the held agent> and \"Ringing <name> (ext N): the dialler dialled this lead for them.\""
  echo "  pm2 logs campaign-api --lines 0 | grep 'holding agent'"
  echo "Undo: bash $0 --rollback [queue|dialer]"
else
  echo "Some parts were not applied (each failed part was restored) - see above."
fi
exit $rc
