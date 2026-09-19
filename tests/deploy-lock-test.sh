#!/usr/bin/env bash
#
# Tests scripts/with-deploy-lock.sh in isolation. Deploys nothing, touches no
# live tree: the lock file is a temp path and the "deploy" is `sleep`.
#
#   bash tests/deploy-lock-test.sh
#
# The two that matter are 10 and 11. Everything else is a message or an exit
# code; those two are the actual claim - that two deploys cannot start together.

set -uo pipefail

W="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/with-deploy-lock.sh"
[ -f "$W" ] || { echo "cannot find $W"; exit 1; }

S=$(mktemp -d "${TMPDIR:-/tmp}/deploy-lock-test.XXXXXX")
cleanup() {
  # Kill anything still holding the test lock, then take the directory with it.
  for p in $(ls "$S"/pgid-* 2>/dev/null); do kill -9 -"$(cat "$p")" 2>/dev/null; done
  rm -rf "$S"
}
trap cleanup EXIT

export MCM_DEPLOY_LOCK="$S/mcm.lock"
pass=0; fail=0
t(){ if [ "$2" = "$3" ]; then echo "  PASS  $1 (got $2)"; pass=$((pass+1)); else echo "  FAIL  $1 (expected $3, got $2)"; fail=$((fail+1)); fi; }
ok(){ if [ "$1" = 0 ]; then echo "  PASS  $2"; pass=$((pass+1)); else echo "  FAIL  $2"; fail=$((fail+1)); fi; }

echo "── 1. the child's exit code comes back unchanged ──"
bash "$W" -- true;            t "exit 0"  $? 0
bash "$W" -- sh -c 'exit 42'; t "exit 42" $? 42

echo "── 2. status, with nothing running ──"
bash "$W" --status >/dev/null 2>&1; t "status clean" $? 0

echo "── 3. two at once: the second is refused, the first is untouched ──"
bash "$W" -- sleep 3 & first=$!
sleep 0.5
out=$(bash "$W" -- true 2>&1); t "second run refused" $? 9
echo "$out" | grep -q "another deploy is running"; ok $? "the refusal says why"
echo "$out" | grep -q "pid:";                      ok $? "the refusal names the holder"
bash "$W" --status >/dev/null 2>&1; t "status while held" $? 9
wait $first; t "the first run still finished" $? 0

echo "── 4. a clean exit leaves nothing behind ──"
[ -f "$MCM_DEPLOY_LOCK.inprogress" ]; [ $? = 1 ]; ok $? "breadcrumb removed"

echo "── 5. --wait queues behind a running deploy ──"
bash "$W" -- sleep 2 & first=$!
sleep 0.5
st=$(date +%s); bash "$W" --wait 20 -- true; rc=$?; en=$(date +%s)
t "it ran after waiting" $rc 0
[ $((en-st)) -ge 1 ]; ok $? "it really waited ($((en-st))s)"
wait $first

echo "── 6. --wait gives up rather than hanging forever ──"
setsid bash "$W" -- sleep 6 >/dev/null 2>&1 & victim=$!
disown $victim 2>/dev/null || true   # test 7 kills it on purpose; no job-control noise
sleep 0.6
ps -o pgid= -p $victim 2>/dev/null | tr -d ' ' > "$S/pgid-victim"
bash "$W" --wait 1 -- true >/dev/null 2>&1; t "wait timed out" $? 9

echo "── 7. a KILLED deploy: the lock frees, the breadcrumb does not ──"
# This is the case a bare flock cannot report. The kernel drops the lock the
# instant the holder dies, which says nothing about the half-written live tree
# that holder may have left.
kill -9 -"$(cat "$S/pgid-victim")" 2>/dev/null; rm -f "$S/pgid-victim"; sleep 0.6
[ -f "$MCM_DEPLOY_LOCK.inprogress" ]; ok $? "breadcrumb survived the kill"
bash "$W" --status >/dev/null 2>&1;  t "status reports an interrupted deploy" $? 10
out=$(bash "$W" -- true 2>&1);       t "the next deploy is stopped"          $? 10
echo "$out" | grep -q "half-published"; ok $? "it explains what may be broken"

echo "── 8. --force-clear is the only way past it ──"
bash "$W" --force-clear -- true >/dev/null 2>&1; t "force-clear runs" $? 0
[ -f "$MCM_DEPLOY_LOCK.inprogress" ]; [ $? = 1 ]; ok $? "breadcrumb cleared"

echo "── 9. a symlinked lock file is refused ──"
# /run/lock is 1777, so the lock path is somewhere any local account can create
# a file first. A symlink there would aim a root deploy's writes elsewhere.
rm -f "$MCM_DEPLOY_LOCK"*; ln -s /etc/passwd "$MCM_DEPLOY_LOCK"
bash "$W" -- true >/dev/null 2>&1; t "symlink refused" $? 2
rm -f "$MCM_DEPLOY_LOCK"

echo "── 10. RACE: 20 deploys start together, exactly one gets in ──"
rm -f "$MCM_DEPLOY_LOCK"* "$S/won" "$S/codes"
for _ in $(seq 1 20); do
  ( bash "$W" -- sh -c "echo x >> '$S/won'; sleep 0.5" >/dev/null 2>&1; echo $? >> "$S/codes" ) &
done
wait
t "exactly one deploy ran"        "$(wc -l < "$S/won" 2>/dev/null || echo 0)" 1
t "the other 19 were refused (9)" "$(grep -c '^9$' "$S/codes" 2>/dev/null || echo 0)" 19
rm -f "$S/won" "$S/codes" "$MCM_DEPLOY_LOCK"*

echo "── 11. 8 deploys with --wait all run, and never two at once ──"
rm -f "$S/order"
for _ in $(seq 1 8); do
  ( bash "$W" --wait 30 -- sh -c "echo start >> '$S/order'; sleep 0.2; echo end >> '$S/order'" >/dev/null 2>&1 ) &
done
wait
t "all 8 ran (16 lines)" "$(grep -c . "$S/order" 2>/dev/null || echo 0)" 16
t "no two overlapped"    "$(awk 'p=="start" && $0=="start"{c++} {p=$0} END{print c+0}' "$S/order")" 0

echo
echo "pass=$pass fail=$fail"
[ "$fail" = 0 ]
