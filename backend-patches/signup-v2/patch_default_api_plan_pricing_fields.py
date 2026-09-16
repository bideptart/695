#!/usr/bin/env python3
"""Plan record: pricing-page controls (show_on_pricing, sort_order, is_popular,
trial_requires_card, pricing_bullets) in the model + admin upsert validation, and
a price-row sanity check on save. Pair with migration 20260912060000 (ALTER TABLE).
Idempotent, anchored. Usage: <dist dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
def patch(rel, edits):
    p = os.path.join(d, rel); s = open(p).read()
    if "plan-pricing-fields" in s: print(rel, "already patched"); return
    for old, new, n in edits:
        c = s.count(old); assert c == n, (rel, old[:60], c)
        s = s.replace(old, new)
    shutil.copy2(p, p + ".bak-plan-pricing-" + stamp); open(p, "w").write(s); print(rel, "patched")
patch("models/Plan.js", [("""    custom_plan: {
        type: sequelize_1.DataTypes.ENUM("Yes", "No"),
        allowNull: true,
    },
""", """    custom_plan: {
        type: sequelize_1.DataTypes.ENUM("Yes", "No"),
        allowNull: true,
    },
    // plan-pricing-fields: pricing-page controls (migration 20260912060000)
    show_on_pricing: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    is_popular: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    trial_requires_card: { type: sequelize_1.DataTypes.ENUM("Y", "N"), allowNull: false, defaultValue: "Y" },
    pricing_bullets: { type: sequelize_1.DataTypes.JSON, allowNull: true },
""", 1)])
patch("controllers/Admin/PlansController.js", [("""                credits: joi_1.default.number().min(0).optional(),
            }).unknown(true); // <-- allow extra fields
            const { error } = planSchema.validate(data, { abortEarly: false });
            if (error) {
                return this.sendError(res, error.details.map(d => d.message).join(', '));
            }
""", """                credits: joi_1.default.number().min(0).optional(),
                // plan-pricing-fields
                show_on_pricing: joi_1.default.number().valid(0, 1).optional(),
                sort_order: joi_1.default.number().integer().min(0).max(999).optional(),
                is_popular: joi_1.default.number().valid(0, 1).optional(),
                trial_requires_card: joi_1.default.string().valid("Y", "N").optional(),
                pricing_bullets: joi_1.default.array().items(joi_1.default.string().trim().max(120)).max(8).optional(),
            }).unknown(true); // <-- allow extra fields
            const { error } = planSchema.validate(data, { abortEarly: false });
            if (error) {
                return this.sendError(res, error.details.map(d => d.message).join(', '));
            }
            const priceFault = priceRowsFault(data.cost);
            if (priceFault) {
                return this.sendError(res, priceFault);
            }
""", 1)])
# the helper goes before the class: anchor on the first "class " line
p = os.path.join(d, "controllers/Admin/PlansController.js"); s = open(p).read()
if "function priceRowsFault" not in s:
    i = s.index("\nclass ")
    helper = '''
// plan-pricing-fields: a price row that cannot be right never reaches the pricing page
function priceRowsFault(cost) {
    if (!Array.isArray(cost)) return null;
    const months = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 };
    const rows = [];
    for (const row of cost) {
        const list = Number((row && row.original_price) || 0);
        const disc = Number((row && row.discount_price) || 0);
        if (!row || !(row.type in months)) continue;
        if (list < 0 || disc < 0) return `${row.type}: a price cannot be negative.`;
        if (row.discount_enabled && disc > list) return `${row.type}: the discounted price ($${disc}) is above the list price ($${list}).`;
        rows.push({ type: row.type, list, charged: row.discount_enabled && disc > 0 ? disc : list });
    }
    const monthly = rows.find((r) => r.type === "MONTHLY");
    if (!monthly || monthly.list <= 0) return null;
    for (const r of rows) {
        if (r.type === "MONTHLY" || r.list <= 0) continue;
        if (r.list < monthly.list) return `${r.type}: $${r.list} for ${months[r.type]} months is cheaper than one month ($${monthly.list}).`;
    }
    return null;
}
'''
    s = s[:i] + helper + s[i:]; open(p, "w").write(s); print("helper added")
