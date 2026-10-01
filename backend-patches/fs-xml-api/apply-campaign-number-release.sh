#!/usr/bin/env bash
#
# CC-9. A campaign holds a company's number only while it is running.
#
# PREPARED 19 Sep 2026. NOT APPLIED. Needs the owner's approval.
#
# TOUCHES   181:/opt/fs-xml-api-1.2.5/dialplan_service.py
# RESTARTS  fs-xml-api
# BLAST     69 numbers on 181; 7 of them carry "campaign_routed": true and are
#           the only ones this can change. The other 62 take one dictionary
#           lookup and behave identically.
#
#           Of the 7, measured 19 Sep 2026:
#             2 belong to PROCESSING campaigns  -> no change, they stay routed
#             4 belong to PAUSE campaigns       -> go back to their own rule
#             1 (+16313091186) points at a queue that no longer exists -> goes
#               back to its own rule, and that number stops answering callers
#               only to hang up on them
#
#           ONE OF THE FOUR NESTS: +12244511273's saved "previous" rule is
#           itself another campaign's capture. This unwinds it to the rule
#           underneath, which is what its owner actually chose.
#
# VERIFY (a real call, with a control)
#   TEST: take a campaign that is PAUSE and has "send all calls to this team"
#   on - e.g. "ertyj", whose number is +19146768235 and whose own rule before
#   the campaign was EXTENSION 1000 (Riya Pandey).
#     1. Ring +19146768235.
#     2. It must ring extension 1000, NOT the campaign queue.
#     3. On 181: journalctl -u fs-xml-api -f | grep "campaign no longer holds"
#        must show one line naming that number and campaign_status=PAUSE.
#
#   CONTROL (the half that proves the change is doing the work):
#   a campaign that IS PROCESSING with the same switch on - "Shazil Inbound",
#   +17867056213. Ring it. It must STILL reach the campaign team, and it must
#   log NO "campaign no longer holds" line. If both numbers fall back, the
#   status test is not being read and this is wrong.
#
#   SECOND CONTROL: any ordinary number with a QUEUE rule that was never
#   touched by a campaign must behave exactly as before and log nothing.
#
#   THEN START THE PAUSED CAMPAIGN AGAIN and ring its number: it must reach
#   the campaign team again, with no second write anywhere. That is the whole
#   point of deciding this per call instead of with a stop hook.
#
# NOTE FOR THE OWNER, and it is not this patch's doing
#   +16313091186 points at a deleted queue. After this it falls back to its
#   own rule; if it has none, callers get the ordinary "this number has no
#   routing" outcome and fs-xml-api logs `unhandled route type` naming it.
#   That is better than today (answered, hold music, hang-up) but it is not
#   good. That number needs its routing set on the Numbers screen.
#
# ROLLBACK
#   ssh <host> 'ls -1t /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-campaignrelease-* | head -1'
#   ssh <host> 'cp -a <that file> /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api'
#   No database is written, so the numbers are exactly as they were.
#
set -euo pipefail

HOST="${1:-${MCM_TARGET_HOST:?not set - name the host, e.g. root@104.194.8.181}}"
HERE="$(cd "$(dirname "$0")" && pwd)"
FILE=/opt/fs-xml-api-1.2.5/dialplan_service.py
STAMP=$(date +%Y%m%d-%H%M%S)
LOCAL="/tmp/dialplan_service.$STAMP.py"

say() { printf '\n== %s\n' "$*"; }

say "1/7  What is running now"
ssh "$HOST" "md5sum $FILE; systemctl show fs-xml-api -p MainPID -p ActiveEnterTimestamp"

say "2/7  Which numbers this can affect, before the change"
# 20 Sep: this listing is INFORMATIONAL only, and its nested quoting does not
# survive the ssh hop - it exits 1 and `set -e` then killed the whole deploy
# before anything was patched. The deploy must not hinge on a status print, so
# it is now allowed to fail loudly and carry on. The six held numbers were
# listed separately and are recorded in the run log.
ssh "$HOST" 'DSN=$(grep -o "MYSQL_DSN=.*" /opt/fs-xml-api-1.2.5/.env | head -1 | sed "s/^MYSQL_DSN=//"); U=$(echo "$DSN" | sed -E "s/^([^:]+):.*/\1/"); P=$(echo "$DSN" | sed -E "s/^[^:]+:(.*)@tcp.*/\1/"); mysql -u"$U" -p"$P" -N -B -e "SELECT did_number, JSON_EXTRACT(forward_call_actions, \"\$.call_handling.business_hours.value\") FROM mycountrymobile_db.did_numbers WHERE forward_call_actions LIKE \"%campaign_routed%\"" 2>/dev/null' || echo "  (listing query failed - informational only, deploy continues)"

say "3/7  Copy it here and patch the COPY"
scp -q "$HOST:$FILE" "$LOCAL"
python3 "$HERE/patch_campaign_number_release.py" "$LOCAL" --apply

say "4/7  It must still compile"
python3 -c "import sys; compile(open(sys.argv[1]).read(), 'x', 'exec'); print('parses')" "$LOCAL"

say "5/7  Back up the live file"
ssh "$HOST" "cp -a $FILE $FILE.bak-campaignrelease-$STAMP && ls -l $FILE.bak-campaignrelease-$STAMP"

say "6/7  Install"
scp -q "$LOCAL" "$HOST:$FILE"
ssh "$HOST" "md5sum $FILE"

say "7/7  Restart, and prove the process is newer than the file"
ssh "$HOST" "systemctl restart fs-xml-api && sleep 2 && systemctl show fs-xml-api -p MainPID -p ActiveEnterTimestamp && stat -c '%y %n' $FILE"

echo
echo "Installed. NOT verified. Make the test call and BOTH control calls above."
echo "Backup on $HOST: $FILE.bak-campaignrelease-$STAMP"
