#!/usr/bin/env bash
#
# Drop the agent-day rollup cache on 181 so the corrected CC-1 figures are
# recomputed for days that have already closed.
#
# Default is --check: a dry run that deletes nothing. (Board P0-21.)
# --apply deletes.
#
# This is the third step of the CC-1 deploy, AFTER parts 1 and 2 are reloaded.
# Doing it before them would just rebuild the cache from the old code.
#
# It refuses to touch a rollup older than the agent_status_history retention
# window, where the rollup is the last copy of the day rather than a cache.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/clear_agent_day_rollups.py"

MODE=check; EXTRA=()
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --company=*|--from=*) EXTRA+=("${a%%=*}" "${a#*=}") ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$SCRIPT" ] || { echo "missing: $SCRIPT" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"

ssh "$HOST" "cat > /tmp/clear_agent_day_rollups.py" < "$SCRIPT"

FLAG=""
[ "$MODE" = apply ] && FLAG="--apply"

ssh "$HOST" "set -a; . /opt/queue-agent-service/.env; set +a
  python3 /tmp/clear_agent_day_rollups.py ${EXTRA[*]:-} $FLAG
  rm -f /tmp/clear_agent_day_rollups.py"

if [ "$MODE" = check ]; then
  echo; echo "Dry run only. Re-run with --apply once the owner has approved."
fi
