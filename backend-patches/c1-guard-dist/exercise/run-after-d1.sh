#!/usr/bin/env bash
# The deploy order says D-1's choke point patches controllers/AuthController.js
# FIRST. This proves, against the REAL D-1 script rather than a stand-in, that:
#
#   A  D-1 applies to a replica of the live bytes
#   B  both of this package's AuthController patches then apply on top of it
#   C  the result parses, and all three markers are on the file at once
#   D  the live MCM logout privilege gate's bytes survive untouched
#   E  rolling back in reverse lands exactly on D-1's md5, then on live's
#
# D-1's directory is read, never written. Nothing here touches 104.194.8.181.
# Usage: bash run-after-d1.sh [work-dir]

set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$(cd "$HERE/.." && pwd)"
LIVE="$PKG/live-bytes/default-api/dist"
D1="$(cd "$PKG/../c1-settings-privilege" && pwd)"
WORK="${1:-$HERE/.work-d1}"
LOGS="$WORK/logs"

rm -rf "$WORK"; mkdir -p "$LOGS"

PASS=0; FAIL=0
check() {
    if [ "$2" = "$3" ]; then printf '  PASS  %-52s %s\n' "$1" "$3"; PASS=$((PASS + 1));
    else printf '  FAIL  %-52s expected %s, got %s\n' "$1" "$2" "$3"; FAIL=$((FAIL + 1)); fi
}
md5() { md5sum "$1" | cut -d' ' -f1; }

if [ ! -f "$D1/apply-settings-privilege.sh" ]; then
    echo "REFUSED: no D-1 script at $D1/apply-settings-privilege.sh"
    exit 2
fi

ROOT="$WORK/root"
mkdir -p "$ROOT/controllers" "$ROOT/helpers"
cp -a "$LIVE/." "$ROOT/"
# D-1 also edits UserController.js, which this package does not mirror. Its own
# live-bytes copy is used, read-only.
cp -p "$D1/live-bytes/controllers/UserController.js" "$ROOT/controllers/UserController.js"

AC="$ROOT/controllers/AuthController.js"
LIVE_MD5="$(md5 "$AC")"
check "the replica starts on the live AuthController md5" "52f2989ae5e68be2928e9f9cf4ca008e" "$LIVE_MD5"

# The live gate, captured before anybody touches the file.
python3 "$HERE/gate-slice.py" "$AC" "$WORK/gate-live.txt" > "$LOGS/gate-live.log" 2>&1
check "captured the live logout privilege gate" "0" "$?"

echo ""
echo "  A  D-1's choke point, first"
MCM_DIST="$ROOT" bash "$D1/apply-settings-privilege.sh" --apply > "$LOGS/d1.apply.log" 2>&1
check "D-1 applied" "0" "$?"
D1_MD5="$(md5 "$AC")"
echo "     AuthController md5 with D-1 on it: $D1_MD5"
check "D-1 moved the file" "changed" "$([ "$D1_MD5" != "$LIVE_MD5" ] && echo changed || echo unchanged)"

echo ""
echo "  B  this package's two AuthController patches, on top"
bash "$PKG/apply-auth-monitor-claims.sh" --root "$ROOT" > "$LOGS/mine.check.log" 2>&1
check "the mint's dry run succeeds on top of D-1" "0" "$?"
check "  and the dry run wrote nothing" "$D1_MD5" "$(md5 "$AC")"
grep -q "differs - another patch is on top" "$LOGS/mine.check.log"
check "  and it SAYS the md5 is no longer the pristine one" "0" "$?"

bash "$PKG/apply-auth-monitor-claims.sh" --apply --root "$ROOT" > "$LOGS/mine.apply1.log" 2>&1
check "the mint applies on top of D-1" "0" "$?"
MINE1_MD5="$(md5 "$AC")"
bash "$PKG/apply-auth-logout-self-only.sh" --apply --root "$ROOT" > "$LOGS/mine.apply2.log" 2>&1
check "MA-4 applies on top of both" "0" "$?"
BOTH_MD5="$(md5 "$AC")"

echo ""
echo "  C  all three markers on one file, and it parses"
node --check "$AC" > "$LOGS/nodecheck.log" 2>&1
check "the triply-patched file parses" "0" "$?"
check "D-1's marker is present exactly once" "1" "$(grep -o 'MCM_SETTINGS_PRIVILEGE_V1' "$AC" | wc -l)"
check "the mint's marker is present" "1" "$(grep -o 'MCM_C2_MONITOR_CLAIMS_V1' "$AC" | wc -l)"
check "MA-4's marker is present" "1" "$(grep -o 'MCM_MA4_LOGOUT_SELF_ONLY_V1' "$AC" | wc -l)"

echo ""
echo "  D  the live logout privilege gate is byte-identical"
python3 "$HERE/gate-slice.py" "$AC" "$WORK/gate-after.txt" > "$LOGS/gate-after.log" 2>&1
check "captured the gate again" "0" "$?"
cmp -s "$WORK/gate-live.txt" "$WORK/gate-after.txt"
check "the gate's bytes did not move" "0" "$?"
check "its marker still appears exactly once" "1" "$(grep -o 'MCM_LOGOUT_PRIVILEGE_GATE_V1' "$AC" | wc -l)"
python3 "$HERE/order-check.py" "$AC" MCM_MA4_LOGOUT_SELF_ONLY_V1 MCM_LOGOUT_PRIVILEGE_GATE_V1 > "$LOGS/order.log" 2>&1
check "MA-4 sits IN FRONT of it, not instead of it" "0" "$?"

echo ""
echo "  E  reverse-order rollback"
bash "$PKG/apply-auth-logout-self-only.sh" --rollback --root "$ROOT" > "$LOGS/rb1.log" 2>&1
check "MA-4 rolled back" "0" "$?"
check "  landing exactly on the mint's md5" "$MINE1_MD5" "$(md5 "$AC")"
bash "$PKG/apply-auth-monitor-claims.sh" --rollback --root "$ROOT" > "$LOGS/rb2.log" 2>&1
check "the mint rolled back" "0" "$?"
check "  landing exactly on D-1's md5, not on live's" "$D1_MD5" "$(md5 "$AC")"
MCM_DIST="$ROOT" bash "$D1/apply-settings-privilege.sh" --rollback > "$LOGS/rb3.log" 2>&1
check "D-1 rolled back" "0" "$?"
check "  landing exactly on the live md5" "$LIVE_MD5" "$(md5 "$AC")"

echo ""
echo "  F  out-of-order rollback is REFUSED, and touches nothing"
MCM_DIST="$ROOT" bash "$D1/apply-settings-privilege.sh" --apply > "$LOGS/f.d1.log" 2>&1
bash "$PKG/apply-auth-monitor-claims.sh" --apply --root "$ROOT" > "$LOGS/f.mine.log" 2>&1
bash "$PKG/apply-auth-logout-self-only.sh" --apply --root "$ROOT" > "$LOGS/f.ma4.log" 2>&1
F_MD5="$(md5 "$AC")"
bash "$PKG/apply-auth-monitor-claims.sh" --rollback --root "$ROOT" > "$LOGS/f.rb.log" 2>&1
check "rolling the mint back UNDER MA-4 is refused" "3" "$?"
check "  and the file did not move" "$F_MD5" "$(md5 "$AC")"
grep -q "NOTHING has been touched" "$LOGS/f.rb.log"
check "  and it says so out loud" "0" "$?"

echo ""
echo "==========================================================================="
echo "  checks passed: $PASS    checks failed: $FAIL"
echo "==========================================================================="
[ "$FAIL" -eq 0 ]
exit $?
