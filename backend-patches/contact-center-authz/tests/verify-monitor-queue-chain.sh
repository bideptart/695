#!/usr/bin/env bash
# Do the three halves of the monitoring chain meet on ONE field?
#
# THE DEFECT THIS EXISTS FOR
# --------------------------
# They did not. The socket-api half that ships sends `data.allowed_queue_uuids`;
# the S-3 esl-manager half read `data.monitor_scope.queue_uuids`, which nothing
# sends. Deployed together they would have refused every monitor request on the
# platform. S-3's patcher is retired (see ../RETIRED-patch_esl_monitor_queue.md)
# and this file now checks the agreed contract, on the real bytes.
#
#   1. default-api   mints the reach at socket-verify     apply-auth-monitor-claims.sh
#   2. socket-api    carries it as allowed_queue_uuids    apply-socket-monitor-scope.sh
#   3. esl-manager   resolves the queue and intersects    apply-esl-monitor-reach.sh
#
# THE CONTRACT, which is one field and one field only:
#
#   absent  the carrier is not deployed          refuse (report: log and allow)
#   null    every contact centre in the tenant   no queue filter
#   []      none, and that includes may_monitor false   refuse, ALWAYS
#   [ids]   those contact centres, 24-hex ObjectIds     intersect with cc_queue_id
#
# It applies all three to COPIES. It writes nothing to any live host and
# restarts nothing.
#
# Usage:
#   bash verify-monitor-queue-chain.sh              against the checked-in live bytes
#   bash verify-monitor-queue-chain.sh --from-181   re-read the three files off the
#                                                   box first (ssh `cat` only), so the
#                                                   contract is checked against what
#                                                   is running TODAY
#
# WHAT IT DOES NOT PROVE
# ----------------------
# That the platform behaves this way. Nothing is applied to a live host and
# nothing is restarted. The live pair - a supervisor allowed in their own
# contact centre and refused in another - needs two live queue calls on two
# handsets and is NOT fired here.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
PKG="$REPO/backend-patches/c1-guard-dist"
HOST="${MCM_API_HOST:-root@104.194.8.181}"
WORK="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${WORK:-}" ] && [ -d "${WORK:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
trap 'rm -rf "$WORK"' EXIT

FROM_181=0
[ "${1:-}" = "--from-181" ] && FROM_181=1

say () { printf '%s\n' "$*"; }
fail=0
checks=0
expect () { # expect <description> <actual> <expected>
  checks=$((checks + 1))
  if [ "$2" = "$3" ]; then
    say "   ok   $1  ($2)"
  else
    say "   FAIL $1  (got $2, wanted $3)"
    fail=1
  fi
}

say "======================================================================"
say "Monitoring: do the three halves meet on one field?"
if [ "$FROM_181" -eq 1 ]; then
  say "Source: LIVE, re-read from $HOST (read-only, ssh cat)"
else
  say "Source: $PKG/live-bytes  (read from 104.194.8.181 on 21 Sep 2026)"
fi
say "Scratch: $WORK"
say "======================================================================"

say ""
say "1. Laying out a replica of the three deployment roots"
mkdir -p "$WORK/default-api/dist/controllers" "$WORK/socket-api/dist/src" "$WORK/esl-manager/lib"
if [ "$FROM_181" -eq 1 ]; then
  ssh -o BatchMode=yes "$HOST" "cat /var/www/prod/default-api/dist/controllers/AuthController.js" > "$WORK/default-api/dist/controllers/AuthController.js" || exit 2
  ssh -o BatchMode=yes "$HOST" "cat /var/www/prod/socket-api/dist/src/index.js"                   > "$WORK/socket-api/dist/src/index.js"                   || exit 2
  ssh -o BatchMode=yes "$HOST" "cat /opt/esl-manager/lib/index.js"                                > "$WORK/esl-manager/lib/index.js"                       || exit 2
  # The rest of default-api's dist is needed for the patcher's own anchors.
  for f in constants/workdayPermissions.js helpers/adminScope.js helpers/permissionTree.js \
           models/QueueModel.js models/User.js routers/authRoute.js services/AdminScopeService.js \
           services/CompanyPolicyService.js services/PermissionTreeService.js services/RoleResolverService.js; do
    mkdir -p "$WORK/default-api/dist/$(dirname "$f")"
    ssh -o BatchMode=yes "$HOST" "cat /var/www/prod/default-api/dist/$f" > "$WORK/default-api/dist/$f" 2>/dev/null
  done
else
  cp -a "$PKG/live-bytes/default-api/." "$WORK/default-api/"
  cp -a "$PKG/live-bytes/socket-api/."  "$WORK/socket-api/"
  cp -a "$PKG/live-bytes/esl-manager/." "$WORK/esl-manager/"
fi
AUTH="$WORK/default-api/dist/controllers/AuthController.js"
SOCK="$WORK/socket-api/dist/src/index.js"
ESL="$WORK/esl-manager/lib/index.js"
for f in "$AUTH" "$SOCK" "$ESL"; do
  say "   got $f  ($(wc -c < "$f") bytes, md5 $(md5sum "$f" | cut -d' ' -f1))"
done

say ""
say "2. Controls on the UNPATCHED copies"
say "   Each zero below only means something because a control of the same"
say "   shape, in the same file, is non-zero."
expect "socket-api: allowed_queue_uuids before"   "$(grep -c 'allowed_queue_uuids' "$SOCK")" 0
expect "socket-api: call-monitor (control)"       "$(grep -c 'call-monitor'        "$SOCK")" 2
expect "esl: any queue guard before"              "$(grep -c 'MCM_C2_ESL_MONITOR_REACH' "$ESL")" 0
expect "esl: the RETIRED S-3 guard is not here"   "$(grep -c 'MCM_MONITOR_QUEUE_V1' "$ESL")" 0
expect "esl: sip_h_X-Domain (control)"            "$(grep -c 'sip_h_X-Domain'      "$ESL")" 1
expect "default-api: monitor claims before"       "$(grep -c 'MCM_C2_MONITOR_CLAIMS' "$AUTH")" 0
expect "default-api: verifySocketToken (control)" "$(grep -c 'verifySocketToken'   "$AUTH")" 1
say "   (grep -c counts LINES, not occurrences. esl-manager and the"
say "   default-api controller are one line each, so 1 means present;"
say "   socket-api's webpack bundle has one line per module, so its"
say "   call-monitor control is 2.)"

say ""
say "3. Every copy parses BEFORE anything is applied"
for f in "$AUTH" "$SOCK" "$ESL"; do
  if node --check -- "$f" 2>/dev/null; then say "   OK   $f"; else say "   FAIL $f"; fail=1; fi
done

say ""
say "4. Applying all three to the COPIES, in the deploy ORDER"
bash "$PKG/apply-workday-permission-keys.sh" --apply --root "$WORK/default-api/dist" >/dev/null 2>&1
bash "$PKG/apply-queue-duty-scope-service.sh" --apply --root "$WORK/default-api/dist" >/dev/null 2>&1
bash "$PKG/apply-auth-monitor-claims.sh"  --apply --root "$WORK/default-api/dist" 2>&1 | grep -E 'APPLIED|REFUSED|FAILED' | sed 's/^/   /'
bash "$PKG/apply-socket-monitor-scope.sh" --apply --root "$WORK/socket-api/dist"  2>&1 | grep -E 'APPLIED|REFUSED|FAILED' | sed 's/^/   /'
bash "$PKG/apply-esl-monitor-reach.sh"    --apply --root "$WORK/esl-manager/lib"  2>&1 | grep -E 'APPLIED|REFUSED|FAILED' | sed 's/^/   /'

say ""
say "5. Every patched file still parses"
for f in "$AUTH" "$SOCK" "$ESL"; do
  if node --check -- "$f" 2>/dev/null; then say "   OK   $f"; else say "   FAIL $f does not parse"; fail=1; fi
done

say ""
say "6. THE CHAIN: one field, named the same at every hop"
# The default-api controller gains newlines when it is patched, so a LINE count
# says nothing there. Presence, with a control that proves the search can fail.
present () { grep -q -- "$2" "$1" && echo yes || echo no; }
expect "default-api MINTS the reach"              "$(present "$AUTH" 'queue_uuids')"   yes
expect "  CONTROL: the same search sees an absence" "$(present "$AUTH" 'zzqq_never_minted')" no
expect "socket-api CARRIES it under the agreed name" "$(grep -c 'data.allowed_queue_uuids'  "$SOCK")" 1
expect "esl-manager READS that same name"         "$(grep -c 'allowed_queue_uuids'          "$ESL")"  1
expect "esl-manager reads NOTHING called monitor_scope" "$(grep -c 'data.monitor_scope'     "$ESL")"  0
expect "esl-manager RESOLVES the queue off the channel" "$(grep -c 'cc_queue_id'            "$ESL")"  1
expect "esl-manager keeps null and [] apart"      "$(grep -c 'mcmReach===null'              "$ESL")"  1
expect "esl-manager refuses an empty reach"       "$(grep -c 'reach-empty'                  "$ESL")"  1
expect "esl-manager refuses a missing reach"      "$(grep -c 'no-reach-on-request'          "$ESL")"  1
expect "esl-manager refuses a queue outside it"   "$(grep -c 'queue-not-in-reach'           "$ESL")"  1
expect "esl-manager refuses a non-queue call"     "$(grep -c 'not-a-queue-call'             "$ESL")"  1
expect "esl-manager refuses an unreadable queue"  "$(grep -c 'queue-unreadable'             "$ESL")"  1
expect "esl-manager ships in REPORT mode"         "$(grep -c 'MONITOR_QUEUE_ENFORCE'        "$ESL")"  1
say ""
say "   NEGATIVE CONTROL on the greps above: a name nothing uses."
expect "an invented field is found nowhere"       "$(grep -c 'zzqq_not_in_this_bundle'      "$ESL")"  0

say ""
say "7. The decision happens BEFORE anything is originated"
pos_queue=$(grep -bo 'MCM_C2_ESL_MONITOR_REACH_V1' "$ESL" | head -1 | cut -d: -f1)
pos_orig=$(grep -bo 'buildMonitorOriginate({mode:mode' "$ESL" | head -1 | cut -d: -f1)
say "   reach check at byte $pos_queue, originate built at byte $pos_orig"
checks=$((checks + 1))
if [ -n "$pos_queue" ] && [ -n "$pos_orig" ] && [ "$pos_queue" -lt "$pos_orig" ]; then
  say "   ok   a refusal costs one uuid_getvar and never a channel"
else
  say "   FAIL could not establish the order"
  fail=1
fi

say ""
say "8. ... and AFTER the tenant proof, which it must not replace"
pos_tenant=$(grep -bo 'Monitor refused: tenant mismatch' "$ESL" | head -1 | cut -d: -f1)
checks=$((checks + 1))
if [ -n "$pos_tenant" ] && [ -n "$pos_queue" ] && [ "$pos_tenant" -lt "$pos_queue" ]; then
  say "   ok   the tenant is still proved first, at byte $pos_tenant"
else
  say "   FAIL the tenant proof is not before the reach check"
  fail=1
fi

say ""
say "$checks checks."
say ""
say "WHAT IS STILL OWED before anyone writes CONFIRMED:"
say "  ALLOWED  a supervisor of contact centre X emits call-monitor against a"
say "           live call in X -> expect it to connect"
say "  DENIED   the same supervisor, same event, same shape, against a live"
say "           call in Y -> expect \"You can only listen to calls in the"
say "           contact centres you look after.\""
say "  Both queue ids must be real 24-hex ObjectIds. A dashed uuid is dropped"
say "  by the id check and BOTH halves would refuse, which proves nothing."
say "  NOT FIRED: it joins a real call on a real handset."
say ""
if [ "$fail" -eq 0 ]; then
  say "PASS - the chain meets on one field. Nothing was written to any live host."
  exit 0
fi
say "FAIL - see above."
exit 1
