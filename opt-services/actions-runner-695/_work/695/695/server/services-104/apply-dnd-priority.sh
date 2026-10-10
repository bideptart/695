#!/usr/bin/env bash
# My Phone: Priority callers and the Do Not Disturb schedule, followed by the switch.
#
#   bash server/services-104/apply-dnd-priority.sh
#
# Run it yourself. It changes one service on 695: fs-xml-api, the call-routing
# service the switch asks "where does this call go?" (/opt/fs-xml-api-1.2.5).
#
# Until now the portal saved both settings but the switch never read them: with
# Do not disturb on, EVERY caller went to voicemail, priority list or not, and
# the schedule did nothing. After this script:
#
#   - a caller whose number is on the person's priority list (list switched on)
#     rings through Do not disturb - the avatar-menu presence, the My Phone
#     switch and the schedule. Forward all calls still applies to them, as the
#     screen says. A colleague on the list is recognised by their extension.
#   - while the schedule is in force (in the person's own timezone, from
#     Preferences > Regional) a call is treated as Do not disturb: own voicemail,
#     logged as rule "do not disturb (schedule)". No timezone set = schedule not
#     followed, rather than guessed.
#
# What it does:
#   1. copies the routing service to a temp folder, adds dnd-priority/dnd_priority.py,
#      patches dialplan_service.py (dnd-priority/patch_dialplan_dnd_priority.py),
#      compiles it and runs the new checks plus the service's own tests - nothing
#      live is touched if any of that fails;
#   2. shows the calls in progress and asks before installing;
#   3. backs up dialplan_service.py, installs, restarts fs-xml-api (a second or
#      two in which a NEW call may fail to route; calls already up are not
#      affected), and puts the old file back by itself if it does not come up.
# Safe to run again: an applied service reports "already applied".
#
# To back out:
#   cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-dndprio-<stamp> /opt/fs-xml-api-1.2.5/dialplan_service.py
#   pm2 restart fs-xml-api
# (dnd_priority.py can stay; nothing else imports it.)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP=/opt/fs-xml-api-1.2.5
SVC=fs-xml-api
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d /tmp/dnd-priority.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

confirm() {
  read -r -p "$1 [y/N] " ans
  case "${ans:-N}" in y | Y | yes | YES | Yes) return 0 ;; *) return 1 ;; esac
}

pm2_status() {
  pm2 jlist | python3 -c "import json,sys; print(next((p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='$1'),'missing'))"
}

# What a test run says, without paths or timings: exit code + failing test names.
test_signature() {
  local dir=$1 test=$2 out rc=0
  out=$(cd "$dir" && timeout 180 python3 "$test" 2>&1) || rc=$?
  printf 'exit=%s\n' "$rc"
  printf '%s\n' "$out" | grep -E '^(FAIL|ERROR):' | sort || true
}

if grep -qF 'MCM_DND_PRIORITY' "$APP/dialplan_service.py"; then
  echo "fs-xml-api: already applied"
  exit 0
fi

echo "=== 1. building and checking a patched copy (nothing live is touched yet) ==="
mkdir -p "$WORK/app"
cp -a "$APP"/*.py "$WORK/app/"
[ -d "$APP/templates" ] && cp -a "$APP/templates" "$WORK/app/" || true
cp -a "$HERE/dnd-priority/dnd_priority.py" "$HERE/dnd-priority/dnd_priority_test.py" "$WORK/app/"
python3 "$HERE/dnd-priority/patch_dialplan_dnd_priority.py" "$WORK/app/dialplan_service.py"
python3 -m py_compile "$WORK/app/dialplan_service.py" "$WORK/app/dnd_priority.py" \
  || { echo "patched file does not compile - nothing changed"; exit 1; }
(cd "$WORK/app" && python3 dnd_priority_test.py --plan) || { echo "checks FAILED - nothing changed"; exit 1; }

# The service's own tests: a test may already fail on the live copy (two do on
# 5 Oct 2026); what matters is that the patch makes nothing worse.
for t in "$APP"/*_test.py; do
  name=$(basename "$t")
  before=$(test_signature "$APP" "$name")
  after=$(test_signature "$WORK/app" "$name")
  if [ "$before" = "$after" ]; then
    echo "  $name: unchanged ($(head -1 <<<"$before"))"
  else
    echo "  $name: DIFFERENT after the patch - nothing changed"
    diff <(echo "$before") <(echo "$after") || true
    exit 1
  fi
done

echo
echo "=== 2. calls in progress right now ==="
docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || echo "  (could not ask the switch)"
if ! confirm "Install and restart $SVC now?"; then
  echo "skipped: nothing changed"
  exit 0
fi

echo
echo "=== 3. installing ==="
OWNER="$(stat -c %u "$APP/dialplan_service.py")"
GROUP="$(stat -c %g "$APP/dialplan_service.py")"
cp -a "$APP/dialplan_service.py" "$APP/dialplan_service.py.bak-dndprio-$STAMP"
echo "backup: $APP/dialplan_service.py.bak-dndprio-$STAMP"
install -m 644 -o "$OWNER" -g "$GROUP" "$WORK/app/dnd_priority.py" "$APP/dnd_priority.py"
install -m 644 -o "$OWNER" -g "$GROUP" "$WORK/app/dnd_priority_test.py" "$APP/dnd_priority_test.py"
install -m 644 -o "$OWNER" -g "$GROUP" "$WORK/app/dialplan_service.py" "$APP/dialplan_service.py"
pm2 restart "$SVC" >/dev/null
sleep 6
STATUS=$(pm2_status "$SVC")
echo "$SVC: $STATUS"
if [ "$STATUS" != "online" ]; then
  echo "it did not come back - restoring the previous file"
  cp -a "$APP/dialplan_service.py.bak-dndprio-$STAMP" "$APP/dialplan_service.py"
  pm2 restart "$SVC" >/dev/null
  exit 1
fi
sleep 4
STATUS=$(pm2_status "$SVC")
if [ "$STATUS" != "online" ]; then
  echo "$SVC: $STATUS a few seconds later - restoring the previous file"
  cp -a "$APP/dialplan_service.py.bak-dndprio-$STAMP" "$APP/dialplan_service.py"
  pm2 restart "$SVC" >/dev/null
  exit 1
fi
echo "$SVC: still online"

echo
echo "Done. Test it: on My Phone turn Do not disturb on, switch Priority callers on,"
echo "add your mobile number, press Save call handling, then call your 695 number"
echo "from that mobile - it should ring. From any other phone it should go to voicemail."
echo "How the switch judged each call:"
echo "  grep -a -E 'do not disturb' /root/.pm2/logs/$SVC-out.log /root/.pm2/logs/$SVC-error.log | tail -8"
