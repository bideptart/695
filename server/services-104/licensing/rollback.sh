#!/usr/bin/env bash
# Rollback of apply-licensing.sh.
#
#   bash rollback.sh <STAMP>                       # DRY RUN: list what would be restored
#   bash rollback.sh <STAMP> --apply               # restore dist files, restart default-api
#   bash rollback.sh <STAMP> --apply --drop-tables # also dump + drop the nine licensing tables
#
# <STAMP> is the one apply-licensing.sh printed (files are *.bak-licensing-<STAMP>).
#
# Restores every file patched in that window (app.js, CronController, the guarded
# routers and - if --also-wallet-atomic was used - PaymentController / Didww) and
# removes dist/helpers/licensing/ files that did not exist before. The columns
# added to company_licenses and sites are left (nullable/defaulted, unused by
# the existing code). --drop-tables first dumps the licensing tables to
# /root/backups/licensing-tables-<now>.sql, then runs 001_licensing.down.sql.
# Money that moved through companies.amount is NOT reversed: wallet_entries
# (in that dump) is the record of every movement.
set -uo pipefail
STAMP="${1:-}"; shift || true
APPLY=0; DROP=0
for a in "$@"; do case "$a" in --apply) APPLY=1 ;; --drop-tables) DROP=1 ;; *) echo "unknown argument $a" >&2; exit 2 ;; esac; done
[ -n "$STAMP" ] || { echo "usage: rollback.sh <STAMP> [--apply] [--drop-tables]" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
D="$LIVE/dist"
FOUND=0
for f in app.js controllers/CronController.js middlewares/AuthMiddleware.js routers/paymentRoute.js routers/userRoute.js routers/companyAddonRoute.js controllers/Stripe/PaymentController.js controllers/DID/DidwwController.js controllers/DID/DidwwControllerOwn.js; do
  if [ -f "$D/$f.bak-licensing-$STAMP" ]; then echo "   restore $f from $f.bak-licensing-$STAMP"; FOUND=1; else echo "   (no backup for $f with stamp $STAMP - not changed in that window)"; fi
done
for h in "$D"/helpers/licensing/*.js; do
  [ -e "$h" ] || continue
  if [ -f "$h.bak-licensing-$STAMP" ]; then echo "   restore ${h#$D/} (existed before)"; else echo "   remove  ${h#$D/}"; fi
done
[ $DROP = 1 ] && echo "   dump, then drop the nine licensing tables (001_licensing.down.sql)"
[ $FOUND = 1 ] || { echo "STOPPING: no *.bak-licensing-$STAMP files under $D. Check the stamp." >&2; exit 1; }
if [ $APPLY = 0 ]; then echo; echo "DRY RUN - nothing changed. Add --apply to do it."; exit 0; fi

for f in app.js controllers/CronController.js middlewares/AuthMiddleware.js routers/paymentRoute.js routers/userRoute.js routers/companyAddonRoute.js; do [ -f "$D/$f.bak-licensing-$STAMP" ] && cp -a "$D/$f.bak-licensing-$STAMP" "$D/$f"; done
for f in controllers/Stripe/PaymentController.js controllers/DID/DidwwController.js controllers/DID/DidwwControllerOwn.js; do [ -f "$D/$f.bak-licensing-$STAMP" ] && cp -a "$D/$f.bak-licensing-$STAMP" "$D/$f"; done
for h in "$D"/helpers/licensing/*.js; do
  [ -e "$h" ] || continue
  if [ -f "$h.bak-licensing-$STAMP" ]; then cp -a "$h.bak-licensing-$STAMP" "$h"; else rm -f "$h"; fi
done
for f in app.js controllers/CronController.js middlewares/AuthMiddleware.js routers/paymentRoute.js routers/userRoute.js routers/companyAddonRoute.js controllers/Stripe/PaymentController.js controllers/DID/DidwwController.js controllers/DID/DidwwControllerOwn.js; do node --check "$D/$f" || { echo "STOPPING: $f does not parse after restore - do not restart; inspect by hand." >&2; exit 1; }; done
if [ $DROP = 1 ]; then
  envv() { { grep -E "^$1=" "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
  CNF="$(mktemp)"; chmod 600 "$CNF"; trap 'rm -f "$CNF"' EXIT
  printf '[client]\nhost=%s\nport=%s\nuser=%s\npassword=%s\n' "$(envv DB_HOST)" "$(envv DB_PORT)" "$(envv DB_USER)" "$(envv DB_PASSWORD)" > "$CNF"
  OUT="/root/backups/licensing-tables-$(date -u +%Y%m%dT%H%M%SZ).sql"; mkdir -p /root/backups
  mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces "$(envv DB_NAME)" licensing_subscriptions licensing_settings license_plan_changes wallet_entries \
    licensing_orders licensing_payments licensing_invoices licensing_sales_requests licensing_addon_assignments > "$OUT" || { echo "STOPPING: dump failed; tables NOT dropped." >&2; exit 1; }
  mysql --defaults-extra-file="$CNF" "$(envv DB_NAME)" < "$HERE/migrations/001_licensing.down.sql" && echo "   tables dropped (dump: $OUT)"
fi
pm2 restart default-api > /dev/null && echo "   default-api restarted on the restored files"
