#!/bin/bash
# EVERY guarded key on EVERY route, checked against the REAL constants.
#
# WHY THIS EXISTS. RequireWorkdayPermission throws at MODULE LOAD on a key it
# does not know (WorkdayPermissionGuard.ts, "A typo in a route file must fail at
# start-up, not at request time"). That is the right design and it has a sharp
# edge: a route file naming a key the deployed constants do not carry does not
# fail the request, it stops default-api from starting. An earlier attempt used
# `workforce.decide` on three routes; applying it and restarting would have
# taken the API down.
#
# So this script extracts every key actually written in every router file and
# asks the REAL constants module whether each one exists -- once for the source
# in the worktree, once for the bytes deployed on 181.
#
#   bash verify-guard-keys.sh                      source only
#   bash verify-guard-keys.sh --live               source AND the live dist on 181
#
# It NEVER passes vacuously: if the extraction finds no keys at all, or the
# positive control key is missing, it exits 2 rather than reporting success.
set -u

API="${MCM_API_SRC:-}"
LIVE=0
[ "${1:-}" = "--live" ] && LIVE=1

if [ -z "$API" ]; then
  for c in "$(dirname "$0")/../../../../../scratchpad/c1c2c3-a983fd05/wt/default-api" /home/ucaas/UCAAS/mcm-repos/default-api; do
    [ -d "$c/src/routers" ] && API="$c" && break
  done
fi
[ -d "${API:-}/src/routers" ] || { echo "REFUSED: no default-api source found. Set MCM_API_SRC."; exit 2; }

FAILED=0
CHECKS=0
check() {
  CHECKS=$((CHECKS+1))
  if [ "$2" = "$3" ]; then printf '  ok    %-56s %s\n' "$1" "$2"
  else printf '  FAIL  %-56s got %s, wanted %s\n' "$1" "$2" "$3"; FAILED=$((FAILED+1)); fi
}

printf '\n== source: %s\n' "$API"

# ---- the keys the CONSTANTS carry -----------------------------------------
SRC_KEYS=$(sed -n '/export const WORKDAY_KEYS = \[/,/\] as const;/p' "$API/src/constants/workdayPermissions.ts" \
           | grep -o '"[a-z][a-z.]*"' | tr -d '"' | sort -u)
SRC_KEY_COUNT=$(printf '%s\n' "$SRC_KEYS" | grep -c . )
check "constants parsed at all (positive control)" "$([ "$SRC_KEY_COUNT" -gt 0 ] && echo yes || echo no)" "yes"
printf '%s\n' "$SRC_KEYS" | grep -qx "duty.others"
check "CONTROL: a key we know is there is found" "$?" "0"
printf '%s\n' "$SRC_KEYS" | grep -qx "zzz.invented"
check "NEGATIVE CONTROL: an invented key is not" "$?" "1"

# ---- the keys the ROUTES ask for ------------------------------------------
USED=$(grep -rhoE 'RequireWorkdayPermission\(\s*"[^"]+"|othersKey:\s*"[^"]+"' "$API/src/routers" \
       | grep -oE '"[^"]+"' | tr -d '"' | sort -u)
USED_COUNT=$(printf '%s\n' "$USED" | grep -c . )
check "route files yielded keys (positive control)" "$([ "$USED_COUNT" -gt 0 ] && echo yes || echo no)" "yes"
printf '  ...   %s keys declared, %s keys used by routes\n' "$SRC_KEY_COUNT" "$USED_COUNT"

UNKNOWN=0
for k in $USED; do
  if ! printf '%s\n' "$SRC_KEYS" | grep -qx "$k"; then
    printf '  FAIL  route asks for a key the constants do not carry: %s\n' "$k"
    UNKNOWN=$((UNKNOWN+1))
  fi
done
check "SOURCE: routes name no unknown key" "$UNKNOWN" "0"

# ---- would the guard really throw? Drive the real check function ----------
node -e '
const fs = require("fs");
const src = fs.readFileSync(process.argv[1], "utf8");
const m = src.match(/export const WORKDAY_KEYS = \[([\s\S]*?)\] as const;/);
if (!m) { console.log("PARSE_FAIL"); process.exit(1); }
const keys = [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
const isWorkdayKey = (k) => keys.includes(String(k ?? ""));
/* The same two lines RequireWorkdayPermission runs before anything else. */
const wouldThrow = (k) => { try { if (!isWorkdayKey(k)) throw new Error("x"); return "no"; } catch { return "yes"; } };
console.log(["duty.others", "workforce.decide", "queue.view", "zzz.invented"].map(k => k + "=" + wouldThrow(k)).join(" "));
' "$API/src/constants/workdayPermissions.ts" > /tmp/mcm-guard-keys-$$.txt 2>&1
THROWS=$(cat /tmp/mcm-guard-keys-$$.txt); rm -f /tmp/mcm-guard-keys-$$.txt
printf '  ...   module-load behaviour: %s\n' "$THROWS"
echo "$THROWS" | grep -q "duty.others=no"
check "CONTROL: a real key does NOT throw at module load" "$?" "0"
echo "$THROWS" | grep -q "zzz.invented=yes"
check "an invented key DOES throw at module load" "$?" "0"

# ---- the same question against the bytes running on 181 -------------------
if [ "$LIVE" -eq 1 ]; then
  printf '\n== live: 104.194.8.181 /var/www/prod/default-api/dist (read-only)\n'
  LIVE_KEYS=$(ssh -o ConnectTimeout=20 mcm-api-new \
    "sed -n '/WORKDAY_KEYS = \[/,/\];/p' /var/www/prod/default-api/dist/constants/workdayPermissions.js | grep -o '\"[a-z][a-z.]*\"' | tr -d '\"' | sort -u" 2>/dev/null)
  LIVE_COUNT=$(printf '%s\n' "$LIVE_KEYS" | grep -c . )
  check "live constants were read at all (positive control)" "$([ "$LIVE_COUNT" -gt 0 ] && echo yes || echo no)" "yes"
  printf '%s\n' "$LIVE_KEYS" | grep -qx "duty.others"
  check "CONTROL: duty.others is live" "$?" "0"
  printf '%s\n' "$LIVE_KEYS" | grep -qx "zzz.invented"
  check "NEGATIVE CONTROL: an invented key is not live" "$?" "1"

  MISSING=0
  for k in $USED; do
    if ! printf '%s\n' "$LIVE_KEYS" | grep -qx "$k"; then
      printf '  FAIL  a route in this source names %s, which the DEPLOYED constants do not carry.\n' "$k"
      printf '        Deploying this router without the constants would stop default-api starting.\n'
      MISSING=$((MISSING+1))
    fi
  done
  check "LIVE: every key this source uses exists on 181" "$MISSING" "0"
  printf '  ...   %s keys live, %s keys in this source\n' "$LIVE_COUNT" "$SRC_KEY_COUNT"
fi

printf '\n%s\n' "-------------------------------------------------------------"
if [ "$CHECKS" -lt 8 ]; then echo "REFUSED: only $CHECKS checks ran. Something did not execute."; exit 2; fi
if [ "$FAILED" -eq 0 ]; then echo "GUARD KEYS OK. $CHECKS checks, 0 failed."; exit 0; fi
echo "GUARD KEYS FAILED. $CHECKS checks, $FAILED failed."; exit 1
