#!/usr/bin/env bash
# Licensing card payments through Stripe, TEST MODE ONLY.
#   bash server/services-104/licensing/scripts/go-stripe-test.sh        # DRY RUN: reports the Stripe mode, changes nothing
#   bash server/services-104/licensing/scripts/go-stripe-test.sh --go   # sets LICENSING_GATEWAY=stripe, plain restart, smoke
# Refuses unless EVERY licensing company resolves to Stripe TEST mode
# (helpers/licensing/stripeModeReport.js -> stripeModeStore.paymentFor, read only, no keys).
# Then: top up $5 with the test card 4242 4242 4242 4242 as an owner (contract §6b checklist).
# Back out: change the line to LICENSING_GATEWAY=disabled, plain pm2 restart default-api.
set -uo pipefail
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
ENVF="$LIVE/.env"
GO=0
for a in "$@"; do case "$a" in --go) GO=1 ;; *) echo "STOPPING: unknown argument '$a'." >&2; exit 2 ;; esac; done
say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
envv() { { grep -E "^$1=" "$ENVF" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
[ -f "$LIVE/dist/helpers/licensing/gateway.stripe.js" ] || die "gateway.stripe.js is not installed yet (run apply-licensing.sh --apply first)."
[ -f "$LIVE/dist/helpers/licensing/stripeModeReport.js" ] || die "stripeModeReport.js is not installed yet."

say "1. Stripe mode of the licensing companies (read only)"
( cd "$LIVE" && node dist/helpers/licensing/stripeModeReport.js ); RC=$?
CUR=$(envv LICENSING_GATEWAY); echo "   LICENSING_GATEWAY now: ${CUR:-unset (card payments off)}"
[ $RC = 0 ] || die "not every licensing company is in Stripe TEST mode (exit $RC). LICENSING_GATEWAY was NOT changed. Switch them to test in Super Admin › Stripe modes first."
[ "$CUR" = "stripe" ] && { echo "   already stripe - nothing to change"; exit 0; }
[ $GO = 1 ] || { echo; echo "DRY RUN - all TEST. Run again with --go to set LICENSING_GATEWAY=stripe."; exit 0; }

say "2. set LICENSING_GATEWAY=stripe"
cp -a "$ENVF" "$ENVF.bak-gateway-$(date -u +%Y%m%dT%H%M%SZ)" || die "could not back up .env"
if grep -qE '^LICENSING_GATEWAY=' "$ENVF"; then
  sed -i -E 's/^LICENSING_GATEWAY=.*/LICENSING_GATEWAY=stripe/' "$ENVF"
else
  printf '\nLICENSING_GATEWAY=stripe\n' >> "$ENVF"
fi
[ "$(envv LICENSING_GATEWAY)" = "stripe" ] || die "the setting did not read back"
echo "   written (.env backed up beside it)"

say "3. plain restart and smoke"
pm2 restart default-api > /dev/null || die "pm2 could not restart default-api"
bash "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/apply-licensing.sh" --smoke || die "smoke failed. Back out: LICENSING_GATEWAY=disabled in $ENVF, pm2 restart default-api"
say "DONE - card payments go through Stripe TEST mode. Follow the test-card checklist in docs/LICENSING-CONTRACT.md §6b."
