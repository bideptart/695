#!/usr/bin/env bash
# mcm:queue-callbacks:v1 — deploy to the backend host, from 215.
#
#   bash apply.sh           CHECK ONLY (default): stages both halves on the host and runs
#                           both patchers in check mode against the live files. Writes nothing.
#   bash apply.sh --apply   campaign-api first: patch, restart, verify. Then default-api:
#                           patch, restart, verify. A half whose verify fails is rolled back
#                           on the spot and the script stops.
#
# HOST defaults to mcm-backend-new (104.131.68.96). Order matters: the default-api routes
# forward to campaign-api, so they are only added once campaign-api answers.
set -euo pipefail
HOST="${HOST:-mcm-backend-new}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ST="/root/patches-staged/queue-callbacks-104-131/$STAMP"
APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
on() { ssh -o BatchMode=yes "$HOST" "$@"; }

echo "== staging on $HOST:$ST"
on "mkdir -p $ST"
scp -q -r "$HERE/campaign-api" "$HERE/default-api" "$HERE/verify-live.sh" "$HERE/rollback.sh" "$HOST:$ST/"

echo "== preflight: both patchers, check mode, against the LIVE files"
on "cd $ST && python3 campaign-api/patch_queue_callbacks.py && python3 default-api/patch_queue_callbacks_gateway.py" \
  || { echo "PREFLIGHT REFUSED — nothing written"; exit 2; }
if [ "$APPLY" != 1 ]; then echo "CHECK ONLY — nothing written. Re-run with --apply."; exit 0; fi

restart_and_wait() { # pm2-name verify-arg
  local name="$1" which="$2"
  on "pm2 restart $name >/dev/null && echo '   restarted $name at' \$(date -u +%H:%M:%SZ)"
  for i in $(seq 1 30); do
    sleep 2
    if on "bash $ST/verify-live.sh $which >/dev/null 2>&1"; then
      on "bash $ST/verify-live.sh $which"; return 0
    fi
  done
  on "bash $ST/verify-live.sh $which" || true
  return 1
}

echo "== 1/2 campaign-api"
on "cd $ST && python3 campaign-api/patch_queue_callbacks.py --apply"
if ! restart_and_wait campaign-api campaign; then
  echo "!! campaign-api verify failed — rolling it back"; on "bash $ST/rollback.sh campaign"; exit 3
fi

echo "== 2/2 default-api"
on "cd $ST && python3 default-api/patch_queue_callbacks_gateway.py --apply"
if ! restart_and_wait default-api gateway; then
  echo "!! default-api verify failed — rolling it back (campaign-api half stays: it is additive and unused without the gateway)"
  on "bash $ST/rollback.sh gateway"; exit 4
fi

echo "== both halves live"; on "bash $ST/verify-live.sh"
