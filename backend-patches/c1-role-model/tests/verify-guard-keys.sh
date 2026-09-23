#!/bin/bash
# Every RequireWorkdayPermission key at every call site in the WHOLE src tree, checked against the real constants.
# RequireWorkdayPermission throws at MODULE LOAD on a key it does not know, so a typo stops default-api starting.
# Call sites are not only in src/routers: controllers and middlewares register guards too, and one passes a variable.
#   bash verify-guard-keys.sh            source only
#   bash verify-guard-keys.sh --live     source AND the deployed constants on 104.194.8.181 (read-only)
# Exit 0 pass, 1 a real failure, 2 the harness could not run or its own control did not fire.
set -u

API="${MCM_API_SRC:-}"
LIVE=0
[ "${1:-}" = "--live" ] && LIVE=1

# MCM_API_SRC only. This tree ships the change as a bundle and a patch, not as
# a default-api source checkout, so there is no in-tree default to fall back to
# and nothing outside this tree is read at run time (audit D-A1). Exit 77 is a
# DECLARED skip the gate counts and prints; it is not a pass.
if [ -z "${API:-}" ] || [ ! -d "${API:-}/src" ]; then
  echo "GATE SKIP: verify-guard-keys needs a default-api source checkout. Set MCM_API_SRC. NOT RUN, NOT PASSED."
  exit 77
fi
CONSTS="$API/src/constants/workdayPermissions.ts"
[ -f "$CONSTS" ] || { echo "REFUSED: $CONSTS is not there, so nothing could be checked against."; exit 2; }

# Call sites in src/middlewares/CompanySettingsSectionGuard.ts are known to pass a runtime key.
DYN_ACK="src/middlewares/CompanySettingsSectionGuard.ts"

FAILED=0
CHECKS=0
check() {
  CHECKS=$((CHECKS+1))
  if [ "$2" = "$3" ]; then printf '  ok    %-58s %s\n' "$1" "$2"
  else printf '  FAIL  %-58s got %s, wanted %s\n' "$1" "$2" "$3"; FAILED=$((FAILED+1)); fi
}

# Literal keys written at a call site, anywhere under the directory given.
scan_literal() {
  grep -rhoE 'RequireWorkdayPermission\([[:space:]]*"[^"]+"|othersKey:[[:space:]]*"[^"]+"' "$1" 2>/dev/null \
    | grep -oE '"[^"]+"' | tr -d '"' | sort -u
}

# Call sites whose first argument starts with an identifier, i.e. a runtime value, not a literal.
scan_dynamic() {
  grep -rnE 'RequireWorkdayPermission\([[:space:]]*[A-Za-z_$]' "$1" 2>/dev/null
}

count_lines() { printf '%s\n' "$1" | grep -c . ; }
has_key() { printf '%s\n' "$1" | grep -qx "$2"; }

# ---------------------------------------------------------------------------
printf '\n== self-test: the scan is run over a fixture whose answer is known\n'
FIX=$(mktemp -d "${TMPDIR:-/tmp}/mcm-guard-fixture-XXXXXX")
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${FIX:-}" ] && [ -d "${FIX:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
mkdir -p "$FIX/src/controllers/Tenant" "$FIX/src/middlewares" "$FIX/src/routers"
printf 'const agentScheduleGuard = RequireWorkdayPermission("reports.agents.schedule");\n' \
  > "$FIX/src/controllers/Tenant/FixtureController.ts"
printf 'const workdayGuard = options.workdayGuard || ((key: WorkdayKey) => RequireWorkdayPermission(key));\n' \
  > "$FIX/src/middlewares/FixtureSectionGuard.ts"
printf 'router.post("/duty", RequireWorkdayPermission("duty.own", { othersKey: "duty.others" }));\n' \
  > "$FIX/src/routers/fixtureRoute.ts"

FIX_ALL=$(scan_literal "$FIX/src")
FIX_ROUTERS=$(scan_literal "$FIX/src/routers")
FIX_DYN=$(scan_dynamic "$FIX/src")
FIX_DYN_COUNT=$(count_lines "$FIX_DYN")

has_key "$FIX_ALL" "reports.agents.schedule"
check "CONTROL: whole-tree scan finds a controller key it contains" "$?" "0"
has_key "$FIX_ALL" "zzz.invented.control"
check "NEGATIVE CONTROL: the same scan does not find an invented key" "$?" "1"
has_key "$FIX_ROUTERS" "reports.agents.schedule"
check "CONTROL: a routers-only scan MISSES that key (the old bug)" "$?" "1"
check "CONTROL: the runtime-key detector fires on a known dynamic site" "$FIX_DYN_COUNT" "1"
rm -rf "$FIX"

if [ "$FAILED" -ne 0 ]; then
  echo "REFUSED: the harness's own control did not fire. Its zeros would prove nothing. Fix the scan, not the source."
  exit 2
fi

# ---------------------------------------------------------------------------
printf '\n== source: %s  (whole src tree)\n' "$API"

SRC_KEYS=$(sed -n '/export const WORKDAY_KEYS = \[/,/\] as const;/p' "$CONSTS" | grep -o '"[a-z][a-z.]*"' | tr -d '"' | sort -u)
SRC_KEY_COUNT=$(count_lines "$SRC_KEYS")
check "constants parsed at all (positive control)" "$([ "$SRC_KEY_COUNT" -gt 0 ] && echo yes || echo no)" "yes"
has_key "$SRC_KEYS" "duty.others"
check "CONTROL: a key we know is there is found" "$?" "0"
has_key "$SRC_KEYS" "zzz.invented"
check "NEGATIVE CONTROL: an invented key is not" "$?" "1"

USED=$(scan_literal "$API/src")
USED_COUNT=$(count_lines "$USED")
ROUTER_USED=$(scan_literal "$API/src/routers")
ROUTER_COUNT=$(count_lines "$ROUTER_USED")
ALL_SITES=$(grep -rnE 'RequireWorkdayPermission\(|othersKey:[[:space:]]*"' "$API/src" 2>/dev/null)
SITE_COUNT=$(count_lines "$ALL_SITES")
OUTSIDE=$(printf '%s\n' "$ALL_SITES" | grep -v "^$API/src/routers/" | grep -c .)

check "call sites yielded keys (positive control)" "$([ "$USED_COUNT" -gt 0 ] && echo yes || echo no)" "yes"
check "the scan reaches OUTSIDE src/routers" "$([ "$OUTSIDE" -gt 0 ] && echo yes || echo no)" "yes"
check "whole-tree key set is not smaller than routers-only" "$([ "$USED_COUNT" -ge "$ROUTER_COUNT" ] && echo yes || echo no)" "yes"
printf '  ...   %s keys declared · %s keys used across src (routers alone: %s) · %s call-site lines, %s outside src/routers\n' \
  "$SRC_KEY_COUNT" "$USED_COUNT" "$ROUTER_COUNT" "$SITE_COUNT" "$OUTSIDE"

UNKNOWN=0
for k in $USED; do
  if ! has_key "$SRC_KEYS" "$k"; then
    printf '  FAIL  a call site asks for a key the constants do not carry: %s\n' "$k"
    UNKNOWN=$((UNKNOWN+1))
  fi
done
check "SOURCE: no call site names an unknown key" "$UNKNOWN" "0"

# ---------------------------------------------------------------------------
printf '\n== runtime keys: call sites that CANNOT be checked statically\n'
DYN=$(scan_dynamic "$API/src")
DYN_COUNT=0
DYN_UNACK=0
while IFS= read -r line; do
  [ -z "$line" ] && continue
  DYN_COUNT=$((DYN_COUNT+1))
  rel="${line#$API/}"; rel="${rel%%:*}"
  printf '  UNRESOLVABLE  %s\n' "${line#$API/}"
  case " $DYN_ACK " in
    *" $rel "*) printf '                acknowledged: its key comes from its caller and is not visible here.\n' ;;
    *) printf '                NOT acknowledged. Whatever key reaches this line is unchecked, and a wrong one stops default-api starting.\n'
       DYN_UNACK=$((DYN_UNACK+1)) ;;
  esac
done <<< "$DYN"
printf '  ...   %s call site(s) pass a runtime value as the key. This script cannot prove those safe.\n' "$DYN_COUNT"
check "no UNACKNOWLEDGED runtime-key call site" "$DYN_UNACK" "0"

# ---------------------------------------------------------------------------
printf '\n== module load: drive the real check the guard runs\n'
NODEOUT=$(mktemp "${TMPDIR:-/tmp}/mcm-guard-keys-XXXXXX")
node -e '
const fs = require("fs");
const src = fs.readFileSync(process.argv[1], "utf8");
const m = src.match(/export const WORKDAY_KEYS = \[([\s\S]*?)\] as const;/);
if (!m) { console.log("PARSE_FAIL"); process.exit(1); }
const keys = [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
const isWorkdayKey = (k) => keys.includes(String(k ?? ""));
const wouldThrow = (k) => { try { if (!isWorkdayKey(k)) throw new Error("x"); return "no"; } catch { return "yes"; } };
console.log(["duty.others", "reports.agents.schedule", "workforce.decide", "zzz.invented"].map(k => k + "=" + wouldThrow(k)).join(" "));
' "$CONSTS" > "$NODEOUT" 2>&1
THROWS=$(cat "$NODEOUT"); rm -f "$NODEOUT"
printf '  ...   %s\n' "$THROWS"
echo "$THROWS" | grep -q "duty.others=no"
check "CONTROL: a real key does NOT throw at module load" "$?" "0"
echo "$THROWS" | grep -q "reports.agents.schedule=no"
check "the controller key (outside routers) does NOT throw" "$?" "0"
echo "$THROWS" | grep -q "zzz.invented=yes"
check "an invented key DOES throw at module load" "$?" "0"

# ---------------------------------------------------------------------------
if [ "$LIVE" -eq 1 ]; then
  printf '\n== live: 104.194.8.181 /var/www/prod/default-api/dist (read-only)\n'
  LIVE_KEYS=$(ssh -o ConnectTimeout=20 mcm-api-new \
    "sed -n '/WORKDAY_KEYS = \[/,/\];/p' /var/www/prod/default-api/dist/constants/workdayPermissions.js | grep -o '\"[a-z][a-z.]*\"' | tr -d '\"' | sort -u" 2>/dev/null)
  LIVE_COUNT=$(count_lines "$LIVE_KEYS")
  check "live constants were read at all (positive control)" "$([ "$LIVE_COUNT" -gt 0 ] && echo yes || echo no)" "yes"
  has_key "$LIVE_KEYS" "duty.others"
  check "CONTROL: duty.others is live" "$?" "0"
  has_key "$LIVE_KEYS" "zzz.invented"
  check "NEGATIVE CONTROL: an invented key is not live" "$?" "1"

  MISSING=0
  for k in $USED; do
    if ! has_key "$LIVE_KEYS" "$k"; then
      printf '  FAIL  a call site in this source names %s, which the DEPLOYED constants do not carry.\n' "$k"
      printf '        Deploying that file without the constants would stop default-api starting.\n'
      MISSING=$((MISSING+1))
    fi
  done
  check "LIVE: every key this source uses exists on 181" "$MISSING" "0"
  printf '  ...   %s keys live, %s keys in this source\n' "$LIVE_COUNT" "$SRC_KEY_COUNT"
fi

printf '\n%s\n' "-------------------------------------------------------------"
MIN=15
[ "$LIVE" -eq 1 ] && MIN=19
if [ "$CHECKS" -lt "$MIN" ]; then echo "REFUSED: only $CHECKS checks ran, expected at least $MIN. Something did not execute."; exit 2; fi
if [ "$FAILED" -eq 0 ]; then echo "GUARD KEYS OK. $CHECKS checks, 0 failed. $DYN_COUNT runtime key(s) remain unprovable here."; exit 0; fi
echo "GUARD KEYS FAILED. $CHECKS checks, $FAILED failed."; exit 1
