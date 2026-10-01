#!/usr/bin/env bash
# S5 - "No service answers without credentials."
#
# WHAT THIS DOES: a TCP connect scan of 104.194.8.181's PUBLIC address, run FROM
# 134.119.214.215, then ONE unauthenticated request against each open port.
# It reads. It writes nothing to 181, exploits nothing and floods nothing:
# one connect per port, one request per open port, sequentially.
#
# nmap is not installed on 215 (`which nmap` -> nothing), so the scan is
# `nc -z -w3` plus `curl`. Recorded because the pack's wording says nmap.
#
# THE VANTAGE POINT MATTERS AND IS NOT "THE INTERNET". 181 carries an iptables
# chain MCM-APP-PORTS that DROPs new connections to the application ports from
# everywhere except loopback, itself, 172.16.0.0/12 and a per-IP 3306 allow
# list that 215 is on. So a port closed from here is not proof it is closed
# from an arbitrary address, and 3306 answering here is 215's allow-list entry,
# not an open database. Both are stated in the report.
#
# CONTROLS, both needed before any of this means anything:
#   (a) a service on 181 that DOES demand a credential must say so
#       -> redis on 6389 answers "-NOAUTH Authentication required."
#   (b) a port documented as loopback-bound must refuse from here
#       -> 3031, per RECONCILIATION-TABLE-2026-09-21.md lines 182-184
#
# Run: bash tests/platform/s5-port-scan-181.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

TARGET="104.194.8.181"
OUT="${PA10_EVIDENCE}/s5-181-open-ports.txt"
: > "$OUT"

banner "S5" "what answers on 181's public address, and whether it asks who you are"
echo " Scanned FROM: ${PA10_215}"
echo " Scanned:      ${PA10_181}"
echo " Method:       nc -z -w3 connect scan (nmap absent on 215), then one request per open port"
echo

# Every port 181 binds to a non-loopback address, read once with
#   ssh mcm-api-new "ss -lntp"    (read-only)
# on 2026-09-22, plus the ports the reconciliation table names.
EXTERNALLY_BOUND="22 80 443 3000 3001 3002 3003 3004 3005 3006 3008 3010 3011 3012 3014 3019 3022 3306 3478 4369 5060 5061 5222 5269 5281 5349 5555 6060 6389 6789 7880 7881 8080 9004 27017 45334"
DOCUMENTED_LOOPBACK="3031 3032 3033 3034 3035"

echo "--- Connect scan --------------------------------------------"
OPEN=""
for p in $EXTERNALLY_BOUND; do
  if nc -z -w3 "$TARGET" "$p" 2>/dev/null; then
    OPEN="$OPEN $p"
    echo "  OPEN    ${TARGET}:${p}   [host: ${PA10_181}]"
    echo "$p" >> "$OUT"
  else
    echo "  refused ${TARGET}:${p}   [host: ${PA10_181}]"
  fi
done

echo
echo "--- CONTROL (b): a port documented as loopback-bound on 181 ----"
BAD=0
for p in $DOCUMENTED_LOOPBACK; do
  nc -z -w3 "$TARGET" "$p" 2>/dev/null && BAD=$((BAD+1))
done
check "the loopback-bound ports 3031-3035 all refuse from 215" "$BAD" "0" "$PA10_181"
echo "  This is the control that proves the scan can tell open from closed:"
echo "  22/80/443 answered above, 3031-3035 did not."

echo
echo "--- CONTROL (a): a service on 181 that DOES demand a credential -"
REDIS="$(printf 'PING\r\n' | timeout 8 nc -w5 "$TARGET" 6389 2>/dev/null | tr -d '\r' | head -1)"
case "$REDIS" in
  -NOAUTH*) check "redis on 6389 refuses an unauthenticated PING" "refused" "refused" "$PA10_181" ;;
  +PONG)    check "redis on 6389 refuses an unauthenticated PING" "ANSWERED-WITH-NO-PASSWORD" "refused" "$PA10_181" ;;
  *)        check "redis on 6389 refuses an unauthenticated PING" "no-answer(${REDIS:-empty})" "refused" "$PA10_181" ;;
esac
echo "  Answer as received: ${REDIS:-<nothing>}"
echo "  Without this line, a wall of 000s below would prove only that the"
echo "  probe is broken."

echo
echo "--- One unauthenticated request per open HTTP port -------------"
echo "  A 200 with a body, and no credential presented, is a finding."
echo "  A 401 or 403 is the service behaving."
NOAUTH_FINDINGS=""
PUBLIC_BY_DESIGN=""
for p in $OPEN; do
  case "$p" in
    22|5060|5061|3306|27017|3478|5349|6389|4369)
      echo "  ${TARGET}:${p}  not HTTP - open, probed at the protocol level or skipped   [host: ${PA10_181}]"
      continue ;;
  esac
  B="${PA10_EVIDENCE}/.s5-${p}.body"
  HC="$(curl -s -o "$B" -w '%{http_code}' --max-time 8 "http://${TARGET}:${p}/" 2>/dev/null)"
  SZ="$(wc -c < "$B" 2>/dev/null || echo 0)"
  FIRST="$(head -c 60 "$B" 2>/dev/null | tr -d '\n\r')"
  echo "  ${TARGET}:${p}  http=${HC}  body=${SZ} bytes  first60=[${FIRST}]   [host: ${PA10_181}]"
  case "$HC" in
    401|403|000) : ;;
    *)
      # 80 and 443 are nginx, the public web front door. A 404 from / there is
      # the design, not a finding, so they are listed but not scored. Every
      # other port that answers is an internal service talking to a stranger.
      case "$p" in
        80|443) PUBLIC_BY_DESIGN="$PUBLIC_BY_DESIGN ${p}:${HC}" ;;
        *)      NOAUTH_FINDINGS="$NOAUTH_FINDINGS ${p}:${HC}:${SZ}" ;;
      esac ;;
  esac
done

echo
echo "--- The requirement itself, scored -----------------------------"
N_NOAUTH="$(printf '%s\n' $NOAUTH_FINDINGS | grep -c . || true)"
check "S5: no open HTTP port on 181 answered without a credential" "${N_NOAUTH:-0}" "0" "$PA10_181"
echo "  An earlier version of this script printed the list below and scored"
echo "  only its two controls, so the section passed while naming services"
echo "  that answer strangers. The requirement is the thing being tested."

echo
echo "--- The finding list for the owner -----------------------------"
if [ -n "$NOAUTH_FINDINGS" ]; then
  amber "  Reached from ${PA10_215}, with no credential of any kind:"
  for e in $NOAUTH_FINDINGS; do
    amber "    ${TARGET}:${e%%:*}  ->  http ${e#*:}"
  done
  amber "  Recorded, not exploited. Severities are in the PA-10 report."
  echo
  echo "  Listed but NOT scored, because answering is their job:"
  for e in $PUBLIC_BY_DESIGN; do echo "    ${TARGET}:${e%%:*}  ->  http ${e#*:}  (nginx, the public web front door)"; done
else
  echo "  No open HTTP port answered without a credential."
fi
echo
echo "  Open ports recorded in: ${OUT}"
echo "  NOTE for the reader: this scan ran from 215, which 181's firewall"
echo "  treats specially. It is a floor on what is exposed, never a ceiling."

verdict "S5"
