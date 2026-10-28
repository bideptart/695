#!/usr/bin/env bash
# Rollback of apply-seat-features.sh (MCM_LICENSING_SEAT_FEATURES_V1).
#
# FIRST LINE OF ROLLBACK (no file change): set LICENSING_SEAT_FEATURES=off in
# default-api's .env (or remove the line) and run plain `pm2 restart default-api`.
# One company only: UPDATE licensing_settings SET seat_features = 0 WHERE company_uuid = ...
# (takes effect within 60 s, the resolver's cache).
#
#   bash rollback.sh <STAMP>                         # DRY RUN: list what would be restored
#   bash rollback.sh <STAMP> --apply                 # restore dist files, restart default-api
#   bash rollback.sh <STAMP> --apply --drop-column   # also run 002_seat_features.down.sql (dumps licensing_settings first)
#
# <STAMP> is the one apply-seat-features.sh printed (files are *.bak-licensing-seat-<STAMP>).
# No data needs undoing: the kit writes no rows. The column/index are harmless when left.
set -uo pipefail
STAMP="${1:-}"; shift || true
APPLY=0; DROP=0
for a in "$@"; do case "$a" in --apply) APPLY=1 ;; --drop-column) DROP=1 ;; *) echo "unknown argument $a" >&2; exit 2 ;; esac; done
[ -n "$STAMP" ] || { echo "usage: rollback.sh <STAMP> [--apply] [--drop-column]" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
D="$LIVE/dist"
FILES="middlewares/AuthMiddleware.js services/PermissionTreeService.js helpers/PlanEntitlementGuard.js helpers/DialTierGuard.js controllers/UserController.js controllers/VideoController.js"
HELPER="helpers/licensing/seatPlan.js"
FOUND=0
for f in $FILES; do
  if [ -f "$D/$f.bak-licensing-seat-$STAMP" ]; then echo "   restore $f from $f.bak-licensing-seat-$STAMP"; FOUND=1; else echo "   (no backup for $f with stamp $STAMP)"; fi
done
if [ -f "$D/$HELPER.bak-licensing-seat-$STAMP" ]; then echo "   restore $HELPER (existed before)"; elif [ -f "$D/$HELPER" ]; then echo "   remove  $HELPER"; fi
[ $DROP = 1 ] && echo "   dump licensing_settings, then drop licensing_settings.seat_features and idx_cl_company_user"
[ $FOUND = 1 ] || { echo "STOPPING: no *.bak-licensing-seat-$STAMP files under $D. Check the stamp." >&2; exit 1; }
if [ $APPLY = 0 ]; then echo; echo "DRY RUN - nothing changed. Add --apply to do it."; exit 0; fi

for f in $FILES; do [ -f "$D/$f.bak-licensing-seat-$STAMP" ] && cp -a "$D/$f.bak-licensing-seat-$STAMP" "$D/$f"; done
if [ -f "$D/$HELPER.bak-licensing-seat-$STAMP" ]; then cp -a "$D/$HELPER.bak-licensing-seat-$STAMP" "$D/$HELPER"; else rm -f "$D/$HELPER"; fi
for f in $FILES; do node --check "$D/$f" || { echo "STOPPING: $f does not parse after restore - do not restart; inspect by hand." >&2; exit 1; }; done
grep -l 'helpers/licensing/seatPlan' $(for f in $FILES; do echo "$D/$f"; done) 2>/dev/null && { echo "STOPPING: a restored file still calls seatPlan (wrong stamp?) - do not restart." >&2; exit 1; }
if [ $DROP = 1 ]; then
  envv() { { grep -E "^$1=" "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
  CNF="$(mktemp)"; chmod 600 "$CNF"; trap 'rm -f "$CNF"' EXIT
  printf '[client]\nhost=%s\nport=%s\nuser=%s\npassword=%s\n' "$(envv DB_HOST)" "$(envv DB_PORT)" "$(envv DB_USER)" "$(envv DB_PASSWORD)" > "$CNF"
  OUT="/root/backups/licensing-seat-settings-$(date -u +%Y%m%dT%H%M%SZ).sql"; mkdir -p /root/backups
  mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces "$(envv DB_NAME)" licensing_settings > "$OUT" || { echo "STOPPING: dump failed; column NOT dropped." >&2; exit 1; }
  mysql --defaults-extra-file="$CNF" "$(envv DB_NAME)" < "$HERE/migrations/002_seat_features.down.sql" && echo "   column and index dropped (dump: $OUT)"
fi
pm2 restart default-api > /dev/null && echo "   default-api restarted on the restored files"
