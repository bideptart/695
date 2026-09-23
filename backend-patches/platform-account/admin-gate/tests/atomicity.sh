#!/usr/bin/env bash
# D-PA2-2 regression. The README says the patcher "aborts and writes nothing".
# This proves it, against the exact trigger the audit used: one of the three
# target files drifts after the anchors were measured, which on 181 happens
# roughly daily. Runs entirely on a local copy; never touches 181.
#
# Usage: tests/atomicity.sh <pristine-dist-copy>
set -uo pipefail

PRISTINE="${1:?usage: atomicity.sh <pristine-dist-copy>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BUNDLE="$(dirname "$HERE")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

pass=0; fail=0
ok()   { echo "  PASS  $1"; pass=$((pass+1)); }
bad()  { echo "  FAIL  $1"; fail=$((fail+1)); }

fresh() {
  rm -rf "$WORK/dist"
  cp -r "$PRISTINE" "$WORK/dist"
}

hashes() {
  md5sum "$WORK/dist/routers/Admin/index.js" \
         "$WORK/dist/controllers/Admin/OrganisationController.js" \
         "$WORK/dist/controllers/CronController.js" 2>/dev/null | cut -d' ' -f1 | tr '\n' ' '
}

echo "D-PA2-2: the patcher is atomic, and the rollback recovers its own failure"
echo

# ---------------------------------------------------------------- 1
echo "1. drift on the LAST target file aborts and writes nothing"
fresh
BEFORE="$(hashes)"
echo "// a hand-patch that landed after we measured" >> "$WORK/dist/controllers/CronController.js"
python3 "$BUNDLE/patch_platform_admin_gate.py" --apply "$WORK/dist" >/dev/null 2>&1
AFTER="$(md5sum "$WORK/dist/routers/Admin/index.js" "$WORK/dist/controllers/Admin/OrganisationController.js" | cut -d' ' -f1 | tr '\n' ' ')"
EXPECT="$(echo "$BEFORE" | cut -d' ' -f1,2)"
[ "$AFTER" = "$EXPECT " ] && ok "the two earlier files are untouched" || bad "earlier files were written: $AFTER vs $EXPECT"
[ ! -d "$WORK/dist/platformGate" ] && ok "the module was not installed" || bad "the module was installed anyway"
[ -z "$(find "$WORK/dist" -name '*.bak-platformgate-*' 2>/dev/null)" ] && ok "no stray backups" || bad "stray backups left behind"
[ ! -f "$WORK/dist/platformgate-manifest.json" ] && ok "no manifest, because nothing was committed" || bad "a manifest was written"

# ---------------------------------------------------------------- 2
echo
echo "2. the control: the same command on a pristine copy succeeds"
fresh
BEFORE="$(hashes)"
python3 "$BUNDLE/patch_platform_admin_gate.py" --apply "$WORK/dist" >/dev/null 2>&1
AFTER="$(hashes)"
[ "$BEFORE" != "$AFTER" ] && ok "all three files were patched" || bad "nothing was patched"
[ -d "$WORK/dist/platformGate" ] && ok "the module was installed" || bad "the module is missing"
[ -f "$WORK/dist/platformgate-manifest.json" ] && ok "a manifest was written" || bad "no manifest"

# ---------------------------------------------------------------- 3
echo
echo "3. the rollback restores from the manifest, not from a guessed stamp"
"$BUNDLE/rollback-platform-admin-gate.sh" "$WORK/dist" >/dev/null 2>&1
RC=$?
[ "$RC" = "0" ] && ok "the rollback exited 0" || bad "the rollback exited $RC"
[ "$(hashes)" = "$BEFORE" ] && ok "every original hash is back: $BEFORE" || bad "hashes are $(hashes), wanted $BEFORE"
[ ! -d "$WORK/dist/platformGate" ] && ok "the module was removed" || bad "the module is still there"
[ ! -f "$WORK/dist/platformgate-manifest.json" ] && ok "the manifest was consumed" || bad "the manifest is still there"

# ---------------------------------------------------------------- 4
echo
echo "4. a half-patched tree is refused, not patched further"
fresh
python3 "$BUNDLE/patch_platform_admin_gate.py" --apply "$WORK/dist" >/dev/null 2>&1
# put ONE file back, so the tree carries the marker in two files and not the third
cp "$WORK/dist/controllers/CronController.js.bak-platformgate-"* "$WORK/dist/controllers/CronController.js"
OUT="$(python3 "$BUNDLE/patch_platform_admin_gate.py" --apply "$WORK/dist" 2>&1)"
echo "$OUT" | grep -q "HALF PATCHED" && ok "the half-patched tree is named and refused" || bad "not refused: $(echo "$OUT" | tail -1)"
grep -q "MCM_PLATFORM_ADMIN_GATE_V1" "$WORK/dist/controllers/CronController.js" \
  && bad "it patched the odd file out anyway" || ok "nothing further was written"

# ---------------------------------------------------------------- 5
echo
echo "5. no staged temp file ever survives"
[ -z "$(find "$WORK/dist" -name '*.platformgate-staged' 2>/dev/null)" ] \
  && ok "no .platformgate-staged files remain" || bad "staged files were left behind"

echo
echo "passed $pass, failed $fail"
[ "$fail" = "0" ]
