#!/usr/bin/env bash
#
# MCM_MERGE_QUEUE_LEG_V1 (20 Oct 2026) - Merge works when one of the agent's
# calls was delivered by a campaign/queue (callcenter-queue.lua) to the
# browser phone.
#
# Fault (20 Oct 09:37-09:38 UTC, ext 1000 @ 1788355756574): Merge sent
# childSipCallId=836e8181-470c-1240-bd93-0cc47ac36cf8, the SIP Call-ID of the
# agent's browser leg e49eafc9 (sofia/internal/j9lg1t16mp@j9lg1t16mp.invalid)
# that the queue rang. esl-manager logged "child=none" and moved nothing:
#   - T() (src/controllers/CallController.ts __resolveLocalLegBySipCallId,
#     ~line 829) only matches a bridge's A-leg sipCallId / xCid / uuids - the
#     B-leg's own Call-ID is never stored;
#   - the 7 Oct fallback (MCM_MERGE_INCOMING_V1, lib/index.js only) asks the
#     switch, but only for bridges whose `domain` is the asker's. After the
#     queue loopback bowed out (09:36:22) the bridge record was
#     1f29ff2c (caller, sofia/internal/1000@1787400463485) <-> e49eafc9 with
#     domain = the CALLER's company, so the agent's leg was never asked.
#
# What --apply changes (lib/index.js only; 3 marked blocks, CallController
# webpack module):
#   E  every ESL event: remember each channel's own SIP Call-ID and the company
#      domains it was seen in (incl. the domain of the call that bridged it).
#   A+B  Merge resolves each Call-ID: the leg whose own Call-ID it is (events)
#      -> the old store lookup T() -> the 7 Oct lookup -> `show channels as
#      json` + uuid_getvar sip_call_id. A leg is only used when it was seen in
#      the asker's company. A leg found as the asker's own is merged with
#      -bleg (its far party moves), never moved itself. The same Merge
#      arriving twice within 5 s is done once.
#   C  if the second call's own leg is still bridged to a queue loopback leg
#      (bow-out not done yet), the real caller behind the loopback pair is
#      moved instead of loopback-b.
# Everything else is unchanged.
#
# Usage, as root:
#   bash server/services-104/apply-merge-queue-leg.sh              # dry run (default)
#   bash server/services-104/apply-merge-queue-leg.sh --apply      # patch + pm2 restart esl-manager
#   bash server/services-104/apply-merge-queue-leg.sh --rollback   # take the blocks out + restart
#   add --force to restart esl-manager while calls are up (see below)
#
# Restart cost: restarting esl-manager drops NO call on the switch (FreeSWITCH
# holds the calls). esl-manager's in-memory picture is rebuilt from nothing:
# campaign live board / agent states, History rows and recordings links of
# calls in progress, park ring-back timers, live transcripts, and the
# bridge list Merge/Transfer use for calls already up. --apply / --rollback
# REFUSE while `show calls count` is above 0 (or unreadable) unless --force.
#
# Notes:
#   - esl-manager runs the bundle /opt/esl-manager/lib/index.js. That bundle
#     already carries dist-only patches (MCM_MERGE_INCOMING_V1,
#     MCM_MONITOR_RESTORE_V1) that src/ does not have, so this kit patches the
#     bundle like those kits did; it does NOT rebuild from src (a rebuild
#     would drop them). A future rebuild from src drops this patch too: run
#     --apply again (it refuses unless MCM_MERGE_INCOMING_V1 is present).
#   - Backups: lib/index.js.bak-mergequeueleg-<stamp> and
#     lib/index.js.bak-mergequeueleg-before-rollback-<stamp>.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/merge-queue-leg"
MARK=MCM_MERGE_QUEUE_LEG_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
ESL_APP=/opt/esl-manager
ESL_LIB="$ESL_APP/lib/index.js"
ESL_SVC=esl-manager
ACORN="$ESL_APP/node_modules/acorn"
PATCHER="$KIT/patch_merge_queue_leg.py"

MODE=""; FORCE=0
for a in "$@"; do
  case "$a" in
    --apply|--rollback) [ -z "$MODE" ] || { echo "Only one of --apply / --rollback" >&2; exit 2; }; MODE="$a" ;;
    --force) FORCE=1 ;;
    -h|--help) sed -n '2,60p' "$0"; exit 0 ;;
    *) echo "Usage: $0 [--apply|--rollback] [--force]" >&2; exit 2 ;;
  esac
done

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$ESL_LIB" ] || { echo "No $ESL_LIB - is esl-manager installed here?" >&2; exit 1; }
for f in mcm-merge-queue-leg.js patch_merge_queue_leg.py tests/harness.cjs tests/bundle.test.cjs; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done
[ -d "$ACORN" ] || { echo "No $ACORN (needed by the tests)" >&2; exit 1; }

WORK=$(mktemp -d "${TMPDIR:-/tmp}/mcm-merge-queue-leg.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

pm2_field() { # name field (status|restarts|err|out|exec)
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path',''),'out':e.get('pm_out_log_path',''),'exec':e.get('pm_exec_path','')}['$2']); break
else: print('missing')"
}
log_size() { if [ -n "$1" ] && [ -f "$1" ]; then stat -c %s "$1"; else echo 0; fi; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
markers() { grep -aoE 'MCM_[A-Z0-9_]+' "$1" 2>/dev/null | sort -u || true; }
same_owner_install() { install -m "$(stat -c %a "$2")" -o "$(stat -c %u "$2")" -g "$(stat -c %g "$2")" "$1" "$2"; }
calls_up() { docker exec mcm-freeswitch fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' | grep -oE '^[0-9]+' || echo unknown; }
calls_guard() {
  local n; n=$(calls_up)
  echo "   calls up right now: $n"
  [ "$n" = 0 ] && return 0
  if [ $FORCE = 1 ]; then echo "   --force given: going ahead with $n call(s) up"; return 0; fi
  if [ "$n" = unknown ]; then echo "   could not read the call count from the switch - refusing to $1 (add --force if you are sure no call is up)"
  else echo "   refusing to $1 with $n call(s) up: esl-manager would lose its picture of them. Re-run when idle, or add --force."; fi
  return 1
}
check_pm2() {
  local st ex
  st=$(pm2_field "$ESL_SVC" status); ex=$(pm2_field "$ESL_SVC" exec)
  [ "$st" = missing ] && { echo "   pm2 has no process named $ESL_SVC - refusing"; return 1; }
  [ "$ex" = "$ESL_LIB" ] || { echo "   pm2 $ESL_SVC runs $ex, not $ESL_LIB - refusing"; return 1; }
  echo "   pm2 $ESL_SVC: $st, runs $ex"
}
restart_ok() { # seconds
  local before after
  pm2 restart "$ESL_SVC" >/dev/null
  sleep 2
  before=$(pm2_field "$ESL_SVC" restarts); sleep "$1"; after=$(pm2_field "$ESL_SVC" restarts)
  STATUS=$(pm2_field "$ESL_SVC" status)
  echo "   $ESL_SVC: $STATUS (restarts $before -> $after)"
  [ "$STATUS" = online ] && [ "$before" = "$after" ]
}
healthy() { # outlog outsize errlog errsize
  local i
  for i in $(seq 1 20); do new_lines "$1" "$2" | grep -q "Connected to FreeSWITCH ESL" && break; sleep 1; done
  new_lines "$1" "$2" | grep -q "Connected to FreeSWITCH ESL" \
    || { echo "   no 'Connected to FreeSWITCH ESL' line after the restart"; return 1; }
  echo "   ESL: Connected to FreeSWITCH ESL"
  if { new_lines "$1" "$2"; new_lines "$3" "$4"; } | grep -aqE "SyntaxError|ReferenceError|TypeError: mcmQueueLeg|Cannot find module"; then
    echo "   errors after the restart:"; { new_lines "$1" "$2"; new_lines "$3" "$4"; } | grep -aE "SyntaxError|ReferenceError|TypeError|Cannot find module" | head -3 | sed 's/^/     /'
    return 1
  fi
  if new_lines "$1" "$2" | grep -aq "NatsController ~ init ~ err"; then echo "   NATS init error after the restart"; return 1; fi
  echo "   no start-up errors"
}
restart_verify() {
  local out err osz esz
  out=$(pm2_field "$ESL_SVC" out); err=$(pm2_field "$ESL_SVC" err)
  osz=$(log_size "$out"); esz=$(log_size "$err")
  restart_ok 6 && healthy "$out" "$osz" "$err" "$esz"
}

tests() {
  echo "== tests (on copies; nothing live is touched)"
  local d="$WORK" log="$WORK/tests.log"
  cp -p "$ESL_LIB" "$d/original.js"
  if grep -q "$MARK" "$ESL_LIB"; then
    python3 "$PATCHER" "$d/original.js" --revert >/dev/null \
      || { echo "   live is patched and the blocks cannot be taken out of a copy"; return 1; }
    echo "   live is already patched; testing from a copy with the blocks taken out"
  fi
  cp -p "$d/original.js" "$d/index.js"
  python3 "$PATCHER" "$d/index.js" --apply | sed 's/^/   /' || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  grep -q "$MARK" "$d/index.js" || { echo "   the patcher did not patch the copy - nothing changed"; return 1; }
  node --check "$d/index.js" || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  echo "   patched copy parses (node --check)"
  if MCM_PATCHED_BUNDLE="$d/index.js" MCM_ORIGINAL_BUNDLE="$d/original.js" MCM_ACORN="$ACORN" \
       timeout 180 node --test "$KIT/tests/bundle.test.cjs" >"$log" 2>&1; then
    echo "   merge code of the bundle, driven with the 20 Oct shapes: $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
    grep -E '^ok ' "$log" | sed 's/^/     /'
  else
    cp "$log" "${TMPDIR:-/tmp}/mcm-merge-queue-leg-tests-$STAMP.log"
    echo "   TESTS FAILED - nothing changed. See ${TMPDIR:-/tmp}/mcm-merge-queue-leg-tests-$STAMP.log"
    grep -E '^not ok' "$log" | head -5 | sed 's/^/     /'
    return 1
  fi
  cp -p "$d/index.js" "$d/rev.js"
  python3 "$PATCHER" "$d/rev.js" --revert >/dev/null
  cmp -s "$d/rev.js" "$d/original.js" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$d/index.js" "$d/twice.js"
  if python3 "$PATCHER" "$d/twice.js" --apply >/dev/null 2>&1; then echo "   a second --apply was not refused"; return 1; fi
  cmp -s "$d/twice.js" "$d/index.js" && echo "   a second --apply is refused and changes nothing" || return 1
}

live_check() {
  echo "== checks against the live files (read only)"
  check_pm2 || return 1
  echo "   markers in lib/index.js now: $(markers "$ESL_LIB" | tr '\n' ' ')"
  if grep -q "$MARK" "$ESL_LIB"; then echo "   lib/index.js: already patched"
  else python3 "$PATCHER" "$ESL_LIB" --check | sed 's/^/   /'; [ "${PIPESTATUS[0]}" = 0 ] || return 1; fi
  echo "   calls up right now: $(calls_up)"
}

do_apply() {
  echo "== install"
  check_pm2 || return 1
  if grep -q "$MARK" "$ESL_LIB"; then echo "   already patched - nothing to do"; return 0; fi
  calls_guard "restart esl-manager" || return 1
  cp -p "$ESL_LIB" "$WORK/live.js"
  python3 "$PATCHER" "$WORK/live.js" --apply | sed 's/^/   /'
  grep -q "$MARK" "$WORK/live.js" || { echo "   the patcher refused the live file - nothing changed"; return 1; }
  node --check "$WORK/live.js" || { echo "   the patched file does not parse - nothing changed"; return 1; }
  cp -p "$ESL_LIB" "$ESL_LIB.bak-mergequeueleg-$STAMP"; echo "   backup: $ESL_LIB.bak-mergequeueleg-$STAMP"
  same_owner_install "$WORK/live.js" "$ESL_LIB"
  if restart_verify; then return 0; fi
  echo "   $ESL_SVC failed after the install - restoring $ESL_LIB.bak-mergequeueleg-$STAMP"
  cp -p "$ESL_LIB.bak-mergequeueleg-$STAMP" "$ESL_LIB"
  if restart_ok 6; then echo "   restored; $ESL_SVC is online on the previous bundle"
  else echo "   WARNING: $ESL_SVC is not healthy even on the restored bundle - check: pm2 logs $ESL_SVC --lines 50"; fi
  return 1
}

do_rollback() {
  echo "== rollback"
  check_pm2 || return 1
  grep -q "$MARK" "$ESL_LIB" || { echo "   lib/index.js does not carry $MARK - nothing to take out"; return 0; }
  calls_guard "restart esl-manager for the rollback" || return 1
  cp -p "$ESL_LIB" "$WORK/rb.js"
  if python3 "$PATCHER" "$WORK/rb.js" --revert >/dev/null && node --check "$WORK/rb.js"; then
    cp -p "$ESL_LIB" "$ESL_LIB.bak-mergequeueleg-before-rollback-$STAMP"
    same_owner_install "$WORK/rb.js" "$ESL_LIB"
    echo "   took the 3 blocks out (patched file kept as $ESL_LIB.bak-mergequeueleg-before-rollback-$STAMP)"
  else
    local b="" f later
    for f in $(ls -t "$ESL_LIB".bak-mergequeueleg-2* 2>/dev/null); do grep -q "$MARK" "$f" || { b=$f; break; }; done
    [ -n "$b" ] || { echo "   cannot take the blocks out and no clean backup - nothing changed"; return 1; }
    later=$(comm -23 <(markers "$ESL_LIB") <(markers "$b") | grep -v "^$MARK" || true)
    [ -z "$later" ] || { echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; }
    cp -p "$ESL_LIB" "$ESL_LIB.bak-mergequeueleg-before-rollback-$STAMP"
    cp -p "$b" "$ESL_LIB"; echo "   restored $b"
  fi
  if restart_verify; then echo "   $MARK rolled back"; return 0; fi
  echo "   $ESL_SVC did not come back cleanly after the rollback - putting the patched file back"
  cp -p "$ESL_LIB.bak-mergequeueleg-before-rollback-$STAMP" "$ESL_LIB"
  restart_ok 6 || true
  return 1
}

echo "$MARK - mode: ${MODE:-dry run}"
if [ "$MODE" = "--rollback" ]; then
  if do_rollback; then echo; echo "$MARK rolled back."; exit 0; fi
  echo; echo "Rollback did not finish cleanly - read the lines above."; exit 1
fi

tests || exit 1
live_check || exit 1

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Install with:"
  echo "  bash $0 --apply          # patches lib/index.js, restarts esl-manager; refuses while calls are up"
  echo "Undo later with:"
  echo "  bash $0 --rollback"
  exit 0
fi

do_apply || { echo; echo "Install failed and was undone."; exit 1; }
echo
echo "Done. Test it (agent on the browser phone, in a campaign with an inbound number):"
echo "  1. Call the campaign number from another phone; the queue rings the agent; answer; put it on hold."
echo "  2. From the agent's phone dial a second number; when answered press Merge."
echo "  3. All three hear each other. Log:"
echo "       grep -a -E '$MARK|Merge legs resolved|child transfer decision' /root/.pm2/logs/$ESL_SVC-out.log | tail"
echo "     expect 'child=<uuid>' (not 'none') and mode=bleg."
echo "Undo: bash $0 --rollback"
