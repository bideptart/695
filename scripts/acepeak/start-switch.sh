#!/bin/bash
# Wave 4 - bring up Acepeak's phone switch.
#
# Run as root ON THE ACEPEAK SERVER. Read the warning below first.
#
# WHAT THIS DOES
#   Starts FreeSWITCH (same image and settings as the source machine), the
#   Python call-routing services, the Kamailio SIP edge and the TURN relay.
#   Afterwards the four ports in the telephony panel should read "open".
#
# WHAT IT DOES NOT DO
#   It does not connect Acepeak to a phone carrier. No gateway definitions
#   exist in the copied configuration, so nothing registers to one.
#
# THE RISK THAT REMAINS - READ THIS
#   Acepeak holds a copy of the SAME companies with the SAME phone numbers as
#   MyCountryMobile. Once this switch is running, an OUTBOUND call dialled from
#   Acepeak may be carried, and billed, on MyCountryMobile's carrier account.
#   Inbound calls will NOT arrive here until the carrier is told to send them,
#   which is a change on the carrier's side that nobody has made.
#   Give Acepeak its own carrier account before letting anyone dial out.
#
#   start   bring it up
#   stop    take it down again
#   status  report what is running
set -u
ACTION="${1:-status}"
LOG=/var/log/acepeak/switch.log
mkdir -p /var/log/acepeak /opt/call-recordings
say() { echo "$(date -u '+%H:%M:%S')  $*" | tee -a "$LOG"; }

PYSERVICES="fs-xml-api:/opt/fs-xml-api-1.2.5:dialplan_service.py
fs-directory-manager:/opt/fs-directory-manager:directory_service.py
queue-agent-service:/opt/queue-agent-service:queue_agent_service.py
callcenter-config-shim:/opt/callcenter-config-shim:callcenter_config_shim.py
recording-control:/opt/recording-control:recording_control.py"

status() {
  echo
  echo "  FreeSWITCH container : $(docker ps --filter name=mcm-freeswitch --format '{{.Status}}' 2>/dev/null || echo 'not running')"
  echo "  Kamailio             : $(systemctl is-active kamailio 2>/dev/null)"
  echo "  coturn               : $(systemctl is-active coturn 2>/dev/null)"
  echo "  routing services     :"
  while IFS=: read -r name dir script; do
    [ -n "$name" ] || continue
    printf "      %-24s %s\n" "$name" "$(pm2 jlist 2>/dev/null | python3 -c "import sys,json;d=json.load(sys.stdin);print(next((x['pm2_env']['status'] for x in d if x['name']=='$name'),'not started'))" 2>/dev/null)"
  done <<< "$PYSERVICES"
  echo "  ports listening      :"
  for p in 5060 5061 8080 3478; do
    n=$(ss -tuln 2>/dev/null | grep -c ":$p ")
    printf "      %-10s %s\n" "$p" "$([ "$n" -gt 0 ] && echo OPEN || echo closed)"
  done
  echo
}

case "$ACTION" in
  status) status; exit 0 ;;

  stop)
    say "stopping"
    docker stop mcm-freeswitch >/dev/null 2>&1
    systemctl stop kamailio coturn >/dev/null 2>&1
    while IFS=: read -r name dir script; do
      [ -n "$name" ] && pm2 delete "$name" >/dev/null 2>&1
    done <<< "$PYSERVICES"
    pm2 save >/dev/null 2>&1
    say "stopped"; status; exit 0 ;;

  start) ;;
  *) echo "usage: $0 start|stop|status"; exit 1 ;;
esac

# Safety gate. If a gateway definition has appeared, stop: starting would
# register Acepeak to a carrier using the other provider's account.
if grep -rl "<gateway" /etc/freeswitch/sip_profiles 2>/dev/null | grep -q .; then
  say "REFUSED: a carrier gateway definition exists in /etc/freeswitch/sip_profiles."
  say "         Run disable-carrier-gateways.py --apply first, or remove it."
  exit 1
fi
say "safety check passed: no carrier gateway definitions"

say "starting FreeSWITCH"
if docker ps -a --format '{{.Names}}' | grep -qx mcm-freeswitch; then
  docker start mcm-freeswitch >/dev/null 2>&1
else
  docker run -d --name mcm-freeswitch --network host --restart unless-stopped \
    -v /etc/freeswitch:/etc/freeswitch \
    -v /opt/call-recordings:/opt/call-recordings \
    safarov/freeswitch >/dev/null 2>&1
fi
sleep 20

say "starting the call-routing services"
while IFS=: read -r name dir script; do
  [ -n "$name" ] || continue
  if [ -f "$dir/$script" ]; then
    pm2 describe "$name" >/dev/null 2>&1 || \
      pm2 start "$dir/$script" --name "$name" --cwd "$dir" --interpreter python3 \
        -o "/var/log/acepeak/$name.out.log" -e "/var/log/acepeak/$name.err.log" >/dev/null 2>&1
    pm2 restart "$name" >/dev/null 2>&1
  else
    say "  missing: $dir/$script"
  fi
done <<< "$PYSERVICES"
sleep 10

say "starting Kamailio (the SIP front door)"
systemctl enable --now kamailio >/dev/null 2>&1 || say "  Kamailio failed - check: journalctl -u kamailio -n 40"

if [ -s /etc/turnserver.conf ] && grep -qv '^#' /etc/turnserver.conf 2>/dev/null; then
  say "starting coturn (media relay)"
  systemctl enable --now coturn >/dev/null 2>&1 || say "  coturn failed - check: journalctl -u coturn -n 40"
else
  say "coturn NOT started - /etc/turnserver.conf has no configuration yet."
  say "  Browser calls need it; desk phones do not."
fi

pm2 save >/dev/null 2>&1
say "done"
status
