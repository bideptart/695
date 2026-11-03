#!/usr/bin/env bash
#
# MCM_PREVIEW_RING_CAP_V1 (3 Nov 2026) - a Preview campaign call rings once,
# for a bounded time, and an unanswered one is reported as unanswered.
#
# What the owner saw (test case CA-PREP-10, QA Preview, ext 1000):
#   "the call is attempted 4 to 5 times, in between the no-answer message
#    plays, then it returns calling".
# What the logs show: ONE INVITE per press of Call. The switch never redialled.
# The carrier (38.147.130.91) kept that one INVITE alive and hunted routes
# under it - 7 x "183 Session Progress" over 3 minutes on
# d63e38f8-f5ff-4bb0-a335-502b35cd27e6 (+919653102407, 11:03:12-11:06:13 UTC),
# 5 x 183 then "500" after 104 s on ffbe4cc8-701e-45f3-9737-5aa617795635.
# Each 183 is the far network ringing again after its own "not answering"
# announcement. Two gaps on our side let that run:
#
#   dialplan  fs-xml-api (/opt/fs-xml-api-1.2.5/dialplan_service.py)
#             The carrier leg has leg_timeout=90, but FreeSWITCH counts early
#             media as a successful originate, so the timeout stops applying at
#             the first 183 and nothing bounds the ring. The patch sets
#             bridge_answer_timeout (MCM_CAMPAIGN_RING_CAP_SECONDS, default 45;
#             0 = off) on outbound calls that carry X-CampaignUuid - not on
#             ordinary calls, transfers or on-net calls. The far end not
#             answering 45 s after early media began ends the attempt
#             ("Answer timeout hit on ..." in freeswitch.log). pm2 restart
#             fs-xml-api.
#   esl       esl-manager (/opt/esl-manager/lib/index.js)
#             The campaign outcome took originate_disposition first, which is
#             SUCCESS for an early-media-only call, so all three calls above
#             were reported cause=SUCCESS and the leads were written
#             "ANSWERED" with billsec 0. The patch reports the real ending
#             (ORIGINATOR_CANCEL / USER_BUSY / NO_ANSWER / ALLOTTED_TIMEOUT,
#             else NO_ANSWER) when the leg was never answered, so the lead is
#             counted as ONE unanswered attempt with the no-answer retry.
#             Answered calls, engine and callback legs are untouched.
#             pm2 restart esl-manager (refused while calls are up, unless
#             --force: esl-manager rebuilds its live picture from nothing).
#
# The parts are independent. Nothing in any database is written by this script.
#
# Usage, as root:
#   bash server/services-104/apply-preview-ring-cap.sh                  # dry run, both parts
#   bash server/services-104/apply-preview-ring-cap.sh --apply          # dialplan, then esl
#   bash server/services-104/apply-preview-ring-cap.sh --apply dialplan # one part
#   bash server/services-104/apply-preview-ring-cap.sh --rollback       # esl, then dialplan
#   add --force to restart esl-manager while calls are up
#
# Backups: <file>.bak-ringcap-<stamp> and <file>.bak-ringcap-before-rollback-<stamp>.
# A rebuild of esl-manager from src, or a dialplan_service.py dropped in from
# elsewhere, removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/preview-ring-cap"
MARK=MCM_PREVIEW_RING_CAP_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

DP_APP=/opt/fs-xml-api-1.2.5
DP="$DP_APP/dialplan_service.py"
DP_SVC=fs-xml-api
DP_URL=http://127.0.0.1:9000
DP_PATCHER="$KIT/patch_dialplan.py"

ESL_APP=/opt/esl-manager
ESL_LIB="$ESL_APP/lib/index.js"
ESL_SVC=esl-manager
ESL_PATCHER="$KIT/patch_esl.py"

MODE=""; FORCE=0; PARTS=""
for a in "$@"; do
  case "$a" in
    --apply|--rollback) MODE="$a" ;;
    --force) FORCE=1 ;;
    dialplan|esl) PARTS="$PARTS $a" ;;
    -h|--help) sed -n '2,52p' "$0"; exit 0 ;;
    *) echo "Usage: $0 [--apply|--rollback] [--force] [dialplan] [esl]" >&2; exit 2 ;;
  esac
done
PARTS="${PARTS:- dialplan esl}"
WANT_DP=0; WANT_ESL=0
for p in $PARTS; do case "$p" in dialplan) WANT_DP=1 ;; esl) WANT_ESL=1 ;; esac; done

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ $WANT_DP = 0 ] || [ -f "$DP" ] || { echo "No $DP - is fs-xml-api installed here?" >&2; exit 1; }
[ $WANT_ESL = 0 ] || [ -f "$ESL_LIB" ] || { echo "No $ESL_LIB - is esl-manager installed here?" >&2; exit 1; }
for f in patch_dialplan.py patch_esl.py tests/ring_cap_test.py tests/esl_outcome.test.cjs; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done

WORK=$(mktemp -d "${TMPDIR:-/tmp}/mcm-ringcap.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# ── shared helpers ─────────────────────────────────────────────────────────
pm2_field() { # name field (status|restarts|err|out|exec)
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path',''),'out':e.get('pm_out_log_path',''),'exec':e.get('pm_exec_path','')}['$2']); break
else: print('missing')"
}
log_size() { if [ -n "$1" ] && [ -f "$1" ]; then stat -c %s "$1"; else echo 0; fi; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
markers() { grep -oE 'MCM_[A-Z0-9_]+' "$1" 2>/dev/null | sort -u || true; }
same_owner_install() { # src dest - keeps dest's mode/owner/group
  install -m "$(stat -c %a "$2")" -o "$(stat -c %u "$2")" -g "$(stat -c %g "$2")" "$1" "$2"
}
calls_up() { docker exec mcm-freeswitch fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' | grep -oE '^[0-9]+' || echo unknown; }
restart_ok() { # name seconds -> online and not restarting on its own
  local before after
  pm2 restart "$1" >/dev/null
  sleep 2
  before=$(pm2_field "$1" restarts); sleep "$2"; after=$(pm2_field "$1" restarts)
  STATUS=$(pm2_field "$1" status)
  echo "   $1: $STATUS (restarts $before -> $after)"
  [ "$STATUS" = online ] && [ "$before" = "$after" ]
}

# ── dialplan ───────────────────────────────────────────────────────────────
dp_signature() { # dir test
  local out rc=0
  out=$(cd "$1" && timeout 180 python3 -B "$2" 2>&1) || rc=$?
  printf 'exit=%s\n' "$rc"
  printf '%s\n' "$out" | grep -E '^(FAIL|ERROR):|^  FAIL ' | sort || true
}

dp_tests() {
  echo "== dialplan: tests (on copies; nothing live is touched)"
  local base="$WORK/dp-base.py" log="$WORK/dp-tests.log" d t name before after
  cp -p "$DP" "$base"
  if grep -q "$MARK" "$DP"; then
    python3 "$DP_PATCHER" "$base" --revert >/dev/null || { echo "   live is patched and the edits cannot be taken out of a copy"; return 1; }
    echo "   live is already patched; testing from a copy with the edits taken out"
  fi
  for d in before after; do
    mkdir -p "$WORK/$d"; cp -a "$DP_APP"/*.py "$WORK/$d/"; cp -p "$base" "$WORK/$d/dialplan_service.py"
    [ -d "$DP_APP/templates" ] && cp -a "$DP_APP/templates" "$WORK/$d/" || true
  done
  python3 "$DP_PATCHER" "$WORK/after/dialplan_service.py" --apply | sed 's/^/   /'
  grep -q "$MARK" "$WORK/after/dialplan_service.py" || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  python3 -m py_compile "$WORK/after/dialplan_service.py" || { echo "   the patched copy does not compile - nothing changed"; return 1; }
  if timeout 120 python3 -B "$KIT/tests/ring_cap_test.py" "$WORK/after/dialplan_service.py" >"$log" 2>&1; then
    echo "   ring_cap_test.py: $(grep -E '^Ran ' "$log") - $(tail -1 "$log")"
  else
    cp "$log" "${TMPDIR:-/tmp}/mcm-ringcap-dp-tests-$STAMP.log"
    echo "   ring_cap_test.py FAILED - nothing changed. See ${TMPDIR:-/tmp}/mcm-ringcap-dp-tests-$STAMP.log"; return 1
  fi
  # The patch must change no other test's result (some may fail today
  # already; what matters is that the set of failures is the same).
  for t in "$WORK/before"/*_test.py; do
    name=$(basename "$t")
    before=$(dp_signature "$WORK/before" "$name"); after=$(dp_signature "$WORK/after" "$name")
    if [ "$before" != "$after" ]; then
      echo "   $name: DIFFERENT after the patch - nothing changed"; diff <(echo "$before") <(echo "$after") || true; return 1
    fi
    echo "   $name: unchanged ($(head -1 <<<"$after"))"
  done
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-rev.py"
  python3 "$DP_PATCHER" "$WORK/dp-rev.py" --revert >/dev/null
  cmp -s "$WORK/dp-rev.py" "$base" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-twice.py"
  if python3 "$DP_PATCHER" "$WORK/dp-twice.py" --apply >/dev/null 2>&1; then echo "   a second --apply was not refused"; return 1; fi
  cmp -s "$WORK/dp-twice.py" "$WORK/after/dialplan_service.py" && echo "   a second --apply is refused and changes nothing" || return 1
}

dp_live_check() {
  echo "== dialplan: checks against the live file (read only)"
  if grep -q "$MARK" "$DP"; then echo "   dialplan_service.py: already patched"
  else python3 "$DP_PATCHER" "$DP" --check | sed 's/^/   /'; fi
  echo "   other patches in the live file: $(markers "$DP" | grep -v "^$MARK" | wc -l) markers"
  echo "   MCM_CAMPAIGN_RING_CAP_SECONDS in $DP_APP/fs-xml-api.env: $(grep -E '^MCM_CAMPAIGN_RING_CAP_SECONDS=' "$DP_APP/fs-xml-api.env" 2>/dev/null | cut -d= -f2 || true) (empty = default 45)"
  if curl -fsS -m 3 "$DP_URL/health" >/dev/null; then echo "   $DP_SVC answers on $DP_URL/health"; else echo "   WARNING: $DP_SVC does not answer on $DP_URL/health right now"; fi
}

dp_healthy() { # err size
  local i
  for i in $(seq 1 15); do curl -fsS -m 3 "$DP_URL/health" >/dev/null && break; sleep 1; done
  curl -fsS -m 3 "$DP_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  if new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; then
    echo "   $DP_SVC logged a Python error after the restart:"; new_lines "$1" "$2" | tail -5 | sed 's/^/     /'; return 1
  fi
  echo "   $DP_SVC healthy ($DP_URL/health)"
}

dp_apply() {
  echo "== dialplan: install"
  local err size
  if grep -q "$MARK" "$DP"; then echo "   already patched - nothing to do"; return 0; fi
  cp -p "$DP" "$WORK/dp-live.py"
  python3 "$DP_PATCHER" "$WORK/dp-live.py" --apply | sed 's/^/   /'
  grep -q "$MARK" "$WORK/dp-live.py" || { echo "   the patcher refused the live file - nothing changed"; return 1; }
  python3 -m py_compile "$WORK/dp-live.py" || { echo "   the patched file does not compile - nothing changed"; return 1; }
  cp -p "$DP" "$DP.bak-ringcap-$STAMP"; echo "   backup: $DP.bak-ringcap-$STAMP"
  same_owner_install "$WORK/dp-live.py" "$DP"
  echo "   calls up right now: $(calls_up) (a restart of fs-xml-api does not touch calls in progress)"
  err=$(pm2_field "$DP_SVC" err); size=$(log_size "$err")
  if restart_ok "$DP_SVC" 4 && dp_healthy "$err" "$size"; then return 0; fi
  echo "   $DP_SVC failed after the install - restoring $DP.bak-ringcap-$STAMP"
  cp -p "$DP.bak-ringcap-$STAMP" "$DP"
  restart_ok "$DP_SVC" 4 || echo "   WARNING: $DP_SVC is not healthy even on the restored file - check: pm2 logs $DP_SVC --lines 50"
  return 1
}

dp_rollback() {
  echo "== dialplan: rollback"
  local err size b f later
  grep -q "$MARK" "$DP" || { echo "   not patched - nothing to take out"; return 0; }
  cp -p "$DP" "$WORK/dp-rb.py"
  if python3 "$DP_PATCHER" "$WORK/dp-rb.py" --revert >/dev/null && python3 -m py_compile "$WORK/dp-rb.py"; then
    cp -p "$DP" "$DP.bak-ringcap-before-rollback-$STAMP"
    same_owner_install "$WORK/dp-rb.py" "$DP"
    echo "   took the 2 edits out (patched file kept as $DP.bak-ringcap-before-rollback-$STAMP)"
  else
    b=""
    for f in $(ls -t "$DP".bak-ringcap-2* 2>/dev/null); do grep -q "$MARK" "$f" || { b=$f; break; }; done
    [ -n "$b" ] || { echo "   cannot take the edits out and no clean backup - nothing changed"; return 1; }
    later=$(comm -23 <(markers "$DP") <(markers "$b") | grep -v "^$MARK" || true)
    [ -z "$later" ] || { echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; }
    cp -p "$DP" "$DP.bak-ringcap-before-rollback-$STAMP"; cp -p "$b" "$DP"; echo "   restored $b"
  fi
  err=$(pm2_field "$DP_SVC" err); size=$(log_size "$err")
  if restart_ok "$DP_SVC" 4 && dp_healthy "$err" "$size"; then echo "   dialplan: $MARK rolled back"; return 0; fi
  echo "   $DP_SVC did not come back cleanly after the rollback - putting the patched file back"
  cp -p "$DP.bak-ringcap-before-rollback-$STAMP" "$DP"
  restart_ok "$DP_SVC" 4 || true
  return 1
}

# ── esl ────────────────────────────────────────────────────────────────────
calls_guard() {
  local n; n=$(calls_up)
  echo "   calls up right now: $n"
  [ "$n" = 0 ] && return 0
  if [ $FORCE = 1 ]; then echo "   --force given: going ahead with $n call(s) up"; return 0; fi
  if [ "$n" = unknown ]; then echo "   could not read the call count from the switch - refusing to $1 (add --force if you are sure no call is up)"
  else echo "   refusing to $1 with $n call(s) up: esl-manager would lose its picture of them. Re-run when idle, or add --force."; fi
  return 1
}
esl_check_pm2() {
  local st ex
  st=$(pm2_field "$ESL_SVC" status); ex=$(pm2_field "$ESL_SVC" exec)
  [ "$st" = missing ] && { echo "   pm2 has no process named $ESL_SVC - refusing"; return 1; }
  [ "$ex" = "$ESL_LIB" ] || { echo "   pm2 $ESL_SVC runs $ex, not $ESL_LIB - refusing"; return 1; }
  echo "   pm2 $ESL_SVC: $st, runs $ex"
}
esl_healthy() { # outlog outsize errlog errsize
  local i
  for i in $(seq 1 20); do new_lines "$1" "$2" | grep -q "Connected to FreeSWITCH ESL" && break; sleep 1; done
  new_lines "$1" "$2" | grep -q "Connected to FreeSWITCH ESL" \
    || { echo "   no 'Connected to FreeSWITCH ESL' line after the restart"; return 1; }
  echo "   ESL: Connected to FreeSWITCH ESL"
  if { new_lines "$1" "$2"; new_lines "$3" "$4"; } | grep -aqE "SyntaxError|ReferenceError|Cannot find module"; then
    echo "   errors after the restart:"; { new_lines "$1" "$2"; new_lines "$3" "$4"; } | grep -aE "SyntaxError|ReferenceError|TypeError|Cannot find module" | head -3 | sed 's/^/     /'
    return 1
  fi
  if new_lines "$1" "$2" | grep -aq "NatsController ~ init ~ err"; then echo "   NATS init error after the restart"; return 1; fi
  echo "   no start-up errors"
}
esl_restart_verify() {
  local out err osz esz
  out=$(pm2_field "$ESL_SVC" out); err=$(pm2_field "$ESL_SVC" err)
  osz=$(log_size "$out"); esz=$(log_size "$err")
  restart_ok "$ESL_SVC" 6 && esl_healthy "$out" "$osz" "$err" "$esz"
}

esl_tests() {
  echo "== esl: tests (on copies; nothing live is touched)"
  local log="$WORK/esl-tests.log"
  cp -p "$ESL_LIB" "$WORK/original.js"
  if grep -q "$MARK" "$ESL_LIB"; then
    python3 "$ESL_PATCHER" "$WORK/original.js" --revert >/dev/null \
      || { echo "   live is patched and the block cannot be taken out of a copy"; return 1; }
    echo "   live is already patched; testing from a copy with the block taken out"
  fi
  cp -p "$WORK/original.js" "$WORK/index.js"
  python3 "$ESL_PATCHER" "$WORK/index.js" --apply | sed 's/^/   /'
  grep -q "$MARK" "$WORK/index.js" || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  node --check "$WORK/index.js" || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  echo "   patched copy parses (node --check)"
  if MCM_PATCHED_BUNDLE="$WORK/index.js" MCM_ORIGINAL_BUNDLE="$WORK/original.js" \
       timeout 120 node --test "$KIT/tests/esl_outcome.test.cjs" >"$log" 2>&1; then
    echo "   outcome code of the bundle, driven with the 3 Nov call shapes: $(grep -E '^# pass' "$log" | awk '{print $3}') pass, $(grep -E '^# fail' "$log" | awk '{print $3}') fail"
  else
    cp "$log" "${TMPDIR:-/tmp}/mcm-ringcap-esl-tests-$STAMP.log"
    echo "   TESTS FAILED - nothing changed. See ${TMPDIR:-/tmp}/mcm-ringcap-esl-tests-$STAMP.log"
    grep -E '^not ok' "$log" | head -5 | sed 's/^/     /'
    return 1
  fi
  cp -p "$WORK/index.js" "$WORK/rev.js"
  python3 "$ESL_PATCHER" "$WORK/rev.js" --revert >/dev/null
  cmp -s "$WORK/rev.js" "$WORK/original.js" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$WORK/index.js" "$WORK/twice.js"
  if python3 "$ESL_PATCHER" "$WORK/twice.js" --apply >/dev/null 2>&1; then echo "   a second --apply was not refused"; return 1; fi
  cmp -s "$WORK/twice.js" "$WORK/index.js" && echo "   a second --apply is refused and changes nothing" || return 1
}

esl_live_check() {
  echo "== esl: checks against the live file (read only)"
  esl_check_pm2 || return 1
  echo "   markers in lib/index.js now: $(markers "$ESL_LIB" | tr '\n' ' ')"
  if grep -q "$MARK" "$ESL_LIB"; then echo "   lib/index.js: already patched"
  else python3 "$ESL_PATCHER" "$ESL_LIB" --check | sed 's/^/   /'; fi
  echo "   calls up right now: $(calls_up)"
}

esl_apply() {
  echo "== esl: install"
  esl_check_pm2 || return 1
  if grep -q "$MARK" "$ESL_LIB"; then echo "   already patched - nothing to do"; return 0; fi
  calls_guard "restart esl-manager" || return 1
  cp -p "$ESL_LIB" "$WORK/live.js"
  python3 "$ESL_PATCHER" "$WORK/live.js" --apply | sed 's/^/   /'
  grep -q "$MARK" "$WORK/live.js" || { echo "   the patcher refused the live file - nothing changed"; return 1; }
  node --check "$WORK/live.js" || { echo "   the patched file does not parse - nothing changed"; return 1; }
  cp -p "$ESL_LIB" "$ESL_LIB.bak-ringcap-$STAMP"; echo "   backup: $ESL_LIB.bak-ringcap-$STAMP"
  same_owner_install "$WORK/live.js" "$ESL_LIB"
  if esl_restart_verify; then return 0; fi
  echo "   $ESL_SVC failed after the install - restoring $ESL_LIB.bak-ringcap-$STAMP"
  cp -p "$ESL_LIB.bak-ringcap-$STAMP" "$ESL_LIB"
  restart_ok "$ESL_SVC" 6 || echo "   WARNING: $ESL_SVC is not healthy even on the restored bundle - check: pm2 logs $ESL_SVC --lines 50"
  return 1
}

esl_rollback() {
  echo "== esl: rollback"
  local b f later
  esl_check_pm2 || return 1
  grep -q "$MARK" "$ESL_LIB" || { echo "   lib/index.js does not carry $MARK - nothing to take out"; return 0; }
  calls_guard "restart esl-manager for the rollback" || return 1
  cp -p "$ESL_LIB" "$WORK/rb.js"
  if python3 "$ESL_PATCHER" "$WORK/rb.js" --revert >/dev/null && node --check "$WORK/rb.js"; then
    cp -p "$ESL_LIB" "$ESL_LIB.bak-ringcap-before-rollback-$STAMP"
    same_owner_install "$WORK/rb.js" "$ESL_LIB"
    echo "   took the block out (patched file kept as $ESL_LIB.bak-ringcap-before-rollback-$STAMP)"
  else
    b=""
    for f in $(ls -t "$ESL_LIB".bak-ringcap-2* 2>/dev/null); do grep -q "$MARK" "$f" || { b=$f; break; }; done
    [ -n "$b" ] || { echo "   cannot take the block out and no clean backup - nothing changed"; return 1; }
    later=$(comm -23 <(markers "$ESL_LIB") <(markers "$b") | grep -v "^$MARK" || true)
    [ -z "$later" ] || { echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; }
    cp -p "$ESL_LIB" "$ESL_LIB.bak-ringcap-before-rollback-$STAMP"; cp -p "$b" "$ESL_LIB"; echo "   restored $b"
  fi
  if esl_restart_verify; then echo "   esl: $MARK rolled back"; return 0; fi
  echo "   $ESL_SVC did not come back cleanly after the rollback - putting the patched file back"
  cp -p "$ESL_LIB.bak-ringcap-before-rollback-$STAMP" "$ESL_LIB"
  restart_ok "$ESL_SVC" 6 || true
  return 1
}

# ── main ───────────────────────────────────────────────────────────────────
echo "$MARK - mode: ${MODE:-dry run} - parts:$PARTS"
if [ "$MODE" = "--rollback" ]; then
  rc=0
  if [ $WANT_ESL = 1 ]; then esl_rollback || rc=1; fi
  if [ $WANT_DP = 1 ]; then dp_rollback || rc=1; fi
  echo
  [ $rc = 0 ] && echo "$MARK rolled back ($PARTS )." || echo "Rollback did not finish cleanly - read the lines above."
  exit $rc
fi

if [ $WANT_DP = 1 ]; then dp_tests || exit 1; fi
if [ $WANT_ESL = 1 ]; then esl_tests || exit 1; fi
if [ $WANT_DP = 1 ]; then dp_live_check; fi
if [ $WANT_ESL = 1 ]; then esl_live_check || exit 1; fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Install with:"
  echo "  bash $0 --apply          # dialplan (restart fs-xml-api), then esl (restart esl-manager; refused while calls are up)"
  echo "Undo later with:"
  echo "  bash $0 --rollback"
  exit 0
fi

rc=0
if [ $WANT_DP = 1 ]; then dp_apply || { echo "   dialplan install failed and was undone."; rc=1; }; fi
if [ $WANT_ESL = 1 ]; then esl_apply || { echo "   esl install failed or was refused; nothing of it is installed."; rc=1; }; fi
echo
[ $rc = 0 ] || { echo "Not everything was installed - read the lines above."; exit 1; }
echo "Done ($PARTS ). Test it (QA Preview, an agent allowed to call the lead's country):"
echo "  1. Press Call on a lead whose phone you do not answer, and wait."
echo "     After about 45 s of ringing the attempt ends by itself, once:"
echo "       docker exec mcm-freeswitch grep -a 'Answer timeout hit' /var/log/freeswitch/freeswitch.log | tail -3"
echo "  2. The outcome is reported as unanswered, not SUCCESS:"
echo "       grep -a 'CampaignOutcome ~ reported' /root/.pm2/logs/$ESL_SVC-out.log | tail -3"
echo "     expect cause=ALLOTTED_TIMEOUT or NO_ANSWER (ORIGINATOR_CANCEL if you hung up first)."
echo "  3. On QA Preview › Contacts the lead shows 1 attempt used, not Answered."
echo "Undo: bash $0 --rollback [dialplan|esl]"
