#!/usr/bin/env bash
# Admin scope, enforced end to end (MCM_ADMIN_SCOPE_HARDENING_V1).
#
#   1. Changing a person's extension or manager outside your scope is refused
#      (RequireInScope), like remove, restore, edit, role, suspend, reactivate
#      and sign-out already were. The permission-tree half stays as it was.
#   2. The admin People screen (admin_view: true) lists only the people a scoped
#      administrator covers, for the list and the Removed tab. The Directory
#      does not send admin_view and still lists everybody.
#   3. Nobody can widen their own reach through their settings blob: the person
#      save, the self-service setting save and Add people keep the stored
#      privileged keys; the scope route stamps granted_by/granted_at; a stored
#      scope without that stamp is not read (the role default applies).
#
#   bash server/services-104/apply-admin-scope-hardening.sh             # patch a COPY, test it, change nothing
#   bash server/services-104/apply-admin-scope-hardening.sh --apply     # back up, patch live, restart default-api, verify
#   bash server/services-104/apply-admin-scope-hardening.sh --rollback <stamp>
#
# Sessions are in the database, so the restart signs nobody out. The API is
# away for a few seconds. If default-api does not come back healthy, the files
# are restored and it is restarted again by this script.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$HERE/admin-scope-hardening"
APP=/var/www/prod/default-api
DIST="$APP/dist"
FILES=(routers/c12Route.js routers/c12UserRoute.js controllers/UserController.js controllers/AuthController.js
       services/AdminScopeService.js helpers/adminScope.js lib/blockReach.js)
HELPER=helpers/settingsPrivilege695.js
MODE="${1:-check}"

say() { printf '%s\n' "$*"; }

test_tree() {
  local tree="$1"
  for f in "${FILES[@]}" "$HELPER"; do node --check "$tree/$f"; done
  node "$PKG/test/hardening-test.cjs" "$tree"
}

healthy() {
  # A list request with no token must be refused by the running API, quickly.
  local code
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/api/user/list || true)
    if [ "$code" = "401" ]; then return 0; fi
    sleep 1
  done
  return 1
}

restore() {
  local stamp="$1"
  for f in "${FILES[@]}"; do
    if [ -f "$DIST/$f.bak-scope-hardening-$stamp" ]; then cp -p "$DIST/$f.bak-scope-hardening-$stamp" "$DIST/$f"; fi
  done
  if [ -f "$DIST/$HELPER.added-scope-hardening-$stamp" ]; then rm -f "$DIST/$HELPER" "$DIST/$HELPER.added-scope-hardening-$stamp"; fi
}

case "$MODE" in
  check|--check)
    COPY="$(mktemp -d)/dist"
    cp -a "$DIST" "$COPY"
    python3 "$PKG/patch_dist.py" "$COPY"
    test_tree "$COPY"
    rm -rf "$(dirname "$COPY")"
    say "CHECK OK - a copy patched and passed. Nothing live was changed. Run with --apply to install."
    ;;
  --apply)
    if grep -q MCM_ADMIN_SCOPE_HARDENING_V1 "$DIST/helpers/adminScope.js"; then say "Already installed."; exit 0; fi
    STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
    for f in "${FILES[@]}"; do cp -p "$DIST/$f" "$DIST/$f.bak-scope-hardening-$STAMP"; done
    [ -f "$DIST/$HELPER" ] || touch "$DIST/$HELPER.added-scope-hardening-$STAMP"
    if ! python3 "$PKG/patch_dist.py" "$DIST" || ! test_tree "$DIST"; then
      say "PATCH OR TEST FAILED - putting the files back. Nothing was restarted."
      restore "$STAMP"
      exit 1
    fi
    pm2 restart default-api >/dev/null
    if healthy; then
      say "INSTALLED $STAMP - default-api is up and refusing an unsigned list request (401)."
      say "Undo: bash $HERE/apply-admin-scope-hardening.sh --rollback $STAMP"
    else
      say "default-api did not come back healthy - restoring $STAMP and restarting."
      restore "$STAMP"
      pm2 restart default-api >/dev/null
      healthy && say "Restored and healthy." || say "STILL NOT HEALTHY - check: pm2 logs default-api"
      exit 1
    fi
    ;;
  --rollback)
    STAMP="${2:?give the stamp printed by --apply}"
    restore "$STAMP"
    pm2 restart default-api >/dev/null
    healthy && say "Rolled back $STAMP and healthy." || { say "Rolled back, but not healthy - check: pm2 logs default-api"; exit 1; }
    ;;
  *)
    say "usage: $0 [--check | --apply | --rollback <stamp>]"; exit 2 ;;
esac
