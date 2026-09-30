#!/usr/bin/env bash
# Recording, part two: play the announcement, and record the calls the first
# patch left out.
#
# apply-call-recording.sh made ONE thing work: an inbound call TO A PERSON is
# recorded (both legs -> Wasabi on hangup -> linked to the call log). It left
# three gaps that the on-screen note is honest about:
#
#   1. The caller is never told the call is recorded. recording_actions() starts
#      the recorder but plays nothing, and the switch holds zero audio files.
#      Most countries this platform sells into require the caller be told, so
#      this is the gap that blocks real use, not just polish.
#   2. Outbound calls are not recorded.
#   3. Calls that arrive at a menu (IVR) or a queue are not recorded.
#
# WHAT THIS PATCH CHANGES
#   sounds/mcm/recording-announcement.wav  new: the "this call may be recorded"
#                                          clip, installed on the switch
#   config.lua                             one new value: the announcement path
#   dialplan_service.py                    recording_actions() now plays the
#                                          announcement (to the right leg for the
#                                          call's direction); the recorder gate is
#                                          added to the OUTBOUND, IVR and QUEUE
#                                          branches as well as EXTENSION
#
# WHAT THIS PATCH DOES NOT DO — READ BEFORE ENABLING FOR REAL CUSTOMERS
#   "Who may listen to call recordings" is still enforced in the browser only.
#   Until the media-api retrieval endpoint checks that permission server-side,
#   any signed-in user can fetch any recording. Do NOT switch recording on for
#   real customers until that is fixed. This patch deliberately does not touch
#   the policy toggle; it only makes the recording behave correctly WHEN a
#   company has already opted in for testing.
#
# SAFETY MODEL (same as apply-call-recording.sh)
#   * every file is backed up first
#   * every edit is idempotent and asserts it matched EXACTLY ONCE, or aborts
#   * py_compile runs BEFORE any restart
#   * a control branch count is printed after, so a wrong match is visible
#
# THE THREE COVERAGE ANCHORS ARE NOT GUESSED. Step 0 prints the live branch
# structure. Supply the verified bridge lines via OUTBOUND_BRIDGE_ANCHOR,
# IVR_BRIDGE_ANCHOR and QUEUE_BRIDGE_ANCHOR before setting CONFIRMED=1. The
# script validates them on the host before it backs up or changes anything.
# EXTENSION is already known-good from the first patch and is used here as the
# template.

set -euo pipefail

HOST="${1:-root@142.93.121.121}"
FILE=/opt/fs-xml-api-1.2.5/dialplan_service.py
SERVICE=fs-xml-api
FS_SCRIPTS=/etc/freeswitch/scripts
FS_SOUNDS=/etc/freeswitch/sounds/mcm
ANNOUNCE_WAV="$FS_SOUNDS/recording-announcement.wav"
# The platform's default "automatic recording" announcement, already served by
# media-api. Confirm this clip actually says a recording notice before trusting
# it in production; swap ANNOUNCE_SRC for your own clip if not.
ANNOUNCE_SRC="https://api.mycountrymobile.com/api/media/default/recording/ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3"

say() { printf '\n%s\n' "$*"; }

say "0/8  DISCOVERY (read-only) - confirm the branch anchors before continuing"
# Prints the route_type branches and their bridge lines. Compare against the
# OUTBOUND/IVR/QUEUE_BRIDGE_ANCHOR values. Nothing is modified by this step.
ssh "$HOST" "grep -nE 'route_type ==|application.: .bridge|def recording_actions' $FILE || true"
say "    ^ Copy the OUTBOUND / IVR / QUEUE bridge lines into *_BRIDGE_ANCHOR, then re-run with CONFIRMED=1."
# Remove this guard once the anchors are confirmed against the output above.
if [ "${CONFIRMED:-0}" != "1" ]; then
  say "    Anchors not yet confirmed. Re-run with CONFIRMED=1 and all three *_BRIDGE_ANCHOR values once step 0 output matches."
  exit 0
fi

missing_anchors=()
for anchor_name in OUTBOUND_BRIDGE_ANCHOR IVR_BRIDGE_ANCHOR QUEUE_BRIDGE_ANCHOR; do
  if [ -z "${!anchor_name:-}" ]; then
    missing_anchors+=("$anchor_name")
  fi
done
if [ "${#missing_anchors[@]}" -gt 0 ]; then
  say "ABORT: set the exact live bridge line for ${missing_anchors[*]} before running this script."
  exit 1
fi

OUTBOUND_BRIDGE_ANCHOR_B64="$(printf %s "$OUTBOUND_BRIDGE_ANCHOR" | base64 | tr -d '\n')"
IVR_BRIDGE_ANCHOR_B64="$(printf %s "$IVR_BRIDGE_ANCHOR" | base64 | tr -d '\n')"
QUEUE_BRIDGE_ANCHOR_B64="$(printf %s "$QUEUE_BRIDGE_ANCHOR" | base64 | tr -d '\n')"

say "preflight  Validating all three live coverage anchors before changes"
ssh "$HOST" "python3 - '$FILE' '$OUTBOUND_BRIDGE_ANCHOR_B64' '$IVR_BRIDGE_ANCHOR_B64' '$QUEUE_BRIDGE_ANCHOR_B64' <<'PY'
import base64
import io
import sys

path, *encoded_anchors = sys.argv[1:]
s = io.open(path, encoding='utf-8').read()
anchors = [base64.b64decode(value).decode('utf-8') for value in encoded_anchors]
for name, anchor in zip(('OUTBOUND', 'IVR', 'QUEUE'), anchors):
    count = s.count(anchor)
    if count != 1:
        raise SystemExit('ABORT: %s bridge anchor must match exactly once (found %d)' % (name, count))
print('    all coverage anchors match exactly once')
PY"

say "1/8  Backing up dialplan and config"
ssh "$HOST" "cp $FILE $FILE.bak-\$(date +%Y%m%d-%H%M%S) && ls -1t $FILE.bak-* | head -1
             cp $FS_SCRIPTS/config.lua $FS_SCRIPTS/config.lua.bak-\$(date +%Y%m%d-%H%M%S)"

say "2/8  Installing the announcement clip on the switch"
# FreeSWITCH plays 8 kHz / 16-bit / mono PCM most reliably. Transcode on the box.
ssh "$HOST" "set -e
  mkdir -p '$FS_SOUNDS'
  if [ -s '$ANNOUNCE_WAV' ]; then echo '    announcement already present'; exit 0; fi
  command -v sox >/dev/null 2>&1 || command -v ffmpeg >/dev/null 2>&1 || {
    echo 'ABORT: neither sox nor ffmpeg is installed to transcode the clip'; exit 1; }
  tmp=\$(mktemp --suffix=.mp3)
  /usr/bin/curl -s -f --max-time 60 -o \"\$tmp\" '$ANNOUNCE_SRC' || {
    echo 'ABORT: could not download the default announcement clip; set ANNOUNCE_SRC to your own file'; exit 1; }
  if command -v sox >/dev/null 2>&1; then
    sox \"\$tmp\" -r 8000 -c 1 -b 16 '$ANNOUNCE_WAV'
  else
    ffmpeg -y -loglevel error -i \"\$tmp\" -ar 8000 -ac 1 -sample_fmt s16 '$ANNOUNCE_WAV'
  fi
  rm -f \"\$tmp\"
  ls -l '$ANNOUNCE_WAV' | awk '{print \"    installed \" \$5 \" bytes\"}'
  # A near-empty file means a failed transcode; refuse to ship silence as a notice.
  bytes=\$(stat -c%s '$ANNOUNCE_WAV'); [ \"\$bytes\" -ge 4096 ] || { echo 'ABORT: announcement wav is too small'; exit 1; }
"

say "3/8  Teaching config.lua where the announcement is"
ssh "$HOST" "python3 - <<'PY'
import io
cfg = '$FS_SCRIPTS/config.lua'
s = io.open(cfg, encoding='utf-8').read()
if 'recording_announcement_path' in s:
    print('    already configured'); raise SystemExit(0)
s = s.rstrip('\n') + '\n\n'
s += '-- The clip played to tell a party the call may be recorded. Installed by\n'
s += '-- apply-recording-announcement-and-coverage.sh.\n'
s += 'recording_announcement_path = \"$ANNOUNCE_WAV\";\n'
io.open(cfg, 'w', encoding='utf-8').write(s)
print('    added recording_announcement_path')
PY"

say "4/8  Playing the announcement inside recording_actions()"
# recording_actions() was inserted by the first patch and takes only company_uuid.
# Replace it with a version that also takes the direction and plays the notice
# before the recorder is writing:
#   inbound  -> the caller is the A-leg, so playback returns, then the recorder starts
#   outbound -> the customer is the answered B-leg. The notice plays on that leg
#               at answer, and the recorder on this leg waits for the bridge.
#               Playing it on the recording channel writes the notice into the file.
ssh "$HOST" "python3 - <<'PY'
import io
path = '$FILE'
s = io.open(path, encoding='utf-8').read()

if 'def recording_actions(company_uuid, direction' in s:
    print('    already applied'); raise SystemExit(0)

old = '''def recording_actions(company_uuid):
    \"\"\"Start the recorder, and arrange for the file to be uploaded afterwards.

    The hangup hook runs with no session, so the call and company ids are passed
    as arguments rather than read off the channel.
    \"\"\"
    return [
        {\"application\": \"set\", \"data\": \"recording_follow_transfer=true\"},
        {\"application\": \"set\",
         \"data\": \"api_hangup_hook=lua upload_recording.lua \\${uuid} %s\" % company_uuid},
        {\"application\": \"lua\", \"data\": \"start_record.lua\"},
    ]'''
if s.count(old) != 1:
    raise SystemExit('ABORT: recording_actions() from the first patch not found exactly once (found %d). Confirm the first patch is applied and unchanged.' % s.count(old))

new = '''def recording_actions(company_uuid, direction=\"inbound\"):
    \"\"\"Start the recorder, play the recording notice, and upload on hangup.

    The party who must be told is the customer. On an inbound call that is the
    A-leg, so the notice is played inline and the recorder starts after it
    returns. On an outbound call the customer is the answered B-leg. The notice
    is played on that leg when they answer, before the bridge, and the recorder
    on this leg waits for the bridge. Playing the notice on the recording
    channel after the recorder has started writes \"Recording started\" into the
    file.

    direction is \"inbound\" or \"outbound\". recording_announcement_path is read
    from config.lua by the notice; if the clip is missing the call still records
    and the switch logs a missing-file error rather than dropping the call.
    \"\"\"
    if direction == \"outbound\":
        return [
            {\"application\": \"set\", \"data\": \"recording_follow_transfer=true\"},
            {\"application\": \"set\",
             \"data\": \"api_hangup_hook=lua upload_recording.lua \\${uuid} %s\" % company_uuid},
            {\"application\": \"playback\", \"data\": \"\\${recording_announcement_path}\"},
            {\"application\": \"export\",
             \"data\": \"nolocal:execute_on_answer=playback \\${recording_announcement_path}\"},
            {\"application\": \"set\", \"data\": \"RECORD_BRIDGE_REQ=true\"},
            {\"application\": \"lua\", \"data\": \"start_record.lua\"},
        ]
    return [
        {\"application\": \"set\", \"data\": \"recording_follow_transfer=true\"},
        {\"application\": \"set\",
         \"data\": \"api_hangup_hook=lua upload_recording.lua \\${uuid} %s\" % company_uuid},
        {\"application\": \"playback\", \"data\": \"\\${recording_announcement_path}\"},
        {\"application\": \"lua\", \"data\": \"start_record.lua\"},
    ]'''
s = s.replace(old, new, 1)
if s.count('def recording_actions(company_uuid, direction') != 1:
    raise SystemExit('ABORT: recording_actions() not rewritten once')
io.open(path, 'w', encoding='utf-8').write(s)
print('    recording_actions() now announces, and knows call direction')
PY"

say "4a/8  Keeping an already-applied outbound notice out of the recording"
# A previous revision of step 4 armed execute_on_answer on the recording channel
# and then started the recorder immediately, so the spoken notice was stored.
# Re-running this script must correct that copy instead of treating it as done.
ssh "$HOST" "python3 - <<'PY'
import io
path = '$FILE'
s = io.open(path, encoding='utf-8').read()
old = '''    notice = (
        {\"application\": \"set\",
         \"data\": \"execute_on_answer=playback \\${recording_announcement_path}\"}
        if direction == \"outbound\"
        else {\"application\": \"playback\", \"data\": \"\\${recording_announcement_path}\"}
    )
    return [
        {\"application\": \"set\", \"data\": \"recording_follow_transfer=true\"},
        {\"application\": \"set\",
         \"data\": \"api_hangup_hook=lua upload_recording.lua \\${uuid} %s\" % company_uuid},
        notice,
        {\"application\": \"lua\", \"data\": \"start_record.lua\"},
    ]'''
new = '''    if direction == \"outbound\":
        return [
            {\"application\": \"set\", \"data\": \"recording_follow_transfer=true\"},
            {\"application\": \"set\",
             \"data\": \"api_hangup_hook=lua upload_recording.lua \\${uuid} %s\" % company_uuid},
            {\"application\": \"playback\", \"data\": \"\\${recording_announcement_path}\"},
            {\"application\": \"export\",
             \"data\": \"nolocal:execute_on_answer=playback \\${recording_announcement_path}\"},
            {\"application\": \"set\", \"data\": \"RECORD_BRIDGE_REQ=true\"},
            {\"application\": \"lua\", \"data\": \"start_record.lua\"},
        ]
    return [
        {\"application\": \"set\", \"data\": \"recording_follow_transfer=true\"},
        {\"application\": \"set\",
         \"data\": \"api_hangup_hook=lua upload_recording.lua \\${uuid} %s\" % company_uuid},
        {\"application\": \"playback\", \"data\": \"\\${recording_announcement_path}\"},
        {\"application\": \"lua\", \"data\": \"start_record.lua\"},
    ]'''
if 'nolocal:execute_on_answer=playback' in s:
    print('    outbound notice already plays before the recorder writes')
    raise SystemExit(0)
if s.count(old) != 1:
    raise SystemExit('ABORT: outbound notice block not found exactly once (found %d)' % s.count(old))
s = s.replace(old, new, 1)
io.open(path, 'w', encoding='utf-8').write(s)
print('    outbound notice now finishes before the recording starts')
PY"

say "4b/8  Passing the direction from the EXISTING extension gate"
# The first patch called recording_actions(company_uuid) with no direction. Keep
# it recording inbound, now stated explicitly so the new signature is satisfied.
ssh "$HOST" "python3 - <<'PY'
import io
path = '$FILE'
s = io.open(path, encoding='utf-8').read()
old = 'recording_actions(company_uuid) if should_record(recording_mode, \"inbound\")'
new = 'recording_actions(company_uuid, \"inbound\") if should_record(recording_mode, \"inbound\")'
if new in s:
    print('    already applied'); raise SystemExit(0)
if s.count(old) != 1:
    raise SystemExit('ABORT: existing EXTENSION gate not found exactly once (found %d)' % s.count(old))
s = s.replace(old, new, 1)
io.open(path, 'w', encoding='utf-8').write(s)
print('    extension gate now passes direction')
PY"

say "5/8  Adding the recorder gate to OUTBOUND, IVR and QUEUE branches"
# The bridge anchors were validated before any mutation. Each block:
#   * computes recording_mode once at the branch head (if not already present)
#   * inserts recording_actions(...) immediately before that branch's bridge,
#     gated by should_record(mode, <direction>)
# Every insert asserts exactly one match or aborts. If a branch's bridge does not
# match its *_BRIDGE_ANCHOR, fix the value from step 0 output - do not loosen the match.
ssh "$HOST" "python3 - <<'PY'
import base64
import io
path = '$FILE'
s = io.open(path, encoding='utf-8').read()

# --- (branch_id, head_anchor, bridge_anchor, direction) ---------------------
# head_anchor   : the line that opens the branch (used to insert recording_mode)
# bridge_anchor : the exact bridge line to insert the recorder BEFORE
# The bridge anchors come from the operator-provided values that were checked
# against the live dialplan during preflight.
branches = [
    (\"OUTBOUND\",
     'if route_type == \"OUTBOUND\":',
     base64.b64decode('$OUTBOUND_BRIDGE_ANCHOR_B64').decode('utf-8'),
     \"outbound\"),
    (\"IVR\",
     'if route_type == \"IVR\":',
     base64.b64decode('$IVR_BRIDGE_ANCHOR_B64').decode('utf-8'),
     \"inbound\"),
    (\"QUEUE\",
     'if route_type == \"QUEUE\":',
     base64.b64decode('$QUEUE_BRIDGE_ANCHOR_B64').decode('utf-8'),
     \"inbound\"),
]

for name, head, bridge, direction in branches:
    if s.count(head) != 1:
        raise SystemExit('ABORT: %s branch head not found exactly once (found %d)' % (name, s.count(head)))
    if s.count(bridge) != 1:
        raise SystemExit('ABORT: %s bridge not found exactly once (found %d)' % (name, s.count(bridge)))
    guard = '        ] + (recording_actions(company_uuid, \"%s\") if should_record(recording_mode, \"%s\") else []) + [\n' % (direction, direction)
    branch_start = s.index(head)
    bridge_start = s.index(bridge, branch_start)
    branch = s[branch_start:bridge_start]
    if guard in branch:
        print('    %s branch already gated (%s)' % (name, direction))
        continue
    if 'recording_mode = company_recording_policy(db_name)' in branch:
        raise SystemExit('ABORT: %s branch has a partial recording gate; restore it or finish the migration manually.' % name)
    # 1) compute the policy once at the branch head
    s = s.replace(head, head + '\n        recording_mode = company_recording_policy(db_name)', 1)
    # 2) insert the gated recorder immediately before the branch's bridge
    s = s.replace(bridge, guard + bridge, 1)
    print('    %s branch gated (%s)' % (name, direction))

io.open(path, 'w', encoding='utf-8').write(s)
PY"

say "6/8  Compile check BEFORE restart"
ssh "$HOST" "python3 -m py_compile $FILE && echo '    compiles'"

say "7/8  Lua syntax note"
# start_record.lua / upload_recording.lua are unchanged by this patch; only the
# dialplan and config change. No Lua to re-check here.
echo "    no Lua changed"

say "8/8  Restart and verify"
ssh "$HOST" "systemctl restart $SERVICE && sleep 2 && systemctl is-active $SERVICE
  printf '    announces (playback)   : %s\n' \$(grep -c 'recording_announcement_path' $FILE)
  printf '    recording gates total  : %s\n' \$(grep -c 'should_record(recording_mode' $FILE)
  printf '    (was 1 after patch one; expect 4 now: EXTENSION+OUTBOUND+IVR+QUEUE)\n'
  printf '    announcement wav       : %s\n' \$(ls '$ANNOUNCE_WAV' >/dev/null 2>&1 && echo present || echo MISSING)
  printf '    config path            : %s\n' \$(grep -c 'recording_announcement_path' $FS_SCRIPTS/config.lua)
"
say "Done.  Test with a real call in each direction/branch before enabling for customers,"
say "and remember: server-side listen permission must be enforced first (see header)."

# ---------------------------------------------------------------------------
# ROLLBACK
#   ssh $HOST "cp \$(ls -1t $FILE.bak-* | head -1) $FILE
#              cp \$(ls -1t $FS_SCRIPTS/config.lua.bak-* | head -1) $FS_SCRIPTS/config.lua
#              rm -f '$ANNOUNCE_WAV'
#              systemctl restart $SERVICE && systemctl is-active $SERVICE"
# ---------------------------------------------------------------------------
