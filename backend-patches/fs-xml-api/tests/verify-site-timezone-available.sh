#!/usr/bin/env bash
# Prove patch_site_timezone_available.py on a copy, touching nothing live.
#
# The fixture is a real mirror of dialplan_service.py from this repository, NOT
# a hand-written stub: the anchors have to survive real surrounding bytes or
# they prove nothing. It is copied to a temporary directory and every step runs
# there.
#
# WHAT THIS DOES NOT PROVE. The fixture is not the live file -- its md5 differs
# from the one recorded on 181 and this repository holds EIGHT non-.bak mirrors
# of this file at eight different line numbers, none of them live. What is
# proven here is that the patch's logic, idempotency, compile gate and rollback
# behave correctly against real surrounding bytes. Whether the live file still
# carries the anchor is decided by the patch itself, at apply time, by counting
# it.
#
#   ./verify-site-timezone-available.sh

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH="$HERE/../patch_site_timezone_available.py"
ROLLBACK="$HERE/../rollback-site-timezone-available.sh"
FIXTURE_SRC="$HERE/../../sheet-remediation-20260918/dialplan-service.observed.py"

[ -f "$PATCH" ]       || { echo "missing $PATCH" >&2; exit 2; }
[ -f "$FIXTURE_SRC" ] || { echo "missing fixture $FIXTURE_SRC" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
FIXTURE="$WORK/dialplan_service.py"
cp "$FIXTURE_SRC" "$FIXTURE"

ORIGINAL_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"
echo "=================================================================="
echo "fixture      : $FIXTURE_SRC"
echo "fixture md5  : $ORIGINAL_MD5"
echo "=================================================================="

fail() { echo ""; echo "VERIFY FAILED: $1" >&2; exit 1; }

echo ""
echo "---- 1. CHECK IS THE DEFAULT: it must change nothing ----"
python3 "$PATCH" --target "$FIXTURE"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$ORIGINAL_MD5" ] \
  || fail "a bare run modified the file; --check is not the default"
echo "PASS: md5 unchanged after a bare run"

echo ""
echo "---- 2. --verify: ast proves what changes, before anything is written ----"
python3 "$PATCH" --target "$FIXTURE" --verify
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$ORIGINAL_MD5" ] \
  || fail "--verify modified the file"
echo "PASS: --verify changed nothing either"

echo ""
echo "---- 3. --apply ----"
python3 "$PATCH" --target "$FIXTURE" --apply --verify
PATCHED_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"
[ "$PATCHED_MD5" != "$ORIGINAL_MD5" ] || fail "--apply changed nothing"
echo "PASS: file changed, md5 $ORIGINAL_MD5 -> $PATCHED_MD5"

grep -qF "MCM_SITE_TIMEZONE_AVAILABLE_V1" "$FIXTURE" || fail "marker absent after apply"
grep -qF "SELECT caller_id_type, caller_id_name, timezone FROM sites" "$FIXTURE" \
  || fail "the SELECT was not widened"
grep -qF "def site_timezone(" "$FIXTURE" || fail "site_timezone was not added"
echo "PASS: marker, widened SELECT and new function all present"

echo ""
echo "---- 4. THE CONSUMER IS UNTOUCHED: still reads by name, not position ----"
grep -qF 'row.get("caller_id_type")' "$FIXTURE" || fail "the caller_id_type read changed"
grep -qF 'row.get("caller_id_name")' "$FIXTURE" || fail "the caller_id_name read changed"
if grep -qE '^\s*caller_id_type\s*,\s*caller_id_name\s*=' "$FIXTURE"; then
  fail "a positional unpack of the row appeared; widening the SELECT is unsafe"
fi
echo "PASS: both reads are still row.get(...), so the third column is invisible to them"

echo ""
echo "---- 5. IDEMPOTENT: a second --apply must be a no-op ----"
SECOND="$(python3 "$PATCH" --target "$FIXTURE" --apply)"
echo "$SECOND"
echo "$SECOND" | grep -qF "ALREADY APPLIED" || fail "second run did not report ALREADY APPLIED"
AFTER_SECOND_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"
[ "$AFTER_SECOND_MD5" = "$PATCHED_MD5" ] \
  || fail "second --apply changed the file: $PATCHED_MD5 -> $AFTER_SECOND_MD5"
echo "PASS: second --apply reported ALREADY APPLIED and md5 is unchanged ($AFTER_SECOND_MD5)"

echo ""
echo "---- 6. THE PATCHED FILE COMPILES ----"
python3 -c "import py_compile,sys,tempfile,os; f=tempfile.mkstemp(suffix='.pyc')[1]; py_compile.compile(sys.argv[1], cfile=f, doraise=True); os.remove(f)" "$FIXTURE" \
  || fail "the patched fixture does not compile"
echo "PASS: py_compile OK"

echo ""
echo "---- 7. ROLLBACK CHECK IS ALSO THE DEFAULT ----"
TARGET="$FIXTURE" bash "$ROLLBACK"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$PATCHED_MD5" ] \
  || fail "a bare rollback run restored the file; --check is not its default"
echo "PASS: bare rollback changed nothing"

echo ""
echo "---- 8. ROLLBACK PROVES ITS OWN UNDO ----"
TARGET="$FIXTURE" bash "$ROLLBACK" --apply
ROLLED_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"
[ "$ROLLED_MD5" = "$ORIGINAL_MD5" ] \
  || fail "rollback did not restore the original: $ORIGINAL_MD5 vs $ROLLED_MD5"
grep -qF "MCM_SITE_TIMEZONE_AVAILABLE_V1" "$FIXTURE" \
  && fail "the marker survived the rollback"
echo "PASS: byte-identical to the original ($ROLLED_MD5), marker gone"

echo ""
echo "---- 9. ROLLING BACK AGAIN IS A NO-OP, NOT AN ERROR ----"
AGAIN="$(TARGET="$FIXTURE" bash "$ROLLBACK" --apply)"
echo "$AGAIN"
echo "$AGAIN" | grep -qF "NOT APPLIED" || fail "a second rollback did not report NOT APPLIED"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$ORIGINAL_MD5" ] \
  || fail "a second rollback changed the file"
echo "PASS: second rollback was a no-op"

echo ""
echo "---- 10. THE CONTROL: the patch refuses a file it does not recognise ----"
DECOY="$WORK/not_the_file.py"
printf 'def unrelated():\n    return 1\n' > "$DECOY"
set +e
python3 "$PATCH" --target "$DECOY" > "$WORK/decoy.log" 2>&1
DECOY_RC=$?
set -e
cat "$WORK/decoy.log"
[ "$DECOY_RC" -ne 0 ] || fail "the patch accepted a file that is not the target"
grep -qF "REFUSING" "$WORK/decoy.log" || fail "the refusal was not reported"
echo "PASS: refused with exit $DECOY_RC — so the passes above were earned, not automatic"

echo ""
echo "---- 11. THE .bak GUARD ----"
cp "$FIXTURE_SRC" "$WORK/dialplan_service.py.bak-sl-series-20260909-150722"
set +e
python3 "$PATCH" --target "$WORK/dialplan_service.py.bak-sl-series-20260909-150722" > "$WORK/bak.log" 2>&1
BAK_RC=$?
set -e
cat "$WORK/bak.log"
[ "$BAK_RC" -eq 7 ] || fail "the patch did not refuse a .bak target (exit $BAK_RC)"
echo "PASS: refused a .bak target — the trap that has caught this project four times"

echo ""
echo "=================================================================="
echo "ALL 11 CHECKS PASSED. Nothing live was touched by any of it."
echo "=================================================================="
