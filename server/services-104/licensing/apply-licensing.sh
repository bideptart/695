#!/usr/bin/env bash
# Per-seat licensing for default-api (MCM_LICENSING_V1).
# Specification: docs/LICENSING-CONTRACT.md. Kit: server/services-104/licensing/.
#
#   bash server/services-104/licensing/apply-licensing.sh            # DRY RUN (default): patch a COPY, test it, change nothing
#   bash server/services-104/licensing/apply-licensing.sh --apply    # back up, migrate, patch live dist, restart default-api
#   ... --apply --also-wallet-atomic   # licensing AND the atomic wallet patch, one window, one stamp/backup (owner-approved 28 Oct 2026)
#   ... --smoke                        # post-apply, read-only: 401 probes, pm2 status, error-log grep, roll-back triggers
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
#   3b. with --also-wallet-atomic (approved for production 28 Oct 2026): patch_wallet_atomic.py
#      (Add Fund and auto-recharge webhooks, Didww) - same stamp, same .bak-licensing-<STAMP> backups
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

APPLY=0; WALLET=0; SMOKE=0
for a in "$@"; do
  case "$a" in
    --apply)              APPLY=1 ;;
    --also-wallet-atomic) WALLET=1 ;;
    --smoke)              SMOKE=1 ;;
    *) echo "STOPPING: unknown argument '$a'. Use no argument (dry run), --apply [--also-wallet-atomic], or --smoke." >&2; exit 2 ;;
  esac
done
[ $SMOKE = 1 ] && [ $APPLY = 1 ] && { echo "STOPPING: --smoke is read-only; run it on its own after --apply." >&2; exit 2; }

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PATCHED_FILES="app.js controllers/CronController.js middlewares/AuthMiddleware.js routers/paymentRoute.js routers/userRoute.js routers/companyAddonRoute.js"
WALLET_FILES="controllers/Stripe/PaymentController.js controllers/DID/DidwwController.js controllers/DID/DidwwControllerOwn.js"
HELPERS="rules gateway gateway.simulated gateway.stripe backfillOwnerSeats licensingService store.sequelize licensingRoutes renewalJob backfill ensureSubscription billingGuard tax.stripe lifecycle billingHistory safeExpiry expiryReport"

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$KIT/patch_dist.py" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $KIT or $LIVE"
envv() { { grep -E "^$1=" "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }

triggers() {
  cat <<'TRIG'
ROLL BACK (rollback.sh <STAMP> --apply) if ANY of these is seen in the change window:
  * default-api is not 'online', or its restart count climbs after the restart
  * a probe below answers anything but 401 (404 = route missing, 5xx = crash), or /api/company-license/list is not 401
  * the error log shows licensing / billingGuard / MCM_WALLET_ATOMIC errors, or a new TypeError / ReferenceError
  * people of a company are signed out ("company plan is no longer active") that were not before
  * companies.plan_status / plan_expiration_date of a licensing company changes in a way §3.3 does not describe
  * any wallet balance (companies.amount) moves without a matching wallet_entries / billings row, or a top-up
    is credited twice (one Stripe event id, two Account Refill rows)
  * LICENSING_GATEWAY=simulated on this server, or any wallet top-up row (licensing_payments kind 'topup') with gateway 'simulated'
  * a customer is charged by both an old billing route and Licensing (a 2xx from a guarded route for a licensing company)
  * any user switched to INACTIVE or any number released by planInactive / releaseInactiveDID while SAFE_EXPIRY is on
    (the out log must only say "SAFE_EXPIRY would ...")
  * a licensing company moved by the lifecycle job without a matching licensing_lifecycle_moves row, or moved although
    licensing_payments shows its renewal paid
Not a roll-back trigger: 409 "Billing for this company is managed in Licensing." on an old billing route - that is the guard.
TRIG
}

smoke() {
  local MODE="${1:-full}" PORT; PORT=$(envv PORT); PORT=${PORT:-3000}
  local BAD=0 a
  code() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "$1" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$2"; }
  echo "   read-only probes, no session (each must be 401):"
  for r in "POST /api/company-license/list" "GET /api/licensing/snapshot" "POST /api/licensing/seats/buy" "POST /api/licensing/own-plan" \
           "POST /api/licensing/wallet/top-up" "POST /api/licensing/seats/x/status" "POST /api/licensing/people/x/role" "GET /api/admin/licensing/organizations" \
           "POST /api/payment/plan-renew" "POST /api/payment/charge" "POST /api/payment/upgrade-trial-plan" "POST /api/user/buy-license" \
           "POST /api/user/revoke-license" "POST /api/user/add-member" "POST /api/company-addon/buy" "POST /api/company-addon/cancel" \
           "POST /api/admin/licensing/organizations/x/lifecycle"; do
    a=$(code ${r% *} ${r#* }); printf '     %-48s %s\n' "$r" "$a"; [ "$a" = "401" ] || BAD=1
  done
  echo "   card gateway: LICENSING_GATEWAY=$(envv LICENSING_GATEWAY | sed 's/^$/unset (card payments off)/')"
  [ "$(envv LICENSING_GATEWAY)" = "simulated" ] && { echo "     SIMULATED gateway on a live server - card top-ups would credit wallets for free"; BAD=1; }
  echo "   pm2:"
  pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api":
        e=p["pm2_env"]; print("     default-api", e["status"], "up", int((time.time()*1000-e["pm_uptime"])/1000), "s, restarts", e.get("restart_time"))' || { echo "     pm2 not readable"; BAD=1; }
  pm2 jlist 2>/dev/null | grep -q '"name":"default-api"' && pm2 jlist 2>/dev/null | python3 -c 'import sys,json
sys.exit(0 if any(p["name"]=="default-api" and p["pm2_env"]["status"]=="online" for p in json.load(sys.stdin)) else 1)' || BAD=1
  echo "   SAFE_EXPIRY (LICENSING_SAFE_EXPIRY=$(envv LICENSING_SAFE_EXPIRY | sed 's/^$/unset = on/')) - last lines of the hourly jobs:"
  pm2 logs default-api --out --lines 400 --nostream 2>/dev/null | grep -E 'SAFE_EXPIRY would|planInactive completed|licensing lifecycle' | tail -4 | sed 's/^/     /' || true
  if pm2 logs default-api --out --lines 400 --nostream 2>/dev/null | grep -q 'CRON:- planInactive completed' && [ "$(envv LICENSING_SAFE_EXPIRY)" != "off" ]; then
    echo "     note: an old-path \"planInactive completed\" line is in the log - check its time is BEFORE this window (with SAFE_EXPIRY on it must not appear again)"
  fi
  echo "   error log (last 300 lines of default-api --err), licensing-related and crash lines:"
  local LOG; LOG=$(pm2 logs default-api --err --lines 300 --nostream 2>/dev/null | grep -iE 'licensing|billingGuard|billing guard|MCM_WALLET|MCM_LICENSING|TypeError|ReferenceError|SyntaxError|Cannot find module' || true)
  if [ -n "$LOG" ]; then
    echo "$LOG" | tail -20 | sed 's/^/     /'
    if [ "$MODE" = full ]; then BAD=1; else echo "     (shown for review: these lines may predate this window, so they do not trigger the automatic restore)"; fi
  else echo "     none"; fi
  if [ $BAD = 0 ]; then echo "   SMOKE PASSED"; else echo "   SMOKE FAILED - see the roll-back triggers below"; fi
  echo; triggers
  return $BAD
}

if [ $SMOKE = 1 ]; then
  say "post-apply smoke (read-only: HTTP probes without a session, pm2 status, error-log grep)"
  smoke; exit $?
fi

say "1. what would change in the live files"
python3 "$KIT/patch_dist.py" "$LIVE/dist" --check --diff > "$WORK/live.check" 2> "$WORK/live.err" || { cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for. Nothing was changed."; }
cat "$WORK/live.check"
GW=$(envv LICENSING_GATEWAY)
echo "   CARD GATEWAY (helpers/licensing/gateway.js): fails CLOSED - no LICENSING_GATEWAY = no card payments"
echo "     (card top-ups and card-paid charges refused: '$(node -e 'process.stdout.write(require(process.argv[1]).CARD_PAYMENTS_OFF)' "$KIT/lib/gateway.js")')"
echo "     credit-paid actions keep working; 'simulated' only when set explicitly; 'stripe' = gateway.stripe.js (installed, not selected)"
echo "     this server: LICENSING_GATEWAY=${GW:-unset} -> $(case "${GW:-}" in simulated) echo 'SIMULATED - takes no money: NEVER on production';; stripe) echo 'REAL card payments via the company Stripe';; *) echo 'card payments OFF';; esac)"
[ "${GW:-}" = "simulated" ] && echo "     WARNING: LICENSING_GATEWAY=simulated on this server credits wallets without taking money. Remove it."
echo "   (CronController: SAFE_EXPIRY - planInactive / releaseInactiveDID switch nobody off and release nothing for ANY company"
echo "    while LICENSING_SAFE_EXPIRY is unset or on; =off restores the old behaviour; licensing companies never."
echo "    AuthMiddleware: a suspended licensing company's admin may open Licensing and pay with the plan-renewal session.)"
echo "   (the 'billing route guard' lines: plan-renew, charge, upgrade-trial-plan, buy-license, revoke-license, add-member and"
echo "    company-addon buy/cancel answer 409 'Billing for this company is managed in Licensing.' for licensing companies only)"
if [ $WALLET = 1 ]; then
  echo "   --also-wallet-atomic (owner-approved 28 Oct 2026; existing wallet writers made atomic, same window, same backups):"
  python3 "$KIT/patch_wallet_atomic.py" "$LIVE/dist" --check --diff > "$WORK/wallet.check" 2> "$WORK/wallet.err" || { cat "$WORK/wallet.err" >&2; die "the wallet writers are not what patch_wallet_atomic.py was cut for. Nothing was changed."; }
  echo "   (Add Fund webhook: absolute balance -> increment; auto-recharge webhook: read-then-write -> increment; Didww x3: read-then-write -> increment)"
  cat "$WORK/wallet.check"
else
  echo "   (not included: patch_wallet_atomic.py - add --also-wallet-atomic; approved for the production window)"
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
  PATCH_STAMP="$STAMP" python3 "$KIT/patch_wallet_atomic.py" "$LIVE/dist" || { restore; die "the wallet patch failed; the licensing files were restored too. Nothing was restarted."; }
fi
restore() {
  for f in $PATCHED_FILES; do [ -f "$LIVE/dist/$f.bak-licensing-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-licensing-$STAMP" "$LIVE/dist/$f"; done
  for f in $WALLET_FILES; do [ -f "$LIVE/dist/$f.bak-licensing-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-licensing-$STAMP" "$LIVE/dist/$f"; done
  for h in $HELPERS; do
    f="$LIVE/dist/helpers/licensing/$h.js"
    if [ -f "$f.bak-licensing-$STAMP" ]; then cp -a "$f.bak-licensing-$STAMP" "$f"; else rm -f "$f"; fi
  done
}
CHECK_FILES="$PATCHED_FILES"; [ $WALLET = 1 ] && CHECK_FILES="$PATCHED_FILES $WALLET_FILES"
for f in $CHECK_FILES; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree. Restored; nothing restarted."; }; done
echo "   patched and parsing (originals kept as *.bak-licensing-$STAMP)"

pm2 restart default-api > /dev/null || { restore; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "6. is default-api up, and are the new routes there and behind sign-in? (the same as --smoke)"
PORT=$(envv PORT); PORT=${PORT:-3000}
UP=0
for _ in $(seq 1 40); do [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/company-license/list")" = "401" ] && { UP=1; break; }; sleep 1; done
sleep 4
ROUTES_OK=1; smoke apply || ROUTES_OK=0
if [ $UP = 1 ] && [ $ROUTES_OK = 1 ]; then
  say "DONE - licensing installed (stamp $STAMP)"
  echo "Next: cd $LIVE && node dist/helpers/licensing/backfill.js        # report only"
  echo "      cd $LIVE && node dist/helpers/licensing/backfill.js --apply"
  echo "Smoke again any time (read-only): bash $KIT/apply-licensing.sh --smoke"
  echo "Rollback: bash $KIT/rollback.sh $STAMP            # dry run, then --apply (restores licensing AND wallet files of this stamp)"
  exit 0
fi
echo "   default-api did not come back as expected - restoring the dist files"
restore
pm2 restart default-api > /dev/null
die "rolled back to the original dist files and restarted. The new tables remain (unused). Look at: pm2 logs default-api --err --lines 40"
