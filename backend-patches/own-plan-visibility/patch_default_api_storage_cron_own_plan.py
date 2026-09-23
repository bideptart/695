#!/usr/bin/env python3
"""The storage-limit cron must not lose a company because its plan was deactivated.

THIS IS A SEPARATE PATCH AND apply.sh DOES NOT RUN IT. It is a second consequence of
the same root cause as patch_default_api_own_plan_bypasses_status.py - `status = 'A'`
used as a filter where the intent was only ever "the plan this customer is on" - but it
is a different file, a different route (a cron, not an HTTP endpoint) and a different
blast radius, so it is reviewed and deployed on its own. Apply it BEFORE any plan is
deactivated; it is inert and harmless before then, because today every plan is 'A'.

notifyStorageLimitSocketCron (dist/controllers/CronController.js, wired in app.js at
the hourly "8 * * * *" schedule) loads every ACTIVE company, collects the plan uuids
they sit on, and then fetches those plans:

    const plans = planUuids.length
        ? yield Plan.findAll({
            where: { uuid: { [Op.in]: planUuids }, status: "A" },
            attributes: ["uuid", "free_storage"], raw: true })
        : [];

It then builds planStorageByUuid from the result and, for every company whose plan is
not in that map:

    if (!planStorageByUuid.has(planUuid)) {
        failedCompanies += 1;
        failures.push({ uuid: companyUuid, error: "Plan not found for company." });
        continue;
    }

So the moment the four legacy plans go to 'D', all 79 companies on them are counted as
FAILURES, logged hourly as "Plan not found for company." - which is not true, the plan
is right there - and skipped. They stop receiving storage-limit notifications entirely,
and the cron log fills with 79 false failures every hour, which is how a real failure
later gets missed.

The `status: "A"` filter is not doing any work here that `uuid IN (planUuids)` is not
already doing: the list is built from the plan uuids of real companies, so it can only
ever contain plans somebody is actually on. Removing it makes the lookup say what it
means - "the plans these companies are on" - and a deactivated plan still has a
free_storage figure, which is exactly what the cron needs.

Note this does NOT widen the cron: it still only ever loads plans that appear in
planUuids. The Plan model is paranoid:true, so a soft-DELETED plan is still excluded
automatically by deleted_at IS NULL, and such a company is still reported as a failure
- correctly, because a deleted plan really is missing.

Idempotent, anchored, all-or-nothing. Usage:
    <dist dir>            apply
    <dist dir> --check    report whether every anchor is present, write nothing

ANCHOR PROVENANCE: cut from the REAL deployed file. /var/www/prod/default-api/dist/
controllers/CronController.js was copied down read-only from mcm-api-new
(104.194.8.181) on 19 Sep 2026; the anchor below is lines 567-577 of that file
verbatim. Re-run --check against the live dist before applying and re-cut the anchor
if it has drifted. NEVER loosen an anchor to make it match."""
import sys, os, shutil, time

d = sys.argv[1]
CHECK = "--check" in sys.argv[2:]
stamp = time.strftime("%Y%m%d-%H%M%S")
MARK = "own-plan-storage-cron"
problems = []

PLAN = []


def patch(rel, edits):
    PLAN.append(("patch", rel, edits))


def verify():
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


OLD = """                    ? yield Plan_1.default.findAll({
                        where: {
                            uuid: {
                                [sequelize_1.Op.in]: planUuids,
                            },
                            status: "A"
                        },
                        attributes: ["uuid", "free_storage"],
                        raw: true,
                    })"""

NEW = """                    ? yield Plan_1.default.findAll({
                        // own-plan-storage-cron: look these plans up by uuid ONLY.
                        // planUuids is built from the plan_uuid of real ACTIVE
                        // companies, so it can only ever name plans somebody is
                        // actually on - `status: "A"` was adding nothing except a
                        // way to lose people. With it, deactivating a plan made
                        // every company on it miss this map, get counted as a
                        // failure and logged hourly as "Plan not found for company."
                        // (which was not true), and silently stop receiving
                        // storage-limit notifications. A deactivated plan still has
                        // a free_storage figure, which is all this cron wants.
                        // The model is paranoid:true, so a soft-DELETED plan is
                        // still excluded and still reported as a failure - correctly.
                        where: {
                            uuid: {
                                [sequelize_1.Op.in]: planUuids,
                            },
                        },
                        attributes: ["uuid", "free_storage"],
                        raw: true,
                    })"""

patch("controllers/CronController.js", [(OLD, NEW)])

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
print("storage cron own plan: done")
