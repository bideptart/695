#!/usr/bin/env bash
#
# CC-1 verification. Reads only; deploys nothing; safe to run at any time.
#
# Run it TWICE:
#   before the deploy   bash verify-cc1-occupancy.sh --date 2026-09-18 --before /tmp/cc1-before.json
#   after the deploy    bash verify-cc1-occupancy.sh --date 2026-09-18 --expect /tmp/cc1-before.json
#
# Before the deploy it MUST fail check [5] - that is the proof it can see the
# defect. A verification that passes before and after proves nothing.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/verify_cc1_occupancy.py"

DATE=""; BEFORE=""; EXPECT=""; COMPANY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --date) DATE="$2"; shift 2 ;;
    --company) COMPANY="$2"; shift 2 ;;
    --before) BEFORE="$2"; shift 2 ;;
    --expect) EXPECT="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$DATE" ] || { echo "usage: $0 --date YYYY-MM-DD [--company uuid] [--before FILE|--expect FILE]" >&2; exit 2; }
[ -f "$SCRIPT" ] || { echo "missing: $SCRIPT" >&2; exit 1; }

ARGS="--date $DATE"
[ -n "$COMPANY" ] && ARGS="$ARGS --company $COMPANY"
[ -n "$BEFORE" ]  && ARGS="$ARGS --before /tmp/cc1-before.json"
[ -n "$EXPECT" ]  && ARGS="$ARGS --expect /tmp/cc1-before.json"

ssh "$HOST" "cat > /tmp/verify_cc1_occupancy.py" < "$SCRIPT"
if [ -n "$EXPECT" ]; then
  ssh "$HOST" "cat > /tmp/cc1-before.json" < "$EXPECT"
fi

set +e
ssh "$HOST" "set -a; . /opt/queue-agent-service/.env; set +a
  python3 /tmp/verify_cc1_occupancy.py $ARGS"
RC=$?
set -e

if [ -n "$BEFORE" ]; then
  ssh "$HOST" "cat /tmp/cc1-before.json" > "$BEFORE"
  echo "recorded the pre-deploy figures to $BEFORE"
fi
ssh "$HOST" "rm -f /tmp/verify_cc1_occupancy.py /tmp/cc1-before.json"
exit $RC
