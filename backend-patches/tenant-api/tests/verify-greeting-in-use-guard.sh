#!/usr/bin/env bash
# Prove patch_greeting_in_use_guard.py on a fixture, touching nothing live.
#
# The fixture is described in make-greeting-fixture.sh: the anchor line exactly
# as read on 181, in the module shape and connection idiom transcribed from a
# LIVE tenant-api dist file in this repository. It is not the target file and
# does not claim to be.
#
# Whether the live file still carries the anchor is decided by the patch itself,
# at apply time, by counting it with comments stripped.

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH="$HERE/../patch_greeting_in_use_guard.py"
ROLLBACK="$HERE/../rollback-greeting-in-use-guard.sh"
MAKE="$HERE/make-greeting-fixture.sh"

[ -f "$PATCH" ] || { echo "missing $PATCH" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

bash "$MAKE" "$WORK"
FIXTURE="$WORK/repositories/IvrFilesRepository.js"
ORIGINAL_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"

echo "=================================================================="
echo "fixture     : $FIXTURE"
echo "fixture md5 : $ORIGINAL_MD5"
echo "=================================================================="

fail() { echo ""; echo "VERIFY FAILED: $1" >&2; exit 1; }

echo ""
echo "---- 1. CHECK IS THE DEFAULT ----"
python3 "$PATCH" --target "$FIXTURE"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$ORIGINAL_MD5" ] \
  || fail "a bare run modified the file; --check is not the default"
echo "PASS: md5 unchanged after a bare run"

echo ""
echo "---- 2. THE COMMENTED-OUT DUPLICATE IS NOT COUNTED ----"
RAW="$(grep -cF 'IvrFilesRepository.deleteGreeting = async (tenantDbName, caller, greetingData) => {' "$FIXTURE")"
[ "$RAW" -eq 2 ] || fail "the fixture should contain 2 raw copies (1 live, 1 commented), found $RAW"
python3 "$PATCH" --target "$FIXTURE" | grep -qF "anchor (live, comments stripped) : 1" \
  || fail "the patch counted the commented-out copy as live"
python3 "$PATCH" --target "$FIXTURE" | grep -qF "commented-out copy" \
  || fail "the patch did not report that it ignored a dead copy"
echo "PASS: 2 raw copies, 1 live — the dead copy was seen and excluded"
echo "      (this is the shape that nearly took out lane R on /agent/status)"

echo ""
echo "---- 3. THE MODEL IS DISCOVERED, NOT GUESSED ----"
python3 "$PATCH" --target "$FIXTURE" | grep -qF "using model   : IvrFilesModel_1" \
  || fail "the patch did not discover the greetings model from the file's own requires"
echo "PASS: found IvrFilesModel_1 from the file's own require lines"

echo ""
echo "---- 4. --apply ----"
python3 "$PATCH" --target "$FIXTURE" --apply
PATCHED_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"
[ "$PATCHED_MD5" != "$ORIGINAL_MD5" ] || fail "--apply changed nothing"
grep -qF "MCM_GREETING_IN_USE_GUARD_V1" "$FIXTURE" || fail "marker absent after apply"
echo "PASS: file changed, md5 $ORIGINAL_MD5 -> $PATCHED_MD5"

echo ""
echo "---- 5. THE DEAD COPY IS STILL DEAD AND STILL UNPATCHED ----"
if grep -A2 '^// IvrFilesRepository.deleteGreeting' "$FIXTURE" | grep -qF "__mcmAssertGreetingNotInUse"; then
  fail "the guard was inserted into the commented-out copy"
fi
echo "PASS: the commented-out copy was not touched"

echo ""
echo "---- 6. THE ORIGINAL BODY SURVIVED ----"
grep -qF 'const row = await Greeting.findOne({ where: { uuid: greetingData.uuid } });' "$FIXTURE" \
  || fail "the original body was altered"
grep -qF 'throw new HttpException_1.HttpException(404, "Greeting not found.");' "$FIXTURE" \
  || fail "the original 404 path was altered"
echo "PASS: the original statements are byte-identical"

echo ""
echo "---- 7. node --check ----"
node --check "$FIXTURE" || fail "the patched fixture does not parse"
echo "PASS: node --check OK"

echo ""
echo "---- 8. IDEMPOTENT: a second --apply must be a no-op ----"
SECOND="$(python3 "$PATCH" --target "$FIXTURE" --apply)"
echo "$SECOND"
echo "$SECOND" | grep -qF "ALREADY APPLIED" || fail "second run did not report ALREADY APPLIED"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$PATCHED_MD5" ] \
  || fail "second --apply changed the file"
echo "PASS: ALREADY APPLIED, md5 unchanged ($PATCHED_MD5)"

echo ""
echo "---- 9. DOES IT ACTUALLY GUARD? Run the patched function. ----"
node "$HERE/behaviour-greeting-in-use.cjs" "$WORK" || fail "the behaviour suite failed"
echo "PASS: the patched function behaves as specified"

echo ""
echo "---- 10. ROLLBACK CHECK IS ALSO THE DEFAULT ----"
TARGET="$FIXTURE" bash "$ROLLBACK"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$PATCHED_MD5" ] \
  || fail "a bare rollback restored the file; --check is not its default"
echo "PASS: bare rollback changed nothing"

echo ""
echo "---- 11. ROLLBACK PROVES ITS OWN UNDO ----"
TARGET="$FIXTURE" bash "$ROLLBACK" --apply
ROLLED_MD5="$(md5sum "$FIXTURE" | awk '{print $1}')"
[ "$ROLLED_MD5" = "$ORIGINAL_MD5" ] \
  || fail "rollback did not restore the original: $ORIGINAL_MD5 vs $ROLLED_MD5"
grep -qF "MCM_GREETING_IN_USE_GUARD_V1" "$FIXTURE" && fail "the marker survived the rollback"
echo "PASS: byte-identical to the original ($ROLLED_MD5), marker gone"

echo ""
echo "---- 12. A SECOND ROLLBACK IS A NO-OP ----"
AGAIN="$(TARGET="$FIXTURE" bash "$ROLLBACK" --apply)"
echo "$AGAIN" | grep -qF "NOT APPLIED" || fail "a second rollback did not report NOT APPLIED"
[ "$(md5sum "$FIXTURE" | awk '{print $1}')" = "$ORIGINAL_MD5" ] || fail "a second rollback changed the file"
echo "PASS: second rollback was a no-op"

echo ""
echo "---- 13. CONTROL: it refuses a file it does not recognise ----"
printf 'const x = 1;\n' > "$WORK/decoy.js"
set +e
python3 "$PATCH" --target "$WORK/decoy.js" > "$WORK/decoy.log" 2>&1
DECOY_RC=$?
set -e
cat "$WORK/decoy.log"
[ "$DECOY_RC" -ne 0 ] || fail "the patch accepted a file that is not the target"
echo "PASS: refused with exit $DECOY_RC — the passes above were earned"

echo ""
echo "---- 14. CONTROL: it refuses when the model is ambiguous ----"
AMB="$WORK/ambiguous.js"
{
  printf 'const A_1 = require("../models/IvrFilesModel");\n'
  printf 'const B_1 = require("../models/GreetingModel");\n'
  printf 'const IvrFilesRepository = {};\n'
  printf 'IvrFilesRepository.deleteGreeting = async (tenantDbName, caller, greetingData) => {\n'
  printf '    return 1;\n};\n'
} > "$AMB"
set +e
python3 "$PATCH" --target "$AMB" > "$WORK/amb.log" 2>&1
AMB_RC=$?
set -e
cat "$WORK/amb.log"
[ "$AMB_RC" -eq 5 ] || fail "expected exit 5 for an ambiguous model, got $AMB_RC"
echo "PASS: refused rather than guessing which model holds greetings"

echo ""
echo "---- 15. THE .bak GUARD ----"
cp "$FIXTURE" "$WORK/IvrFilesRepository.js.bak-sl-series-20260909-150722"
set +e
python3 "$PATCH" --target "$WORK/IvrFilesRepository.js.bak-sl-series-20260909-150722" > "$WORK/bak.log" 2>&1
BAK_RC=$?
set -e
[ "$BAK_RC" -eq 7 ] || fail "the patch did not refuse a .bak target (exit $BAK_RC)"
echo "PASS: refused a .bak target"

echo ""
echo "=================================================================="
echo "ALL 15 CHECKS PASSED. Nothing live was touched by any of it."
echo "=================================================================="
