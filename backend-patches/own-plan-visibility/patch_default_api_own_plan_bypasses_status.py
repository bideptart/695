#!/usr/bin/env python3
"""A customer's OWN plan is always visible to them, even once it is deactivated.

GET /api/plan/list is what the Plan, Storage and Change plan screens look their own
plan up in. patch_plan_list_visibility.py (backend-patches/plans-billing/) already
knew that, and built a grandfathering exception so that a plan hidden from the pricing
page is still listed for the company sitting on it. Its own comment says so:

    "the Plan, Storage and Change plan screens look their own plan up in this list,
     and 67 grandfathered companies sit on hidden plans"

But that exception was built over show_on_pricing ONLY. The deployed where-clause is:

    const visibility = ownPlanUuid
        ? { [Op.or]: [{ show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
        : { show_on_pricing: 1 };
    where: Object.assign(Object.assign(Object.assign({}, (search && {...})),
                         { status: 'A' }), visibility),

`status: 'A'` is a top-level STRING key, and `visibility` keys on the Op.or SYMBOL, so
the two can never collide through Object.assign - status is ANDed with everything:

    before:  deleted_at IS NULL AND (show_on_pricing = 1 OR uuid = own) AND status = 'A'

The exception therefore works on show_on_pricing but NOT on status. Deactivate a plan
and it disappears from this list for the very customer who is paying for it. Measured on
production 19 Sep 2026: 79 companies sit on four such plans (Ultimate 49, Professional
17, Starter 7, Basic 6), so deactivating those four today would blank the Plan, Storage
and Change plan screens for 79 paying customers.

This patch moves status INSIDE the OR, next to show_on_pricing, so that one branch is
"what is still for sale" and the other is "the plan you are on":

    after:   deleted_at IS NULL AND ((status = 'A' AND show_on_pricing = 1) OR uuid = own)

A signed-in caller always sees their own plan, whatever its status and whatever
show_on_pricing says. Everyone else sees exactly what they saw before: status = 'A' AND
show_on_pricing = 1. The anonymous SQL is byte-identical to what it was.

SEQUELIZE SEMANTICS - VERIFIED, NOT ASSUMED. Checked against sequelize 6.37.8, the copy
in /var/www/prod/default-api/node_modules, by generating the SQL for both shapes:

  * An Op.or array ANDs the keys WITHIN each element and ORs the elements, with correct
    parentheses: [{status:'A',show_on_pricing:1},{uuid:X}] becomes
    ((status = 'A' AND show_on_pricing = 1) OR uuid = X). It is NOT flattened.
  * The Plan model is paranoid:true, and Model._paranoidClause adds `deleted_at IS NULL`
    at the OUTERMOST level, outside the OR. So a soft-DELETED plan stays hidden even
    from its own customer. That is deliberate: deleting a plan and deactivating one are
    different acts, and only the second one is being grandfathered here.
  * Object.assign copies symbol keys, which is why the existing code works at all - but
    a SECOND Object.assign of an Op.or OVERWRITES the first rather than merging. This
    patch therefore keeps exactly one Op.or in the object. Do not add another.
  * The Plan model has NO defaultScope and no named scopes, so nothing re-adds a status
    filter behind this clause.

The `plan-list-visibility` marker is left untouched in the file (it is in the require at
the top and in the comment block above this one), so re-running patch_plan_list_visibility.py
on a box this patch has touched still reports "already patched" rather than re-adding
anything underneath.

Idempotent, anchored, all-or-nothing: every anchor is checked before a single byte is
written, so a drifted anchor leaves the tree exactly as it was. Usage:
    <dist dir>            apply
    <dist dir> --check    report whether every anchor is present, write nothing

--check first, always.

ANCHOR PROVENANCE: cut from the REAL deployed file, not from a guess at what the
compiler emits. /var/www/prod/default-api/dist/controllers/PlanController.js was copied
down read-only from mcm-api-new (104.194.8.181) on 19 Sep 2026; it was 35704 bytes,
md5 edd7f842d68ff14bffa6137f5309d9ff, mtime 15 Sep 2026 13:35, and the anchor below is
lines 76-83 of that file verbatim. That box is dist-only - it has no src/ - so this is
the only form the change can take. Re-run --check against the live dist before applying
and re-cut the anchor if it has drifted. NEVER loosen an anchor to make it match."""
import sys, os, shutil, time

d = sys.argv[1]
CHECK = "--check" in sys.argv[2:]
stamp = time.strftime("%Y%m%d-%H%M%S")
MARK = "own-plan-bypasses-status"
problems = []

PLAN = []


def patch(rel, edits):
    """edits: list of (old, new). Queued, not applied - see verify()/commit()."""
    PLAN.append(("patch", rel, edits))


def verify():
    """Read-only. Every anchor in every file, before a single byte is written."""
    for kind, rel, arg in PLAN:
        p = os.path.join(d, rel)
        if not os.path.exists(p):
            problems.append(rel + ": file not found")
            print("MISSING FILE: " + rel)
            continue
        s = open(p).read()
        if MARK in s:
            print("already patched: " + rel)
            continue
        for i, (old, _new) in enumerate(arg):
            n = s.count(old)
            if n != 1:
                problems.append("%s: anchor %d found %d times (want 1)" % (rel, i + 1, n))
            print("   anchor %d/%d: %s (%s)" % (i + 1, len(arg), "OK" if n == 1 else "NOT FOUND", rel))


def commit():
    """Only ever reached once verify() found nothing wrong."""
    for kind, rel, arg in PLAN:
        p = os.path.join(d, rel)
        s = open(p).read()
        if MARK in s:
            print("already patched: " + rel)
            continue
        for old, new in arg:
            assert s.count(old) == 1, (rel, s.count(old), old[:70])
            s = s.replace(old, new)
        shutil.copy2(p, p + ".bak-" + MARK + "-" + stamp)
        open(p, "w").write(s)
        print("patched: " + rel)


# --- the one clause that decides who sees which plan -------------------------
# Anchor: dist/controllers/PlanController.js lines 76-83 as deployed on
# 104.194.8.181, md5 edd7f842d68ff14bffa6137f5309d9ff.
OLD = """            const visibility = ownPlanUuid
                ? { [sequelize_1.Op.or]: [{ show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
                : { show_on_pricing: 1 };
            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign(Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })), { status: 'A' }), visibility),"""

NEW = """            // own-plan-bypasses-status: a customer's OWN plan is always visible to
            // them - whatever its status, and whatever show_on_pricing says.
            //
            // The grandfathering exception above was built over show_on_pricing
            // only. `status: 'A'` used to sit here as a top-level key on the same
            // where-object, and a top-level key is ANDed with everything; the OR
            // keys on the Op.or SYMBOL, so the two could never collide:
            //
            //   before: deleted_at IS NULL
            //           AND (show_on_pricing = 1 OR uuid = own) AND status = 'A'
            //
            // So the exception worked on show_on_pricing but NOT on status, and the
            // moment a plan was deactivated it vanished from this list for the very
            // customer paying for it - blanking the Plan, Storage and Change plan
            // screens, which all look their own plan up here. 79 companies sit on
            // four such plans, so this blocked retiring any of them.
            //
            // status now sits INSIDE the OR, next to show_on_pricing: one branch is
            // "what is still for sale", the other is "the plan you are on".
            //
            //   after:  deleted_at IS NULL
            //           AND ((status = 'A' AND show_on_pricing = 1) OR uuid = own)
            //
            // Verified against sequelize 6.37.8 (the copy in this tree's
            // node_modules) rather than assumed: an Op.or array ANDs the keys WITHIN
            // each element and ORs the elements, correctly parenthesised; and the
            // model is paranoid:true, so _paranoidClause adds deleted_at IS NULL
            // OUTSIDE the OR - a soft-DELETED plan therefore stays hidden even from
            // its own customer, which is intended. Deleting a plan and deactivating
            // one are different acts; only the second is grandfathered here.
            //
            // Keep exactly ONE Op.or in this object: Object.assign OVERWRITES a
            // repeated symbol key rather than merging it.
            //
            // The anonymous branch is unchanged in meaning and in SQL: it is still
            // status = 'A' AND show_on_pricing = 1.
            const visibility = ownPlanUuid
                ? { [sequelize_1.Op.or]: [{ status: 'A', show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
                : { status: 'A', show_on_pricing: 1 };
            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })), visibility),"""

patch("controllers/PlanController.js", [(OLD, NEW)])

verify()
if problems:
    print("\nNOT SAFE TO APPLY - " + str(len(problems)) + " problem(s):")
    for x in problems:
        print("  - " + x)
    print("Nothing was written. Re-cut the anchor against the live file; never loosen one.")
    sys.exit(1)
if CHECK:
    print("\nevery anchor present: safe to apply")
    sys.exit(0)
commit()
print("own plan bypasses status: done")
