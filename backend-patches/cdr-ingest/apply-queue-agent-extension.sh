#!/usr/bin/env bash
#
# CC-1 part 3 of 3 - cdr-ingest: keep the queue agent through the CDR merge.
#
# Without this, 79% of answered queue talk time is filed against the CALLER's
# number, so parts 1 and 2 would add that time to nobody and a queue agent's
# occupancy would stay near zero. This is the part that makes the headline
# number right.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-CC1-OCCUPANCY.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED.
#
# NOT ON THE CALL PATH. /opt/cdr-ingest.py is an offline loader run by a timer;
# it reads CDR files and writes call history. Nothing about routing, audio,
# registration or billing moves. The worst failure mode is that call history
# stops loading, which the timer's own log shows immediately.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#     (Board P0-21.)
#   * --apply patches, compiles and REPLAYS real archived CDR pairs through the
#     patched merge with a control, but changes no data.
#   * --reload is a separate explicit flag and only nudges the timer; there is
#     no daemon to restart.
#
# FORWARD-LOOKING ONLY. Rows already written keep the caller's number until
# somebody runs backfill_queue_attribution.py --apply, which is a WRITE to live
# customer history and needs its own approval.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/opt/cdr-ingest.py
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_queue_agent_extension.py"
TESTER="$HERE/queue_agent_extension_test.py"
MARKER=MCM_QUEUE_AGENT_EXTENSION_V1

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }
[ -f "$TESTER" ]  || { echo "missing tester: $TESTER" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"
echo "file: $F"
ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F
  echo -n '  processed CDR files available to replay: '; ls -1 /opt/call-recordings/cdr/processed/*.cdr.xml 2>/dev/null | wc -l"

echo; echo "=== shipping the patcher and the replay test ==="
ssh "$HOST" "cat > /tmp/patch_queue_agent_extension.py" < "$PATCHER"
ssh "$HOST" "cat > /tmp/queue_agent_extension_test.py" < "$TESTER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written) ==="
  ssh "$HOST" "set -e
    python3 /tmp/patch_queue_agent_extension.py --check $F
    echo
    echo '--- replaying real CDR pairs through a PATCHED COPY in /tmp (the live file is untouched) ---'
    cp -a $F /tmp/cdr-before.py
    cp -a $F /tmp/cdr-after.py
    python3 /tmp/patch_queue_agent_extension.py /tmp/cdr-after.py >/dev/null
    python3 /tmp/queue_agent_extension_test.py /tmp/cdr-before.py /tmp/cdr-after.py /opt/call-recordings/cdr/processed
    rm -f /tmp/cdr-before.py /tmp/cdr-after.py /tmp/cdr-after.py.bak-queueagentext-* /tmp/patch_queue_agent_extension.py /tmp/queue_agent_extension_test.py"
  echo; echo "Dry run only. Re-run with --apply once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  cp -a $F /tmp/cdr-before.py
  python3 /tmp/patch_queue_agent_extension.py $F
  echo '--- compiles ---'
  python3 -m py_compile $F && echo '    syntax ok'
  echo '--- replay, with its control, against the file that is now installed ---'
  python3 /tmp/queue_agent_extension_test.py /tmp/cdr-before.py $F /opt/call-recordings/cdr/processed
  rm -f /tmp/cdr-before.py /tmp/patch_queue_agent_extension.py /tmp/queue_agent_extension_test.py"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED. The timer picks the new file up on its next run by itself."
  echo "Re-run with --reload only if you want to trigger a run now and watch it."
  exit 0
fi

echo; echo "=== RUN IT NOW AND WATCH ==="
ssh "$HOST" "set -e
  systemctl list-timers --all 2>/dev/null | grep -i cdr || true
  echo '--- one run ---'
  python3 $F --apply 2>&1 | tail -20
  echo -n '--- marker in the installed file: '; grep -c $MARKER $F"

echo
echo "NOW RUN THE VERIFICATION:  backend-patches/campaign-api/tests/verify-cc1-occupancy.sh"
echo "Rollback if anything fails:  bash rollback-queue-agent-extension.sh --apply"
