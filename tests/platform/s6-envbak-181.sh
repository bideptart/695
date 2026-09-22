#!/usr/bin/env bash
# S6, second half - the .bak files on 181.
#
# READ ONLY, AND DELIBERATELY SHALLOW. This lists file NAMES, OWNERS and
# PERMISSION BITS. It never prints, copies or greps the contents of a .env.bak,
# because the whole point of the finding is that those files hold live secrets.
# A harness that printed them would put them in a log and make the problem
# worse.
#
# The reconciliation table (docs/reconciliation/RECONCILIATION-TABLE-2026-09-21.md,
# "Secrets seen - paths only, for S6") lists the families by name. This checks
# whether they are still there and who can read them.
#
# Run: bash tests/platform/s6-envbak-181.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

SSH_HOST="${PA10_SSH_181:-mcm-api-new}"

banner "S6/181" "the .env.bak files beside the running services, names and modes only"
echo " Read FROM: ${PA10_215} over ssh"
echo " Read ON:   ${PA10_181}  (read-only: ls and stat, never cat)"
echo

LIST="$(timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  'find /var/www/prod /opt -maxdepth 3 -name ".env.bak*" -o -maxdepth 3 -name ".env.*bak*" 2>/dev/null \
     | head -400 | xargs -r stat -c "%A %U:%G %n" 2>/dev/null' 2>/dev/null)"

if [ -z "$LIST" ]; then
  check "the .env.bak search returned something" "nothing" "at least one file" "$PA10_181"
  echo "  A zero here proves nothing until the same search finds a control."
  verdict "S6/181"
  exit $?
fi

TOTAL="$(printf '%s\n' "$LIST" | wc -l)"
WORLD="$(printf '%s\n' "$LIST" | awk '$1 ~ /^....r|^.......r/ {print}' | wc -l)"
WORLD_READ="$(printf '%s\n' "$LIST" | awk 'substr($1,8,1)=="r" {print}')"
GROUP_READ="$(printf '%s\n' "$LIST" | awk 'substr($1,5,1)=="r" {print}')"

echo "--- What is there ----------------------------------------------"
echo "  .env backup files found under /var/www/prod and /opt: ${TOTAL}"
echo "  [host: ${PA10_181}]"
echo
echo "--- CONTROL: the search finds a file known to exist ------------"
echo "  RECONCILIATION-TABLE line 318 names"
echo "  /var/www/prod/default-api/.env.bak-jwt-20260920-074557 specifically."
if printf '%s\n' "$LIST" | grep -q 'default-api/.env.bak-jwt-20260920-074557'; then
  check "the named file from the reconciliation table is in the list" "found" "found" "$PA10_181"
else
  check "the named file from the reconciliation table is in the list" "absent" "found" "$PA10_181"
  echo "  Either it has been removed since 21 Sep, or this search is wrong."
fi

echo
echo "--- WORLD-READABLE (the finding) -------------------------------"
N_WORLD="$(printf '%s\n' "$WORLD_READ" | grep -c . || true)"
if [ "${N_WORLD:-0}" -gt 0 ]; then
  amber "  ${N_WORLD} of ${TOTAL} are readable by EVERY user on 181:"
  printf '%s\n' "$WORLD_READ" | sed 's/^/      /'
  amber "  Any account on that box can read these. Names and modes only;"
  amber "  their contents were not opened by this harness."
else
  green "  None of the ${TOTAL} backups is world-readable."
fi
check "no .env backup on 181 is world-readable" "${N_WORLD:-0}" "0" "$PA10_181"

echo
echo "--- GROUP-READABLE (the weaker version of the same problem) ----"
N_GROUP="$(printf '%s\n' "$GROUP_READ" | grep -c . || true)"
echo "  ${N_GROUP:-0} of ${TOTAL} are readable by their group."
printf '%s\n' "$GROUP_READ" | head -20 | sed 's/^/      /'

echo
echo "--- The full inventory, names and modes only -------------------"
printf '%s\n' "$LIST" | sed 's/^/      /'

echo
echo "  NOT CHECKED, ON PURPOSE: whether"
echo "  /var/www/prod/default-api/.env.bak-jwt-20260920-074557 still holds the"
echo "  pre-rotation JWT_SECRET. Reading it would copy a live secret into this"
echo "  log. It needs a person on 181 with the owner's say-so, comparing a"
echo "  hash rather than the value."

verdict "S6/181"
