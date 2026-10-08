#!/usr/bin/env bash
# Brings 695's Kamailio in line with unified on how it handles a browser
# softphone's WebSocket dying. Three changes, all lifted from unified's own
# config and staged/validated in /root/UCAAS/services-104/kamailio-695-staged:
#
#   1. include/routing.cfg  log "websocket connection ... has closed" at L_INFO,
#      not L_DEBUG. At our debug level L_DEBUG is never written, so the
#      ws-contact-reaper (installed and running) has been following a log line
#      that does not exist here - it is INERT until this goes in.
#   2. include/routing.cfg  cap browser (ws/wss) REGISTER expiry at 120 s so a
#      dead tab's registration is gone within about two minutes. Desk phones keep
#      the expiry they asked for.
#   3. kamailio.cfg         usrloc handle_lost_tcp / close_expired_tcp = 1, so the
#      contact is dropped when its connection closes.
#
# The differences in main.cfg and regex_groups are only sip2 -> 695sip and are
# already correct here, so they are NOT touched. TLS certs and kamailio.db
# differ by design (our own) and are not touched either.
#
#   bash /root/UCAAS/services-104/apply-kamailio-ws-lifecycle.sh
#
# Run it yourself: restarting Kamailio drops every SIP registration for a few
# seconds (browsers re-register on their own, JsSIP does it when the socket
# reconnects). Calls already answered keep their audio - RTP does not go
# through Kamailio - but do it when nobody is mid-call.
#
# To back out:  cp -a /etc/kamailio.bak-<stamp>/. /etc/kamailio/ && systemctl restart kamailio
set -euo pipefail

STAGED=/root/UCAAS/services-104/kamailio-695-staged
STAMP=$(date +%Y%m%d-%H%M%S)

echo "=== calls in progress right now ==="
docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || echo "  (could not query FreeSWITCH)"
echo "=== browsers registered right now ==="
docker exec mcm-freeswitch fs_cli -x "sofia status profile internal reg" 2>/dev/null | grep -E "Total items" || true
read -r -p "Restart Kamailio now? [y/N] " ans
[ "${ans:-N}" = "y" ] || { echo "aborted, nothing changed"; exit 0; }

cp -a /etc/kamailio "/etc/kamailio.bak-$STAMP"
echo "backup: /etc/kamailio.bak-$STAMP"

cp "$STAGED/include/routing.cfg" /etc/kamailio/include/routing.cfg
cp "$STAGED/kamailio.cfg"        /etc/kamailio/kamailio.cfg

echo "=== validating the LIVE path before restarting ==="
if ! kamailio -c -f /etc/kamailio/main.cfg >/dev/null 2>&1; then
  echo "config check FAILED - restoring the backup, nothing restarted"
  cp -a "/etc/kamailio.bak-$STAMP/." /etc/kamailio/
  exit 1
fi
echo "  config file ok"

systemctl restart kamailio
sleep 6
echo "kamailio: $(systemctl is-active kamailio)"

echo
echo "Next: open the softphone (or reload the tab), then close a tab and watch:"
echo "  journalctl -u kamailio --since '-2min' --no-pager | grep 'websocket connection'"
echo "  journalctl -u ws-contact-reaper --since '-2min' --no-pager | tail"
echo "The first should now show an INFO line per closed socket; the second should"
echo "show the reaper acting on it after its 8 s grace period."
