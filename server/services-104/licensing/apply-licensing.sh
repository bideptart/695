#!/usr/bin/env bash
# Per-seat licensing for default-api (MCM_LICENSING_V1).
# Specification: docs/LICENSING-CONTRACT.md. Kit: server/services-104/licensing/.
#
#   bash server/services-104/licensing/apply-licensing.sh            # DRY RUN (default): patch a COPY, test it, change nothing
#   bash server/services-104/licensing/apply-licensing.sh --apply    # back up, migrate, patch live dist, restart default-api
#   ... [--apply] --also-wallet-atomic                                # also the OPTIONAL atomic wallet patch
#
# What --apply changes, in this order (it stops at the first failure):
#   1. mysqldump of the existing tables the kit writes to (company_licenses, sites,
#      companies, company_addons, billings, company_audit_logs) to /root/backups
#   2. migrations/001_licensing.sql - additive and idempotent: new columns on
#      company_licenses and sites, nine new tables. Nothing is dropped or retyped
#   3. patch_dist.py on the live dist/ - new dist/helpers/licensing/*.js, routes
#      mounted in app.js, the old renewPlanCron told to skip licensing companies.
#      Every touched file is kept as <file>.bak-licensing-<STAMP>
#      The old billing routes (plan-renew, charge, upgrade-trial-plan, buy-license,
#      revoke-license, company-addon buy/cancel) refuse a company billed by
#      Licensing (409) and are unchanged for every other company.
#   3b. ONLY with --also-wallet-atomic: patch_wallet_atomic.py (Add Fund and
#      auto-recharge webhooks, Didww) - existing payment code, owner's yes needed
#   4. pm2 restart default-api (plain restart - never --update-env)
#   5. probes: default-api up, /api/licensing/* and /api/admin/licensing/* answer
#      401 with no session. If not, the dist files are restored and default-api
#      restarted on them (the new tables stay; they are unused without the code)
#
# What it does NOT do:
#   * run the backfill. After --apply, run it report-only first:
#       cd /var/www/prod/default-api && node dist/helpers/licensing/backfill.js
#     and only then with --apply. Until the backfill has run, a company has no
#     licensing subscription and /api/licensing answers "Start a subscription first."
#   * turn on the renewal cron. Automatic renewal was switched off on the owner's
#     instruction on 6 Oct 2026. It runs only with LICENSING_RENEWAL_CRON=on in
#     default-api's .env (owner's yes needed; append it WITH a leading newline).
#   * take real money. LICENSING_GATEWAY defaults to 'simulated'. A real Stripe
#     driver (dist/helpers/licensing/gateway.stripe.js) is a separate change.
#
# Rollback: bash server/services-104/licensing/rollback.sh <STAMP>   (dry run; add --apply)
set -uo pipefail

APPLY=0; WALLET=0
for a in "$@"; do
  case "$a" in
    --apply)              APPLY=1 ;;
    --also-wallet-atomic) WALLET=1 ;;
    *) echo "STOPPING: unknown argument '$a'. Use no argument (dry run), --apply, and optionally --also-wallet-atomic." >&2; exit 2 ;;
  esac
done

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PATCHED_FILES="app.js controllers/CronController.js routers/paymentRoute.js routers/userRoute.js routers/companyAddonRoute.js"
WALLET_FILES="controllers/Stripe/PaymentController.js controllers/DID/DidwwController.js controllers/DID/DidwwControllerOwn.js"
HELPERS="rules gateway gateway.simulated licensingService store.sequelize licensingRoutes renewalJob backfill billingGuard tax.stripe"

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$KIT/patch_dist.py" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $KIT or $LIVE"

say "1. what would change in the live files"
python3 "$KIT/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err" || { cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for. Nothing was changed."; }
cat "$WORK/live.check"
echo "   (the 'billing route guard' lines: plan-renew, charge, upgrade-trial-plan, buy-license, revoke-license and"
echo "    company-addon buy/cancel answer 409 'Billing for this company is managed in Licensing.' for licensing companies only)"
if [ $WALLET = 1 ]; then
  echo "   OPTIONAL --also-wallet-atomic (existing wallet writers made atomic):"
  python3 "$KIT/patch_wallet_atomic.py" "$LIVE/dist" --check > "$WORK/wallet.check" 2> "$WORK/wallet.err" || { cat "$WORK/wallet.err" >&2; die "the wallet writers are not what patch_wallet_atomic.py was cut for. Nothing was changed."; }
  cat "$WORK/wallet.check"
else
  echo "   (not included: patch_wallet_atomic.py - run with --also-wallet-atomic to include it, owner's yes needed)"
fi

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/dist" && ln -s "$LIVE/node_modules" "$WORK/node_modules" || die "could not copy $LIVE/dist"
PATCH_STAMP="$STAMP" python3 "$KIT/patch_dist.py" "$WORK/dist" > /dev/null || die "the copy could not be patched"
if [ $WALLET = 1 ]; then
  PATCH_STAMP="$STAMP" python3 "$KIT/patch_wallet_atomic.py" "$WORK/dist" > /dev/null || die "the copy could not be given the wallet patch"
  for f in $WALLET_FILES; do node --check "$WORK/dist/$f" || die "$f does not parse after the wallet patch"; done
fi
for f in $PATCHED_FILES; do node --check "$WORK/dist/$f" || die "$f does not parse after patching"; done
for h in $HELPERS; do node --check "$WORK/dist/helpers/licensing/$h.js" || die "helpers/licensing/$h.js does not parse"; done
echo "   every patched and new file parses"
python3 "$KIT/patch_dist.py" "$WORK/dist" --check | grep -q 'would' && die "a second run would change the copy again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
FAILED=0
run() { local label="$1" out="$2"; shift 2; "$@" > "$out" 2>&1 || FAILED=1; printf '   %-34s' "$label"; grep -E '^# (tests|pass|fail) ' "$out" | tr '\n' ' '; echo; }
run "the kit as written:" "$WORK/kit.out" node --test "$KIT"/test/*.test.cjs
run "the kit as installed on the copy:" "$WORK/inst.out" env LICENSING_LIB="$WORK/dist/helpers/licensing" LICENSING_DIST="$WORK/dist" LICENSING_NODE_MODULES="$LIVE/node_modules" node --test "$KIT"/test/*.test.cjs
if [ $FAILED != 0 ]; then
  grep -h -E '^not ok' -A12 "$WORK"/kit.out "$WORK"/inst.out | head -60
  die "tests failed on the patched copy. The live files were not touched."
fi

say "3. the migration (additive, idempotent)"
grep -cE '^(CREATE TABLE IF NOT EXISTS|CALL mcm_lic_add_)' "$KIT/migrations/001_licensing.sql" | sed 's/^/   statements: /'
grep -oE '^CREATE TABLE IF NOT EXISTS [a-z_]+|^CALL mcm_lic_add_column\('"'"'[a-z_]+'"'"', '"'"'[a-z_]+' "$KIT/migrations/001_licensing.sql" | sed "s/CALL mcm_lic_add_column('/   add column /; s/', '/./; s/^CREATE TABLE IF NOT EXISTS /   new table /"

if [ $APPLY = 0 ]; then
  say "DRY RUN - nothing was changed: no database write, no file written under $LIVE, no restart."
  echo "   Re-run with --apply to back up, migrate, patch and restart default-api."
  exit 0
fi

say "4. database: back up, then migrate"
envv() { { grep -E "^$1=" "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
DBN=$(envv DB_NAME); [ -n "$DBN" ] || die "DB_NAME not found in $LIVE/.env"
CNF="$WORK/my.cnf"; umask 077
printf '[client]\nhost=%s\nport=%s\nuser=%s\npassword=%s\n' "$(envv DB_HOST)" "$(envv DB_PORT)" "$(envv DB_USER)" "$(envv DB_PASSWORD)" > "$CNF"
mkdir -p /root/backups
DUMP="/root/backups/licensing-before-$STAMP.sql"
mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces "$DBN" company_licenses sites companies company_addons billings company_audit_logs > "$DUMP" \
  || die "the backup failed; nothing was migrated. ($DUMP may be partial)"
echo "   backup: $DUMP ($(du -h "$DUMP" | cut -f1))"
mysql --defaults-extra-file="$CNF" "$DBN" < "$KIT/migrations/001_licensing.sql" || die "the migration failed part-way. It is idempotent: fix the cause and re-run. Restore from $DUMP only if a table was damaged."
echo "   migration applied"

say "5. patching the live files"
if ! grep -q 'would' "$WORK/live.check"; then
  echo "   the live files already carry this patch"
else
  PATCH_STAMP="$STAMP" python3 "$KIT/patch_dist.py" "$LIVE/dist" || die "patching failed. Compare the *.bak-licensing-$STAMP files with the originals before restarting."
fi
if [ $WALLET = 1 ] && grep -q 'would' "$WORK/wallet.check"; then
  PATCH_STAMP="$STAMP" python3 "$KIT/patch_wallet_atomic.py" "$LIVE/dist" || die "the wallet patch failed. Compare the *.bak-walletatomic-$STAMP files before restarting."
fi
restore() {
  for f in $PATCHED_FILES; do [ -f "$LIVE/dist/$f.bak-licensing-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-licensing-$STAMP" "$LIVE/dist/$f"; done
  for f in $WALLET_FILES; do [ -f "$LIVE/dist/$f.bak-walletatomic-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-walletatomic-$STAMP" "$LIVE/dist/$f"; done
  for h in $HELPERS; do
    f="$LIVE/dist/helpers/licensing/$h.js"
    if [ -f "$f.bak-licensing-$STAMP" ]; then cp -a "$f.bak-licensing-$STAMP" "$f"; else rm -f "$f"; fi
  done
}
for f in $PATCHED_FILES; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree. Restored; nothing restarted."; }; done
echo "   patched and parsing (originals kept as *.bak-licensing-$STAMP)"

pm2 restart default-api > /dev/null || { restore; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "6. is default-api up, and are the new routes there and behind sign-in?"
PORT=$(envv PORT); PORT=${PORT:-3000}
code() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "$1" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$2"; }
UP=0
for _ in $(seq 1 40); do [ "$(code POST /api/company-license/list)" = "401" ] && { UP=1; break; }; sleep 1; done
ROUTES_OK=1
for r in "POST /api/payment/plan-renew" "POST /api/user/buy-license" "POST /api/company-addon/buy" "GET /api/licensing/snapshot" "POST /api/licensing/seats/buy" "POST /api/licensing/own-plan" "POST /api/licensing/wallet/top-up" "GET /api/admin/licensing/organizations"; do
  a=$(code ${r% *} ${r#* }); echo "   $r with no session: $a"; [ "$a" = "401" ] || ROUTES_OK=0
done
if [ $UP = 1 ] && [ $ROUTES_OK = 1 ]; then
  say "DONE - licensing installed (stamp $STAMP)"
  echo "Next: cd $LIVE && node dist/helpers/licensing/backfill.js        # report only"
  echo "      cd $LIVE && node dist/helpers/licensing/backfill.js --apply"
  echo "Rollback: bash $KIT/rollback.sh $STAMP            # dry run, then --apply"
  exit 0
fi
echo "   default-api did not come back as expected - restoring the dist files"
restore
pm2 restart default-api > /dev/null
die "rolled back to the original dist files and restarted. The new tables remain (unused). Look at: pm2 logs default-api --err --lines 40"
