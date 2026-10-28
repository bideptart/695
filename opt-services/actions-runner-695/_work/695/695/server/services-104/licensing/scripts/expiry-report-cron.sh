#!/usr/bin/env bash
# Morning wrapper for the plan-expiry dry-run report. READ ONLY.
# Writes /root/backups/expiry-report-<YYYY-MM-DD>.txt. NOT installed by any
# script in this kit; to run it each morning someone must add, with approval:
#   15 6 * * *  bash /path/to/expiry-report-cron.sh
set -uo pipefail
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
OUT_DIR="${EXPIRY_REPORT_DIR:-/root/backups}"
DAY=$(date -u +%F)
mkdir -p "$OUT_DIR"
cd "$LIVE" && node dist/helpers/licensing/expiryReport.js --date "$DAY" > "$OUT_DIR/expiry-report-$DAY.txt" 2>&1
echo "written: $OUT_DIR/expiry-report-$DAY.txt"
