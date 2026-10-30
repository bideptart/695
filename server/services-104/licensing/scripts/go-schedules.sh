#!/usr/bin/env bash
# Switches on the plan-expiry LIFECYCLE schedule (00:20 UTC) and its e-mailed notices.
#   bash server/services-104/licensing/scripts/go-schedules.sh                  # DRY RUN: prints the expiry report, changes nothing
#   bash server/services-104/licensing/scripts/go-schedules.sh --go             # lifecycle + notices
#   bash server/services-104/licensing/scripts/go-schedules.sh --go --with-renewals   # also the RENEWAL schedule (charges!)
# Order: gate (live calls 0, twice, 2 min apart) -> read-only expiry report (printed) ->
# .env lines appended WITH a leading newline -> plain pm2 restart (never --update-env) -> smoke.
# Back out: set the lines to off, plain restart.
set -uo pipefail
KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
ENVF="$LIVE/.env"
GO=0; RENEW=0
for a in "$@"; do case "$a" in --go) GO=1 ;; --with-renewals) RENEW=1 ;; *) echo "STOPPING: unknown argument '$a'." >&2; exit 2 ;; esac; done
say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
envv() { { grep -E "^$1=" "$ENVF" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
calls() { docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | grep -oE '^[0-9]+' | head -1; }
setv() { # name value: replace an existing line, else append with a leading newline
  if grep -qE "^$1=" "$ENVF"; then sed -i -E "s/^$1=.*/$1=$2/" "$ENVF"; else printf '\n%s=%s\n' "$1" "$2" >> "$ENVF"; fi
  [ "$(envv "$1")" = "$2" ] || die "$1 did not read back from $ENVF"
}
[ -f "$LIVE/dist/helpers/licensing/expiryReport.js" ] || die "the licensing kit is not installed"

say "0. what this will do"
echo "   LICENSING_LIFECYCLE_CRON=on   daily 00:20 UTC: moves LICENSING companies through past due / restricted / suspended / closed"
echo "   LICENSING_NOTICES_EMAIL=on    e-mails the owner and location admins (-7/-3/-1, past due 0/3/7, restricted daily, suspended, final notice)"
echo "   The lifecycle only acts on companies with a licensing subscription. It never switches a user off and never"
echo "   releases a number unless LICENSING_RELEASE_NUMBERS=on (not set here). The OLD hourly jobs stay under SAFE_EXPIRY"
echo "   (LICENSING_SAFE_EXPIRY=$(envv LICENSING_SAFE_EXPIRY | sed 's/^$/unset = on/')): companies they already expired have no user deactivated by them."
if [ $RENEW = 1 ]; then
  echo "   LICENSING_RENEWAL_CRON=on     daily 00:15 UTC: CHARGES renewals (credits, or the CARD when the payer is card;"
  echo "                                 card needs LICENSING_GATEWAY=stripe, now: $(envv LICENSING_GATEWAY | sed 's/^$/unset/'))"
else
  echo "   renewal schedule stays OFF (add --with-renewals; it charges cards and needs LICENSING_GATEWAY=stripe)"
fi
[ "$(envv LICENSING_SAFE_EXPIRY)" = "off" ] && die "LICENSING_SAFE_EXPIRY=off: the old jobs would deactivate users. Remove that line first."

say "1. the expiry report (read only)"
( cd "$LIVE" && node dist/helpers/licensing/expiryReport.js ) || die "the expiry report failed. Nothing was changed."

[ $GO = 1 ] || { echo; echo "DRY RUN - nothing was changed. Run again with --go."; exit 0; }
if [ $RENEW = 1 ] && [ "$(envv LICENSING_GATEWAY)" != "stripe" ]; then
  echo "   NOTE: LICENSING_GATEWAY is not stripe - card-paid renewals will be refused (not charged, not past due); credit-paid ones are taken."
fi

say "2. gate: live calls must be 0, twice, two minutes apart"
c1=$(calls); echo "   first:  ${c1:-unknown}"; [ "${c1:-x}" = "0" ] || die "live calls are not 0."
sleep 125
c2=$(calls); echo "   second: ${c2:-unknown}"; [ "${c2:-x}" = "0" ] || die "live calls are not 0 on the second check."

say "3. .env"
cp -a "$ENVF" "$ENVF.bak-schedules-$(date -u +%Y%m%dT%H%M%SZ)" || die "could not back up .env"
setv LICENSING_LIFECYCLE_CRON on
setv LICENSING_NOTICES_EMAIL on
[ $RENEW = 1 ] && setv LICENSING_RENEWAL_CRON on
echo "   written (.env backed up beside it)"

say "4. plain restart and smoke"
pm2 restart default-api > /dev/null || die "pm2 could not restart default-api"
bash "$KIT/apply-licensing.sh" --smoke || die "smoke failed. Back out: set the lines to off in $ENVF and pm2 restart default-api"
say "DONE - first lifecycle run tonight 00:20 UTC. Check: pm2 logs default-api --out | grep -E 'licensing (lifecycle|notices)'"
