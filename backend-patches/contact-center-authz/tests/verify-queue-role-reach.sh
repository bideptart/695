#!/usr/bin/env bash
# Prove SUB-ADMIN is locked out on the LIVE files, then prove the patch lets it in.
#
# Copies the live files off 181 into a scratch tree, drives every role the users
# table actually holds (the CONTROL: SUB-ADMIN must be refused, ADMIN and
# MANAGER must pass, AGENT must be refused), applies
# patch_queue_role_reach.py to THAT COPY, and drives them again.
#
# WHAT IS REAL AND WHAT IS STUBBED
#   REAL     the live WorkdayPermissionGuard.js and the role half it calls -
#            constants/workdayPermissions.js and helpers/permissionTree.js -
#            copied verbatim from /var/www/prod/default-api/dist on
#            104.194.8.181.
#   STUBBED  PermissionTreeService, CompanyPolicyService, QueueDutyScopeService,
#            AdminScopeService, and QueueModel, which is a fake COLLECTION.
#
# Nothing here is applied to 181 and nothing restarted. NOTHING ON 181 IS
# WRITTEN: the only ssh is `cat`.
#
# Usage: bash backend-patches/contact-center-authz/tests/verify-queue-role-reach.sh
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH="$HERE/../patch_queue_role_reach.py"
HOST="${MCM_API_HOST:-root@104.194.8.181}"
DIST="/var/www/prod/default-api/dist"
WORK="$(mktemp -d)"
[ -n "${WORK:-}" ] && [ -d "${WORK:-}" ] || { echo "REFUSED: mktemp -d produced no directory." >&2; exit 1; }
trap 'rm -rf "$WORK"' EXIT

say () { printf '%s\n' "$*"; }
fail=0

say "======================================================================"
say "Which roles reach a contact centre - on the live files"
say "Source host: $HOST  ($DIST)"
say "Scratch:     $WORK"
say "======================================================================"

mkdir -p "$WORK/middlewares" "$WORK/helpers" "$WORK/constants" "$WORK/services" "$WORK/models"

say ""
say "1. Copying the live files (read-only; the only ssh is cat)"
for f in middlewares/WorkdayPermissionGuard.js constants/workdayPermissions.js helpers/permissionTree.js; do
  if ! ssh -o BatchMode=yes "$HOST" "cat $DIST/$f" > "$WORK/$f" 2>/dev/null; then
    say "   COULD NOT READ $f from $HOST. Nothing tested."
    exit 2
  fi
  say "   got $f ($(wc -c < "$WORK/$f") bytes)"
done

cp "$HERE/harness/PermissionTreeService.js"  "$WORK/services/"
cp "$HERE/harness/CompanyPolicyService.js"   "$WORK/services/"
cp "$HERE/harness/QueueDutyScopeService.js"  "$WORK/services/"
cp "$HERE/harness/AdminScopeService.js"      "$WORK/services/"
cp "$HERE/harness/QueueModel.js"             "$WORK/models/"

say ""
say "2. The box must already carry the guard this extends"
base=$(grep -c 'MCM_QUEUE_SCOPE_V2' "$WORK/middlewares/WorkdayPermissionGuard.js")
control=$(grep -c 'RequireWorkdayPermission' "$WORK/middlewares/WorkdayPermissionGuard.js")
say "   MCM_QUEUE_SCOPE_V2: $base   (control RequireWorkdayPermission: $control)"
[ "$control" -gt 0 ] || { say "   The control found nothing either. Stop."; exit 2; }
[ "$base" -gt 0 ] || { say "   Run patch_queue_scope_guard.py first."; exit 2; }
say "   MCM_QUEUE_REACH_V1 already there: $(grep -c 'MCM_QUEUE_REACH_V1' "$WORK/middlewares/WorkdayPermissionGuard.js")  (0 = the defect is still live)"

say ""
say "3. THE CONTROL: the roles as the live guard answers them today"
node "$HERE/harness/drive-roles.cjs" "$WORK" before || fail=1

say ""
say "4. Applying the patch to the COPY (never to 181)"
python3 "$PATCH" --root "$WORK" --apply 2>&1 | grep -E 'WRITTEN|REFUSED|ALREADY' | sed 's/^/   /'

say ""
say "5. It parses"
if node --check -- "$WORK/middlewares/WorkdayPermissionGuard.js" 2>/dev/null; then
  say "   OK   middlewares/WorkdayPermissionGuard.js"
else
  say "   FAIL it does not parse"; fail=1
fi

say ""
say "6. Driving the patched guard"
node "$HERE/harness/drive-roles.cjs" "$WORK" after || fail=1

say ""
say "7. Re-running the patch changes nothing"
python3 "$PATCH" --root "$WORK" --apply 2>&1 | grep -E 'ALREADY|Nothing to do' | sed 's/^/   /'

say ""
say "8. The rollback can put it back"
bash "$HERE/../rollback-queue-role-reach.sh" --root "$WORK" | tail -3 | sed 's/^/   /'

say ""
if [ "$fail" -eq 0 ]; then
  say "PASS - this is a statement about the code, not about the running platform."
  say "Nothing was written to 181 and nothing was restarted."
  exit 0
fi
say "FAIL - see above."
exit 1
