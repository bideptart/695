#!/usr/bin/env bash
# Prove the create defect on the LIVE files, then prove the patch fixes it.
#
# WHAT THIS IS
# ------------
# It copies the live files off 181 into a scratch tree, drives the guard as it
# came off the box (the CONTROL: creating a contact centre must be refused 422),
# applies patch_queue_create_scope.py to THAT COPY, and drives it again. The
# thing under test is the artifact the patch actually produces, and the before
# run is what stops the after run proving nothing.
#
# WHAT IS REAL AND WHAT IS STUBBED
#   REAL     the live WorkdayPermissionGuard.js and callQueueRoute.js, and the
#            role half they call - constants/workdayPermissions.js and
#            helpers/permissionTree.js - copied verbatim from
#            /var/www/prod/default-api/dist on 104.194.8.181.
#   STUBBED  PermissionTreeService, CompanyPolicyService, QueueDutyScopeService,
#            AdminScopeService, and QueueModel - which is a fake COLLECTION, not
#            a fake answer: it evaluates the guard's own $or query.
#
# WHAT IT DOES NOT PROVE
# ----------------------
# Nothing here is applied to 181 and nothing is restarted. A pass is a statement
# about the code, not about the running platform. LIVE VERIFIED needs a queue
# created through the real website.
#
# NOTHING ON 181 IS WRITTEN. The only ssh is `cat`.
#
# Usage: bash backend-patches/contact-center-authz/tests/verify-queue-create-scope.sh
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH="$HERE/../patch_queue_create_scope.py"
HOST="${MCM_API_HOST:-root@104.194.8.181}"
DIST="/var/www/prod/default-api/dist"
WORK="$(mktemp -d)"
[ -n "${WORK:-}" ] && [ -d "${WORK:-}" ] || { echo "REFUSED: mktemp -d produced no directory." >&2; exit 1; }
trap 'rm -rf "$WORK"' EXIT

say () { printf '%s\n' "$*"; }
fail=0

say "======================================================================"
say "Creating a contact centre - the defect, and the fix, on the live files"
say "Source host: $HOST  ($DIST)"
say "Scratch:     $WORK"
say "======================================================================"

mkdir -p "$WORK/middlewares" "$WORK/routers" "$WORK/helpers" \
         "$WORK/constants" "$WORK/services" "$WORK/models"

say ""
say "1. Copying the live files (read-only; the only ssh is cat)"
for f in middlewares/WorkdayPermissionGuard.js routers/callQueueRoute.js \
         constants/workdayPermissions.js helpers/permissionTree.js; do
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
say "2. The box must already carry the guard this extends, or the order is wrong"
base=$(grep -c 'MCM_QUEUE_SCOPE_V2' "$WORK/middlewares/WorkdayPermissionGuard.js")
control=$(grep -c 'RequireWorkdayPermission' "$WORK/middlewares/WorkdayPermissionGuard.js")
say "   MCM_QUEUE_SCOPE_V2 in the live guard: $base   (control RequireWorkdayPermission: $control)"
if [ "$control" -eq 0 ]; then
  say "   The control found nothing either, so the count above proves NOTHING. Stop."
  exit 2
fi
if [ "$base" -eq 0 ]; then
  say "   This box does not carry MCM_QUEUE_SCOPE_V2. Run patch_queue_scope_guard.py"
  say "   first; its route table already emits the fixed mode."
  exit 2
fi
already=$(grep -c 'MCM_QUEUE_CREATE_V1' "$WORK/middlewares/WorkdayPermissionGuard.js")
say "   MCM_QUEUE_CREATE_V1 already there: $already  (0 = the defect is still live)"

say ""
say "3. THE CONTROL: drive the guard as it came off the box"
node "$HERE/harness/drive-create.cjs" "$WORK" before
[ $? -eq 0 ] || fail=1

say ""
say "4. Applying the patch to the COPY (never to 181)"
python3 "$PATCH" --root "$WORK" --apply > "$WORK/apply.log" 2>&1
applied_rc=$?
grep -E 'WRITTEN|REFUSED|ALREADY|Nothing to do' "$WORK/apply.log" | sed 's/^/   /'
if [ "$applied_rc" -ne 0 ]; then
  say "   patch exited $applied_rc"
  fail=1
fi

say ""
say "5. Both patched files parse"
for f in middlewares/WorkdayPermissionGuard.js routers/callQueueRoute.js; do
  if node --check -- "$WORK/$f" 2>/dev/null; then say "   OK   $f"; else say "   FAIL $f does not parse"; fail=1; fi
done

say ""
say "6. The route carries the new mode, and only that route"
say "   /save with required-or-create: $(grep -c 'queueMode: "required-or-create"' "$WORK/routers/callQueueRoute.js")  (wanted 1)"
[ "$(grep -c 'queueMode: "required-or-create"' "$WORK/routers/callQueueRoute.js")" -eq 1 ] || fail=1
say "   other routes still required:   $(grep -o 'queueMode: "required"' "$WORK/routers/callQueueRoute.js" | wc -l)  (a zero here would be the leak)"
[ "$(grep -o 'queueMode: \"required\"' "$WORK/routers/callQueueRoute.js" | wc -l)" -ge 1 ] || fail=1

say ""
say "7. Driving the patched guard"
node "$HERE/harness/drive-create.cjs" "$WORK" after
[ $? -eq 0 ] || fail=1

say ""
say "8. Re-running the patch changes nothing (idempotence, per file)"
python3 "$PATCH" --root "$WORK" --apply 2>&1 | grep -E 'ALREADY|Nothing to do' | sed 's/^/   /'

say ""
say "9. The rollback can put it back"
bash "$HERE/../rollback-queue-create-scope.sh" --root "$WORK" | tail -3 | sed 's/^/   /'

say ""
if [ "$fail" -eq 0 ]; then
  say "PASS - and read section 7's own caveat before calling anything CONFIRMED."
  say "Nothing was written to 181 and nothing was restarted."
  exit 0
fi
say "FAIL - see above."
exit 1
