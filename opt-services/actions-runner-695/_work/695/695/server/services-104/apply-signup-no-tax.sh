#!/usr/bin/env bash
# Sign-up stops asking Stripe Tax for a figure (for now: no tax).
#
# Why: every /api/plan/calculate-tax call answered 422 because the Stripe test
# account has no head-office address ("You must have a valid head office
# address to enable automatic tax calculation in test mode"), so onboarding
# could not start. Until tax is wanted again, the quote and the sign-up charge
# are the plan price with tax 0, and the tax calculation id is the fixed word
# NOTAX. Nothing is sent to Stripe Tax.
#
# Tax comes back by setting SIGNUP_TAX=stripe in default-api's .env and
# restarting it (NOTAX is then refused and Stripe Tax is used as before).
#
#   bash apply-signup-no-tax.sh              apply
#   bash apply-signup-no-tax.sh --rollback   put the backup back
set -euo pipefail

FILE=/var/www/prod/default-api/dist/helpers/CommonHelper.js
BACKUP=$FILE.bak-signup-no-tax-20261030
MARK=MCM_SIGNUP_NO_TAX_V1

if [[ "${1:-}" == "--rollback" ]]; then
  [[ -f "$BACKUP" ]] || { echo "No backup at $BACKUP"; exit 1; }
  cp -p "$BACKUP" "$FILE"
  pm2 restart default-api >/dev/null
  echo "Rolled back and restarted default-api."
  exit 0
fi

if grep -q "$MARK" "$FILE"; then
  echo "Already applied."
else
  cp -p "$FILE" "$BACKUP"
  python3 - "$FILE" <<'EOF'
import sys
p = sys.argv[1]
s = open(p).read()

# 1. a sign-up/charge that carries NOTAX is priced without Stripe
a1 = '''            var _a, _b;
            try {
                const stripeDetails = yield CommonHelper.getStripeDetails(company_uuid, website_uuid);'''
n1 = '''            var _a, _b;
            try {
                /* MCM_SIGNUP_NO_TAX_V1: no tax for now; set SIGNUP_TAX=stripe to turn it back on. */
                if (process.env.SIGNUP_TAX !== "stripe" && String(tax_calculation_id || "") === "NOTAX") {
                    const sub = Number((Number(actual_cost) * Number(licenses)).toFixed(2));
                    return {
                        total_cost: sub,
                        taxResponse: {
                            plan_cost: Number(Number(actual_cost).toFixed(2)),
                            sub_total: sub,
                            tax_amount: 0,
                            total_amount: sub,
                            licenses: licenses,
                            tax_percentage: 0,
                            tax_per_license: 0,
                            currency: "usd",
                            tax_calculation_id: "NOTAX",
                            tax_location: { country: "", state: "", postal_code: "", city: "", line1: "" },
                        },
                    };
                }
                const stripeDetails = yield CommonHelper.getStripeDetails(company_uuid, website_uuid);'''
if s.count(a1) != 1:
    sys.exit("getCalculatedTaxDetail is not the expected version - nothing changed.")
s = s.replace(a1, n1)

# 2. the quote answers without calling Stripe Tax
a2 = '''                const stripeDetails = yield CommonHelper.getStripeDetails(normalizedCompanyUuid || null, normalizedWebsiteUuid || null);'''
n2 = '''                if (process.env.SIGNUP_TAX !== "stripe") {
                    return {
                        plan_cost: full_plan_cost_before_proration !== null && full_plan_cost_before_proration !== void 0 ? full_plan_cost_before_proration : plan_cost,
                        per_license_cost: Number(total_cost / licenses).toFixed(2),
                        licenses,
                        sub_total: Number(total_cost).toFixed(2),
                        tax_amount: "0.00",
                        tax_percentage: "0.00",
                        total_amount: Number(total_cost).toFixed(2),
                        currency: "usd",
                        tax_calculation_id: "NOTAX",
                        tax_location: { country, state, postal_code, city, line1 },
                        discount_applied: Boolean(plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_enabled),
                        discount_amount: (plan_cost_obj === null || plan_cost_obj === void 0 ? void 0 : plan_cost_obj.discount_enabled)
                            ? Math.max(0, plan_cost_obj.original_price * licenses - total_cost).toFixed(2)
                            : "0.00",
                        total_cost: Number(Number(total_cost || 0).toFixed(2)),
                    };
                }
''' + a2
if s.count(a2) != 1:
    sys.exit("calculatePlanTax is not the expected version - nothing changed.")
s = s.replace(a2, n2)
open(p, "w").write(s)
EOF
  node -e "require('$FILE')" >/dev/null 2>&1 || node --check "$FILE"
fi
pm2 restart default-api >/dev/null
echo "Applied. default-api restarted. Try the sign-up: the tax line should read \$0.00 and the trial should start."
echo "Rollback: bash $0 --rollback"
