#!/usr/bin/env python3
"""Installs per-seat licensing into a default-api dist/ tree.

    patch_dist.py <dist dir> --check     say what would change, write nothing
    patch_dist.py <dist dir>             write (each touched file backed up first)

Used twice by apply-licensing.sh: on a scratch copy, which the tests then run
against, and on the live tree - so what is tested is what is installed.

Marker: MCM_LICENSING_V1. docs/LICENSING-CONTRACT.md is the specification.

What it does:
  new files   dist/helpers/licensing/{rules,gateway,gateway.simulated,licensingService,
              store.sequelize,licensingRoutes,renewalJob,backfill,
              ensureSubscription}.js
              (installed whenever they differ from this folder's copy)
  app.js      mounts /api/licensing (AuthMiddleware) and /api/admin/licensing
              (AdminMiddleware); schedules the licensing renewal at 00:15 UTC ONLY
              when LICENSING_RENEWAL_CRON=on (default off - automatic renewal was
              switched off on the owner's instruction, 6 Oct 2026)
  routers/paymentRoute.js, routers/userRoute.js, routers/companyAddonRoute.js
              plan-renew, charge (plan change), upgrade-trial-plan, buy-license,
              revoke-license, add-member, company-addon buy and cancel answer 409 "Billing for this
              company is managed in Licensing." for a company with a licensing
              subscription (helpers/licensing/billingGuard.js); unchanged for others
  controllers/CronController.js  planInactive / releaseInactiveDID: SAFE_EXPIRY
              (LICENSING_SAFE_EXPIRY, default on) - no user switched off, no number
              released, for ANY company; logs "SAFE_EXPIRY would ..."; =off is the
              old behaviour for non-licensing companies. Licensing companies never.
  middlewares/AuthMiddleware.js  the plan-renewal session may read Licensing and pay
  controllers/CronController.js
              the old renewPlanCron (itself commented out in app.js) skips every
              company that has a licensing subscription, so the two renewals can
              never both bill one company if the old one is switched back on

Every edit is an exact-text anchor that must occur exactly once. If default-api
has changed underneath, this stops, names the anchor and writes NOTHING: every
file is worked out before the first one is written. A file that already carries
the marker is left alone, so a second run changes nothing.

Backups: <file>.bak-licensing-<PATCH_STAMP> beside each patched file; a helper
that already existed is backed up the same way.
"""
import difflib
import os
import shutil
import sys
import time

MARKER = "MCM_LICENSING_V1"
HERE = os.path.dirname(os.path.abspath(__file__))
STAMP = os.environ.get("PATCH_STAMP") or time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())

HELPERS = {
    "helpers/licensing/rules.js": "lib/rules.js",
    "helpers/licensing/gateway.js": "lib/gateway.js",
    "helpers/licensing/gateway.simulated.js": "lib/gateway.simulated.js",
    # installed, but selected ONLY with LICENSING_GATEWAY=stripe (gateway.js fails closed)
    "helpers/licensing/gateway.stripe.js": "lib/gateway.stripe.js",
    "helpers/licensing/backfillOwnerSeats.js": "scripts/backfill-owner-seats.js",
    "helpers/licensing/licensingService.js": "lib/licensingService.js",
    "helpers/licensing/store.sequelize.js": "lib/store.sequelize.js",
    "helpers/licensing/licensingRoutes.js": "lib/licensingRoutes.js",
    "helpers/licensing/renewalJob.js": "lib/renewalJob.js",
    "helpers/licensing/backfill.js": "scripts/backfill.js",
    # a company signed up after the backfill gets its subscription on the first Licensing read
    "helpers/licensing/ensureSubscription.js": "lib/ensureSubscription.js",
    "helpers/licensing/billingGuard.js": "lib/billingGuard.js",
    "helpers/licensing/tax.stripe.js": "lib/tax.stripe.js",
    "helpers/licensing/lifecycle.js": "lib/lifecycle.js",
    "helpers/licensing/notices.js": "lib/notices.js",
    # the company's billings history mapped for the snapshot (30 Oct 2026)
    "helpers/licensing/billingHistory.js": "lib/billingHistory.js",
    "helpers/licensing/stripeModeReport.js": "scripts/stripe-mode-report.js",
    "helpers/licensing/safeExpiry.js": "lib/safeExpiry.js",
    "helpers/licensing/expiryReport.js": "scripts/expiry-report.js",
}


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label):
    n = src.count(anchor)
    if n != 1:
        raise Stop("anchor '%s' found %d times, wanted exactly 1" % (label, n))
    return src.replace(anchor, replacement)


# --- app.js ----------------------------------------------------------------------

MOUNT_AT = '    app.use("/api/company-addon", companyAddonRoute_1.default);\n'
MOUNT = MOUNT_AT + '''    /*MCM_LICENSING_V1 per-seat licensing (helpers/licensing, docs/LICENSING-CONTRACT.md).
      Company and role come from the session only; Super Admin is read only. */
    app.use("/api/licensing", require("./middlewares/AuthMiddleware").default, require("./helpers/licensing/licensingRoutes").licensingRouter);
    app.use("/api/admin/licensing", require("./middlewares/AdminMiddleware").default, require("./helpers/licensing/licensingRoutes").adminLicensingRouter);
'''

CRON_AT = '        /* Runs once per day at 01:20 UTC */\n'
CRON = '''        /*MCM_LICENSING_V1 licensing renewal at 00:15 UTC - registered ONLY when
          LICENSING_RENEWAL_CRON=on. Automatic renewal was switched off on the
          owner's instruction (6 Oct 2026); turning this on needs the owner's yes. */
        if (require("./helpers/licensing/renewalJob").cronEnabled()) {
            node_cron_1.default.schedule("15 0 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
                try {
                    yield require("./helpers/licensing/renewalJob").runLicensingRenewals();
                }
                catch (licensingRenewalError) {
                    console.error("licensing renewal failed:", (licensingRenewalError === null || licensingRenewalError === void 0 ? void 0 : licensingRenewalError.message) || licensingRenewalError);
                }
            }), cronOptions);
        }
        /*MCM_LICENSING_V1 plan-expiry lifecycle at 00:20 UTC - ONLY when LICENSING_LIFECYCLE_CRON=on. */
        if (require("./helpers/licensing/renewalJob").lifecycleCronEnabled()) {
            node_cron_1.default.schedule("20 0 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
                try {
                    yield require("./helpers/licensing/renewalJob").runLicensingLifecycle();
                }
                catch (licensingLifecycleError) {
                    console.error("licensing lifecycle failed:", (licensingLifecycleError === null || licensingLifecycleError === void 0 ? void 0 : licensingLifecycleError.message) || licensingLifecycleError);
                }
            }), cronOptions);
        }
''' + CRON_AT

# --- controllers/CronController.js ----------------------------------------------

OLD_RENEW_AT = '''[(0, sequelize_1.literal)('DATEDIFF(CURDATE(), plan_expiration_date)'), 'DiffDate']
                    ],
                    where: {
'''
OLD_RENEW = OLD_RENEW_AT + '''                        /*MCM_LICENSING_V1 a company on per-seat licensing is renewed by
                          helpers/licensing/renewalJob, never here as well. */
                        uuid: { [sequelize_1.Op.notIn]: (0, sequelize_1.literal)("(SELECT company_uuid FROM licensing_subscriptions)") },
'''

# --- the old billing routes: refused for a company billed by Licensing ----------
# (helpers/licensing/billingGuard.js, 409 "Billing for this company is managed in
# Licensing."). Every other company is untouched.

GUARD = 'require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, '


def guarded(prefix):
    return (prefix, prefix + GUARD, "guard " + prefix.split(",")[0])


GUARDS = {
    "routers/paymentRoute.js": [
        guarded('PaymentRoute.post(`/plan-renew`, AuthMiddleware_1.default, '),
        guarded('PaymentRoute.post("/charge", AuthMiddleware_1.default, '),
        guarded('PaymentRoute.post("/upgrade-trial-plan", AuthMiddleware_1.default, '),
    ],
    "routers/userRoute.js": [
        guarded('userRoute.post("/revoke-license", AuthMiddleware_1.default, '),
        guarded('userRoute.post("/buy-license", AuthMiddleware_1.default, '),
        # add-member charges for seats beyond companies.licenses (owner decision 28 Oct 2026:
        # guarded; a licensing company adds people through Licensing > Invite)
        guarded('userRoute.post("/add-member", AuthMiddleware_1.default, '),
    ],
    "routers/companyAddonRoute.js": [
        guarded('companyAddonRoute.post("/buy", AuthMiddleware_1.default, '),
        guarded('companyAddonRoute.post("/cancel", AuthMiddleware_1.default, '),
    ],
}

# --- SAFE_EXPIRY: the old hourly jobs stop switching users off / releasing numbers
SAFE_PREAMBLE = """                /*MCM_SAFE_EXPIRY_V1*/
                /* A licensing company is never touched here (its lifecycle is).
                   LICENSING_SAFE_EXPIRY=on (the default) touches nobody and logs
                   what it would have done; =off is the old behaviour, exactly. */
                const safeExpiry = require("../helpers/licensing/safeExpiry");
                const licensingCompanyUuids = yield safeExpiry.licensingCompanies();
                const oldJobCompanies = expiredCompanies.filter((company) => !licensingCompanyUuids.has(company.uuid));
                if (safeExpiry.on()) {
                    yield safeExpiry.%s(%s, oldJobCompanies);
                    return expiredCompanies.length > 0 ? "Success" : "No records found";
                }
                expiredCompanies.splice(0, expiredCompanies.length, ...oldJobCompanies);
"""
PLAN_INACTIVE_AT = """                let processedCount = 0;
                let failedCount = 0;
                for (const company of expiredCompanies) {
                    try {
                        yield User_1.default.update({ status: 'INACTIVE' }, { where: { company_uuid: company.uuid } });
"""
PLAN_INACTIVE = (SAFE_PREAMBLE % ("wouldDeactivate", "User_1.default")) + PLAN_INACTIVE_AT
RELEASE_AT = """                if (expiredCompanies.length > 0) {
                    for (const company of expiredCompanies) {
                        const getCompanyDid = yield DIDNumber_1.default.findAll"""
RELEASE = (SAFE_PREAMBLE % ("wouldRelease", "DIDNumber_1.default")) + RELEASE_AT

# --- an admin of a suspended (EXPIRED) licensing company signs in with the
# plan-renewal session; let it read Licensing and pay (Renew now, top up)
RENEW_ROUTES_AT = """    "POST:/api/payment/upgrade-trial-plan",
]);"""
RENEW_ROUTES = """    "POST:/api/payment/upgrade-trial-plan",
    /*MCM_LICENSING_V1 a suspended licensing company's admin may see Licensing and pay */
    "GET:/api/licensing/snapshot",
    "POST:/api/licensing/renewal/simulate",
    "POST:/api/licensing/wallet/top-up",
]);"""

PATCHES = [
    ("app.js", [(MOUNT_AT, MOUNT, "app.js mount after /api/company-addon"), (CRON_AT, CRON, "app.js cron 01:20 comment")]),
    ("controllers/CronController.js", [(OLD_RENEW_AT, OLD_RENEW, "renewPlanCron where"), (PLAN_INACTIVE_AT, PLAN_INACTIVE, "planInactive loop"), (RELEASE_AT, RELEASE, "releaseInactiveDID loop")]),
    ("middlewares/AuthMiddleware.js", [(RENEW_ROUTES_AT, RENEW_ROUTES, "PLAN_RENEW_ALLOWED_ROUTES end")]),
] + [(f, edits) for f, edits in GUARDS.items()]


def plan(dist):
    """Work out every write before doing any. Returns [(path, new_text, kind)]."""
    if not os.path.isfile(os.path.join(dist, "app.js")):
        raise Stop("%s does not look like default-api dist/ (no app.js)" % dist)
    for need in ("models/DIDNumber.js", "middlewares/AuthMiddleware.js", "middlewares/AdminMiddleware.js", "services/RoleResolverService.js",
                 "services/AdminScopeService.js", "config/database.js"):
        if not os.path.isfile(os.path.join(dist, need)):
            raise Stop("missing %s - this patch was cut for a tree that has it" % need)
    writes = []
    for rel, edits in PATCHES:
        path = os.path.join(dist, rel)
        src = open(path, encoding="utf-8").read()
        if MARKER in src:
            continue
        out = src
        for anchor, repl, label in edits:
            out = edit(out, anchor, repl, label)
        guards = sum(1 for _a, r, _l in edits if GUARD in r)
        writes.append((path, out, "patch (%d billing route guard%s)" % (guards, "" if guards == 1 else "s") if guards else "patch"))
    for rel, mine in HELPERS.items():
        path = os.path.join(dist, rel)
        new = open(os.path.join(HERE, mine), encoding="utf-8").read()
        old = open(path, encoding="utf-8").read() if os.path.isfile(path) else None
        if old != new:
            writes.append((path, new, "install" if old is None else "update"))
    return writes


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    if len(args) != 1:
        print(__doc__)
        return 2
    dist = os.path.abspath(args[0])
    try:
        writes = plan(dist)
    except Stop as e:
        print("STOPPING: %s. Nothing was written." % e, file=sys.stderr)
        return 3
    if not writes:
        print("   nothing to do - %s already carries %s" % (dist, MARKER))
        return 0
    for path, text, kind in writes:
        rel = os.path.relpath(path, dist)
        print("   would %s %s" % (kind, rel) if check else "   %s %s" % (kind, rel))
        if "--diff" in sys.argv and (kind.startswith("patch") or (kind == "update" and rel.endswith("helpers/licensing/gateway.js"))):
            old = open(path, encoding="utf-8").read().splitlines()
            for line in difflib.unified_diff(old, text.splitlines(), "live/" + rel, "patched/" + rel, n=1, lineterm=""):
                print("      | " + line[:200])
    if check:
        return 0
    for path, text, kind in writes:
        if os.path.isfile(path):
            shutil.copy2(path, "%s.bak-licensing-%s" % (path, STAMP))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp-licensing"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
