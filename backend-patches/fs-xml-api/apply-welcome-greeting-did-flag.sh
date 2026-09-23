#!/usr/bin/env bash
#
# Honour a number's own "welcome greeting" switch, so the caller stops being
# ANSWERED before anybody has been rung.
#
# ONE FILE   181:/opt/fs-xml-api-1.2.5/dialplan_service.py
# RESTARTS   fs-xml-api only. Not FreeSWITCH.
#
# WHY IT MATTERS BEYOND AUDIO
#   The welcome slot is the only thing in call_audio_actions() that carries an
#   `answer`. An unwanted welcome therefore answers the call before the bridge:
#   the caller is billed from that moment and the CDR reads as answered even
#   when nobody ever picks up.
#
# BLAST RADIUS, measured on 181 on 19 Sep 2026 (47 live DIDs)
#     20  media.welcome.enabled explicitly false  -> CHANGES: greeting stops,
#                                                    no early answer
#      0  explicitly true                        -> so nobody who wants a
#                                                    greeting loses one
#     26  no media/welcome block                 -> unchanged, greeting as today
#      1  no forward_call_actions                -> unchanged
#
# WHAT A CALLER HEARS ON THOSE 20 AFTERWARDS
#   Ringing, not silence. ring_tone has already set ringback and
#   instant_ringback=true, which is early media and needs no answer. Recording
#   still works: recording_actions() uses pre_answer for inbound, not answer.
#
# VERIFY (a real call, with a control)
#   1. CHANGED CASE. Ring +18328476880 (media.welcome.enabled=false). The caller
#      must hear RINGING, with no greeting, and the call must NOT show as
#      answered until somebody or voicemail picks up. In the switch log the
#      inbound leg must show NO `answer()` before its `bridge(`:
#        docker exec mcm-freeswitch grep -a "<channel-uuid>" \
#          /var/log/freeswitch/freeswitch.log | grep -a "answer()\|bridge("
#   2. THE CONTROL THAT MATTERS. Ring a number with NO media block (one of the
#      26). It MUST still answer and play its welcome exactly as today. If that
#      one also goes silent, the reader is too aggressive - roll back.
#   3. Voicemail must still work on the changed number: let it ring out. The
#      voicemail branch calls answer() itself, so the prompt must still play and
#      save-voicemail.lua must still run.
#   4. Recording, if the tenant records inbound: the recording-announcement must
#      still play (it uses pre_answer).
#
# ROLLBACK
#   ssh <host> 'cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-welcomeflag-<stamp> \
#                     /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api'
#
set -euo pipefail

HOST="${1:-${MCM_TARGET_HOST:?not set - name the host, e.g. root@104.194.8.181}}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP=$(date +%Y%m%d-%H%M%S)
DP=/opt/fs-xml-api-1.2.5/dialplan_service.py

say() { printf '\n== %s\n' "$*"; }

say "0/6  What is running now, and is anyone else mid-edit?"
ssh "$HOST" "md5sum $DP; stat -c '%y %n' $DP; ps -eo lstart,cmd | grep '[d]ialplan_service'"

say "1/6  Copy the live file and patch the COPY"
scp -q "$HOST:$DP" "/tmp/dialplan_service.$STAMP.py"
python3 "$HERE/patch_welcome_greeting_did_flag.py" "/tmp/dialplan_service.$STAMP.py" --apply

say "2/6  It must parse before it goes anywhere near the box"
python3 -c "import sys; compile(open(sys.argv[1]).read(),'x','exec'); print('parses')" \
  "/tmp/dialplan_service.$STAMP.py"

say "3/6  Back up the live file"
ssh "$HOST" "cp -a $DP $DP.bak-welcomeflag-$STAMP; ls -l $DP.bak-welcomeflag-$STAMP"

say "4/6  Install"
scp -q "/tmp/dialplan_service.$STAMP.py" "$HOST:$DP"
ssh "$HOST" "md5sum $DP"

say "5/6  Restart and confirm it came up"
ssh "$HOST" "systemctl restart fs-xml-api && sleep 3 && systemctl is-active fs-xml-api && systemctl show fs-xml-api -p MainPID -p ActiveEnterTimestamp"

say "6/6  No tracebacks in the first seconds"
ssh "$HOST" "journalctl -u fs-xml-api --since '-1 min' --no-pager | tail -15"

echo
echo "Installed. NOT verified. Make the four calls above - step 2 is the control"
echo "that catches the dangerous mistake (greetings lost where they are wanted)."
echo "Backup on $HOST carries the stamp $STAMP."
