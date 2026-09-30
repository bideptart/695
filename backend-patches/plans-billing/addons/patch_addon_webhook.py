#!/usr/bin/env python3
"""Teach the compiled payment webhook about add-on purchases.

    python3 patch_addon_webhook.py <in: PaymentController.js> [<out>]

Reads the compiled file, writes the patched text to <out> (default: in place).
Idempotent: refuses to patch twice. Three edits, each anchored on text that
must occur exactly once:
  1. require the CompanyAddon model and the catalogue next to the Card model;
  2. add 'buy_addon' to the trigger list that already carries 'buy_license';
  3. insert the addon_renew and buy_addon branches between the buy_license branch and the
     did_renew branch that follows it - a copy of buy_license's shape: one
     row-locked transaction, idempotent on the intent id, the add-on recorded,
     the plan-features switch flipped where the add-on has one, one ledger row.
"""
import re
import sys

src_path = sys.argv[1]
out_path = sys.argv[2] if len(sys.argv) > 2 else src_path
src = open(src_path, encoding="utf-8").read()
if "'buy_addon'" in src:
    print("PaymentController.js: already patched, nothing to do")
    sys.exit(0)

REQ_ANCHOR = 'const Card_1 = __importDefault(require("../../models/Card"));'
TRIG_ANCHOR = "'did_purchase', 'buy_license', 'plan_renew', 'did_renew']"
for a in (REQ_ANCHOR, TRIG_ANCHOR):
    if src.count(a) != 1:
        print("anchor not found exactly once: " + a)
        sys.exit(2)

src = src.replace(REQ_ANCHOR, REQ_ANCHOR
    + '\nconst CompanyAddon_1 = __importDefault(require("../../models/CompanyAddon"));'
    + '\nconst AddonCatalogue_1 = require("../../helpers/AddonCatalogue");')
src = src.replace(TRIG_ANCHOR, "'did_purchase', 'buy_license', 'plan_renew', 'did_renew', 'buy_addon', 'addon_renew']")

# The did_renew branch that FOLLOWS buy_license.
buy_lic = src.find("triggered_by) === 'buy_license') {")
if buy_lic < 0:
    print("buy_license branch not found")
    sys.exit(2)
m = re.compile(r"^( *)else if \(\(\(_\d+ = paymentIntent\.metadata\) === null \|\| _\d+ === void 0 \? void 0 : _\d+\.triggered_by\) === 'did_renew'\) \{$", re.M)
hits = [h for h in m.finditer(src) if h.start() > buy_lic]
if len(hits) != 1:
    print("expected exactly one did_renew branch after buy_license, found %d" % len(hits))
    sys.exit(2)
hit = hits[0]
indent = hit.group(1)

BRANCH = r"""
else if ((paymentIntent.metadata || {}).triggered_by === 'addon_renew') {
    /* Add-on renewal (helpers/AddonRenewal, from the plan renewal cron). One
       ledger row, and the entitlement switches put back - the plan renewal
       has just reset companies.plan_features to the plan's own tree. */
    const tx = yield database_1.sequelize.transaction();
    try {
        const lockedCompany = yield Company_1.default.findOne({
            where: { uuid: company.uuid },
            transaction: tx,
            lock: tx.LOCK.UPDATE,
        });
        const billingAlreadyProcessed = yield Billing_1.default.findOne({
            where: { charge_token: paymentIntent.id, status: paymentStatus },
            transaction: tx,
            lock: tx.LOCK.UPDATE,
        });
        if (billingAlreadyProcessed) {
            notification_message = null;
            skipDefaultBillingCreate = true;
            yield tx.rollback();
        }
        else {
            const renewMeta = paymentIntent.metadata || {};
            let renewUuids = [];
            let renewLines = [];
            try { renewUuids = JSON.parse(renewMeta.addon_uuids || '[]'); } catch (e) { renewUuids = []; }
            try { renewLines = JSON.parse(renewMeta.addon_lines || '[]'); } catch (e) { renewLines = []; }
            if (renewUuids.length) {
                const heldRows = yield CompanyAddon_1.default.findAll({ where: { uuid: renewUuids }, transaction: tx });
                let tree = lockedCompany === null || lockedCompany === void 0 ? void 0 : lockedCompany.plan_features;
                let changed = false;
                for (const held of heldRows) {
                    const def = AddonCatalogue_1.findAddon(held.addon_id);
                    if (def && def.entitlement_key) {
                        tree = AddonCatalogue_1.setDeep(tree, def.entitlement_key, true);
                        changed = true;
                    }
                }
                if (changed) {
                    yield Company_1.default.update({ plan_features: tree }, { where: { uuid: company.uuid }, transaction: tx });
                }
            }
            let renewTaxDetail = {};
            try { renewTaxDetail = JSON.parse(renewMeta.tax_detail || '{}'); } catch (e) { renewTaxDetail = {}; }
            billingPayload = {
                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                company_uuid: company.uuid,
                type: 'Add-on Purchase',
                mode: 'Credit Card',
                desc: `Add-on renewal: ${renewMeta.addon_summary || ''}`.slice(0, 250),
                amount: renewMeta.actual_cost,
                total_amount: amount,
                payment_method_id: paymentMethodId,
                paid_date: today,
                last_four_digit: last4,
                brand: brand,
                status: paymentStatus,
                total_license: Number(renewMeta.qty_total) || 0,
                purchase_detail: { addon_uuids: renewUuids, months: Number(renewMeta.months) || 1, lines: renewLines },
                ip_address: renewMeta.ip_address,
                user_agent: renewMeta.user_agent,
                tax_calculation_id: renewMeta.tax_calculation_id || null,
                tax_amount: renewMeta.tax_amount,
                tax_percentage: renewMeta.tax_percentage,
                tax_detail: renewTaxDetail,
                charge_token: paymentIntent.id,
            };
            yield Billing_1.default.create(billingPayload, { transaction: tx });
            skipDefaultBillingCreate = true;
            yield tx.commit();
        }
    }
    catch (error) {
        yield tx.rollback().catch(() => null);
        throw error;
    }
}
else if ((paymentIntent.metadata || {}).triggered_by === 'buy_addon') {
    /* Add-on purchase (backend-patches/plans-billing/addons). Same shape as
       buy_license above: row-locked, idempotent on the intent id. */
    const tx = yield database_1.sequelize.transaction();
    try {
        const lockedCompany = yield Company_1.default.findOne({
            where: { uuid: company.uuid },
            transaction: tx,
            lock: tx.LOCK.UPDATE,
        });
        const billingAlreadyProcessed = yield Billing_1.default.findOne({
            where: { charge_token: paymentIntent.id, status: paymentStatus },
            transaction: tx,
            lock: tx.LOCK.UPDATE,
        });
        if (billingAlreadyProcessed) {
            notification_message = null;
            skipDefaultBillingCreate = true;
            yield tx.rollback();
        }
        else {
            const addonMeta = paymentIntent.metadata || {};
            const addonDef = AddonCatalogue_1.findAddon(addonMeta.addon_id);
            const addonRow = AddonCatalogue_1.recordShape(addonMeta, company.uuid, user === null || user === void 0 ? void 0 : user.uuid, paymentIntent.id, today);
            let addonUuid = null;
            if (addonRow) {
                const createdAddon = yield CompanyAddon_1.default.create(addonRow, { transaction: tx });
                addonUuid = (createdAddon && createdAddon.uuid) || null;
                const patchedFeatures = AddonCatalogue_1.entitlementPatch(lockedCompany === null || lockedCompany === void 0 ? void 0 : lockedCompany.plan_features, addonDef);
                if (patchedFeatures) {
                    yield Company_1.default.update({ plan_features: patchedFeatures }, { where: { uuid: company.uuid }, transaction: tx });
                }
            }
            let addonTaxDetail = {};
            try {
                addonTaxDetail = JSON.parse(addonMeta.tax_detail || '{}');
            }
            catch (e) {
                addonTaxDetail = {};
            }
            billingPayload = {
                bill_no: yield CommonHelper_1.default.generateUniqueTimeString(),
                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                company_uuid: company.uuid,
                type: 'Add-on Purchase',
                mode: 'Credit Card',
                desc: `Add-on: ${addonMeta.addon_name || addonMeta.addon_id} x ${addonMeta.qty}`,
                amount: addonMeta.actual_cost,
                total_amount: amount,
                payment_method_id: paymentMethodId,
                paid_date: today,
                last_four_digit: last4,
                brand: brand,
                status: paymentStatus,
                total_license: Number(addonMeta.qty) || 0,
                purchase_detail: {
                    addon_id: addonMeta.addon_id,
                    addon_uuid: addonUuid,
                    qty: Number(addonMeta.qty) || 0,
                    unit_price: addonMeta.unit_price,
                    monthly_price: addonMeta.monthly_price,
                    setup_fee: addonMeta.setup_fee,
                    prorated_unit: addonMeta.actual_cost,
                    entitlement_key: addonMeta.entitlement_key || null,
                },
                ip_address: addonMeta.ip_address,
                user_agent: addonMeta.user_agent,
                tax_calculation_id: addonMeta.tax_calculation_id,
                tax_amount: addonMeta.tax_amount,
                tax_percentage: addonMeta.tax_percentage,
                tax_detail: addonTaxDetail,
                charge_token: paymentIntent.id,
            };
            yield Billing_1.default.create(billingPayload, { transaction: tx });
            skipDefaultBillingCreate = true;
            yield tx.commit();
        }
    }
    catch (error) {
        yield tx.rollback().catch(() => null);
        throw error;
    }
}
""".strip("\n")
branch = "\n".join(indent + line if line else line for line in BRANCH.split("\n")) + "\n"
src = src[:hit.start()] + branch + src[hit.start():]
open(out_path, "w", encoding="utf-8").write(src)
print("PaymentController.js: buy_addon branch inserted -> " + out_path)
