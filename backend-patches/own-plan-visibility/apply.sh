#!/usr/bin/env bash
# Apply own-plan-bypasses-status on the live API.
#
#   bash backend-patches/own-plan-visibility/apply.sh --check   # read-only preflight
#   bash backend-patches/own-plan-visibility/apply.sh           # preflight, then apply
#
# Run from this host as root. Every step is its own ssh; the script stops at the
# first failure, and the whole preflight runs before anything is written.
#
# ============================================================================
# ORDER OF OPERATIONS - THIS MATTERS MORE THAN THE PATCH
# ============================================================================
# This patch must be LIVE AND PROVEN BEFORE ANY PLAN IS DEACTIVATED. Not the
# same day, not in the same change window - before, with the proof in hand.
#
# The reason is simple. Right now every plan is status 'A', so this patch
# changes nothing anybody can see: that is exactly what makes it safe to
# deploy first. Deactivate a plan first and the damage is immediate and
# customer-facing - 79 paying companies lose the Plan, Storage and Change plan
# screens the moment the flip lands, and they stay broken until this patch is
# deployed behind them. Deploying in the safe order costs nothing; deploying in
# the other order is an outage for 79 customers with a deploy in the middle of
# it.
#
#   1. Deploy THIS patch. Nothing changes for anyone. (Steps below.)
#   2. Prove it, with a real signed-in token, on a plan you deactivate as a
#      test - ONE plan, ideally one with zero companies on it. Confirm the
#      owning customer still sees it and nobody else does. Reactivate it.
#   3. Deploy patch_default_api_storage_cron_own_plan.py (this directory, NOT
#      run by this script) and confirm the hourly storage cron logs no new
#      "Plan not found for company." failures.
#   4. Check the two open questions in the README ("Before the flip") - the
#      is_default question especially. They are data questions, not code
#      questions, and this script cannot answer them.
#   5. ONLY THEN deactivate the four legacy plans.
#
# Deactivate with the admin change-status endpoint, never the delete button:
# the Plan model is paranoid:true, so destroy() sets deleted_at and would make
# EVERY plan lookup return null for those 79 companies - renewals and invoices
# included. Deactivating and deleting are not the same act.
# ============================================================================
#
# Never rebuild default-api's dist wholesale from src on 104: that box is
# dist-only (there is no src/ on it), and other live patches exist only as
# compiled files there. Step 6 checks they survived this apply.
set -euo pipefail
MCM_PATCH_DRY='--check'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1

API_HOST=${MCM_API_HOST:-mcm-backend-new}          # never the IP - fail2ban bans it. Backend moved from 104.194.8.181 (mcm-api-new) to 104.131.68.96 on 2026-09-25
API_DIR=/var/www/prod/default-api
API_STAGE=/root/patches-staged/own-plan-visibility

ORG_ID=a894b6f1-9b23-48e7-b3be-36297753d991
API_URL=https://api2.mycountrymobile.com/api/plan/list
# Cloudflare answers 1010 to script user agents, so send a browser one.
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'

probe() {  # probe <outfile> ; prints a one-line summary, saves the body
  curl -s --max-time 25 "$API_URL" -H "User-Agent: $UA" -H "X-ORG-ID: $ORG_ID" \
    -o "$1" -w "plan/list: %{http_code} in %{time_total}s\n"
}
summarise() {
  python3 - "$1" <<'PY'
import json, sys
try:
    rows = json.load(open(sys.argv[1]))["data"]["result"]["rows"]
except Exception as e:
    print("UNREADABLE RESPONSE:", e); sys.exit(1)
bad = [p.get("plan_name") for p in rows if p.get("status") not in (None, "A")]
leaked = [p.get("plan_name") for p in rows if p.get("show_on_pricing") not in (None, 1)]
print("  rows:", len(rows), "| not status A:", bad or "none", "| hidden leaked:", leaked or "none")
print("  uuids:", ",".join(sorted(str(p.get("uuid")) for p in rows)))
sys.exit(1 if (bad or leaked or not rows) else 0)
PY
}

echo "== 0a. stage on 104 (writes only to $API_STAGE)"
ssh "$API_HOST" "mkdir -p $API_STAGE"
scp -q "$HERE/patch_default_api_own_plan_bypasses_status.py" \
       "$HERE/patch_default_api_storage_cron_own_plan.py" \
       "$HERE/tests/own-plan-visibility-test.cjs" "$API_HOST:$API_STAGE/"

echo "== 0b. preflight: anchors present in the LIVE dist (writes nothing)"
ssh "$API_HOST" "python3 $API_STAGE/patch_default_api_own_plan_bypasses_status.py $API_DIR/dist --check"

echo "== 0c. preflight: record the anonymous list BEFORE (it must not change)"
BEFORE=$(mktemp); probe "$BEFORE"; summarise "$BEFORE"
BEFORE_UUIDS=$(summarise "$BEFORE" | sed -n 's/^  uuids: //p')

echo "== 0d. preflight: other live patch markers, so we can prove we did not revert one"
OTHER_FILES="controllers/PlanController.js routers/validatorRoute.js middlewares/SignupIdentityValidationGuard.js"
VIS_BEFORE=$(ssh "$API_HOST" "grep -c plan-list-visibility $API_DIR/dist/controllers/PlanController.js || true")
LEAD_BEFORE=$(ssh "$API_HOST" "cd $API_DIR/dist && grep -l signup-lead-gate $OTHER_FILES 2>/dev/null | wc -l")
echo "  plan-list-visibility markers in PlanController.js: $VIS_BEFORE (expect 2)"
echo "  signup-lead-gate markers across $OTHER_FILES: $LEAD_BEFORE"
[ "$VIS_BEFORE" -ge 1 ] || { echo "FAIL: plan-list-visibility is not applied on this box. This patch builds directly on it - stop and investigate."; exit 1; }

if [ "$CHECK_ONLY" = "1" ]; then
  echo "== --check: preflight only, nothing was written. Re-run without --check to apply."
  rm -f "$BEFORE"; exit 0
fi

echo "== 1. dist patch (backs up what it touches as *.bak-own-plan-bypasses-status-*)"
ssh "$API_HOST" "python3 $API_STAGE/patch_default_api_own_plan_bypasses_status.py $API_DIR/dist"

echo "== 2. syntax check every touched file (any failure stops the script)"
ssh "$API_HOST" "cd $API_DIR && node --check dist/controllers/PlanController.js && echo 'ok dist/controllers/PlanController.js'"

echo "== 3. offline behaviour test against the LIVE dist, before it is reloaded"
ssh "$API_HOST" "cd $API_STAGE && node own-plan-visibility-test.cjs $API_DIR/dist"

echo "== 4. reload (zero-downtime cluster reload)"
ssh "$API_HOST" "pm2 reload default-api --update-env >/dev/null && sleep 5 && pm2 list | grep -E 'default-api'"

echo "== 5. verify: the anonymous list is byte-for-byte the same set of plans as before"
AFTER=$(mktemp); probe "$AFTER"; summarise "$AFTER"
AFTER_UUIDS=$(summarise "$AFTER" | sed -n 's/^  uuids: //p')
if [ "$BEFORE_UUIDS" = "$AFTER_UUIDS" ]; then
  echo "  confirmed: the public list is unchanged by this patch, which is the point"
else
  echo "FAIL: the anonymous plan list CHANGED. It must not."
  echo "  before: $BEFORE_UUIDS"
  echo "  after:  $AFTER_UUIDS"
  echo "  Roll back now: restore *.bak-own-plan-bypasses-status-* and pm2 reload default-api --update-env"
  rm -f "$BEFORE" "$AFTER"; exit 1
fi
rm -f "$BEFORE" "$AFTER"

echo "== 6. verify: this apply did not revert another live patch"
VIS_AFTER=$(ssh "$API_HOST" "grep -c plan-list-visibility $API_DIR/dist/controllers/PlanController.js || true")
LEAD_AFTER=$(ssh "$API_HOST" "cd $API_DIR/dist && grep -l signup-lead-gate $OTHER_FILES 2>/dev/null | wc -l")
echo "  plan-list-visibility: $VIS_BEFORE before, $VIS_AFTER after"
echo "  signup-lead-gate:     $LEAD_BEFORE before, $LEAD_AFTER after"
[ "$VIS_AFTER" -ge "$VIS_BEFORE" ] || { echo "FAIL: this apply reverted plan-list-visibility - restore from *.bak-* and treat as an incident"; exit 1; }
[ "$LEAD_AFTER" -ge "$LEAD_BEFORE" ] || { echo "FAIL: this apply reverted part of signup-lead-gate - restore from *.bak-* and treat as an incident"; exit 1; }

echo "== 7. STILL TO DO BY HAND - this script cannot prove the half that matters"
cat <<'MANUAL'
  The probe above is anonymous, so it proves only that nothing broke. It does
  NOT prove the fix works, because the fix only shows up for a signed-in caller
  on a deactivated plan - and no plan is deactivated yet.

  To actually prove it, before flipping the four legacy plans:
    a. Pick ONE plan with zero companies on it. Deactivate it via the admin
       change-status endpoint (never delete).
    b. Point a company at it on a test account, or use a real token for a
       company already on it if you have one.
    c. GET /api/plan/list with that Bearer token: the deactivated plan MUST be
       in the response.
    d. GET /api/plan/list with a DIFFERENT company's token: it must NOT be.
    e. GET /api/plan/list with no token: it must NOT be.
    f. Reactivate the test plan.
  Only when a-f pass is this CONFIRMED rather than merely DEPLOYED.
MANUAL

echo "== done. Rollback:"
echo "  on 104: restore dist/controllers/PlanController.js from its"
echo "          *.bak-own-plan-bypasses-status-* backup, then"
echo "          pm2 reload default-api --update-env"
echo "  This patch touches one file and no schema, so rollback is that single copy."
