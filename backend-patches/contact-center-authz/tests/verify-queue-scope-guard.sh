#!/usr/bin/env bash
# Drive the PATCHED WorkdayPermissionGuard.js and prove the cross-queue pair.
#
# WHAT THIS IS
# ------------
# Not a code read and not a parse check. It copies the live files off 181 into
# a scratch tree, runs patch_queue_scope_guard.py --apply against THAT COPY,
# and then loads the patched middleware and drives it with fabricated requests.
# The thing under test is the artifact the patch actually produces.
#
# WHAT IS REAL AND WHAT IS STUBBED, stated so nobody over-reads the result:
#   REAL     the patched WorkdayPermissionGuard.js, and the role half it calls -
#            constants/workdayPermissions.js and helpers/permissionTree.js,
#            copied verbatim from /var/www/prod/default-api/dist on 181.
#   STUBBED  PermissionTreeService (resolves the role), CompanyPolicyService
#            (no duty lock), and QueueModel - which is a fake COLLECTION, not a
#            fake answer: it stores documents in both stored shapes and
#            evaluates the guard's own $or query against them.
#
# WHAT IT DOES NOT PROVE
# ----------------------
# Nothing here has been applied to 181 and nothing has been restarted. A 403
# from this harness is a 403 from the code; it is not a 403 from the running
# platform. The live pair still needs two real queue calls and is not fired.
#
# NOTHING ON 181 IS WRITTEN. The only ssh is `cat`.
#
# Usage: bash backend-patches/contact-center-authz/tests/verify-queue-scope-guard.sh
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH="$HERE/../patch_queue_scope_guard.py"
HOST="${MCM_API_HOST:-root@104.194.8.181}"
DIST="/var/www/prod/default-api/dist"
WORK="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${WORK:-}" ] && [ -d "${WORK:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
trap 'rm -rf "$WORK"' EXIT

say () { printf '%s\n' "$*"; }
fail=0

say "======================================================================"
say "Queue-scope guard - behavioural check against the PATCHED artifact"
say "Source host: $HOST  ($DIST)"
say "Scratch:     $WORK"
say "======================================================================"

mkdir -p "$WORK/middlewares" "$WORK/routers/TenantRouter" "$WORK/helpers" \
         "$WORK/constants" "$WORK/services" "$WORK/models"

say ""
say "1. Copying the live files (read-only; the only ssh is cat)"
for f in middlewares/WorkdayPermissionGuard.js routers/callQueueRoute.js \
         routers/tenantRoute.js routers/TenantRouter/tenantQueueAlerts.js \
         routers/campaignRoute.js constants/workdayPermissions.js \
         helpers/permissionTree.js; do
  if ! ssh -o BatchMode=yes "$HOST" "cat $DIST/$f" > "$WORK/$f" 2>/dev/null; then
    say "   COULD NOT READ $f from $HOST. Nothing tested."
    exit 2
  fi
  say "   got $f ($(wc -c < "$WORK/$f") bytes)"
done

say ""
say "2. A control on the copy itself: the UNPATCHED guard must NOT know about queues"
before=$(grep -c 'MCM_QUEUE_SCOPE' "$WORK/middlewares/WorkdayPermissionGuard.js")
control=$(grep -c 'RequireWorkdayPermission' "$WORK/middlewares/WorkdayPermissionGuard.js")
say "   MCM_QUEUE_SCOPE in the live guard: $before   (control RequireWorkdayPermission: $control)"
if [ "$before" -ne 0 ]; then
  say "   UNEXPECTED: the live guard already carries the marker. Stop and look."
  fail=1
fi
if [ "$control" -eq 0 ]; then
  say "   The control found nothing either, so the zero above proves NOTHING. Stop."
  exit 2
fi

say ""
say "3. Applying the patch to the COPY (never to 181)"
python3 "$PATCH" --root "$WORK" --apply > "$WORK/apply.log" 2>&1
applied_rc=$?
grep -E 'WRITTEN|REFUSED|NO CHANGE|ALREADY APPLIED' "$WORK/apply.log" | sed 's/^/   /'
if [ "$applied_rc" -ne 0 ]; then
  say "   patch exited $applied_rc"
  fail=1
fi

say ""
say "4. Every patched file parses"
for f in constants/workdayPermissions.js middlewares/WorkdayPermissionGuard.js \
         routers/callQueueRoute.js routers/tenantRoute.js \
         routers/TenantRouter/tenantQueueAlerts.js routers/campaignRoute.js; do
  if node --check -- "$WORK/$f" 2>/dev/null; then
    say "   OK   $f"
  else
    say "   FAIL $f does not parse"
    fail=1
  fi
done

say ""
say "5. The three keys are declared BEFORE any route uses them"
for key in queue.view queue.configure workforce.decide; do
  n=$(grep -c "WORKDAY_KEYS.push(\"$key\")" "$WORK/constants/workdayPermissions.js")
  say "   $key declared: $n"
  [ "$n" -eq 1 ] || fail=1
done
say "   control - a key that was always there: $(grep -c '"duty.own"' "$WORK/constants/workdayPermissions.js")"
say "   control - an invented key:             $(grep -c 'zz.invented.key' "$WORK/constants/workdayPermissions.js")"

cp "$HERE/harness/PermissionTreeService.js" "$WORK/services/"
cp "$HERE/harness/CompanyPolicyService.js"  "$WORK/services/"
cp "$HERE/harness/QueueModel.js"            "$WORK/models/"

say ""
say "6. Driving the patched guard"
node "$HERE/harness/drive.cjs" "$WORK"
drive_rc=$?
[ "$drive_rc" -eq 0 ] || fail=1

say ""
if [ "$fail" -eq 0 ]; then
  say "PASS - and read section 6's own caveat before calling anything CONFIRMED."
  say "Nothing was written to 181 and nothing was restarted."
  exit 0
fi
say "FAIL - see above."
exit 1
