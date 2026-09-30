#!/usr/bin/env bash
set -uo pipefail

cd /var/www/prod/default-api

interval_seconds="${IDENTITY_MAINTENANCE_INTERVAL_SECONDS:-60}"
settle_seconds="${IDENTITY_MAINTENANCE_SETTLE_SECONDS:-10}"

echo "[identity-maintenance] started interval=${interval_seconds}s settle=${settle_seconds}s"

while true; do
  node scripts/bootstrap-identity-profiles.js --apply \
    || echo "[identity-maintenance] bootstrap failed"
  sleep "${settle_seconds}"
  node scripts/reconcile-campaign-identity.js --repair \
    || echo "[identity-maintenance] reconciliation failed"
  node scripts/reconcile-pbx-identity.js --repair \
    || echo "[identity-maintenance] PBX reconciliation failed"
  node scripts/reconcile-billing-identity.js --repair \
    || echo "[identity-maintenance] billing reconciliation failed"
  sleep "${interval_seconds}"
done
