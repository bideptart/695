#!/usr/bin/env python3
"""Product lines on the plan record - live dist patch for default-api.

Mirrors the TypeScript source changes of 15 Sep:
  migrations/20260915103000-plan-product-lines.js
  src/models/Plan.ts
  src/interfaces/IPlan.ts
  src/controllers/Admin/PlansController.ts

Touches two dist files:
  models/Plan.js                      - the six new columns become real
                                        attributes, so every query returns them
  controllers/Admin/PlansController.js - upsert validates them, the price guard
                                        learns POOL and QUOTE, and two plans
                                        cannot share a rung of one ladder

Anchored and idempotent: every edit checks for its own marker first, so running
the script twice changes nothing the second time.

Usage:
  python3 patch_default_api_plan_product_lines.py <dist-root> [--no-backup]
"""

import os
import shutil
import sys
import time

TAG = "plan-product-lines"


def read(p):
    with open(p, "r", encoding="utf-8") as f:
        return f.read()


def write(p, s, backup=True):
    if backup:
        stamp = time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(p, "%s.bak-%s-%s" % (p, TAG, stamp))
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)


def anchor_once(src, anchor, replacement, label):
    """Replace `anchor` with `replacement`, insisting it appears exactly once."""
    n = src.count(anchor)
    if n != 1:
        raise SystemExit("ANCHOR %s: expected 1 occurrence, found %d" % (label, n))
    return src.replace(anchor, replacement)


# --------------------------------------------------------------------------
# models/Plan.js
# --------------------------------------------------------------------------

MODEL_ANCHOR = "    pricing_bullets: { type: sequelize_1.DataTypes.JSON, allowNull: true },"

MODEL_ADD = """    pricing_bullets: { type: sequelize_1.DataTypes.JSON, allowNull: true },
    // plan-product-lines: which product the plan belongs to and how it is sold
    product_line: { type: sequelize_1.DataTypes.ENUM("BUSINESS", "SUPPORT", "SELL", "AI"), allowNull: false, defaultValue: "BUSINESS" },
    tier: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    tier_rank: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    billing_model: { type: sequelize_1.DataTypes.ENUM("PER_SEAT", "POOL", "QUOTE"), allowNull: false, defaultValue: "PER_SEAT" },
    pool_size: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    min_seats: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },"""


def patch_model(path, backup):
    src = read(path)
    if "plan-product-lines" in src:
        print("  models/Plan.js           already patched")
        return False
    src = anchor_once(src, MODEL_ANCHOR, MODEL_ADD, "Plan.js attributes")
    write(path, src, backup)
    print("  models/Plan.js           patched (6 attributes)")
    return True


# --------------------------------------------------------------------------
# controllers/Admin/PlansController.js
# --------------------------------------------------------------------------

# 1. the price guard learns the billing model
GUARD_ANCHOR = """function priceRowsFault(cost) {
    if (!Array.isArray(cost)) return null;"""

GUARD_ADD = """function priceRowsFault(cost, billingModel, poolSize) {
    // plan-product-lines: what counts as a sane price depends on how it is sold
    const model = billingModel || "PER_SEAT";
    if (model === "QUOTE") return null;
    if (!Array.isArray(cost)) {
        if (model === "POOL") return "A pool plan needs a monthly price for the pool, and this plan has no prices at all.";
        return null;
    }"""

GUARD_TAIL_ANCHOR = """    const monthly = rows.find((r) => r.type === "MONTHLY");
    if (!monthly || monthly.list <= 0) return null;
    for (const r of rows) {
        if (r.type === "MONTHLY" || r.list <= 0) continue;
        if (r.list < monthly.list) return `${r.type}: $${r.list} for ${months[r.type]} months is cheaper than one month ($${monthly.list}).`;
    }
    return null;
}"""

GUARD_TAIL_ADD = """    const monthly = rows.find((r) => r.type === "MONTHLY");
    // plan-product-lines: a pool is one block, not a per-user price
    if (model === "POOL") {
        if (!monthly || monthly.list <= 0) return "A pool plan needs a MONTHLY price above zero for the whole pool, and this one has none.";
        const size = Number(poolSize || 0);
        if (!(size > 0)) return "A pool plan needs a pool size above zero, so the card can say how many conversations are included.";
        return null;
    }
    if (!monthly || monthly.list <= 0) return null;
    for (const r of rows) {
        if (r.type === "MONTHLY" || r.list <= 0) continue;
        if (r.list < monthly.list) return `${r.type}: $${r.list} for ${months[r.type]} months is cheaper than one month ($${monthly.list}).`;
    }
    return null;
}"""

# 2. the Joi schema accepts the six fields
JOI_ANCHOR = """                pricing_bullets: joi_1.default.array().items(joi_1.default.string().trim().max(120)).max(8).optional(),
            }).unknown(true); // <-- allow extra fields"""

JOI_ADD = """                pricing_bullets: joi_1.default.array().items(joi_1.default.string().trim().max(120)).max(8).optional(),
                // plan-product-lines
                product_line: joi_1.default.string().valid("BUSINESS", "SUPPORT", "SELL", "AI").optional(),
                tier: joi_1.default.string().trim().max(40).allow("", null).optional(),
                tier_rank: joi_1.default.number().integer().min(0).max(99).optional(),
                min_seats: joi_1.default.number().integer().min(1).max(9999).optional(),
                billing_model: joi_1.default.string().valid("PER_SEAT", "POOL", "QUOTE").optional(),
                pool_size: joi_1.default.number().integer().min(1).max(10000000).allow(null).optional(),
            }).unknown(true); // <-- allow extra fields"""

# 3. the call site passes the billing model, and the ladder clash is refused
CALL_ANCHOR = """            const priceFault = priceRowsFault(data.cost);"""
CALL_ADD = """            const priceFault = priceRowsFault(data.cost, data.billing_model, data.pool_size);"""

CLASH_ANCHOR = """            if (existingPlan) {
                return this.sendError(res, 'Plan name must be unique');
            }"""

CLASH_ADD = """            if (existingPlan) {
                return this.sendError(res, 'Plan name must be unique');
            }
            // plan-product-lines: two plans cannot sit on the same rung of one ladder
            if (Number(data.show_on_pricing || 0) === 1 && (data.status || 'A') === 'A') {
                const rungClash = yield Plan_1.default.findOne({
                    where: Object.assign({
                        product_line: data.product_line || 'BUSINESS',
                        tier_rank: Number(data.tier_rank || 0),
                        status: 'A',
                        show_on_pricing: 1
                    }, (data.uuid ? { uuid: { [sequelize_1.Op.ne]: data.uuid } } : {}))
                });
                if (rungClash) {
                    return this.sendError(res, `"${rungClash.plan_name}" is already at position ${Number(data.tier_rank || 0)} in the ${data.product_line || 'BUSINESS'} line. Give this plan a different tier rank.`);
                }
            }"""


# 4. four columns the database allows to be NULL were refused by the validator,
#    so a plan holding NULL in any of them (Basic holds NULL in all four) could
#    not be saved back through the admin UI at all. Align the schema with the
#    columns. Pre-existing bug, found while seeding the ladders.
NULLABLE_FIXES = [
    ("                licenses: joi_1.default.number().required(),",
     "                licenses: joi_1.default.number().allow(null).required(), // plan-product-lines-nullable"),
    ("                trial_period: joi_1.default.number().strict().optional(),",
     "                trial_period: joi_1.default.number().strict().allow(null).optional(), // plan-product-lines-nullable"),
    ("                did_number_type: joi_1.default.array().items(joi_1.default.string().valid(\"Local\", \"Mobile\", \"Toll Free\")).unique().optional(),",
     "                did_number_type: joi_1.default.array().items(joi_1.default.string().valid(\"Local\", \"Mobile\", \"Toll Free\")).unique().allow(null).optional(), // plan-product-lines-nullable"),
    ("                pricing_bullets: joi_1.default.array().items(joi_1.default.string().trim().max(120)).max(8).optional(),",
     "                pricing_bullets: joi_1.default.array().items(joi_1.default.string().trim().max(120)).max(8).allow(null).optional(), // plan-product-lines-nullable"),
]


def patch_nullable(path, backup):
    """Applied separately from the product-line block so it lands even on a dist
    that already carries the product-line edits."""
    src = read(path)
    if "plan-product-lines-nullable" in src:
        print("  Admin/PlansController.js nullable fix already applied")
        return False
    for a, b in NULLABLE_FIXES:
        src = anchor_once(src, a, b, "nullable %s" % a.strip().split(":")[0])
    # and a plan whose feature set is NULL crashed the role-permission step
    src = anchor_once(
        src,
        "                plan_features: Object.fromEntries(Object.entries(features.plan_features || {}).map(([key, value]) => [",
        "                plan_features: Object.fromEntries(Object.entries((features && features.plan_features) || {}).map(([key, value]) => [",
        "null features guard",
    )
    write(path, src, backup)
    print("  Admin/PlansController.js nullable fix applied (4 fields + null features guard)")
    return True


# 5. three columns the database allows to be NULL were declared NOT NULL on the
#    model, so the one row that legitimately holds NULL in them (Basic) could not
#    be saved at all - Sequelize refused it after Joi had passed. Align the model
#    with its own columns. Pre-existing bug, found while seeding the ladders.
MODEL_NULLABLE_FIXES = [
    ("""    did_number_type: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,""",
     """    did_number_type: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true, // plan-product-lines-model-nullable: column is nullable"""),
    ("""    licenses: {
        type: sequelize_1.DataTypes.NUMBER,
        allowNull: false,
    },""",
     """    licenses: {
        type: sequelize_1.DataTypes.NUMBER,
        allowNull: true, // plan-product-lines-model-nullable: a plan may have no seat ceiling
    },"""),
    ("""    features: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: {},""",
     """    features: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true, // plan-product-lines-model-nullable: column is nullable
        defaultValue: {},"""),
]


def patch_model_nullable(path, backup):
    src = read(path)
    if "plan-product-lines-model-nullable" in src:
        print("  models/Plan.js           nullable fix already applied")
        return False
    for a, b in MODEL_NULLABLE_FIXES:
        src = anchor_once(src, a, b, "model nullable %s" % a.strip().split(":")[0])
    write(path, src, backup)
    print("  models/Plan.js           nullable fix applied (3 fields)")
    return True


def patch_controller(path, backup):
    src = read(path)
    if "plan-product-lines" in src:
        print("  Admin/PlansController.js already patched")
        return False
    src = anchor_once(src, GUARD_ANCHOR, GUARD_ADD, "priceRowsFault head")
    src = anchor_once(src, GUARD_TAIL_ANCHOR, GUARD_TAIL_ADD, "priceRowsFault tail")
    src = anchor_once(src, JOI_ANCHOR, JOI_ADD, "Joi schema")
    src = anchor_once(src, CALL_ANCHOR, CALL_ADD, "priceRowsFault call site")
    src = anchor_once(src, CLASH_ANCHOR, CLASH_ADD, "duplicate-name check")
    write(path, src, backup)
    print("  Admin/PlansController.js patched (Joi + POOL/QUOTE guard + rung clash)")
    return True


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    backup = "--no-backup" not in sys.argv
    if len(args) != 1:
        raise SystemExit("usage: patch_default_api_plan_product_lines.py <dist-root> [--no-backup]")
    root = args[0].rstrip("/")

    model = os.path.join(root, "models", "Plan.js")
    ctrl = os.path.join(root, "controllers", "Admin", "PlansController.js")
    for p in (model, ctrl):
        if not os.path.isfile(p):
            raise SystemExit("missing file: %s" % p)

    print("patching %s" % root)
    changed = patch_model(model, backup)
    changed = patch_model_nullable(model, backup) or changed
    changed = patch_controller(ctrl, backup) or changed
    changed = patch_nullable(ctrl, backup) or changed
    print("done - %s" % ("changes written" if changed else "nothing to do"))


if __name__ == "__main__":
    main()
