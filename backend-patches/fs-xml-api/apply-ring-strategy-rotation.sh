#!/usr/bin/env bash
#
# CC-8. Ring group round robin actually rotates, and Random is random.
#
# PREPARED 19 Sep 2026. NOT APPLIED. Needs the owner's approval per
# docs/BUILD-SCOPE.md 4a: the standing authority ends at "ready to deploy".
#
# TOUCHES   181:/opt/fs-xml-api-1.2.5/dialplan_service.py
# RESTARTS  fs-xml-api  (every inbound call's routing is decided by this
#           service; the restart is sub-second but it IS a restart)
# BLAST     38 ring groups across 82 tenants. 24 use ring_all and 5 use linear
#           and neither changes at all. 5 random + 2 round_robin start
#           behaving as their name says. 2 longest_idle are unchanged and are
#           labelled on screen as not in effect (CC-8b).
#
# VERIFY (a real call, with a control)
#   Pick a tenant ring group with THREE members and set it to Round Robin.
#     1. Ring the group's number. Note which phone rings FIRST.
#     2. Hang up. Ring it again. A DIFFERENT member must ring first.
#     3. Ring it a third time: the third member.
#     4. Fourth call comes back round to the first.
#   On 181, each call logs the order it built:
#     journalctl -u fs-xml-api -f | grep "routing to group"
#   and the bridge string itself shows the order:
#     docker exec mcm-freeswitch fs_cli -x "show channels" | grep <did>
#
#   CONTROL (this is the half that proves the change is doing the work):
#   a second ring group on the same tenant, same three members, set to
#   LINEAR. Ring it four times. The SAME member must ring first every time.
#   If both groups rotate, the strategy is being ignored and this has not
#   worked. If neither rotates, the service did not restart.
#
#   SECOND CONTROL: a Ring All group must still ring every phone at once.
#   That is the separator, not the order, and it must be untouched.
#
# ROLLBACK
#   ssh <host> 'ls -1t /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-ringrotation-* | head -1'
#   ssh <host> 'cp -a <that file> /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api'
#   Nothing is written to any database, so there is nothing else to undo.
#
set -euo pipefail

# No default host. 142.93.121.121 is RETIRED and is not this platform.
HOST="${1:-${MCM_TARGET_HOST:?not set - name the host, e.g. root@104.194.8.181}}"
HERE="$(cd "$(dirname "$0")" && pwd)"
FILE=/opt/fs-xml-api-1.2.5/dialplan_service.py
STAMP=$(date +%Y%m%d-%H%M%S)
LOCAL="/tmp/dialplan_service.$STAMP.py"

say() { printf '\n== %s\n' "$*"; }

say "1/6  What is running now"
ssh "$HOST" "md5sum $FILE; systemctl show fs-xml-api -p MainPID -p ActiveEnterTimestamp"

say "2/6  Copy it here and patch the COPY"
scp -q "$HOST:$FILE" "$LOCAL"
python3 "$HERE/patch_ring_strategy_rotation.py" "$LOCAL" --apply

say "3/6  It must still compile before it goes near the switch"
python3 -c "import sys; compile(open(sys.argv[1]).read(), 'x', 'exec'); print('parses')" "$LOCAL"

say "4/6  Back up the live file"
ssh "$HOST" "cp -a $FILE $FILE.bak-ringrotation-$STAMP && ls -l $FILE.bak-ringrotation-$STAMP"

say "5/6  Install"
scp -q "$LOCAL" "$HOST:$FILE"
ssh "$HOST" "md5sum $FILE"

say "6/6  Restart, and prove the process is newer than the file"
ssh "$HOST" "systemctl restart fs-xml-api && sleep 2 && systemctl show fs-xml-api -p MainPID -p ActiveEnterTimestamp && stat -c '%y %n' $FILE"
ssh "$HOST" "journalctl -u fs-xml-api -n 20 --no-pager | tail -5"

echo
echo "Installed. NOT verified. Now make the four calls and the control call"
echo "described at the top of this script; nothing is CONFIRMED until an"
echo "auditor has seen them."
echo "Backup on $HOST: $FILE.bak-ringrotation-$STAMP"
