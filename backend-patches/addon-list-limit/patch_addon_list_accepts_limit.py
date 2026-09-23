#!/usr/bin/env python3
"""The super-admin Add-ons screen answers 422 and has never loaded.

middlewares/validator.js calls schema.validate(req.body, {abortEarly:false})
with no allowUnknown, so Joi's default applies: an unknown key is rejected and
the request answers 422. addonListValidation lists length/page/search/
sort_col/sort_dir. The shared CommonTable the portal renders every list with
always sends `limit` (src/components/CommonTable/index.tsx builds
{page, limit, ...}), so every request carries a key the schema forbids.

The Add-ons page passes only `search`, so filter/sort/global_search are
omitted; `limit` is the single offending key, and it is sent unconditionally.
That is why this one screen 422s while Plans - whose PlanValidator has no list
schema at all - loads.

Two edits, both idempotent:
  validators/AddonValidator.js  accept `limit` alongside `length`
  controllers/Admin/AdminAddonController.js  honour it as the page size,
    since the controller reads `length` and would otherwise pin 25 rows

Usage: patch_addon_list_accepts_limit.py <dist dir> [--check]
"""
import sys, os, re, hashlib, datetime

MARK = "addon-list-accepts-limit"

V_ANCHOR = '''    length: joi_1.default.alternatives(joi_1.default.string(), joi_1.default.number()).optional(),'''
V_NEW = '''    length: joi_1.default.alternatives(joi_1.default.string(), joi_1.default.number()).optional(),
    /* addon-list-accepts-limit: the portal's shared table sends `limit`, never
       `length`. Rejecting it answered 422 before the handler ever ran. Same
       type as `length`; the schema stays closed to everything else. */
    limit: joi_1.default.alternatives(joi_1.default.string(), joi_1.default.number()).optional(),'''

C_ANCHOR = '''            const limit = parseInt(length !== null && length !== void 0 ? length : "25") || 25;'''
C_NEW = '''            /* addon-list-accepts-limit: `limit` is what the portal sends; `length`
               is kept for any caller that still uses it. */
            const limit = parseInt(req.body.limit !== null && req.body.limit !== void 0 ? req.body.limit : (length !== null && length !== void 0 ? length : "25")) || 25;'''

def one(text, anchor, label):
    n = text.count(anchor)
    if n != 1:
        raise SystemExit("ABORT: expected exactly 1 %s anchor, found %d" % (label, n))

def main():
    if len(sys.argv) < 2:
        raise SystemExit("usage: <dist dir> [--check]")
    dist, check = sys.argv[1], "--check" in sys.argv
    vp = os.path.join(dist, "validators/AddonValidator.js")
    cp = os.path.join(dist, "controllers/Admin/AdminAddonController.js")
    for p in (vp, cp):
        if not os.path.exists(p):
            raise SystemExit("ABORT: missing %s" % p)
    v = open(vp, encoding="utf-8").read()
    c = open(cp, encoding="utf-8").read()

    if MARK in v and MARK in c:
        print("  already patched (%s present in both files); nothing to do" % MARK)
        return 0
    if MARK in v or MARK in c:
        raise SystemExit("ABORT: half-applied - %s is in only one of the two files" % MARK)

    one(v, V_ANCHOR, "validator"); one(c, C_ANCHOR, "controller")
    print("  validator md5 %s" % hashlib.md5(v.encode()).hexdigest()[:12])
    print("  controller md5 %s" % hashlib.md5(c.encode()).hexdigest()[:12])
    if check:
        print("  --check: both anchors found exactly once; nothing written")
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    for p, text in ((vp, v), (cp, c)):
        open("%s.bak-%s-%s" % (p, MARK, stamp), "w", encoding="utf-8").write(text)
    open(vp, "w", encoding="utf-8").write(v.replace(V_ANCHOR, V_NEW, 1))
    open(cp, "w", encoding="utf-8").write(c.replace(C_ANCHOR, C_NEW, 1))

    for p, needle in ((vp, "limit: joi_1.default.alternatives"), (cp, "req.body.limit")):
        if needle not in open(p, encoding="utf-8").read():
            raise SystemExit("ABORT: post-write assertion failed for %s" % p)
    print("  patched; backups .bak-%s-%s" % (MARK, stamp))
    return 0

sys.exit(main())
