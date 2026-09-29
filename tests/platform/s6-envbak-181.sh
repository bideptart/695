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
echo "=============================================================="
echo " S6/181 part two - what was hand-patched into the running build"
echo "=============================================================="
echo "  Pack section 13: 'a rebuild from source today would silently revert"
echo "  516 hand-patches in production, including the security ones.' That is"
echo "  not history. It is happening today, and it belongs in S6 because the"
echo "  .bak files those edits leave behind are the same files listed above."
echo

DIST="/var/www/prod/default-api/dist"
DAY="${PA10_PATCH_DAY:-$(date -u '+%Y-%m-%d')}"
NEXT="$(date -u -d "${DAY} +1 day" '+%Y-%m-%d')"

PATCHED="$(timeout 150 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  "find ${DIST} -type f -newermt '${DAY} 00:00:00' ! -newermt '${NEXT} 00:00:00' 2>/dev/null | wc -l" 2>/dev/null)"
TOTALF="$(timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  "find ${DIST} -type f 2>/dev/null | wc -l" 2>/dev/null)"

echo "--- default-api's compiled build, changed on ${DAY} ------------"
echo "  ${PATCHED:-?} of ${TOTALF:-?} files under ${DIST}"
echo "  [host: ${PA10_181}, read at $(date -u '+%H:%M:%S UTC')]"

echo
echo "  The backup families those edits left, same day (names only):"
timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  "find /var/www/prod/default-api -name '*.bak-*' -newermt '${DAY} 00:00:00' 2>/dev/null \
     | sed -E 's#.*\.bak-#.bak-#' | sed -E 's#-?[0-9]{8}-[0-9]{6}\$##' \
     | sort | uniq -c | sort -rn | head -14" 2>/dev/null | sed 's/^/    /'

echo
echo "--- CONTROL A: the same query against services NOT patched -----"
echo "  If 'files changed today' matched everything, the number above would"
echo "  mean nothing."
timeout 200 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" "
for s in tenant-api campaign-api chat-api video-api notification-api security-api; do
  n=\$(find /var/www/prod/\$s/dist -type f -newermt '${DAY} 00:00:00' ! -newermt '${NEXT} 00:00:00' 2>/dev/null | wc -l)
  t=\$(find /var/www/prod/\$s/dist -type f 2>/dev/null | wc -l)
  printf '%-20s %4s of %5s\n' \"\$s\" \"\$n\" \"\$t\"
done" 2>/dev/null | sed 's/^/    /'

echo
echo "--- CONTROL B: the same query on the same tree, earlier days ---"
timeout 200 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" "
for d in 19 20 21; do
  n=\$(find ${DIST} -type f -newermt \"2026-09-\$d 00:00:00\" ! -newermt \"2026-09-\$((d+1)) 00:00:00\" 2>/dev/null | wc -l)
  printf '    2026-09-%s  %4s files\n' \"\$d\" \"\$n\"
done" 2>/dev/null | sed 's/^/    /'
echo "  Two controls, both needed: one proves the filter discriminates"
echo "  between services, the other that it discriminates between days."

echo
echo "--- Is the patch actually RUNNING, or only on disk? ------------"
echo "  Pack trap 2: 'a patch on disk is not a patch in the running process.'"
PSTART="$(timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  'ps -o lstart= -p $(pgrep -f "default-api/dist/app.js" | head -1) 2>/dev/null' 2>/dev/null | xargs)"
NEWEST="$(timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  "find ${DIST} -type f -name '*.js' -printf '%TY-%Tm-%Td %TH:%TM %p\n' 2>/dev/null | sort -r | head -1" 2>/dev/null)"
echo "  newest .js in the build: ${NEWEST:-?}"
echo "  process started:         ${PSTART:-?}"
echo "  [host: ${PA10_181}]"

# Compare them, rather than asserting which way round they fall. The first
# version of this script printed a fixed sentence saying the process was newer;
# ten minutes later a file was written 58 minutes AFTER the process started and
# the sentence was false. Compute it every run.
NEWEST_EPOCH="$(date -u -d "$(printf '%s' "$NEWEST" | awk '{print $1" "$2}')" +%s 2>/dev/null || echo 0)"
PSTART_EPOCH="$(date -u -d "${PSTART}" +%s 2>/dev/null || echo 0)"

if [ "${PATCHED:-0}" -ge 1 ]; then
  check "default-api's live build was NOT hand-edited on ${DAY}" \
        "${PATCHED} files changed" "0 files changed" "$PA10_181"
  amber "  None of these edits is in git. A clean rebuild reverts every one"
  amber "  of them silently, and the security fixes among them with the rest."
  amber "  This is the W1.2 population growing while the programme is built."
  echo
  if [ "${NEWEST_EPOCH:-0}" -gt "${PSTART_EPOCH:-0}" ] && [ "${PSTART_EPOCH:-0}" -gt 0 ]; then
    amber "  AND THE NEWEST EDIT IS NOT RUNNING. The newest file is $(( (NEWEST_EPOCH - PSTART_EPOCH) / 60 ))"
    amber "  minutes NEWER than the process. So the build on disk and the build"
    amber "  in memory are different, right now, on the box that carries live"
    amber "  calls. Anything measured against this service today is measured"
    amber "  against a version nobody has written down."
    check "the running process is newer than the build it runs" \
          "process is $(( (NEWEST_EPOCH - PSTART_EPOCH) / 60 )) minutes older" "process newer" "$PA10_181"
  else
    echo "  The process is newer than the newest file, so what is on disk is"
    echo "  what is running - which is the only reassuring line in this section."
    check "the running process is newer than the build it runs" "process newer" "process newer" "$PA10_181"
  fi
else
  check "default-api's live build was NOT hand-edited on ${DAY}" "0 files changed" "0 files changed" "$PA10_181"
fi

echo
echo "  NOT CHECKED, ON PURPOSE: whether"
echo "  /var/www/prod/default-api/.env.bak-jwt-20260920-074557 still holds the"
echo "  pre-rotation JWT_SECRET. Reading it would copy a live secret into this"
echo "  log. It needs a person on 181 with the owner's say-so, comparing a"
echo "  hash rather than the value."

verdict "S6/181"
