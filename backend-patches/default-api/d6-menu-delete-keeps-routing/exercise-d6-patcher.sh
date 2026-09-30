#!/usr/bin/env bash
# Exercises patch_d6_delete_keeps_routing.py on a LOCAL byte-identical copy of
# the real 181 files. Nothing here touches 181 and nothing here needs 181: it
# refuses to start unless the copies' md5s are the ones the patcher pins.
#
#   usage: exercise-d6-patcher.sh <workdir>
#
# <workdir> must already contain, under
#   <workdir>/pristine/var/www/prod/default-api/dist/
#     controllers/Tenant/TenantController.js            md5 11feac22cf68cb5936042a59c4bfab0f
#     controllers/Tenant/TenantDepartmentController.js  md5 6e7c1a4bcca0d04609f722c5f2619c53
#     helpers/removalRouting.js                         md5 9b0e98ab6276572eb8deafbd695a49f6
# Fetch those three with `scp mcm-api-new:...` -- a read, which 181 allows.
#
# THE ORDER, and why `fresh` is not just a copy. RC2 section 3 puts
# contact-center-authz/patch_tenant_queue_series_scope.py on TenantController.js
# at step 3 and this package at step 5c, so the bytes handed to d6 are
# 94401c96, not the pristine 11feac22. Every `fresh` tree here therefore has
# queue-series applied to the menu file first, and section 12 drives the
# pristine bytes at d6 and requires the refusal.
set -u
EX="${1:?usage: exercise-d6-patcher.sh <workdir>}"
PATCHER="$(cd "$(dirname "$0")" && pwd)/patch_d6_delete_keeps_routing.py"
QUEUE_SERIES="$(cd "$(dirname "$0")/../../contact-center-authz" && pwd)/patch_tenant_queue_series_scope.py"
E="$(cd "$(dirname "$0")" && pwd)/expected"
DIST=var/www/prod/default-api/dist
MENU="$DIST/controllers/Tenant/TenantController.js"
DEPT="$DIST/controllers/Tenant/TenantDepartmentController.js"

pass=0; fail=0
t() { if [ "$2" = "$3" ]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 -- got [$2] want [$3]"; fail=$((fail+1)); fi; }

# The ORDER position, not the live bytes: queue-series first, and its backup
# removed so the snapshot checks below see a clean tree.
fresh() {
  rm -rf "$EX/root"; cp -a "$EX/pristine" "$EX/root"
  python3 "$QUEUE_SERIES" --root "$EX/root/$DIST" --apply >/dev/null 2>&1
  find "$EX/root" -name '*.bak-queueseries-*' -delete
}
snapshot() { find "$EX/root" -printf '%P %s\n' | LC_ALL=C sort; }
run() { python3 "$PATCHER" --root "$EX/root" "$@" >"$EX/out.txt" 2>&1; echo $?; }

echo "=== 0. pristine copy, md5s equal the real 181 bytes ==="
t "menu md5" "$(md5sum "$EX/pristine/$MENU" | cut -d' ' -f1)" "11feac22cf68cb5936042a59c4bfab0f"
t "dept md5" "$(md5sum "$EX/pristine/$DEPT" | cut -d' ' -f1)" "6e7c1a4bcca0d04609f722c5f2619c53"
t "the queue-series patcher is beside this package" \
  "$([ -f "$QUEUE_SERIES" ] && echo yes || echo no)" "yes"
fresh
t "the ORDER position: queue-series leaves the menu on 94401c96" \
  "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "94401c96656ef50d715616d13465ed97"
t "and it does not touch the department file" \
  "$(md5sum "$EX/root/$DEPT" | cut -d' ' -f1)" "6e7c1a4bcca0d04609f722c5f2619c53"

echo
echo "=== 1. --check is the default and writes NOTHING under the target tree ==="
fresh
snapshot > "$EX/before.snap"
rc=$(run)
t "default run exit 0" "$rc" "0"
snapshot > "$EX/after.snap"
t "SNAPSHOT: tree byte-for-byte unchanged (no backup, no temp, no .pyc)" \
  "$(diff "$EX/before.snap" "$EX/after.snap" >/dev/null && echo same || echo CHANGED)" "same"
t "no __pycache__ anywhere under the tree" "$(find "$EX/root" -name '__pycache__' | wc -l)" "0"
t "no .bak- file" "$(find "$EX/root" -name '*.bak-*' | wc -l)" "0"
t "no nodecheck probe left behind" "$(find "$EX/root" -name '*nodecheck*' -o -name 'probe.js' | wc -l)" "0"
t "menu md5 untouched" "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "94401c96656ef50d715616d13465ed97"
t "says it wrote nothing" "$(grep -c 'NOTHING was written, anywhere' "$EX/out.txt")" "1"
rc=$(run --check)
t "explicit --check exit 0" "$rc" "0"
t "explicit --check also writes nothing" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 2. --apply patches both files, backs each up in the same step ==="
fresh
rc=$(run --apply)
t "apply exit 0" "$rc" "0"
t "menu now carries the marker" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "1"
t "dept now carries the marker" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$DEPT")" "1"
t "two backups written" "$(find "$EX/root" -name '*.bak-d6-delete-keeps-routing-*' | wc -l)" "2"
t "menu backup md5 = the pre-patch bytes" \
  "$(md5sum "$EX/root/$MENU".bak-d6-delete-keeps-routing-* | cut -d' ' -f1)" "94401c96656ef50d715616d13465ed97"
t "dept backup md5 = the pre-patch bytes" \
  "$(md5sum "$EX/root/$DEPT".bak-d6-delete-keeps-routing-* | cut -d' ' -f1)" "6e7c1a4bcca0d04609f722c5f2619c53"
t "old destructive menu statement is gone" \
  "$(grep -c 'forward_call_actions: null' "$EX/root/$MENU")" "0"
t "old destructive dept statement is gone" \
  "$(grep -c 'SET forward_call_actions = NULL' "$EX/root/$DEPT")" "0"
# The delete each block performs, by the endpoint string, which is unique per file.
order() { # <file> <cleanup-pattern> <endpoint-pattern>
  local clean call
  clean=$(grep -nE "$2" "$1" | head -1 | cut -d: -f1)
  call=$(grep -nE "$3" "$1" | head -1 | cut -d: -f1)
  [ -n "$clean" ] && [ -n "$call" ] && [ "$clean" -lt "$call" ] && echo before || echo AFTER
}
t "MENU: the clean-up now runs BEFORE the tenant-api delete" \
  "$(order "$EX/root/$MENU" 'd6Strip\(' '"ivr/delete"')" "before"
t "DEPT: the clean-up now runs BEFORE the tenant-api delete" \
  "$(order "$EX/root/$DEPT" 'd6Strip\(' 'department/delete')" "before"
# CONTROL for those two: in the pre-patch file the order is the other way round.
t "CONTROL MENU: pre-patch the delete ran first" \
  "$(order "$EX/pristine/$MENU" 'forward_call_actions: null' '"ivr/delete"')" "AFTER"
t "CONTROL DEPT: pre-patch the delete ran first" \
  "$(order "$EX/pristine/$DEPT" 'SET forward_call_actions = NULL' 'department/delete')" "AFTER"
cp "$EX/root/$MENU" "$EX/menu-patched.js"; cp "$EX/root/$DEPT" "$EX/dept-patched.js"
node --check "$EX/menu-patched.js" >/dev/null 2>&1; t "node --check patched menu" "$?" "0"
node --check "$EX/dept-patched.js" >/dev/null 2>&1; t "node --check patched dept" "$?" "0"
MENU_POST=$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)
DEPT_POST=$(md5sum "$EX/root/$DEPT" | cut -d' ' -f1)
echo "      patched menu md5 $MENU_POST"
echo "      patched dept md5 $DEPT_POST"

echo
echo "=== 3. idempotent: a second --apply is a no-op ==="
snapshot > "$EX/before.snap"
rc=$(run --apply)
t "second apply exit 0" "$rc" "0"
t "second apply says ALREADY APPLIED" "$(grep -c 'ALREADY APPLIED in both files' "$EX/out.txt")" "1"
t "second apply wrote no third backup" "$(find "$EX/root" -name '*.bak-d6-delete-keeps-routing-*' | wc -l)" "2"
t "menu bytes identical after second apply" "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "$MENU_POST"
t "dept bytes identical after second apply" "$(md5sum "$EX/root/$DEPT" | cut -d' ' -f1)" "$DEPT_POST"
t "SNAPSHOT: second apply changed nothing at all" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 4. --rollback restores both, and the marker it checks is the one --apply wrote ==="
rc=$(run --rollback)
t "rollback exit 0" "$rc" "0"
t "menu restored to the pre-patch md5" "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "94401c96656ef50d715616d13465ed97"
t "dept restored to the pre-patch md5" "$(md5sum "$EX/root/$DEPT" | cut -d' ' -f1)" "6e7c1a4bcca0d04609f722c5f2619c53"
t "marker gone from menu" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "0"
t "marker gone from dept" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$DEPT")" "0"
t "rollback confirms each restored md5" "$(grep -c 'restored md5 .* OK' "$EX/out.txt")" "2"
MARKER_IN_PATCHER=$(grep -c '^MARKER = "MCM_D6_DELETE_KEEPS_ROUTING_V1"' "$PATCHER")
t "one MARKER constant, used by apply AND rollback" "$MARKER_IN_PATCHER" "1"
t "the after-blocks carry that same marker" \
  "$(grep -l MCM_D6_DELETE_KEEPS_ROUTING_V1 "$E"/*.after.js | wc -l)" "2"

echo
echo "=== 5. TWO-PHASE rollback: one bad backup and NOTHING is written ==="
fresh
run --apply >/dev/null
# Corrupt only the DEPARTMENT backup. The menu backup is perfect.
printf '\n// tampered\n' >> "$EX/root/$DEPT".bak-d6-delete-keeps-routing-*
snapshot > "$EX/before.snap"
MENU_BEFORE=$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)
rc=$(run --rollback)
t "rollback refused with exit 3" "$rc" "3"
t "says it wrote nothing" "$(grep -c 'NOTHING was' "$EX/out.txt")" "1"
t "the GOOD menu file was NOT restored -- phase 2 never ran" \
  "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "$MENU_BEFORE"
t "menu still patched" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "1"
t "SNAPSHOT: refused rollback left the tree alone" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 6. refuses a foreign file (exit 3, nothing written) ==="
fresh
printf '\n// somebody else edited this\n' >> "$EX/root/$MENU"
snapshot > "$EX/before.snap"
rc=$(run --apply)
t "foreign menu refused, exit 3" "$rc" "3"
t "names the md5 it found and the positions it accepts" \
  "$(grep -c 'which is in no accepted position' "$EX/out.txt")" "1"
t "the OTHER file was not patched either" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$DEPT")" "0"
t "SNAPSHOT: refusal wrote nothing" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"

echo
echo "=== 7. refuses a tree with no removalRouting.js helper (the cross-file dependency) ==="
fresh
mv "$EX/root/$DIST/helpers/removalRouting.js" "$EX/root/$DIST/helpers/removalRouting.js.hidden"
rc=$(run --apply)
t "missing dependency refused, exit 3" "$rc" "3"
t "nothing patched" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "0"
mv "$EX/root/$DIST/helpers/removalRouting.js.hidden" "$EX/root/$DIST/helpers/removalRouting.js"
# The CONTROL for that zero: the same run, same tree, with the helper back.
rc=$(run --apply)
t "CONTROL: the identical run succeeds once the helper is back" "$rc" "0"

echo
echo "=== 8. refuses a backup that belongs to a different target ==="
fresh
run --apply >/dev/null
STAMP=$(ls "$EX/root/$MENU".bak-d6-delete-keeps-routing-* | sed 's/.*bak-d6-delete-keeps-routing-//')
rm "$EX/root/$DEPT".bak-d6-delete-keeps-routing-*
cp "$EX/root/$MENU".bak-d6-delete-keeps-routing-"$STAMP" "$EX/root/$DEPT".bak-d6-delete-keeps-routing-"$STAMP"
rc=$(run --rollback)
t "wrong-file backup refused, exit 3" "$rc" "3"
t "menu left patched" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "1"

echo
echo "=== 9. refuses a backup that already carries the marker ==="
fresh
run --apply >/dev/null
STAMP=$(ls "$EX/root/$MENU".bak-d6-delete-keeps-routing-* | sed 's/.*bak-d6-delete-keeps-routing-//')
cp "$EX/root/$MENU" "$EX/root/$MENU".bak-d6-delete-keeps-routing-"$STAMP"
rc=$(run --rollback)
t "post-patch backup refused, exit 3" "$rc" "3"

echo
echo "=== 10. part-applied tree is named, and --apply finishes it ==="
fresh
run --apply >/dev/null
# Put the DEPARTMENT file back by hand, leaving the menu patched.
cp "$EX/pristine/$DEPT" "$EX/root/$DEPT"
rm -f "$EX/root/$DEPT".bak-d6-delete-keeps-routing-*
rc=$(run)
t "half-applied --check exit 0" "$rc" "0"
t "says PART APPLIED" "$(grep -c 'PART APPLIED' "$EX/out.txt")" "1"
rc=$(run --apply)
t "apply finishes the remaining file" "$rc" "0"
t "dept now patched" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$DEPT")" "1"
t "menu untouched by that run" "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "1"

echo
echo "=== 11. the shipped before-blocks are the live bytes ==="
t "menu before-block appears exactly once in the live menu file" \
  "$(python3 -c "
import sys
b=open('$E/TenantController.ivrDelete-block.before.js').read().rstrip('\n')
print(open('$EX/pristine/$MENU').read().count(b))")" "1"
t "dept before-block appears exactly once in the live dept file" \
  "$(python3 -c "
import sys
b=open('$E/TenantDepartmentController.remove-block.before.js').read().rstrip('\n')
print(open('$EX/pristine/$DEPT').read().count(b))")" "1"

echo
echo "=== 12. THE ORDER: the PRISTINE menu is refused, and says which package goes first ==="
# This is the position 181 was patched from on 22 September, before RC2
# section 3 named cc-authz's default-api half. It is no longer one the ORDER
# produces, so d6 must refuse it -- and say ORDERING, not drift, or a deployer
# re-cuts a pin that is right.
rm -rf "$EX/root"; cp -a "$EX/pristine" "$EX/root"
snapshot > "$EX/before.snap"
rc=$(run --apply)
t "pristine menu refused, exit 3" "$rc" "3"
t "says ORDERING, not drift" "$(grep -c 'ORDERING mistake' "$EX/out.txt")" "1"
t "names the package that goes first" \
  "$(grep -c 'patch_tenant_queue_series_scope.py' "$EX/out.txt")" "1"
t "tells the deployer not to re-cut the pin" \
  "$(grep -c 'Do NOT re-cut this pin' "$EX/out.txt")" "1"
t "SNAPSHOT: the refusal wrote nothing" \
  "$(snapshot | diff - "$EX/before.snap" >/dev/null && echo same || echo CHANGED)" "same"
# THE CONTROL for that refusal: the identical tree with queue-series run first
# must be ACCEPTED. A patcher that refuses everything proves nothing.
python3 "$QUEUE_SERIES" --root "$EX/root/$DIST" --apply >/dev/null 2>&1
rc=$(run --apply)
t "CONTROL: the identical tree is accepted once queue-series has run" "$rc" "0"
t "and lands on the published value" \
  "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "aec06e5478f28dacf8a93c0fbe3b7ca4"
t "and the department file on its own" \
  "$(md5sum "$EX/root/$DEPT" | cut -d' ' -f1)" "d5ba3a0743a484b1ddde7e2b27717ebe"

echo
echo "=== 13. ROLLBACK still accepts the backup 181 is holding ==="
# 181 was patched from the pristine bytes at 10:49 on 22 September, so its
# backup is on 11feac22 -- a position the apply set no longer names. The
# rollback set is a superset for exactly this reason, and the remedy cannot be
# started without it.
rm -rf "$EX/root"; cp -a "$EX/pristine" "$EX/root"
STAMP=20260922-104915
python3 - "$EX/root/$DIST" "$STAMP" "$E" <<'PYEOF'
import sys, os, shutil
dist, stamp, exp = sys.argv[1], sys.argv[2], sys.argv[3]
for name, before, after in (
    ("controllers/Tenant/TenantController.js",
     "TenantController.ivrDelete-block.before.js",
     "TenantController.ivrDelete-block.after.js"),
    ("controllers/Tenant/TenantDepartmentController.js",
     "TenantDepartmentController.remove-block.before.js",
     "TenantDepartmentController.remove-block.after.js"),
):
    target = os.path.join(dist, name)
    b = open(os.path.join(exp, before)).read().rstrip("\n")
    a = open(os.path.join(exp, after)).read().rstrip("\n")
    src = open(target).read()
    assert src.count(b) == 1, name
    shutil.copy2(target, target + ".bak-d6-delete-keeps-routing-" + stamp)
    open(target, "w").write(src.replace(b, a, 1))
PYEOF
t "the 181-shaped tree carries the marker" \
  "$(grep -c MCM_D6_DELETE_KEEPS_ROUTING_V1 "$EX/root/$MENU")" "1"
t "and the menu is on the value 181 measured" \
  "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "ba9bf891c6846819b27ae68e819d95a5"
rc=$(run --rollback)
t "rollback from the off-order position exit 0" "$rc" "0"
t "menu back to the pristine bytes" \
  "$(md5sum "$EX/root/$MENU" | cut -d' ' -f1)" "11feac22cf68cb5936042a59c4bfab0f"
t "dept back to the pristine bytes" \
  "$(md5sum "$EX/root/$DEPT" | cut -d' ' -f1)" "6e7c1a4bcca0d04609f722c5f2619c53"
# THE CONTROL: a backup on bytes in NEITHER set is still refused.
rm -rf "$EX/root"; cp -a "$EX/pristine" "$EX/root"
fresh
run --apply >/dev/null
printf '\n// nobody in this programme wrote this\n' >> "$EX/root/$MENU".bak-d6-delete-keeps-routing-*
rc=$(run --rollback)
t "CONTROL: a backup on unknown bytes is still refused, exit 3" "$rc" "3"

echo
echo "-----------------------------------------"
echo "passed $pass  failed $fail"
[ "$fail" -eq 0 ] || exit 1
