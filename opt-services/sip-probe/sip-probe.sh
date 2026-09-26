#!/bin/bash
# ---------------------------------------------------------------------------
# mcm-sip-probe — see a carrier's REAL final response to an INVITE.
#
# FreeSWITCH cancels at the 183 when it cannot negotiate the carrier's SDP, so
# the 200 OK (or the 5xx carrying the X-Reason that names the real fault) is
# never observed through the switch. This drives a raw SIPp UAC through
# Kamailio instead, and deliberately does not CANCEL on the 183.
#
#   ./sip-probe.sh -n 12135550123                  # carrier probe (REAL CALL)
#   ./sip-probe.sh -n 919999999999 -r 10           # India, 10 attempts
#   ./sip-probe.sh -n 1000 -m internal             # SAFE self-test, no carrier
#
# Read the message log, not the exit code: a failing route ends as an
# "unexpected message" in SIPp's counters, and that response is the answer.
# ---------------------------------------------------------------------------
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCENARIO="$HERE/carrier-probe.xml"
LOGDIR="${SIP_PROBE_LOGDIR:-/var/log/sip-probe}"

PROXY="127.0.0.1:5060"      # Kamailio. The probe always goes through it.
CARRIER="38.147.130.91"     # 46 Labs node 2. Node 1 (54.229.21.111) never answers.
PREFIX="77701"              # access prefix. 77705 was never a live trunk group.
CALLERID="12137651234"
NUMBER=""
REPEAT=1
MODE="carrier"
LOCALPORT=""
DRYRUN=0

usage() {
  sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  cat <<EOF

Options
  -n <e164>     Destination, digits only, NO leading '+'.        (required)
  -c <e164>     Caller ID presented to the carrier.              [$CALLERID]
  -g <ip>       Carrier IP.                                      [$CARRIER]
  -p <prefix>   Access prefix.                                   [$PREFIX]
  -x <ip:port>  Proxy to send through.                           [$PROXY]
  -r <n>        Attempts. Use 10+ for India — one batch is not a result.  [$REPEAT]
  -m <mode>     carrier | internal.  'internal' omits SIPXOUTBOUND so the
                call goes to FreeSWITCH and NEVER reaches the carrier. Use it
                to prove the harness works without spending money.  [$MODE]
  -P <port>     Local SIP port. Default: random 5070-5099.
  -N            Dry run: print the SIPp command and exit.
  -h            This help.

Test numbers that ring nobody:
  US 1213555xxxx   UK 442079460xxx   AU 61255501xxx   India 919999999999
EOF
}

while getopts "n:c:g:p:x:r:m:P:Nh" o; do
  case "$o" in
    n) NUMBER="$OPTARG" ;; c) CALLERID="$OPTARG" ;; g) CARRIER="$OPTARG" ;;
    p) PREFIX="$OPTARG" ;; x) PROXY="$OPTARG" ;;  r) REPEAT="$OPTARG" ;;
    m) MODE="$OPTARG" ;;   P) LOCALPORT="$OPTARG" ;; N) DRYRUN=1 ;;
    h) usage; exit 0 ;;    *) usage; exit 2 ;;
  esac
done

command -v sipp >/dev/null 2>&1 || {
  echo "sipp not installed.  apt-get install -y sip-tester   # 3.7.2 in noble/universe" >&2
  exit 1; }
[ -f "$SCENARIO" ] || { echo "scenario missing: $SCENARIO" >&2; exit 1; }
[ -n "$NUMBER" ]   || { echo "-n <number> is required." >&2; usage; exit 2; }
case "$NUMBER" in *[!0-9]*) echo "-n must be digits only, no '+'." >&2; exit 2 ;; esac

case "$MODE" in
  carrier)
    RURI="sip:${PREFIX}${NUMBER}@${CARRIER}"
    # Kamailio route[CHECK_SOURCE_TYPE] sets FLAG_OUTBOUND on
    #   $si == 127.0.0.1  AND  is_present_hf("SIPXOUTBOUND")
    # 127.0.0.1/32 sits in permissions group 1 with port=0, so ANY local port
    # matches. The header name is SIPXOUTBOUND — this config is sipXcom-derived,
    # it is NOT "X-Outbound".
    HEADER="SIPXOUTBOUND: Y"
    BANNER="CARRIER PROBE — THIS PLACES A REAL CALL to ${PREFIX}${NUMBER} via ${CARRIER}"
    ;;
  internal)
    RURI="sip:${NUMBER}@$(hostname -I | awk '{print $1}')"
    HEADER="X-Probe-Mode: internal"
    BANNER="INTERNAL self-test — no SIPXOUTBOUND, so Kamailio dispatches to FreeSWITCH. No carrier contact."
    ;;
  *) echo "-m must be 'carrier' or 'internal'." >&2; exit 2 ;;
esac

# 5060/5061 Kamailio, 5066 FS internal, 5080 FS external-carrier — stay clear.
if [ -z "$LOCALPORT" ]; then
  for _try in $(seq 1 20); do
    _p=$(( 5090 + RANDOM % 10 ))
    ss -lun 2>/dev/null | grep -q ":${_p}\b" || { LOCALPORT=$_p; break; }
  done
  [ -n "$LOCALPORT" ] || { echo "no free local port in 5090-5099" >&2; exit 1; }
fi
mkdir -p "$LOGDIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
TAG="${MODE}-${NUMBER}-${STAMP}"
MSGLOG="$LOGDIR/${TAG}.msg.log"

CMD=( sipp "$PROXY" -sf "$SCENARIO"
      -s probe
      -key ruri "$RURI"
      -key callerid "$CALLERID"
      -key extrahdr "$HEADER"
      -m "$REPEAT" -l 1 -r 1 -rp 1000
      -i 127.0.0.1 -p "$LOCALPORT"
      -trace_msg -message_file "$MSGLOG"
      -timeout 60 -timeout_error
      -nostdin )

echo "=============================================================="
echo " $BANNER"
echo "  request-URI : ${RURI}"
echo "  from        : ${CALLERID}"
echo "  through     : ${PROXY}   local port ${LOCALPORT}"
echo "  attempts    : ${REPEAT}"
echo "  message log : ${MSGLOG}"
echo "=============================================================="

if [ "$DRYRUN" -eq 1 ]; then printf '%q ' "${CMD[@]}"; echo; exit 0; fi

"${CMD[@]}"
RC=$?

echo
echo "--- final responses seen (the point of the exercise) ---"
grep -aoE "^SIP/2\.0 [0-9]{3}[^[:cntrl:]]*" "$MSGLOG" 2>/dev/null | sort | uniq -c | sort -rn
echo "--- X-Reason headers (what the carrier actually says) ---"
grep -aoiE "^X-Reason:[^[:cntrl:]]*" "$MSGLOG" 2>/dev/null | sort | uniq -c | sort -rn
[ -s "$MSGLOG" ] || echo "  (no messages logged — did anything answer at $PROXY?)"
echo
echo "sipp exit=$RC.  A non-2xx final counts as 'unexpected message' and is NOT a"
echo "harness failure — read the responses above and the full log at $MSGLOG"
exit 0
