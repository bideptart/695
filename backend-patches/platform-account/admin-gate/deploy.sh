#!/usr/bin/env bash
# HOST: 104.131.68.96 ("mcm-backend-new", hostname Unified-Backend), since the
# 25 Sep move. 104.194.8.181 ("181", reliablesite) and 142.93.121.121 are RETIRED.
# --apply and --reload are separate on purpose: patching the files on disk and
# putting them into the running process are two different acts, and the second
# one is what customers feel.
set -euo pipefail

DIST="${DIST:-/var/www/prod/default-api/dist}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DO_APPLY=0
DO_RELOAD=0
for a in "$@"; do
  case "$a" in
    --apply)  DO_APPLY=1 ;;
    --reload) DO_RELOAD=1 ;;
    *) echo "usage: deploy.sh [--apply] [--reload]" >&2; exit 2 ;;
  esac
done

echo "host: $(hostname)   dist: $DIST"

if [ "$DO_APPLY" = "0" ] && [ "$DO_RELOAD" = "0" ]; then
  echo "== CHECK ONLY (no flag given) =="
  python3 "$HERE/patch_platform_admin_gate.py" --check "$DIST"
  exit 0
fi

if [ "$DO_APPLY" = "1" ]; then
  echo "== preconditions =="
  if [ -z "${ADMIN_JWT_SECRET:-}" ]; then
    echo "ABORT: ADMIN_JWT_SECRET is not set. The service will refuse to start." >&2
    exit 1
  fi
  if [ "${ADMIN_JWT_SECRET:-}" = "${JWT_SECRET:-}" ]; then
    echo "ABORT: ADMIN_JWT_SECRET is the same key as JWT_SECRET." >&2
    exit 1
  fi
  echo "ADMIN_JWT_SECRET is set and is a different key (value not printed)."

  echo "== migration =="
  echo "Run this first, from the service root, and confirm it before --apply:"
  echo "  npx sequelize-cli db:migrate --name 20260922090000-create-auto-recharge-attempts-table.js"

  echo "== apply =="
  python3 "$HERE/patch_platform_admin_gate.py" --apply "$DIST"

  echo "== node --check =="
  for rel in routers/Admin/index.js controllers/Admin/OrganisationController.js controllers/CronController.js; do
    node --check "$DIST/$rel" && echo "  ok $rel"
  done
  find "$DIST/platformGate" -name '*.js' -print0 | xargs -0 -n1 node --check
  node --check "$DIST/helpers/autoRechargeIdempotency.js"
  echo "  ok platformGate/ and helpers/autoRechargeIdempotency.js"
  echo "APPLIED. Nothing is running this code yet. Reload is a separate command."
fi

if [ "$DO_RELOAD" = "1" ]; then
  echo "== reload =="
  echo "This restarts default-api. Customers are affected from here."
  read -r -p "Type the word reload to continue: " answer
  [ "$answer" = "reload" ] || { echo "stopped."; exit 1; }
  pm2 reload default-api --update-env
  sleep 4
  pm2 describe default-api | sed -n '1,20p'
  echo "Now run verify-live.sh. A successful reload is not a working gate."
fi
