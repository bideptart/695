#!/usr/bin/env bash
# Install the usage meter on 104 in REPORT mode.
#   bash apply_meter.sh            stage, schema, install the script, run ONE dry-run and show it
#   bash apply_meter.sh --enable   additionally start the 60-second timer that writes the ledger
# Nothing here charges anyone. The meter only writes usage_meter rows.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
R=mcm-api-new
S=/root/patches-staged/plans-billing-15sep
D=/var/www/prod/default-api

echo "== 0. stage"
ssh "$R" "mkdir -p $S"
scp -q "$HERE/usage-meter.py" "$HERE/usage_rating_evidence.py" "$HERE/usage-meter.sql" "$HERE/usage-meter.service" "$HERE/usage-meter.timer" "$R:$S/"

echo "== 1. schema: plans.intl_pool_*, the 20 countries on Standard/Pro/Contact centre, the ledger table"
ssh "$R" "cd $D && set -a && . ./.env && set +a && mysql -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" < $S/usage-meter.sql"

echo "== 2. install the meter next to the CDR ingest"
ssh "$R" "install -m 0644 $S/usage_rating_evidence.py /opt/usage_rating_evidence.py && install -m 0755 $S/usage-meter.py /opt/usage-meter.py && python3 -m py_compile /opt/usage-meter.py /opt/usage_rating_evidence.py && echo compiled"

echo "== 3. ONE dry run - nothing written. Read this before enabling."
ssh "$R" "python3 /opt/usage-meter.py" | tail -80

if [[ "${1:-}" == "--enable" ]]; then
  echo "== 4. enable the 60-second timer (report mode, writes the ledger only)"
  ssh "$R" "install -m 0644 $S/usage-meter.service /etc/systemd/system/usage-meter.service && install -m 0644 $S/usage-meter.timer /etc/systemd/system/usage-meter.timer && systemctl daemon-reload && systemctl enable --now usage-meter.timer && systemctl list-timers --all | grep usage-meter"
  echo "== 5. first real run"
  ssh "$R" "systemctl start usage-meter.service && sleep 3 && journalctl -u usage-meter.service -n 30 --no-pager"
else
  echo "== timer NOT enabled. Re-run with --enable when the dry run looks right."
fi
echo "== done. Read the ledger: mysql> select klass, count(*), sum(minutes), sum(covered_min), sum(would_charge) from usage_meter group by klass;"
