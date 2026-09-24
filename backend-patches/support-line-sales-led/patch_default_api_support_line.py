#!/usr/bin/env python3
"""support-line-sales-led: the dist half.

models/Plan.js                        product_line gains CX; sales_led becomes an
                                      attribute, so upsert writes it and every
                                      plan query returns it.
controllers/Admin/PlansController.js  upsert accepts product_line CX and
                                      validates sales_led as 0 or 1.

Run ONLY after support-line-sales-led.sql: a model attribute with no column
behind it breaks every plan query. apply.sh enforces the order.

  patch_default_api_support_line.py <dist-root> [--check]
"""
import sys, os, time, shutil
TAG = "support-line-sales-led"
EDITS = {
  "models/Plan.js": [
    ('    product_line: { type: sequelize_1.DataTypes.ENUM("BUSINESS", "SUPPORT", "SELL", "AI"), allowNull: false, defaultValue: "BUSINESS" },',
     '    // support-line-sales-led: CX is the Support ladder, sold beside Contact centre (SUPPORT)\n'
     '    product_line: { type: sequelize_1.DataTypes.ENUM("BUSINESS", "SUPPORT", "SELL", "AI", "CX"), allowNull: false, defaultValue: "BUSINESS" },'),
    ('    billing_model: { type: sequelize_1.DataTypes.ENUM("PER_SEAT", "POOL", "QUOTE"), allowNull: false, defaultValue: "PER_SEAT" },',
     '    billing_model: { type: sequelize_1.DataTypes.ENUM("PER_SEAT", "POOL", "QUOTE"), allowNull: false, defaultValue: "PER_SEAT" },\n'
     '    // support-line-sales-led: price shown, but sold through sales (Talk to sales, not Buy now)\n'
     '    sales_led: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },'),
  ],
  "controllers/Admin/PlansController.js": [
    ('                product_line: joi_1.default.string().valid("BUSINESS", "SUPPORT", "SELL", "AI").optional(),',
     '                // support-line-sales-led\n'
     '                product_line: joi_1.default.string().valid("BUSINESS", "SUPPORT", "SELL", "AI", "CX").optional(),\n'
     '                sales_led: joi_1.default.number().valid(0, 1).optional(),'),
  ],
}
def main():
    if len(sys.argv) < 2: raise SystemExit("usage: <dist-root> [--check]")
    root, check = sys.argv[1], "--check" in sys.argv
    texts = {}
    for rel in EDITS:
        p = os.path.join(root, rel)
        if not os.path.exists(p): raise SystemExit("ABORT: missing %s" % p)
        texts[rel] = open(p, encoding="utf-8").read()
    marked = [rel for rel, t in texts.items() if TAG in t]
    if len(marked) == len(EDITS):
        print("  already applied (%s in both files); nothing to do" % TAG); return 0
    if marked: raise SystemExit("ABORT: half-applied - %s only in %s" % (TAG, marked))
    for rel, pairs in EDITS.items():
        for a, _ in pairs:
            n = texts[rel].count(a)
            if n != 1: raise SystemExit("ABORT: %s: expected 1 anchor, found %d: %r" % (rel, n, a[:70]))
    if check:
        print("  --check: every anchor found exactly once; nothing written"); return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for rel, pairs in EDITS.items():
        p = os.path.join(root, rel)
        shutil.copy2(p, "%s.bak-%s-%s" % (p, TAG, stamp))
        t = texts[rel]
        for a, b in pairs: t = t.replace(a, b, 1)
        open(p, "w", encoding="utf-8").write(t)
        if TAG not in open(p, encoding="utf-8").read(): raise SystemExit("ABORT: post-write check failed for %s" % rel)
    print("  patched; backups .bak-%s-%s" % (TAG, stamp)); return 0
sys.exit(main())
