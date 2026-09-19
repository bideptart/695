#!/usr/bin/env bash
#
# CC-10. "Hold callers when no one is on duty" becomes a real switch.
#
# PREPARED 19 Sep 2026. NOT APPLIED. Needs the owner's approval, and one
# DECISION from the owner before it is run - see THE 35 QUEUES below.
#
# THREE FILES, in this order. Each is harmless on its own; the behaviour only
# exists when all three are in place.
#   1  181:/opt/fs-xml-api-1.2.5/queue_media.py            sets cc_hold_when_no_agent
#   2  181:/opt/queue-agent-service/queue_agent_service.py adds "on_duty"
#   3  181:/etc/freeswitch/scripts/callcenter-queue.lua    acts on both
#
# RESTARTS  fs-xml-api, queue-agent-service. NOT FreeSWITCH: the Lua script is
#           read fresh for every queue call, so the next call runs the new one.
#           That is also why a syntax error in it would be every queue call on
#           the platform, and why it is compiled twice below before it lands.
#
# THE 35 QUEUES - the owner's decision, not ours
#   The stored key is the inverse of the screen's wording and its default is
#   the opposite of the live behaviour. On 181, 19 Sep 2026, of 186 queues:
#       35  leave_room_if_no_agent = true   (screen shows "Hold" OFF)
#        9  = false                         (screen shows "Hold" ON)
#      142  key absent                      (read here as hold)
#   All 186 hold today. After this, those 35 will send callers to their
#   failover when nobody is on duty - which is exactly what their own admin's
#   screen says they do. Two defensible answers:
#
#     (a) DEPLOY AS IS. The screen stops lying. 35 queues change behaviour on
#         the first call after the restart.
#     (b) BACKFILL FIRST, so nothing changes for anybody until an admin moves
#         the switch themselves. One idempotent Mongo update, and it WRITES TO
#         LIVE CUSTOMER DATA, which is why it is not run by this script:
#
#           mongosh "$MONGODB_URI" --eval '
#             db = db.getSiblingDB("mycountrymobile_db");
#             printjson(db.queues.updateMany(
#               {"settings.ring_strategy.leave_room_if_no_agent": true},
#               {$set: {"settings.ring_strategy.leave_room_if_no_agent": false}}))'
#
#         Re-running it matches nothing, so it is safe to run twice. It cannot
#         be undone selectively afterwards - the 35 become indistinguishable
#         from the 9 - so take the count and the _id list first.
#
#   Ask the owner. Do not choose this one on their behalf.
#
# VERIFY (a real call, with a control)
#   Build TWO queues on the same tenant, each with the same single member:
#     Q-LEAVE  "Hold callers when no one is on duty" = OFF, failover = a
#              voicemail box
#     Q-HOLD   the same, but the switch ON            (this is the CONTROL)
#
#   1. Sign the member OUT of both.
#   2. Ring Q-LEAVE. The caller must reach the voicemail box within a couple of
#      seconds - not the queue timeout. On 181:
#        docker logs mcm-freeswitch 2>&1 | grep "does not hold"
#      must show one line naming Q-LEAVE.
#   3. Ring Q-HOLD. The caller must hear hold music for the full queue timeout
#      and only then take the failover, exactly as today, and must log NO
#      "does not hold" line. If both jump straight to voicemail, the setting
#      is not being read and this is wrong.
#
#   THE CONTROL THAT MATTERS MOST - this is the regression this could cause:
#   4. Sign the member IN to Q-LEAVE and put them ON A CALL. Ring Q-LEAVE from
#      a third phone. The caller MUST hold. Being busy is not being absent. If
#      this caller goes to voicemail, stop and roll back: the patch is reading
#      "nobody free" instead of "nobody on duty".
#   5. While a caller is waiting in Q-LEAVE, sign the last member out. That
#      waiting caller must then be sent to the failover without waiting for the
#      timeout, and logs "The last person left".
#
# ROLLBACK (each file independently)
#   ssh <host> 'cp -a /opt/fs-xml-api-1.2.5/queue_media.py.bak-holdnoagent-<stamp> /opt/fs-xml-api-1.2.5/queue_media.py && systemctl restart fs-xml-api'
#   ssh <host> 'cp -a /opt/queue-agent-service/queue_agent_service.py.bak-onduty-<stamp> /opt/queue-agent-service/queue_agent_service.py && systemctl restart queue-agent-service'
#   ssh <host> 'cp -a /etc/freeswitch/scripts/callcenter-queue.lua.bak-holdnoagent-<stamp> /etc/freeswitch/scripts/callcenter-queue.lua'
#   Rolling back the Lua alone is enough to restore today's behaviour: the
#   other two only publish facts nothing else reads.
#
set -euo pipefail

HOST="${1:-${MCM_TARGET_HOST:?not set - name the host, e.g. root@104.194.8.181}}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
STAMP=$(date +%Y%m%d-%H%M%S)

QM=/opt/fs-xml-api-1.2.5/queue_media.py
QAS=/opt/queue-agent-service/queue_agent_service.py
LUA=/etc/freeswitch/scripts/callcenter-queue.lua

say() { printf '\n== %s\n' "$*"; }

say "0/9  What is running now"
ssh "$HOST" "md5sum $QM $QAS $LUA"

say "1/9  queue_media.py - copy and patch the copy"
scp -q "$HOST:$QM" "/tmp/queue_media.$STAMP.py"
python3 "$HERE/patch_hold_when_no_agent.py" "/tmp/queue_media.$STAMP.py" --apply
python3 -c "import sys; compile(open(sys.argv[1]).read(),'x','exec'); print('parses')" "/tmp/queue_media.$STAMP.py"

say "2/9  queue_agent_service.py - copy and patch the copy"
scp -q "$HOST:$QAS" "/tmp/queue_agent_service.$STAMP.py"
python3 "$ROOT/queue-agent-service/patch_on_duty_count.py" "/tmp/queue_agent_service.$STAMP.py" --apply
python3 -c "import sys; compile(open(sys.argv[1]).read(),'x','exec'); print('parses')" "/tmp/queue_agent_service.$STAMP.py"

say "3/9  callcenter-queue.lua - copy and patch the copy"
scp -q "$HOST:$LUA" "/tmp/callcenter-queue.$STAMP.lua"
python3 "$ROOT/freeswitch/patch_lua_hold_when_no_agent.py" "/tmp/callcenter-queue.$STAMP.lua"
luac -p "/tmp/callcenter-queue.$STAMP.lua" && echo "lua parses locally"

say "4/9  Back up all three live files"
ssh "$HOST" "cp -a $QM $QM.bak-holdnoagent-$STAMP; cp -a $QAS $QAS.bak-onduty-$STAMP; cp -a $LUA $LUA.bak-holdnoagent-$STAMP; ls -l $QM.bak-holdnoagent-$STAMP $QAS.bak-onduty-$STAMP $LUA.bak-holdnoagent-$STAMP"

say "5/9  Install the picker's half first - it only adds a field"
scp -q "/tmp/queue_agent_service.$STAMP.py" "$HOST:$QAS"
ssh "$HOST" "systemctl restart queue-agent-service && sleep 2 && systemctl show queue-agent-service -p MainPID -p ActiveEnterTimestamp"
ssh "$HOST" "curl -s -m 3 http://127.0.0.1:9006/health || true"

say "6/9  Then the dialplan's half - it only sets a variable"
scp -q "/tmp/queue_media.$STAMP.py" "$HOST:$QM"
ssh "$HOST" "systemctl restart fs-xml-api && sleep 2 && systemctl show fs-xml-api -p MainPID -p ActiveEnterTimestamp"

say "7/9  Only now the script that acts on them"
scp -q "/tmp/callcenter-queue.$STAMP.lua" "$HOST:$LUA"
ssh "$HOST" "chmod 755 $LUA; md5sum $LUA"

say "8/9  FreeSWITCH's own parse of it. A complaint that 'session' is nil means it compiled."
ssh "$HOST" "docker exec mcm-freeswitch fs_cli -x 'luarun /etc/freeswitch/scripts/callcenter-queue.lua'" | head -3

say "9/9  Files and process times, so the claim can be checked"
ssh "$HOST" "stat -c '%y %n' $QM $QAS $LUA"

echo
echo "Installed. NOT verified. Make the five calls above, including step 4,"
echo "which is the one that catches the dangerous mistake."
echo "Backups on $HOST carry the stamp $STAMP."
