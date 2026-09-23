#!/usr/bin/env bash
#
# On-net routing: a call to a number hosted on this platform stops going out to
# the PSTN and back.
#
# ONE FILE   181:/opt/fs-xml-api-1.2.5/dialplan_service.py
# RESTARTS   fs-xml-api only.
#
# KILL SWITCH, no code change needed:
#   ssh <host> 'echo MCM_ONNET_ROUTING=0 >> /opt/fs-xml-api-1.2.5/.env && systemctl restart fs-xml-api'
#
# THE DIAL STRING WAS VERIFIED ON THE BOX, NOT ASSUMED
#   mod_loopback takes loopback/<number>/<context>. Checked on 181:
#     originate loopback/9990001/public      -> +OK, and fs-xml-api logged
#                                               context=public dest=9990001
#     originate loopback/9990002/XML/public  -> -ERR NO_ROUTE_DESTINATION
#   The second form is the one most references imply (dialplan then context) and
#   it does NOT work here. Do not "tidy" it.
#
# VERIFY - two real calls, and the control is the important one
#   1. ON-NET. Call a platform number from a platform number. Expect in
#      journalctl -u fs-xml-api:  "on-net call, staying inside the platform"
#      and in the switch log NO sofia/external-carrier channel for it. The
#      destination's own routing must behave exactly as before (greeting,
#      hours, queue/extension, voicemail).
#   2. THE CONTROL. Call a number that is NOT on the platform - a mobile. It
#      must still go out via sofia/external-carrier and log "outbound call".
#      If external calls break, roll back at once.
#   3. Caller ID: the person you called must see the same number they saw
#      before (the display-number / site rules run before this branch).
#
# ROLLBACK
#   ssh <host> 'cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-onnet-<stamp> \
#                     /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api'
#
set -euo pipefail
HOST="${1:-${MCM_TARGET_HOST:?not set - name the host}}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP=$(date +%Y%m%d-%H%M%S)
DP=/opt/fs-xml-api-1.2.5/dialplan_service.py
say() { printf '\n== %s\n' "$*"; }

say "0/6  What is running now"
ssh "$HOST" "md5sum $DP; ps -eo lstart,cmd | grep '[d]ialplan_service'"

say "1/6  Patch a copy"
scp -q "$HOST:$DP" "/tmp/dp.onnet.$STAMP.py"
python3 "$HERE/patch_onnet_routing.py" "/tmp/dp.onnet.$STAMP.py" --apply

say "2/6  It must parse"
python3 -c "import sys;compile(open(sys.argv[1]).read(),'x','exec');print('parses')" "/tmp/dp.onnet.$STAMP.py"

say "3/6  Back up live"
ssh "$HOST" "cp -a $DP $DP.bak-onnet-$STAMP; ls -l $DP.bak-onnet-$STAMP"

say "4/6  Install"
scp -q "/tmp/dp.onnet.$STAMP.py" "$HOST:$DP"
ssh "$HOST" "md5sum $DP"

say "5/6  Restart"
ssh "$HOST" "systemctl restart fs-xml-api && sleep 3 && systemctl is-active fs-xml-api"

say "6/6  First seconds - any traceback?"
ssh "$HOST" "journalctl -u fs-xml-api --since '-30 sec' --no-pager | grep -i 'traceback\|error\|onnet' | tail -10 || echo '(nothing)'"

echo
echo "Installed. NOT verified. Make BOTH calls above - call 2 (an external"
echo "number) is the one that catches a break in normal outbound dialling."
echo "Backup stamp: $STAMP"
