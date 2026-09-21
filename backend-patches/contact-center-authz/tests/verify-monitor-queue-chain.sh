#!/usr/bin/env bash
# Prove the target call's contact centre reaches the decision point.
#
# THE QUESTION THIS ANSWERS
# -------------------------
# The audit rejected S-3 because role-level monitoring is not queue-level
# authorization: nothing on the monitoring path carried the target's queue, so
# nothing could decide on it. This checks, end to end, that it now does.
#
#   1. default-api   mints `monitor.queue_uuids` at socket-verify
#   2. socket-api    forwards it as `data.monitor_scope`, and DELETES any
#                    queue the browser sent
#   3. esl-manager   reads cc_queue_id off the target channel and refuses
#
# It applies all three patches to COPIES and asserts the chain is joined. It
# writes nothing to 181 and restarts nothing; the only ssh is `cat`.
#
# WHAT IT DOES NOT PROVE
# ----------------------
# That the platform behaves this way. Nothing is applied and nothing restarted.
# The live pair - a supervisor allowed in their own contact centre and refused
# in another - needs two live queue calls on two handsets and is NOT fired.
#
# Usage: bash backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST="${MCM_API_HOST:-root@104.194.8.181}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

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
say "Monitoring: does the target's contact centre reach the decision point?"
say "Source host: $HOST"
say "Scratch:     $WORK"
say "======================================================================"

say ""
say "1. Copying the three live files (read-only)"
mkdir -p "$WORK/default/controllers" "$WORK/socket" "$WORK/esl"
ssh -o BatchMode=yes "$HOST" "cat /var/www/prod/default-api/dist/controllers/AuthController.js" > "$WORK/default/controllers/AuthController.js" || exit 2
ssh -o BatchMode=yes "$HOST" "cat /var/www/prod/socket-api/dist/src/index.js"                   > "$WORK/socket/index.js"                       || exit 2
ssh -o BatchMode=yes "$HOST" "cat /opt/esl-manager/lib/index.js"                                > "$WORK/esl/index.js"                          || exit 2
for f in "$WORK/default/controllers/AuthController.js" "$WORK/socket/index.js" "$WORK/esl/index.js"; do
  say "   got $(basename "$(dirname "$f")")/$(basename "$f")  ($(wc -c < "$f") bytes)"
done

say ""
say "2. Controls on the UNPATCHED copies"
say "   Each zero below only means something because a control of the same"
say "   shape, in the same file, is non-zero."
expect "socket-api: monitor_scope before"   "$(grep -c 'monitor_scope'      "$WORK/socket/index.js")" 0
expect "socket-api: call-monitor (control)" "$(grep -c 'call-monitor'       "$WORK/socket/index.js")" 2
expect "esl: cc_queue_id in monitorCall"    "$(grep -c 'MCM_MONITOR_QUEUE'  "$WORK/esl/index.js")"    0
expect "esl: sip_h_X-Domain (control)"      "$(grep -c 'sip_h_X-Domain'     "$WORK/esl/index.js")"    1
expect "default-api: monitor block before"  "$(grep -c 'MCM_MONITOR_AUTHZ'  "$WORK/default/controllers/AuthController.js")" 0
expect "default-api: socket-verify (control)" "$(grep -c 'verifySocketToken' "$WORK/default/controllers/AuthController.js")" 1
say "   (grep -c counts LINES, not occurrences. esl-manager and the"
say "   default-api controller are one line each, so 1 means present;"
say "   socket-api's webpack bundle has one line per module, so its"
say "   call-monitor control is 2. Measured, not assumed - the first"
say "   version of this file assumed 1 and failed honestly.)"

say ""
say "3. Every copy parses BEFORE anything is applied"
for f in "$WORK/default/controllers/AuthController.js" "$WORK/socket/index.js" "$WORK/esl/index.js"; do
  if node --check -- "$f" 2>/dev/null; then say "   OK   $(basename "$(dirname "$f")")"; else say "   FAIL $f"; fail=1; fi
done

say ""
say "4. Applying all three to the COPIES"
python3 "$HERE/../patch_socket_monitor_authz.py" \
  --auth-controller "$WORK/default/controllers/AuthController.js" \
  --socket-bundle   "$WORK/socket/index.js" --apply 2>&1 | grep -E 'WRITTEN|REFUSED|ANCHOR|ALREADY' | sed 's/^/   /'
python3 "$HERE/../patch_esl_monitor_queue.py" --root "$WORK/esl/index.js" --apply 2>&1 \
  | grep -E 'WRITTEN|REFUSED|ANCHOR|ALREADY' | sed 's/^/   /'

say ""
say "5. Every patched file still parses"
for f in "$WORK/default/controllers/AuthController.js" "$WORK/socket/index.js" "$WORK/esl/index.js"; do
  if node --check -- "$f" 2>/dev/null; then say "   OK   $(basename "$(dirname "$f")")"; else say "   FAIL $f does not parse"; fail=1; fi
done

say ""
say "6. THE CHAIN: is the queue actually carried to the decision point?"
expect "default-api MINTS the reach"                 "$(grep -c 'queue_uuids: mcmQueueUuids'       "$WORK/default/controllers/AuthController.js")" 1
expect "default-api derives a SUPERVISOR's reach"    "$(grep -c 'members.user_uuid'                "$WORK/default/controllers/AuthController.js")" 1
expect "socket-api FORWARDS it"                      "$(grep -c 'data.monitor_scope'               "$WORK/socket/index.js")" 1
expect "socket-api DROPS the browser's queue"        "$(grep -c 'delete data.queue_uuid'           "$WORK/socket/index.js")" 1
expect "esl-manager CONSUMES it"                     "$(grep -c 'data.monitor_scope'               "$WORK/esl/index.js")" 1
expect "esl-manager RESOLVES the queue"              "$(grep -c 'cc_queue_id'                      "$WORK/esl/index.js")" 1
expect "esl-manager refuses an unreachable queue"    "$(grep -c 'That contact centre is not one of yours'  "$WORK/esl/index.js")" 1
expect "esl-manager refuses a non-queue call"        "$(grep -c 'not in one of your contact centres'       "$WORK/esl/index.js")" 1
expect "esl-manager refuses an unresolved queue"     "$(grep -c 'could not tell which contact centre'      "$WORK/esl/index.js")" 1
expect "esl-manager refuses a missing scope"         "$(grep -c 'no monitor_scope on the request'          "$WORK/esl/index.js")" 1

say ""
say "7. The resolution happens BEFORE anything is originated"
pos_queue=$(grep -bo 'MCM_MONITOR_QUEUE_V1' "$WORK/esl/index.js" | head -1 | cut -d: -f1)
pos_orig=$(grep -bo 'buildMonitorOriginate({mode:mode' "$WORK/esl/index.js" | head -1 | cut -d: -f1)
say "   queue check at byte $pos_queue, originate built at byte $pos_orig"
if [ -n "$pos_queue" ] && [ -n "$pos_orig" ] && [ "$pos_queue" -lt "$pos_orig" ]; then
  say "   ok   a refusal costs one uuid_getvar and never a channel"
  checks=$((checks + 1))
else
  say "   FAIL could not establish the order"
  fail=1
fi

say ""
say "$checks checks."
say ""
say "WHAT IS STILL OWED before anyone writes CONFIRMED:"
say "  ALLOWED  a supervisor of contact centre X emits call-monitor against a"
say "           live call in X -> expect it to connect"
say "  DENIED   the same supervisor, same event, same shape, against a live"
say "           call in Y -> expect \"That contact centre is not one of yours.\""
say "  Both queue ids must be real 24-hex ObjectIds. A dashed uuid is dropped"
say "  by the id check and BOTH halves would refuse, which proves nothing."
say "  NOT FIRED: it joins a real call on a real handset."
say ""
if [ "$fail" -eq 0 ]; then
  say "PASS - the chain is joined in the code. Nothing was written to 181."
  exit 0
fi
say "FAIL - see above."
exit 1
