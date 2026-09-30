#!/usr/bin/env bash
# Route a transferred call instead of dropping it.
#
# WHY. Press Transfer on a live call and both parties are cut off. Two faults
# produce that one symptom; this fixes both.
#
#   1. NOWHERE TO GO. On a REFER, FreeSWITCH moves the OTHER leg - the person
#      still on the line - into the context named by `force_transfer_context`
#      in /etc/freeswitch/vars.xml (`xfer` on every box here) and asks this
#      service where the target lives. Nothing answered for that context.
#      `dialplan/xfer.xml` is not included by freeswitch.xml and calls a
#      `scripts/xfer.lua` that does not exist, so the static fallback found
#      nothing either. Proven on 695 at 04:56 UTC 5 Sep 2026:
#        sofia.c:9013            Process REFER to [1000@...]
#        switch_ivr.c:2303       Transfer sofia/internal/... to XML[1000@xfer]
#        mod_dialplan_xml.c:669  Context xfer not found
#        switch_core_state_machine.c:307 Hangup ... [NO_ROUTE_DESTINATION]
#
#   2. NOBODY HOME. Once the target IS resolved the extension branch ends at
#      `bridge` with nothing after it. The leg being routed on a transfer is
#      the OUTSIDE CALLER, so a bridge that fails hangs up on a customer who
#      did nothing wrong - and the ordinary case is a colleague who is not
#      signed in. Proven on mcm-new at 05:42 UTC 5 Sep 2026, WITH the earlier
#      xfer fix already live:
#        Cannot create outgoing channel of type [user] cause: [USER_NOT_REGISTERED]
#        Originate Failed.  Cause: NORMAL_UNSPECIFIED
#        Hangup ... [NORMAL_CLEARING]
#
# WHAT patch_transfer_context.py DOES
#   * TRANSFER_CONTEXT names the context, with a note that vars.xml is where
#     the name comes from and the two must agree.
#   * referring_party reads who pressed Transfer off the Referred-By header
#     mod_sofia copies onto the moved leg - the only thing naming the company
#     when the moved leg is an inbound caller whose username is a phone number.
#   * The dispatch answers for that context by taking the internal path with
#     the agent as caller and the transfer target as destination. An extension
#     bridges; an external number goes out under the agent's own calling rules
#     and caller ID; a short number matching nobody is still refused.
#   * transfer_fallback_actions sends a transferred caller whose target does
#     not answer to that person's own after-ring rule, and to their voicemail
#     when they have none - where a direct inbound call to them would land.
#     `hangup_after_bridge=true` goes with it so a transfer that DOES connect
#     ends when the two of them hang up instead of falling into voicemail.
#
#   Scoped to the transfer path: build_user_dialplan gains one keyword
#   argument defaulting to False, and every existing caller passes nothing.
#   An external transfer target is left alone - there is no voicemail to fall
#   back to on a number the company does not own.
#
# The patch accepts both shapes in the field: the untouched dispatch (695,
# api3) and the narrower "xfer"-in-the-tuple form already on mcm-new, which it
# replaces so there is one transfer path rather than two. Idempotent, and every
# anchor must match exactly once or nothing is written.
#
# VERIFY after restart (from the box):
#   1. CONTROL - an ordinary internal call must be byte-identical. Ask before
#      and after; diff must be empty:
#        curl -s -X POST http://127.0.0.1:9000/v1/dialplan \
#          -d 'section=dialplan&Caller-Context=internal&Caller-Username=<ext>_web&variable_sip_h_X-Domain=<domain>&Hunt-Destination-Number=<other ext>&Caller-Destination-Number=<other ext>'
#   2. TRANSFER - same request with Caller-Context=xfer. Expect
#      <context name="xfer">, the bridge, and after it save-voicemail.lua
#      (or that person's own failure_action).
#   3. A REAL CALL, which is the only thing that settles it: ring a number,
#      answer in the browser, press Transfer to a colleague who is NOT signed
#      in. The caller must reach voicemail, not silence. Then repeat with the
#      colleague signed in: the call must connect and end normally.
#   4. The switch log must stop saying it:
#        docker exec mcm-freeswitch grep -c "Context xfer not found" /var/log/freeswitch/freeswitch.log
#      must not grow, and new transfers must show "parsing [xfer->user-<ext>]".
#   5. Nothing at error level:
#        journalctl -u fs-xml-api -n 200 --no-pager | grep -c "transfer fallback could not be built"
#      must stay at 0.
#
# REVERT: cp dialplan_service.py.bak-transfer-context-<stamp> back over
# dialplan_service.py and systemctl restart fs-xml-api.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

HOST="${1:-mcm-695}"
DIR=/opt/fs-xml-api-1.2.5
STAGE="/root/mcm-patches-$(date +%d%b | tr 'A-Z' 'a-z')/transfer-context"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# 1. The file as it runs right now, plus the modules it imports at load time.
for f in dialplan_service.py channel_limit.py queue_media.py; do
  ssh "$HOST" "cat $DIR/$f" > "$WORK/$f"
done
cp "$WORK/dialplan_service.py" "$WORK/patched.py"

if grep -q 'def transfer_fallback_actions' "$WORK/dialplan_service.py"; then
  echo "already applied on $HOST" >&2
  exit 1
fi

# 2. Patch the copy. The patch asserts every anchor, writes its own backup
#    beside the copy and py_compiles the result.
python3 "$HERE/patch_transfer_context.py" "$WORK/patched.py"
python3 -m py_compile "$WORK/patched.py"

# 3. The control matters as much as the pass: the suite must FAIL on the file
#    we started from, or the patch is not doing what it claims.
if PYTHONPATH="$WORK" python3 "$HERE/test_transfer_context.py" "$WORK/dialplan_service.py" >/dev/null 2>&1; then
  echo "the tests pass unpatched - already fixed, or the tests are wrong" >&2
  exit 1
fi
PYTHONPATH="$WORK" python3 "$HERE/test_transfer_context.py" "$WORK/patched.py"

# And nothing that already worked on THIS box may stop working: every suite
# that passes against the unpatched file must still pass against the patched
# one. Which suites those are differs per box, so it is decided here, not
# hard-coded.
for t in "$HERE"/test_*.py; do
  case "$(basename "$t")" in test_transfer_context.py) continue;; esac
  if PYTHONPATH="$WORK" python3 "$t" "$WORK/dialplan_service.py" >/dev/null 2>&1; then
    if ! PYTHONPATH="$WORK" python3 "$t" "$WORK/patched.py" >/dev/null 2>&1; then
      echo "REGRESSION: $(basename "$t") passed before the patch and fails after" >&2
      exit 1
    fi
    echo "  no regression: $(basename "$t")"
  fi
done

# 4. Stage on the box, then copy box-side. Each ssh is one short command.
ssh "$HOST" "mkdir -p $STAGE"
scp "$WORK/patched.py" "$HOST:$STAGE/dialplan_service.py"
ssh "$HOST" "python3 -m py_compile $STAGE/dialplan_service.py"
ssh "$HOST" "cp -p $DIR/dialplan_service.py $DIR/dialplan_service.py.bak-transfer-context-$STAMP"
ssh "$HOST" "cp $STAGE/dialplan_service.py $DIR/dialplan_service.py && chmod 644 $DIR/dialplan_service.py"
ssh "$HOST" "systemctl restart fs-xml-api"
sleep 3
ssh "$HOST" "systemctl is-active fs-xml-api"
ssh "$HOST" "systemctl show fs-xml-api -p ExecMainStartTimestamp"
ssh "$HOST" "md5sum $DIR/dialplan_service.py $STAGE/dialplan_service.py"

echo "backup: $DIR/dialplan_service.py.bak-transfer-context-$STAMP"
echo "staged: $HOST:$STAGE/dialplan_service.py"
cat <<'NEXT'

NEXT: run the VERIFY steps at the top of this file - the CONTROL first, so a
pass on the transfer request means something. Step 3, a real transfer to a
colleague who is not signed in, is the only one that settles it.
NEXT
