#!/usr/bin/env bash
# Apply plan-status-active-default on the live API.
#
#   bash backend-patches/plan-status-default/apply.sh --check   # read-only preflight
#   bash backend-patches/plan-status-default/apply.sh           # preflight, then apply
#
# Run from this host as root. Every step is its own ssh; the script stops at
# the first failure, and the whole preflight runs before anything is written.
#
# ONE host, not two. default-api AND the super-admin portal's static bundle
# both live on 104.194.8.181 (ssh alias mcm-api-new). An earlier draft of this
# script sent the admin-portal half to `mcm-new` (142.93.121.121): that box is
# the PBX/Acepeak product, not a unified target - see backend-patches/HOSTS.md.
# Confirmed 18 Sep 2026 by requesting admin-unified.mycountrymobile.com with a
# pinned origin: 104 answers with <title>MyCountry Admin</title>, 142 answers
# with <title>Acepeak</title> for any Host you give it.
#
# The admin-portal half of this fix is ALREADY LIVE (the deployed bundle on 104
# carries "Plan is active" and no longer carries the old "A new plan starts
# inactive..." copy). This script therefore VERIFIES that half and does not
# rebuild it. Do not add a rebuild step here: that checkout carries unrelated
# uncommitted work and a newer add-ons screen, and a fresh build would ship all
# of it. The README's runbook says what to do if the verification ever fails.
#
# Never rebuild default-api's dist wholesale from src on 104 either - other
# live patches (signup-lead-gate) exist only as compiled files there and a
# source build silently reverts them. Step 6 checks they survived this apply.
set -euo pipefail
MCM_PATCH_DRY='--check'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1

API_HOST=mcm-api-new                             # never the IP - fail2ban bans it
API_DIR=/var/www/prod/default-api
API_STAGE=/root/patches-staged/plan-status-default

# The admin portal is served from this same box; the hostname sits behind
# Cloudflare, which answers 403 to a plain request, so the verification below
# pins the origin instead of trusting DNS.
ADMIN_HOST="$API_HOST"
# The live admin portal is served from /var/www/admin-unified/dist on 104, NOT
# /var/www/admin-portal. Both directories exist, which is how this went unnoticed:
# /var/www/admin-portal/dist holds a 13 Aug build (6 bundles, no "Plan is active",
# no "Show on the pricing page") that nothing serves. Writing there succeeds and
# changes nothing a customer or admin can see.
#
# Established by locating the bundle the live site actually returns:
#   curl --resolve admin-unified.mycountrymobile.com:443:104.194.8.181 -> index-BXc09kOr.js
#   find / -name index-BXc09kOr.js -> /var/www/admin-unified/dist/assets/
# That tree has 11 bundles, updated 18 Sep 12:15, and does carry "Plan is active",
# "Show on the pricing page" and "Included on these plans".
ADMIN_DIR=/var/www/admin-unified
ADMIN_ORIGIN_IP=104.194.8.181
ADMIN_URL=https://admin-unified.mycountrymobile.com

echo "== 0a. stage the default-api patch on 104 (writes only to $API_STAGE)"
ssh "$API_HOST" "mkdir -p $API_STAGE"
scp -q "$HERE/patch_plan_status_default.py" "$HERE/plan-status-default.sql" "$API_HOST:$API_STAGE/"

echo "== 0b. preflight: anchors, current column default, other live patches"
ssh "$API_HOST" "python3 $API_STAGE/patch_plan_status_default.py --check $API_DIR/dist"
ssh "$API_HOST" "cd $API_DIR && set -a && . ./.env && set +a && mysql -N -B -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" -e \"SELECT CONCAT('mysql server: ', VERSION()); SELECT CONCAT('plans.status is currently: ', COLUMN_TYPE, ' DEFAULT ', IFNULL(COLUMN_DEFAULT,'NULL'), ' COLLATE ', IFNULL(COLLATION_NAME,'-')) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans' AND COLUMN_NAME = 'status';\""
LEAD_GATE_FILES="middlewares/SignupIdentityValidationGuard.js routers/validatorRoute.js controllers/ValidatorController.js controllers/AuthController.js"
LEAD_GATE_BEFORE=$(ssh "$API_HOST" "cd $API_DIR/dist && grep -l signup-lead-gate $LEAD_GATE_FILES 2>/dev/null | wc -l")
echo "signup-lead-gate markers present in $LEAD_GATE_BEFORE of 4 files before this apply"
[ "$LEAD_GATE_BEFORE" = "4" ] || echo "  (note: fewer than 4 - that patch may not be applied here. Step 6 checks this apply does not REDUCE the count, which is the failure mode that matters.)"

if [ "$CHECK_ONLY" = "1" ]; then
  echo "== --check: preflight only, nothing was written. Re-run without --check to apply."
  exit 0
fi

echo "== 1. schema: plans.status DEFAULT 'A' (guarded, safe to run twice, touches no existing row)"
ssh "$API_HOST" "cd $API_DIR && set -a && . ./.env && set +a && mysql -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" < $API_STAGE/plan-status-default.sql"

echo "== 2. dist patch: model default + validator backstop (backs up what it touches)"
ssh "$API_HOST" "python3 $API_STAGE/patch_plan_status_default.py $API_DIR/dist"

echo "== 3. syntax check every touched file (any failure stops the script)"
ssh "$API_HOST" "cd $API_DIR && for f in dist/models/Plan.js dist/controllers/Admin/PlansController.js; do node --check \$f || exit 1; echo \"ok \$f\"; done"

echo "== 4. reload (zero-downtime cluster reload)"
ssh "$API_HOST" "pm2 reload default-api --update-env >/dev/null && sleep 4 && pm2 list | grep -E 'default-api'"

echo "== 5. verify: the live column default is now A"
ssh "$API_HOST" "cd $API_DIR && set -a && . ./.env && set +a && d=\$(mysql -N -B -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" -e \"SELECT IFNULL(COLUMN_DEFAULT,'NULL') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans' AND COLUMN_NAME = 'status';\") && echo \"plans.status default is now: \$d\" && [ \"\$d\" = \"A\" ]"

echo "== 6. verify: this apply did not revert another live patch"
LEAD_GATE_AFTER=$(ssh "$API_HOST" "cd $API_DIR/dist && grep -l signup-lead-gate $LEAD_GATE_FILES 2>/dev/null | wc -l")
echo "signup-lead-gate markers: $LEAD_GATE_BEFORE before, $LEAD_GATE_AFTER after"
[ "$LEAD_GATE_AFTER" -ge "$LEAD_GATE_BEFORE" ] || { echo "FAIL: this apply reverted part of the signup-lead-gate patch - treat as an incident, restore from its *.bak-signup-lead-gate-* backups"; exit 1; }

echo "== 7. verify: the public read path still answers, and only with active, for-sale plans"
body=$(mktemp)
curl -s --max-time 20 "https://api2.mycountrymobile.com/api/plan/list" \
  -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' \
  -o "$body" -w "plan/list: %{http_code} in %{time_total}s\n"
python3 - "$body" <<'PY'
import json, sys
rows = json.load(open(sys.argv[1]))["data"]["result"]["rows"]
bad_status = [p.get("plan_name") for p in rows if p.get("status") not in (None, "A")]
leaked = [p.get("plan_name") for p in rows if p.get("show_on_pricing") not in (None, 1)]
print("rows:", len(rows), "| not status A:", bad_status or "none", "| hidden leaked:", leaked or "none")
sys.exit(1 if (bad_status or leaked or not rows) else 0)
PY
rm -f "$body"

echo "== 8. verify: the deployed admin-portal bundle carries the drawer fix (already live; not rebuilt here)"
idx=$(curl -s -k --max-time 20 --resolve "admin-unified.mycountrymobile.com:443:$ADMIN_ORIGIN_IP" "$ADMIN_URL/" | grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' | head -1)
if [ -z "$idx" ]; then
  echo "WARNING: could not find the bundle URL in the deployed index.html - check $ADMIN_HOST:$ADMIN_DIR/dist by hand"
else
  if curl -s -k --max-time 60 --resolve "admin-unified.mycountrymobile.com:443:$ADMIN_ORIGIN_IP" "$ADMIN_URL$idx" | grep -q 'Plan is active'; then
    echo "confirmed: the deployed bundle ($idx) carries the fix"
  else
    echo "WARNING: 'Plan is active' is NOT in the deployed bundle ($idx) - see the README runbook, step A"
  fi
fi

echo "== done. Rollback:"
echo "  default-api: on 104, *.bak-plan-status-default-* beside each patched dist file, then pm2 reload default-api --update-env."
echo "  schema: ALTER TABLE plans MODIFY COLUMN status ENUM('A','D') NOT NULL DEFAULT 'D'; (no existing row is touched either way)"
echo "  admin-portal: not deployed by this script - it was already live. See the README runbook."
