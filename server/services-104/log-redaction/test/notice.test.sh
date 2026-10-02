#!/usr/bin/env bash
# The three scripts that install the third round's helpers by content -
# apply-log-redaction.sh, apply-number-ageing.sh, apply-numbers-round-3.sh -
# must SAY that what default-api's logs keep changes, whenever they are about
# to install the helpers that change it: in the report-only run, and again when
# they are done (log-redaction/summary-notice.sh). Run by apply-log-redaction.sh
# on copies; it never touches the trees it is given.
#
#   bash test/notice.test.sh <a dist that does not carry the helpers yet> <the same, with this patch on it>
set -uo pipefail

BEFORE="${1:-}"; AFTER="${2:-}"
[ -d "$BEFORE" ] && [ -d "$AFTER" ] || { echo "usage: $0 <dist before> <dist after>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICES="$(dirname "$(dirname "$HERE")")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
NOTICE_HERE="$SERVICES"
# shellcheck source=../summary-notice.sh
. "$SERVICES/log-redaction/summary-notice.sh"

PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); echo "ok $((PASS + FAIL)) - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok $((PASS + FAIL)) - $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/    /' | head -12; }

# The tree given as 'before': it has all of it only if both helpers summarise
# AND the rules have the ceiling.
if grep -qs 'serviceLogLine' "$BEFORE/helpers/numbersRound3.js" && grep -qs 'serviceLogLine' "$BEFORE/helpers/requestLogRedaction.js" && grep -qs 'SCAN_MAX' "$BEFORE/helpers/requestLogRedaction.js"; then
  logs_change_arrives "$BEFORE" && bad "a tree that has the helpers is said to be about to get them" || ok "(the tree given as 'before' already has the helpers: on it nothing arrives, and nothing is said)"
else
  logs_change_arrives "$BEFORE" && ok "a tree whose helpers are earlier ones: the change in what the logs keep ARRIVES with an apply from this checkout" || bad "a tree with earlier helpers is not said to be about to get the new ones"
fi
logs_change_arrives "$AFTER" && bad "a tree that carries this patch is said to be about to get the helpers again" || ok "NEGATIVE CONTROL: a tree that already has them: nothing arrives, and nothing is said"
# Part of it there and part not - each way - and it still arrives.
mkdir -p "$WORK/half/helpers" "$WORK/summary-only/helpers" "$WORK/none/helpers"
cp "$AFTER/helpers/numbersRound3.js" "$WORK/half/helpers/" && grep -v 'serviceLogLine\|SCAN_MAX' "$AFTER/helpers/requestLogRedaction.js" > "$WORK/half/helpers/requestLogRedaction.js"
logs_change_arrives "$WORK/half" && ok "one of the two helpers there and the other an earlier one: it still arrives" || bad "a half-installed tree is taken for one that has it all"
cp "$AFTER/helpers/numbersRound3.js" "$WORK/summary-only/helpers/" && grep -v 'SCAN_MAX' "$AFTER/helpers/requestLogRedaction.js" > "$WORK/summary-only/helpers/requestLogRedaction.js"
logs_change_arrives "$WORK/summary-only" && ok "the summary there and the ceiling not (helpers from an earlier state of this work): it still arrives" || bad "a tree with the summary and no ceiling is taken for one that has it all"
: > "$WORK/none/helpers/numbersRound3.js"; : > "$WORK/none/helpers/requestLogRedaction.js"
logs_change_arrives "$WORK/none" && ok "neither helper has any of it: it arrives" || bad "a tree with none of it is taken for one that has it all"

SAID="$(logs_change_notice /var/www/prod/default-api)"; DONE="$(logs_change_notice /var/www/prod/default-api installed)"
for words in "NO LONGER KEEPS THE BODY OF AN INTERNAL ANSWER" "WHO LOSES WHAT" "/api/logs" "SERVICE_LOG_BODIES=full in /var/www/prod/default-api/.env" "LONGER THAN 256 kB IS NOT SEARCHED AND NOT KEPT" "apply-log-redaction.sh"; do
  if echo "$SAID" | grep -qF -- "$words" && echo "$DONE" | grep -qF -- "$words"; then ok "the words, before and after, say: $words"; else bad "the notice does not say: $words"; fi
done
echo "$SAID" | head -1 | grep -q "THIS ALSO CHANGES" && echo "$DONE" | head -1 | grep -q "HAS CHANGED WITH THIS" && ok "before it is 'this also changes', after it is 'has changed'" || bad "the two tenses"

# Each of the three scripts decides it from what its own patcher is about to
# install on the live files, says it where it reports that, and says it again
# when it is done.
for script in apply-numbers-round-3.sh apply-number-ageing.sh apply-log-redaction.sh; do
  f="$SERVICES/$script"
  if grep -q 'log-redaction/summary-notice.sh' "$f" && grep -q 'logs_change_arrives "\$LIVE/dist"' "$f" \
     && grep -qE '\[ \$LOGS_CHANGE = 0 \] \|\| logs_change_notice "\$LIVE"' "$f" && grep -q 'if \[ \$LOGS_CHANGE = 1 \]; then logs_change_notice "\$LIVE" installed' "$f" \
     && [ "$(grep -n 'logs_change_notice "\$LIVE" installed' "$f" | cut -d: -f1)" -gt "$(grep -n '^  say "DONE' "$f" | head -1 | cut -d: -f1)" ]; then
    ok "$script says it in its report-only run (where it prints what it would install) and again after DONE"
  else
    bad "$script does not say it in both places"
  fi
done

echo "# tests $((PASS + FAIL))"; echo "# pass $PASS"; echo "# fail $FAIL"
[ "$FAIL" = 0 ]
