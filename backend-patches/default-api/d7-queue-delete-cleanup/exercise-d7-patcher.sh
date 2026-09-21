#!/usr/bin/env bash
# Exercises patch_d7_queue_delete_cleanup.py on a LOCAL byte-identical copy of
# the real 181 files. Nothing here touches 181 and nothing here needs it: it
# refuses to start unless the copies' md5s are the ones the patcher pins.
#
#   usage: exercise-d7-patcher.sh <workdir>
#
# <workdir>/pristine/var/www/prod/default-api/dist/ must already hold
#   controllers/CallQueue/CallQueueControllerNew.js  md5 b167051111bf02d3da9a78328516b755
#   helpers/removalRouting.js                        md5 9b0e98ab6276572eb8deafbd695a49f6
#   models/QueueModel.js                             (any bytes; only presence is asserted)
# Fetch them with `scp mcm-api-new:...` -- a read, which 181 allows.
set -u
EX="${1:?usage: exercise-d7-patcher.sh <workdir>}"
HOME_DIR="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HOME_DIR/patch_d7_queue_delete_cleanup.py"
DIST=var/www/prod/default-api/dist
CTRL="$DIST/controllers/CallQueue/CallQueueControllerNew.js"
NEW1="$DIST/helpers/routingSlots.js"
NEW2="$DIST/helpers/queueRemoval.js"
NEW3="$DIST/services/QueueReferenceCleanup.js"

pass=0; fail=0
t() { if [ "$2" = "$3" ]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 -- got [$2] want [$3]"; fail=$((fail+1)); fi; }
fresh() { rm -rf "$EX/root"; cp -a "$EX/pristine" "$EX/root"; }
snapshot() { find "$EX/root" -printf '%P %s\n' | LC_ALL=C sort; }
run() { python3 "$PATCHER" --root "$EX/root" "$@" >"$EX/out.txt" 2>&1; echo $?; }

echo "=== 0. the pristine copy is the real 181 bytes, and the shipped .js is reproducible ==="
t "controller md5" "$(md5sum "$EX/pristine/$CTRL" | cut -d' ' -f1)" "b167051111bf02d3da9a78328516b755"
node "$HOME_DIR/build-dist-files.cjs" --check > "$EX/built.txt" 2>&1
t "build-dist-files.cjs --check re-derives routingSlots.js" \
  "$(grep -c '909993067458a612d3e91bc8e6718aaa' "$EX/built.txt")" "1"
t "  ... queueRemoval.js" "$(grep -c 'f1bfd4833bc5d8ae93f91e7e830b9e25' "$EX/built.txt")" "1"
t "  ... QueueReferenceCleanup.js" "$(grep -c '07bee401ca246427a59324f14b53be67' "$EX/built.txt")" "1"

echo
echo "=== 1. --check is the default and writes NOTHING under the target tree ==="
fresh
snapshot > "$EX/before.snap"
rc=$(run)
t "default run exit 0" "$rc" "0"
t "SNAPSHOT: tree byte-for-byte unchanged (no backup, no new file, no .pyc)" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"
t "no __pycache__" "$(find "$EX/root" -name '__pycache__' | wc -l)" "0"
t "no nodecheck probe left behind" "$(find "$EX/root" -name '*nodecheck*' -o -name 'probe.js' | wc -l)" "0"
t "says it wrote nothing" "$(grep -c 'NOTHING was written, anywhere' "$EX/out.txt")" "1"
t "names the three files it would install" "$(grep -c 'would install' "$EX/out.txt")" "3"

echo
echo "=== 2. --apply installs the three files and patches the controller ==="
fresh
rc=$(run --apply)
t "apply exit 0" "$rc" "0"
t "controller carries the marker" "$(grep -c MCM_D7_QUEUE_DELETE_CLEANUP_V1 "$EX/root/$CTRL")" "1"
t "routingSlots.js installed" "$(md5sum "$EX/root/$NEW1" | cut -d' ' -f1)" "909993067458a612d3e91bc8e6718aaa"
t "queueRemoval.js installed" "$(md5sum "$EX/root/$NEW2" | cut -d' ' -f1)" "f1bfd4833bc5d8ae93f91e7e830b9e25"
t "QueueReferenceCleanup.js installed" "$(md5sum "$EX/root/$NEW3" | cut -d' ' -f1)" "07bee401ca246427a59324f14b53be67"
t "one backup written" "$(find "$EX/root" -name '*.bak-d7-queue-delete-cleanup-*' | wc -l)" "1"
t "backup md5 = the pre-patch bytes" \
  "$(md5sum "$EX/root/$CTRL".bak-d7-queue-delete-cleanup-* | cut -d' ' -f1)" "b167051111bf02d3da9a78328516b755"
t "removalRouting.js was NOT touched" \
  "$(md5sum "$EX/root/$DIST/helpers/removalRouting.js" | cut -d' ' -f1)" "9b0e98ab6276572eb8deafbd695a49f6"
node --check "$EX/root/$CTRL" >/dev/null 2>&1; t "node --check patched controller" "$?" "0"
node --check "$EX/root/$NEW3" >/dev/null 2>&1; t "node --check installed service" "$?" "0"
# The clean-up must be called before the delete endpoint, in the patched text.
clean=$(grep -n 'cleanUpQueueReferences' "$EX/root/$CTRL" | head -1 | cut -d: -f1)
call=$(grep -n '"queue/delete"' "$EX/root/$CTRL" | head -1 | cut -d: -f1)
t "the clean-up runs BEFORE the campaign-api delete" \
  "$([ "$clean" -lt "$call" ] && echo before || echo AFTER)" "before"
# CONTROL: in the pre-patch file there is no clean-up at all.
t "CONTROL: the pre-patch controller has no clean-up call" \
  "$(grep -c 'cleanUpQueueReferences' "$EX/pristine/$CTRL")" "0"
CTRL_POST=$(md5sum "$EX/root/$CTRL" | cut -d' ' -f1)

echo
echo "=== 3. idempotent: a second --apply is a no-op ==="
snapshot > "$EX/before.snap"
rc=$(run --apply)
t "second apply exit 0" "$rc" "0"
t "says ALREADY APPLIED" "$(grep -c 'ALREADY APPLIED' "$EX/out.txt")" "1"
t "no second backup" "$(find "$EX/root" -name '*.bak-d7-queue-delete-cleanup-*' | wc -l)" "1"
t "controller bytes identical" "$(md5sum "$EX/root/$CTRL" | cut -d' ' -f1)" "$CTRL_POST"
t "SNAPSHOT: second apply changed nothing at all" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 4. --rollback puts the controller back and removes only what it installed ==="
rc=$(run --rollback)
t "rollback exit 0" "$rc" "0"
t "controller restored to the pre-patch md5" "$(md5sum "$EX/root/$CTRL" | cut -d' ' -f1)" "b167051111bf02d3da9a78328516b755"
t "marker gone" "$(grep -c MCM_D7_QUEUE_DELETE_CLEANUP_V1 "$EX/root/$CTRL")" "0"
t "routingSlots.js removed" "$([ -e "$EX/root/$NEW1" ] && echo still-there || echo gone)" "gone"
t "queueRemoval.js removed" "$([ -e "$EX/root/$NEW2" ] && echo still-there || echo gone)" "gone"
t "QueueReferenceCleanup.js removed" "$([ -e "$EX/root/$NEW3" ] && echo still-there || echo gone)" "gone"
t "removalRouting.js is still there" "$([ -e "$EX/root/$DIST/helpers/removalRouting.js" ] && echo there || echo GONE)" "there"
t "one MARKER constant, used by apply AND rollback" \
  "$(grep -c '^MARKER = \"MCM_D7_QUEUE_DELETE_CLEANUP_V1\"' "$PATCHER")" "1"
t "the after-block carries that same marker" \
  "$(grep -c MCM_D7_QUEUE_DELETE_CLEANUP_V1 "$HOME_DIR/expected/CallQueueControllerNew.removeCallQueue-block.after.js")" "1"

echo
echo "=== 5. TWO-PHASE rollback: one file somebody else changed and NOTHING is undone ==="
fresh
run --apply >/dev/null
printf '\n// somebody else edited this\n' >> "$EX/root/$NEW2"
snapshot > "$EX/before.snap"
rc=$(run --rollback)
t "rollback refused with exit 3" "$rc" "3"
t "says nothing was written or removed" "$(grep -c 'NOTHING was written or removed' "$EX/out.txt")" "1"
t "the controller was NOT restored -- phase 2 never ran" \
  "$(grep -c MCM_D7_QUEUE_DELETE_CLEANUP_V1 "$EX/root/$CTRL")" "1"
t "the other two installed files are still there" \
  "$([ -e "$EX/root/$NEW1" ] && [ -e "$EX/root/$NEW3" ] && echo there || echo GONE)" "there"
t "SNAPSHOT: refused rollback left the tree alone" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 6. refuses a foreign controller (exit 3, nothing written) ==="
fresh
printf '\n// somebody else edited this\n' >> "$EX/root/$CTRL"
snapshot > "$EX/before.snap"
rc=$(run --apply)
t "foreign controller refused, exit 3" "$rc" "3"
t "names the md5 mismatch" "$(grep -c 'not the pinned b167051111bf02d3da9a78328516b755' "$EX/out.txt")" "1"
t "no file was installed" "$([ -e "$EX/root/$NEW1" ] && echo installed || echo none)" "none"
t "SNAPSHOT: refusal wrote nothing" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 7. refuses to overwrite a file somebody else already put there ==="
fresh
mkdir -p "$(dirname "$EX/root/$NEW2")"
printf '// not ours\n' > "$EX/root/$NEW2"
rc=$(run --apply)
t "foreign install target refused, exit 3" "$rc" "3"
t "that file is untouched" "$(cat "$EX/root/$NEW2")" "// not ours"
t "the controller was not patched" "$(grep -c MCM_D7_QUEUE_DELETE_CLEANUP_V1 "$EX/root/$CTRL")" "0"

echo
echo "=== 8. refuses a tree without the helper the installed service calls ==="
fresh
mv "$EX/root/$DIST/helpers/removalRouting.js" "$EX/root/$DIST/helpers/removalRouting.js.hidden"
rc=$(run --apply)
t "missing dependency refused, exit 3" "$rc" "3"
mv "$EX/root/$DIST/helpers/removalRouting.js.hidden" "$EX/root/$DIST/helpers/removalRouting.js"
rc=$(run --apply)
t "CONTROL: the identical run succeeds once the helper is back" "$rc" "0"

echo
echo "=== 9. refuses a tree without the Mongo model the service sweeps with ==="
fresh
mv "$EX/root/$DIST/models/QueueModel.js" "$EX/root/$DIST/models/QueueModel.js.hidden"
rc=$(run --apply)
t "missing model refused, exit 3" "$rc" "3"
t "nothing installed" "$([ -e "$EX/root/$NEW1" ] && echo installed || echo none)" "none"

echo
echo "=== 10. the shipped before-block is the live bytes ==="
t "before-block appears exactly once in the live controller" \
  "$(python3 -c "
b=open('$HOME_DIR/expected/CallQueueControllerNew.removeCallQueue-block.before.js').read().rstrip('\n')
print(open('$EX/pristine/$CTRL').read().count(b))")" "1"

echo
echo "-----------------------------------------"
echo "passed $pass  failed $fail"
[ "$fail" -eq 0 ] || exit 1
