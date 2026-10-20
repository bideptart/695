#!/usr/bin/env bash
# Identities, proofs and supporting documents kept on 695 and reviewed by the
# company's admins - no number supplier, no supplier key.
#
#   bash server/services-104/apply-identity-local.sh            # check only, changes nothing
#   bash server/services-104/apply-identity-local.sh --apply
#   bash server/services-104/apply-identity-local.sh --rollback <stamp>
#
# WHY: every identity call went to wholesale-api.mycountrymobile.com first, which
# refuses 695's key, so no identity, proof or supporting document could be saved
# and "Add New" had no document types. The owner chose (20 Oct 2026): keep them
# on 695 only; admins mark them Verified or Rejected. See
# identity-local/IdentityLocalController.js for what each route now does.
#
# WHAT IT TOUCHES (default-api only):
#   + dist/controllers/Identity/IdentityLocalController.js   (new file)
#   ~ dist/routers/IdentityRoute.js                          (local routes put first)
#   The old IdentityController is not changed. Addresses and number assignment
#   still use it. No database change: identities.status_identity and
#   identity_proofs already exist.
# --apply backs up the router, installs, restarts default-api (a few seconds;
# sessions live in the database, nobody is signed out), checks it is healthy,
# and puts the old router back by itself if it is not.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/identity-local"
APP=/var/www/prod/default-api
ROUTER=$APP/dist/routers/IdentityRoute.js
CONTROLLER=$APP/dist/controllers/Identity/IdentityLocalController.js
MARK=MCM_IDENTITY_LOCAL_V1
MODE="${1:---check}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK=$(mktemp -d /tmp/identity-local.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

say() { printf '%s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

healthy() {
  local code
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/api/user/list || true)
    if [ "$code" = "401" ]; then return 0; fi
    sleep 1
  done
  return 1
}

case "$MODE" in
  --rollback)
    want="${2:-}"; [ -n "$want" ] || die "give the stamp: --rollback <stamp>"
    [ -f "$ROUTER.bak-identitylocal-$want" ] || die "no backup $ROUTER.bak-identitylocal-$want"
    cp -a "$ROUTER.bak-identitylocal-$want" "$ROUTER"
    rm -f "$CONTROLLER"
    pm2 restart default-api >/dev/null
    healthy && say "Rolled back $want and healthy." || { say "Rolled back, but not healthy - check: pm2 logs default-api"; exit 1; }
    exit 0 ;;
  --check | --apply) ;;
  *) die "unknown option $MODE (use --check, --apply or --rollback <stamp>)" ;;
esac

[ -f "$ROUTER" ] || die "$ROUTER not found"
if grep -qF "$MARK" "$ROUTER" && [ -f "$CONTROLLER" ]; then
  say "default-api: already applied ($MARK)"
  exit 0
fi

say "=== 1. building and testing copies (nothing live is touched) ==="
cp -a "$ROUTER" "$WORK/IdentityRoute.js"
python3 "$KIT/patch_identity_route.py" "$WORK/IdentityRoute.js"
node --check "$WORK/IdentityRoute.js" || die "patched router does not parse - nothing changed"
node --check "$KIT/IdentityLocalController.js" || die "controller does not parse - nothing changed"
node --test "$KIT/identity-local.test.cjs" >"$WORK/test.log" 2>&1 || { cat "$WORK/test.log"; die "checks FAILED - nothing changed"; }
say "  checks: $(grep -E '^# pass' "$WORK/test.log") $(grep -E '^# fail' "$WORK/test.log")"
for model in Identity/IdentityModel Identity/IdentityProofModel Identity/IdentityAddressModel DIDNumber; do
  [ -f "$APP/dist/models/$model.js" ] || die "model $model is missing - nothing changed"
done
for dep in helpers/exposureStore.js services/RoleResolverService.js helpers/roleGuard.js middlewares/RoleGuard.js; do
  [ -f "$APP/dist/$dep" ] || die "$dep is missing - nothing changed"
done
say "  the models and checks it uses are all there"

if [ "$MODE" = "--check" ]; then
  say ""
  say "Check only. Nothing changed. To install: $0 --apply"
  exit 0
fi

say "=== 2. installing ==="
cp -a "$ROUTER" "$ROUTER.bak-identitylocal-$STAMP"
install -m 644 "$KIT/IdentityLocalController.js" "$CONTROLLER"
install -m "$(stat -c %a "$ROUTER")" "$WORK/IdentityRoute.js" "$ROUTER"
say "  installed; router backup $ROUTER.bak-identitylocal-$STAMP"

say "=== 3. restarting default-api (a few seconds) ==="
pm2 restart default-api >/dev/null
if healthy && [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/api/identity/review)" = "401" ]; then
  say "  healthy; the new review route answers (401 without a sign-in, as it should)."
else
  say "  default-api did not come back healthy - restoring and restarting."
  cp -a "$ROUTER.bak-identitylocal-$STAMP" "$ROUTER"
  rm -f "$CONTROLLER"
  pm2 restart default-api >/dev/null
  healthy && die "restored $STAMP and healthy; the change is NOT in" || die "STILL NOT HEALTHY - check: pm2 logs default-api"
fi
say ""
say "Done ($STAMP). Numbers > Identities & addresses > Add identity: document types load,"
say "Add New works, the identity saves as Waiting for review; an admin can Verify or Reject it."
say "To back out: $0 --rollback $STAMP"
