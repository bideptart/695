#!/usr/bin/env bash
#
# MCM_INBOUND_CAMPAIGN_V1 (15 Oct 2026) - a customer who calls in reaches the
# campaign that owns them, and the agent's phone is told which campaign and
# which lead. Never voicemail in silence when nobody is free.
#
# The owner: "I want you to implement Inbound Campaign also it should work in
# such a way that if a user received a call from any lead it should open in
# Inbound Campaign section currently all the call is going to voicemail".
#
# What the logs show (fs-xml-api-out.log, freeswitch.log, 5-14 Oct 2026):
#   - every call to +16592427181 (tenant 1788355756574) was an ON-NET test
#     call from another 695 tenant (loopback/.../public); NOT ONE carrier
#     INVITE has reached this server since the journal starts (26 Sep). The
#     DIDWW numbers are on DIDWW voice-in trunk "unified"
#     (30842888-2407-49d5-8dcc-6858aa7023ef, sip:{DID}@104.131.68.96), not on
#     the existing trunk "695" (c3402737-2879-4e8f-b3c5-ef4b063d93e4,
#     sip:{DID}@45.58.113.194:5060 UDP). Only the owner can move a number:
#     DIDWW portal > the number > Inbound trunk "695". Check Unified does not
#     use the number first. Verify: journalctl -u kamailio -f | grep -E
#     'from provider ip addr \[(46\.19|185\.238)|carrier inbound';
#   - default-api's DIDWW_VOICE_TRUNK is the "unified" trunk too, so every
#     number bought from 695 lands on the sister platform;
#   - the number's rule was EXTENSION 1000 - the Progressive/Preview
#     campaigns that had taken it were PAUSE/COMPLETED, so MCM_CAMPAIGN_RELEASE
#     gave it back - and 1000 was on Do not disturb / its schedule, or did not
#     answer in 15 s: "person rule applied ... to_type VOICEMAIL";
#   - the campaign-callback lookup (6 Sep) never fired once ("campaign
#     callback" appears 0 times): the test callers were nobody's leads, and it
#     only ever looked at a lead calling the campaign's OWN caller ID;
#   - the first INBOUND campaign ("Test Inbound", 6ad0852c...fbee0, queue
#     6ad0852c...fbed5 = ext 5624, members 8706 + 1000) was saved at 07:47 UTC
#     today and +16592427181 now points at its queue. No call has been made
#     to it since.
#
# What this changes (one part, "dialplan": /opt/fs-xml-api-1.2.5):
#   1. a call landing in a campaign's queue from outside (the number belongs
#      to a running campaign, or is pointed at a campaign queue) is tagged on
#      the caller's channel - FreeSWITCH copies sip_h_* onto each agent's
#      INVITE: X-CampaignUuid / -Name / -Type, X-CampaignInbound: 1,
#      X-CampaignRoute: NUMBER|LEAD, X-CampaignNumberUuid (this campaign's
#      lead row), X-ContactUuid / -Name / -Type (LEAD|CONTACT|UNKNOWN),
#      X-ContactVip, X-ContactNumber, X-DisplayNumber, X-QueueEnteredAt,
#      X-AutoAnswer: false (the agent is OFFERED the caller; the portal's
#      offer counts down and accepts by itself when the campaign's automatic
#      answer is on - never picked up unseen);
#   2. rule 2: a lead of a RUNNING campaign whose queue has somebody on duty
#      (queue service GET .../deliverable, read only) goes to that campaign
#      whatever company number they dialled. The dialled number's own
#      campaign always wins. Replaces the 6 Sep callback lookup (which also
#      took paused / finished campaigns and never checked for agents);
#   3. when the queue script lets an unanswered caller go, the dialplan sends
#      them to "mcm-inbound-fallback": the campaign's voicemail (its
#      closed-hours voicemail, else the person the number rang before the
#      campaign, else its creator / first admin) for a NUMBER call; the
#      dialled number's ordinary rule (headers removed) for a LEAD call.
#      Somebody connected (agent, queue exit, voicemail already left) ends as
#      before.
# Nothing in any database is written. queue-agent-service, esl-manager,
# campaign-api and the queue Lua script are not touched.
#
# Usage, as root, at a quiet moment (fs-xml-api restarts in ~5 s; calls in
# progress are not affected, a call STARTING in those seconds may fail):
#
#   bash server/services-104/apply-inbound-campaign.sh              # dry run: tests + checks
#   bash server/services-104/apply-inbound-campaign.sh --apply      # install + restart + probe
#   bash server/services-104/apply-inbound-campaign.sh --rollback   # take it out again
#
# Rollback order and other patches:
#   - --rollback takes out exactly this patch's four edits (patcher --revert)
#     and removes inbound_campaign.py; only when that is impossible does it
#     restore this script's backup, and it refuses to when the backup would
#     drop a later patch (one whose marker is in the live file but not in it).
#   - Independent of MCM_CAMPAIGN_DELIVERY_V1 / MCM_CAMPAIGN_TARGETED_V1
#     (queue service): with the /deliverable endpoint gone, rule 2 simply
#     never fires (no answer = keep the number's rule). Roll back in any order.
#   - With MCM_CAMPAIGN_TARGETED_V1 applied (it is meant to go first): a
#     NUMBER caller carries X-CampaignType=INBOUND and no dialler hold, so the
#     queue service rings ONE free agent at a time without the join-list
#     rule; a LEAD caller carries its campaign's own type (e.g. PROGRESSIVE),
#     so it is offered one joined agent at a time. Either way the agent's
#     INVITE carries this patch's headers. Apply order: DELIVERY, TARGETED,
#     then this; roll back in reverse (or in any order - no shared file).
#   - The dialplan's earlier patches (MCM_CAMPAIGN_RELEASE, MCM_DND_PRIORITY,
#     campaign callbacks ...) are anchors, not edits: untouched.
#   - A dialplan_service.py dropped in from elsewhere removes this patch:
#     run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/inbound-campaign"
MARK=MCM_INBOUND_CAMPAIGN_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

APP=/opt/fs-xml-api-1.2.5
DP="$APP/dialplan_service.py"
SVC=fs-xml-api
DP_URL=http://127.0.0.1:9000

MODE="${1:-}"
shift || true
PARTS="${*:-dialplan}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback] [dialplan]" >&2; exit 2;; esac
for p in $PARTS; do case "$p" in dialplan) ;; *) echo "Unknown part: $p (dialplan)" >&2; exit 2;; esac; done

WORK=$(mktemp -d /tmp/mcm-inbound-campaign.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { [ -n "$1" ] && [ -f "$1" ] && stat -c %s "$1" || echo 0; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
# real_errors LOG SIZE: true when the new log lines carry a Python exception
# other than the KeyboardInterrupt pm2's restart causes in the old process.
real_errors() { new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; }

restart_ok() { # name seconds
  local name=$1 wait=$2 before after
  pm2 restart "$name" >/dev/null
  sleep 2
  before=$(pm2_field "$name" restarts)
  sleep "$wait"
  after=$(pm2_field "$name" restarts)
  STATUS=$(pm2_field "$name" status)
  echo "   $name: $STATUS (restarts $before -> $after)"
  [ "$STATUS" = online ] && [ "$before" = "$after" ]
}

# The live service answers, and answers the new destination: a bare request
# for the fallback must come back as a hang-up (never somebody's voicemail).
probe_live() {
  local body
  curl -fsS -m 3 "$DP_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  body=$(curl -sS -m 5 -X POST "$DP_URL/" \
    --data-urlencode "Caller-Context=public" --data-urlencode "Caller-Destination-Number=mcm-inbound-fallback" \
    --data-urlencode "Hunt-Destination-Number=mcm-inbound-fallback" 2>/dev/null || true)
  if echo "$body" | grep -q 'extension name="mcm-inbound-fallback"' && echo "$body" | grep -q 'application="hangup"'; then
    echo "   probe: the fallback destination answers (a bare request hangs up)"
    return 0
  fi
  echo "   probe: unexpected answer for mcm-inbound-fallback:"; echo "$body" | head -5 | sed 's/^/     /'
  return 1
}

newest_backup_without_mark() {
  local f
  for f in $(ls -t "$DP".bak-inbound-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}

test_signature() { # dir test
  local dir=$1 test=$2 out rc=0
  out=$(cd "$dir" && timeout 180 python3 -B "$test" 2>&1) || rc=$?
  printf 'exit=%s\n' "$rc"
  printf '%s\n' "$out" | grep -E '^(FAIL|ERROR):' | sort || true
}

# ── rollback ───────────────────────────────────────────────────────────────
if [ "$MODE" = "--rollback" ]; then
  echo "== dialplan: rollback"
  if ! grep -q "$MARK" "$DP"; then echo "   not patched - nothing to do"; exit 0; fi
  cp -p "$DP" "$WORK/dp.py"
  if python3 "$KIT/patch_dialplan_inbound_campaign.py" "$WORK/dp.py" --revert && python3 -m py_compile "$WORK/dp.py"; then
    cp -p "$DP" "$DP.bak-inbound-before-rollback-$STAMP"
    cp -p "$WORK/dp.py" "$DP"
    echo "   took the 4 edits out (current file kept as $DP.bak-inbound-before-rollback-$STAMP)"
  else
    b=$(newest_backup_without_mark) || { echo "   cannot take the edits out and no clean backup - nothing changed"; exit 1; }
    later=$(grep -oE 'MCM_[A-Z0-9_]+' "$DP" | sort -u | grep -v "^$MARK$" | while read -r m; do grep -q "$m" "$b" || echo "$m"; done)
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($later) - refusing; nothing changed"; exit 1; fi
    cp -p "$DP" "$DP.bak-inbound-before-rollback-$STAMP"; cp -p "$b" "$DP"; echo "   restored $b"
  fi
  rm -f "$APP/inbound_campaign.py" "$APP/inbound_campaign_test.py"
  err=$(pm2_field "$SVC" err); size=$(log_size "$err")
  if restart_ok "$SVC" 4 && curl -fsS -m 3 "$DP_URL/health" >/dev/null && ! real_errors "$err" "$size"; then
    echo; echo "$MARK rolled back."
    exit 0
  fi
  echo "   $SVC did not come back cleanly after the rollback - restoring the patched file"
  new_lines "$err" "$size" | tail -5 | sed 's/^/     /'
  cp -p "$DP.bak-inbound-before-rollback-$STAMP" "$DP"
  install -m 644 "$KIT/inbound_campaign.py" "$APP/inbound_campaign.py"
  restart_ok "$SVC" 4 || true
  exit 1
fi

# ── tests (copies only; nothing live is touched) ───────────────────────────
echo "== tests (on copies)"
BASE="$DP"
if grep -q "$MARK" "$DP"; then
  # Live is already patched: test from the pre-patch backup, so the patcher
  # is exercised exactly as it will run on a fresh install.
  BASE=$(newest_backup_without_mark) || { echo "   live is patched and no pre-patch backup was found - tests need an unpatched copy"; exit 1; }
  echo "   live is already patched; testing from $BASE"
fi
mkdir -p "$WORK/before" "$WORK/after"
for d in before after; do
  cp -a "$APP"/*.py "$WORK/$d/"
  rm -f "$WORK/$d/inbound_campaign.py" "$WORK/$d/inbound_campaign_test.py"
  cp -p "$BASE" "$WORK/$d/dialplan_service.py"
  [ -d "$APP/templates" ] && cp -a "$APP/templates" "$WORK/$d/" || true
done
cp -p "$KIT/inbound_campaign.py" "$KIT/inbound_campaign_test.py" "$WORK/after/"
python3 "$KIT/patch_dialplan_inbound_campaign.py" "$WORK/after/dialplan_service.py" --apply | sed 's/^/   /'
python3 -m py_compile "$WORK/after/dialplan_service.py" "$WORK/after/inbound_campaign.py" \
  || { echo "   the patched copy does not compile - nothing changed"; exit 1; }
TLOG=/tmp/mcm-inbound-campaign-tests-$STAMP.log
if (cd "$WORK/after" && timeout 180 python3 -B inbound_campaign_test.py --plan) >"$TLOG" 2>&1; then
  echo "   inbound_campaign_test.py --plan: $(tail -1 "$TLOG")"
else
  echo "   inbound_campaign_test.py FAILED - nothing changed. See $TLOG"; tail -3 "$TLOG" | sed 's/^/     /'; exit 1
fi
# The patch must change no other test's result (some fail today already;
# what matters is that the set of failures is the same).
for t in "$WORK/before"/*_test.py; do
  name=$(basename "$t")
  before=$(test_signature "$WORK/before" "$name")
  after=$(test_signature "$WORK/after" "$name")
  if [ "$before" = "$after" ]; then
    echo "   $name: unchanged ($(head -1 <<<"$before"))"
  else
    echo "   $name: DIFFERENT after the patch - nothing changed"; diff <(echo "$before") <(echo "$after") || true; exit 1
  fi
done
# --revert must give back the exact file it started from.
cp -p "$WORK/after/dialplan_service.py" "$WORK/reverted.py"
python3 "$KIT/patch_dialplan_inbound_campaign.py" "$WORK/reverted.py" --revert >/dev/null
if cmp -s "$WORK/reverted.py" "$BASE"; then echo "   --revert restores the original byte for byte"; else echo "   --revert does NOT restore the original - nothing changed"; exit 1; fi
# Applying twice changes nothing.
cp -p "$WORK/after/dialplan_service.py" "$WORK/twice.py"
python3 "$KIT/patch_dialplan_inbound_campaign.py" "$WORK/twice.py" --apply >/dev/null
cmp -s "$WORK/twice.py" "$WORK/after/dialplan_service.py" && echo "   a second --apply changes nothing" || { echo "   a second --apply changed the file - nothing changed"; exit 1; }
rm -f "$TLOG"

echo "== checks against the live file (read only)"
if grep -q "$MARK" "$DP"; then
  echo "   dialplan: already patched"
  cmp -s "$KIT/inbound_campaign.py" "$APP/inbound_campaign.py" && echo "   inbound_campaign.py: up to date" || echo "   inbound_campaign.py: differs from this kit (--apply refreshes it)"
else
  python3 "$KIT/patch_dialplan_inbound_campaign.py" "$DP" --check | sed 's/^   /   dialplan: /'
fi
echo "   other patches in the live file: $(grep -oE 'MCM_[A-Z0-9_]+' "$DP" | sort -u | grep -v "^$MARK$" | tr '\n' ' ')"
curl -fsS -m 3 "$DP_URL/health" >/dev/null && echo "   $SVC answers on $DP_URL" || echo "   WARNING: $SVC does not answer on $DP_URL right now"

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

# ── apply ──────────────────────────────────────────────────────────────────
echo "== dialplan: install"
OWNER="$(stat -c %u "$DP")"; GROUP="$(stat -c %g "$DP")"
if grep -q "$MARK" "$DP"; then
  if cmp -s "$KIT/inbound_campaign.py" "$APP/inbound_campaign.py"; then
    echo "   already patched and up to date"; probe_live || true; exit 0
  fi
  echo "   already patched - refreshing inbound_campaign.py only"
  cp -p "$APP/inbound_campaign.py" "$APP/inbound_campaign.py.bak-inbound-$STAMP" 2>/dev/null || true
  install -m 644 -o "$OWNER" -g "$GROUP" "$KIT/inbound_campaign.py" "$APP/inbound_campaign.py"
else
  cp -p "$DP" "$DP.bak-inbound-$STAMP"; echo "   backup: $DP.bak-inbound-$STAMP"
  cp -p "$DP" "$WORK/live.py"
  python3 "$KIT/patch_dialplan_inbound_campaign.py" "$WORK/live.py" --apply | sed 's/^/   /'
  python3 -m py_compile "$WORK/live.py"
  install -m 644 -o "$OWNER" -g "$GROUP" "$KIT/inbound_campaign.py" "$APP/inbound_campaign.py"
  install -m 644 -o "$OWNER" -g "$GROUP" "$KIT/inbound_campaign_test.py" "$APP/inbound_campaign_test.py"
  install -m 644 -o "$OWNER" -g "$GROUP" "$WORK/live.py" "$DP"
fi
echo "   calls up right now: $(docker exec mcm-freeswitch fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' || echo unknown)"
err=$(pm2_field "$SVC" err); size=$(log_size "$err")
if restart_ok "$SVC" 4 && probe_live && ! real_errors "$err" "$size"; then
  echo
  echo "Done. Test it now (on-net, no carrier needed):"
  echo "  1. As 8706 or 1000 of tenant 1788355756574: open Campaign > Test Inbound and press Ready."
  echo "  2. From ANOTHER 695 tenant's phone (e.g. ext 1000 of 1787400463485) dial +16592427181."
  echo "  3. The agent's phone rings with X-CampaignUuid=6ad0852c7e1b8fc9021fbee0 on the INVITE."
  echo "     Nobody answers within the queue's wait: voicemail of the campaign's fallback (1000)."
  echo "  Watch:  grep -a 'MCM_INBOUND_CAMPAIGN_V1' /root/.pm2/logs/$SVC-out.log | tail -5"
  echo "Undo: bash $0 --rollback"
  exit 0
fi
echo "   $SVC failed after the install - restoring"
new_lines "$err" "$size" | tail -8 | sed 's/^/     /'
if [ -f "$DP.bak-inbound-$STAMP" ]; then cp -p "$DP.bak-inbound-$STAMP" "$DP"; rm -f "$APP/inbound_campaign.py" "$APP/inbound_campaign_test.py"; fi
[ -f "$APP/inbound_campaign.py.bak-inbound-$STAMP" ] && cp -p "$APP/inbound_campaign.py.bak-inbound-$STAMP" "$APP/inbound_campaign.py"
restart_ok "$SVC" 4 || true
exit 1
