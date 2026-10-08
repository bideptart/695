#!/bin/bash
# Places a real outbound call through the actual carrier path and prints the
# carrier's own SIP response, plus the Kamailio + FreeSWITCH log lines for that
# call, so you can see exactly which route it took and how the carrier answered.
#
# Usage: ./test-outbound-trunk.sh <destination_number> [caller_id] [repeat]
#   destination_number: bare E.164, no '+'  (e.g. 12135550100, 918149461034)
#   repeat:             number of attempts (default 1). USE THIS - see below.
#
# THREE things make this a REAL outbound-to-carrier test rather than a local
# loopback (all three found the hard way, by testing wrong first):
#
#   1. sip_h_X-Outbound - without it Kamailio's routing.cfg treats the INVITE
#      as "route to a local user" and it never leaves the box. routing.cfg only
#      tests for the header's PRESENCE, so the value is irrelevant (the
#      production dialplan happens to send "Y").
#
#   2. The dial target itself. sofia/gateway/127.0.0.1/<num> looked plausible
#      (it's a real configured gateway) but its proxy IS 127.0.0.1, so the
#      Request-URI ends up addressed back at Kamailio itself - a pure local
#      loop that never reaches a carrier either. The real outbound path,
#      confirmed from a genuine successful call's own CDR (bridge_channel),
#      is sofia/internal/77701<E.164 number>@38.147.130.91 - a live PSTN
#      termination trunk (not the DID-purchase carrier), with a literal
#      "77701" access prefix in front of the full number.
#
#   3. sip_route_uri=sip:127.0.0.1:5060 - THE one this script used to be
#      missing. Without it FreeSWITCH addresses the carrier directly from
#      inside the container instead of routing via Kamailio. The container
#      cannot send there, so sofia synthesises its OWN "503" locally. That
#      looks byte-for-byte like a carrier rejection in the FreeSWITCH log, but
#      Kamailio never logs the call at all and nothing hits the wire. Every
#      hop-by-hop conclusion drawn from such a run is wrong.
#
# Because of (3) this script captures the actual SIP exchange with the carrier.
# The carrier's X-Reason header is the single most useful field on a failure
# and is the ONLY way to tell these apart:
#     "LERG not found"                        -> route is live, number is bogus
#     "Routes Exhausted"                      -> route exists, vendor unavailable
#     "No Vendor Available"                   -> destination not provisioned
#     "Ingress Trunk Group Not Found..."      -> wrong/missing access prefix
#
# ALWAYS PASS [repeat], AND SAMPLE MORE THAN ONCE. Some routes FLAP, so
# neither a single attempt nor a single batch is evidence. Measured against
# India on 2026-09-04, same number, same trunk:
#     11:50 UTC   4 rang, 9 "Routes Exhausted", 1 no response  (14 attempts)
#     11:58 UTC   8 rang, 0 failures                           (8 attempts)
# Eight minutes apart. One run would have "proved" India works or that it is
# dead depending purely on when you ran it; even a clean batch only tells you
# about that window. Contrast UK, which returned "No Vendor Available" 3/3
# with no 183 at all - that is what a genuinely unprovisioned destination
# looks like, and it does not vary.
#
# SAFETY: this places REAL calls, and with [repeat] it places several. Use
# ranges that cannot ring a person: US 1213555xxxx, UK 442079460xxx,
# AU 61255501xxx, or an unallocated but well-formed number in the target
# country (919999999999 was used for the India measurement above).

set -u

DEST="${1:?usage: test-outbound-trunk.sh <destination_number> [caller_id] [repeat]}"
CID="${2:-12135103420}"
REPEAT="${3:-1}"

case "$REPEAT" in ''|*[!0-9]*|0) echo "repeat must be a positive integer" >&2; exit 2 ;; esac

CARRIER_IP="38.147.130.91"
ACCESS_PREFIX="77701"
KAMAILIO_URI="sip:127.0.0.1:5060"
LOCAL_SIP_IP="${LOCAL_SIP_IP:-45.58.113.194}"   # this server; was unified's address
TARGET="${ACCESS_PREFIX}${DEST}"

WORKDIR=$(mktemp -d)
trap 'rm -rf "$WORKDIR"' EXIT
KLOG="$WORKDIR/kamailio.log"
FLOG="$WORKDIR/freeswitch.log"
PCAP="$WORKDIR/carrier.sip"

CAPTURE=0
if command -v tcpdump >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    CAPTURE=1
fi

# Set by attempt(): RING | REJECT | NOWIRE | UNKNOWN, plus the carrier's reason.
OUTCOME=""
REASON=""
RESPONSES=""
CALLID=""

attempt() {
    local verbose="$1"
    : > "$KLOG"; : > "$FLOG"; : > "$PCAP"
    OUTCOME=""; REASON=""; RESPONSES=""; CALLID=""

    local TPID=""
    if [ "$CAPTURE" -eq 1 ]; then
        timeout 25 tcpdump -i any -n -s0 -A "host $CARRIER_IP and port 5060" \
            > "$PCAP" 2>/dev/null &
        TPID=$!
    fi

    # Watch both logs live; we don't know the SIP Call-ID until afterwards, so
    # capture a window and grep it once the call has settled.
    timeout 25 journalctl -u kamailio -f --no-pager -o cat > "$KLOG" 2>&1 &
    local KPID=$!
    timeout 25 docker exec mcm-freeswitch tail -F -n0 /var/log/freeswitch/freeswitch.log > "$FLOG" 2>&1 &
    local FPID=$!

    sleep 2

    # These originate variables mirror the production dialplan's bridge string
    # exactly - see "Action bridge(...)" in a real outbound call's FS log.
    local RESULT
    RESULT=$(docker exec mcm-freeswitch fs_cli -x \
      "originate {origination_caller_id_number=${CID},origination_caller_id_name='TrunkTest',sip_h_X-Outbound=Y,absolute_codec_string=PCMU\,PCMA,sip_route_uri=${KAMAILIO_URI},sip_from_uri=sip:+${CID}@${LOCAL_SIP_IP},execute_on_answer='sched_hangup +6 alloted_timeout'}sofia/internal/${TARGET}@${CARRIER_IP} &park()" 2>&1)

    sleep 8
    kill "$KPID" "$FPID" ${TPID:+"$TPID"} 2>/dev/null
    wait "$KPID" "$FPID" ${TPID:+"$TPID"} 2>/dev/null

    local SENT_INVITE=0
    if [ "$CAPTURE" -eq 1 ] && [ -s "$PCAP" ]; then
        grep -aq "INVITE sip:${TARGET}@${CARRIER_IP}" "$PCAP" && SENT_INVITE=1
        CALLID=$(grep -aoE '^Call-ID: [^ ]+' "$PCAP" | head -1 | awk '{print $2}' | tr -d '\r')
        # tcpdump -A prints each packet's ASCII payload after a hex preamble
        # line, so the same header can appear twice - dedupe, keep first order.
        RESPONSES=$(grep -aoE 'SIP/2\.0 [0-9]{3} .*' "$PCAP" | tr -d '\r' | awk '!s[$0]++')
        REASON=$(grep -aoE 'X-Reason:.*' "$PCAP" | tr -d '\r' | head -1 | cut -d: -f2- | sed 's/^ *//')
    fi

    # Fall back to Kamailio's own log line for THIS target when there is no
    # wire capture. Every grep below must be scoped to one call: this box
    # carries live traffic, and an unscoped grep happily matches a concurrent
    # call and reports a verdict about somebody else's INVITE.
    if [ -z "$CALLID" ]; then
        CALLID=$(grep "outbound call from FreeSWITCH" "$KLOG" | grep -F "$TARGET" \
                 | tail -1 | grep -oE '\[[0-9a-f][0-9a-f-]{15,}\]' | head -1 | tr -d '[]')
    fi
    local FILTER="${CALLID:-$TARGET}"

    # Classify.
    if [ "$CAPTURE" -eq 1 ] && [ "$SENT_INVITE" -eq 0 ]; then
        OUTCOME="NOWIRE"
        if grep "outbound call from FreeSWITCH" "$KLOG" | grep -qF "$TARGET"; then
            REASON="kamailio-saw-it"
        else
            REASON="kamailio-never-saw-it"
        fi
    elif printf '%s\n' "$RESPONSES" | grep -qE 'SIP/2\.0 (180|183|200)'; then
        OUTCOME="RING"
    elif grep "outbound call failed" "$KLOG" | grep -qF "$FILTER"; then
        OUTCOME="REJECT"
    elif grep "forwarding request outbound" "$KLOG" | grep -qF "$TARGET"; then
        OUTCOME="RING"
    elif grep "routing to user" "$KLOG" | grep -qF "$FILTER"; then
        OUTCOME="LOCAL"
    else
        OUTCOME="UNKNOWN"
    fi

    [ "$verbose" -eq 1 ] || return 0

    echo "originate result: $RESULT"
    echo
    if [ "$CAPTURE" -eq 1 ]; then
        echo "---------------------------------------------------------------"
        echo "SIP exchange with the carrier ($CARRIER_IP):"
        echo "---------------------------------------------------------------"
        if [ "$SENT_INVITE" -eq 1 ]; then
            echo "  -> INVITE sip:${TARGET}@${CARRIER_IP}   [call-id ${CALLID:-unknown}]"
            printf '%s\n' "$RESPONSES" | sed 's/^/  <- /' | head -10
            [ -n "$REASON" ] && echo "     X-Reason: $REASON"
        else
            echo "  NOTHING WAS SENT TO THE CARRIER - no INVITE reached the wire."
        fi
        echo
    fi
    echo "---------------------------------------------------------------"
    echo "Kamailio routing decision for this call:"
    echo "---------------------------------------------------------------"
    grep -E "outbound call from FreeSWITCH|forwarding request outbound|routing to user|carrier inbound|outbound auth challenge|outbound call failed|could not relay|dispatching" "$KLOG" \
      | grep -F "$FILTER" | tail -20
    echo
    echo "---------------------------------------------------------------"
    echo "FreeSWITCH channel outcome for $DEST:"
    echo "---------------------------------------------------------------"
    grep -E "$TARGET" "$FLOG" | grep -E "entering state \[(terminated|early|active|calling)\]|Hangup" | tail -20
    echo
    if grep "outbound auth challenge" "$KLOG" | grep -qF "$FILTER"; then
        echo "  ! The carrier challenged for SIP auth (401/407) and Kamailio"
        echo "    attempted to answer it - check whether CHANGEME_USERNAME/"
        echo "    CHANGEME_PASSWORD are still in failure_route[OUTBOUND_FAILOVER]."
        echo
    fi
}

explain_reason() {
    case "$1" in
        *"LERG not found"*)
            echo "  -> The route is LIVE. The carrier looked the number up in the"
            echo "     NANP database and it is not an assigned number. This is a"
            echo "     bad test number, NOT a trunk fault." ;;
        *"Routes Exhausted"*)
            echo "  -> The carrier has a route entry for this destination but no"
            echo "     vendor was available for THIS attempt. On an intermittent"
            echo "     route this alternates with successful calls - re-run with"
            echo "     [repeat] before concluding anything." ;;
        *"No Vendor Available"*)
            echo "  -> This destination is not provisioned on the trunk at all."
            echo "     Note the absence of any 183: the carrier never engaged a"
            echo "     vendor. Ask the carrier to enable it, or add a second one." ;;
        *"Trunk Group Not Found"*|*"Disabled"*)
            echo "  -> The access prefix '$ACCESS_PREFIX' was rejected. 77701 is the"
            echo "     only live ingress trunk group. 77705, which appears in the"
            echo "     esl-manager source, is dead string-stripping code and has"
            echo "     never been a usable prefix." ;;
        "") echo "  -> The carrier sent no X-Reason - see its response line above." ;;
    esac
}

echo "== testing outbound trunk routing for +$DEST (caller id $CID) =="
echo "   carrier: $CARRIER_IP   access prefix: $ACCESS_PREFIX   via: $KAMAILIO_URI"
echo "   attempts: $REPEAT"
echo

if [ "$REPEAT" -eq 1 ]; then
    attempt 1
    echo "---------------------------------------------------------------"
    echo "VERDICT:"
    case "$OUTCOME" in
        NOWIRE)
            echo "  The INVITE never reached the carrier - zero packets to $CARRIER_IP."
            if [ "$REASON" = "kamailio-never-saw-it" ]; then
                echo "  Kamailio never saw the call either, so any 503 in the FreeSWITCH"
                echo "  log above was synthesised locally by sofia and says NOTHING about"
                echo "  the trunk. Check sip_route_uri / sip_h_X-Outbound in this script."
            else
                echo "  Kamailio saw the call but could not put it on the wire. Check"
                echo "  force_send_socket in route[RELAY] and the host firewall."
            fi ;;
        RING)
            echo "  The carrier accepted the call and returned ringback/answer."
            echo "  NOTE: one success does not mean the route is healthy - see the"
            echo "  intermittency warning in this script's header. Re-run with a"
            echo "  [repeat] count to measure it." ;;
        REJECT)
            echo "  The call reached the carrier and the carrier rejected it."
            [ -n "$REASON" ] && echo "  X-Reason: $REASON"
            explain_reason "$REASON" ;;
        LOCAL)
            echo "  Kamailio treated this as a call TO A LOCAL USER, not outbound to"
            echo "  a carrier - the call never left the box. That's a test-construction"
            echo "  issue (missing/ignored X-Outbound header), not a trunk problem." ;;
        *)
            echo "  No matching Kamailio routing line found in the capture window -"
            echo "  widen the window or check journalctl -u kamailio manually." ;;
    esac
    exit 0
fi

# Repeat mode: the point is the ratio, so keep per-run output to one line.
RING=0; REJ=0; NOW=0; UNK=0
declare -A REASONS
for i in $(seq 1 "$REPEAT"); do
    attempt 0
    case "$OUTCOME" in
        RING)   RING=$((RING+1)); printf '  %3d/%d  ring/answer\n' "$i" "$REPEAT" ;;
        REJECT) REJ=$((REJ+1));   printf '  %3d/%d  rejected: %s\n' "$i" "$REPEAT" "${REASON:-no X-Reason}"
                REASONS["${REASON:-no X-Reason}"]=$(( ${REASONS["${REASON:-no X-Reason}"]:-0} + 1 )) ;;
        NOWIRE) NOW=$((NOW+1));   printf '  %3d/%d  NEVER REACHED CARRIER (%s)\n' "$i" "$REPEAT" "$REASON" ;;
        *)      UNK=$((UNK+1));   printf '  %3d/%d  no result in capture window\n' "$i" "$REPEAT" ;;
    esac
done

echo
echo "---------------------------------------------------------------"
echo "VERDICT over $REPEAT attempts to +$DEST:"
echo "---------------------------------------------------------------"
printf '  ring/answer .................. %d\n' "$RING"
printf '  rejected by carrier .......... %d\n' "$REJ"
printf '  never reached carrier ........ %d\n' "$NOW"
printf '  inconclusive ................. %d\n' "$UNK"
echo
for r in "${!REASONS[@]}"; do printf '  carrier reason: %-38s x%d\n' "$r" "${REASONS[$r]}"; done
echo
if [ "$NOW" -gt 0 ]; then
    echo "  ! $NOW attempt(s) never left the box - that is a local fault and"
    echo "    invalidates any conclusion about the carrier. Fix that first."
elif [ "$RING" -eq "$REPEAT" ]; then
    echo "  Route is healthy IN THIS WINDOW - every attempt was accepted."
    echo "  That is not proof of a healthy route over time. India measured"
    echo "  4/14 at 11:50 UTC and 8/8 at 11:58 UTC on 2026-09-04 - the same"
    echo "  number, eight minutes apart. Sample again later before closing a"
    echo "  ticket on the strength of one clean run."
elif [ "$RING" -eq 0 ]; then
    echo "  Route is DOWN for this destination - nothing got through."
    for r in "${!REASONS[@]}"; do explain_reason "$r"; done
else
    PCT=$(( RING * 100 / REPEAT ))
    echo "  Route is INTERMITTENT: ${PCT}% of attempts completed."
    echo "  The trunk, the prefix and the dial format are all correct - the same"
    echo "  INVITE succeeds and fails minutes apart. This is vendor availability"
    echo "  on the carrier's side. Quote them this ratio and a failing Call-ID."
fi
