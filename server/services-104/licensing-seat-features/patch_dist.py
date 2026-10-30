#!/usr/bin/env python3
"""Features follow the seat's plan: installs MCM_LICENSING_SEAT_FEATURES_V1 into a
default-api dist/ tree. Design: docs/LICENSING-SEAT-FEATURES.md.

    patch_dist.py <dist dir> --check     say what would change, write nothing
    patch_dist.py <dist dir>             write (each touched file backed up first)

Used by apply-seat-features.sh on a scratch copy (which the tests then run
against) and, with --apply, on the live tree - so what is tested is what is
installed.

REFUSES unless the licensing kit (MCM_LICENSING_V1) is already in this dist,
including its companies write-back (store.sequelize.js syncCompany: plan_status /
plan_expiration_date / plan_uuid / licenses). Without that write-back a seat plan
could be read for a company whose plan row is not kept in step.

What it does (every call site is behind seatPlan.mode() !== "off", so with
LICENSING_SEAT_FEATURES unset or off nothing new runs):
  new file    helpers/licensing/seatPlan.js         the resolver (cached, fails to the company plan)
  A  middlewares/AuthMiddleware.js                  req.auth.seat_plan_uuid (on) / seat_plan_report_uuid (report);
                                                    req.auth.plan_uuid is NOT changed
  C  services/PermissionTreeService.js              role_features(seat plan, role) before the company plan's;
                                                    custom role clamped to the seat plan; report logging;
                                                    clearCache() also clears the seat cache
  B  helpers/PlanEntitlementGuard.js                module gate reads the seat plan's tree (still PLAN_ENFORCE's mode)
  E  helpers/DialTierGuard.js                       Sell dial tiers from the seat plan
  F  controllers/UserController.js (info)           role_data / custom_role_data trees, user_info.seat_plan(_features)
  G  controllers/VideoController.js (x2)            videoFeatures from the seat plan for a member of the company

Not touched: rate cards, wallet/allowance pools, storage, numbers, concurrency
(companies.licenses / the dialplan), socket-api, tenant-api, the portal.

Every edit is an exact-text anchor that must occur the stated number of times
(1, or 2 for the two identical video handlers). If default-api has changed
underneath, this stops, names the anchor and writes NOTHING. A file that already
carries the marker is left alone, so a second run changes nothing.

Backups: <file>.bak-licensing-seat-<PATCH_STAMP> beside each patched file.
"""
import os
import shutil
import sys
import time

MARKER = "MCM_LICENSING_SEAT_FEATURES_V1"
HERE = os.path.dirname(os.path.abspath(__file__))
STAMP = os.environ.get("PATCH_STAMP") or time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
SEAT = 'require("../helpers/licensing/seatPlan")'
HELPERS = {"helpers/licensing/seatPlan.js": "lib/seatPlan.js"}


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    n = src.count(anchor)
    if n != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, n, times))
    return src.replace(anchor, replacement)


# --- A: AuthMiddleware -------------------------------------------------------------
AUTH_AT = "            req.auth = response;\n"
AUTH = AUTH_AT + '''            /*MCM_LICENSING_SEAT_FEATURES_V1 the person's seat plan (helpers/licensing/seatPlan).
              Adds req.auth.seat_plan_uuid (on) or seat_plan_report_uuid (report).
              req.auth.plan_uuid stays the company's. Never throws, never blocks. */
            if (%s.mode() !== "off") {
                yield %s.attachSeatPlan(req.auth);
            }
''' % (SEAT, SEAT)

# --- C: PermissionTreeService ---------------------------------------------------------
PTS_PLAN_AT = '                const plan_uuid = String((_d = auth.plan_uuid) !== null && _d !== void 0 ? _d : "").trim();\n'
PTS_PLAN = PTS_PLAN_AT + '''                /*MCM_LICENSING_SEAT_FEATURES_V1 the seat plan's role tree first; the company
                  plan's stays next, so a seat plan without a tree for this role falls back. */
                const seatPlanUuid = String(auth.seat_plan_uuid || "").trim();
                if (seatPlanUuid && seatPlanUuid !== plan_uuid) {
                    candidates.push({ source: "plan_role_feature", tree: yield this.planRoleTree(seatPlanUuid, roleUuid, company_uuid) });
                }
'''
PTS_RET_AT = "            return { systemRole: identity.systemRole, roleUuid, customRoleUuid, chosen: (0, permissionTree_1.selectTree)(candidates) };\n"
PTS_RET = '''            /*MCM_LICENSING_SEAT_FEATURES_V1 custom role clamped to the seat plan (on); report logging. */
            let chosen = (0, permissionTree_1.selectTree)(candidates);
            if (%s.mode() !== "off") {
                chosen = yield %s.adjustChosen(this, auth, { systemRole: identity.systemRole, roleUuid, customRoleUuid, company_uuid, chosen });
            }
            return { systemRole: identity.systemRole, roleUuid, customRoleUuid, chosen };
''' % (SEAT, SEAT)
PTS_CLEAR_AT = '''    static clearCache(company_uuid) {
'''
PTS_CLEAR = PTS_CLEAR_AT + '''        /*MCM_LICENSING_SEAT_FEATURES_V1 seat plans are forgotten with the trees */
        if (%s.mode() !== "off") {
            %s.clearCache(company_uuid);
        }
''' % (SEAT, SEAT)

# --- B: PlanEntitlementGuard ----------------------------------------------------------
PEG_AT = '''            if (!tree || Object.keys(tree).length === 0) {
                source = "plan";
                tree = yield planTree(auth.plan_uuid);
            }
'''
PEG = PEG_AT + '''            /*MCM_LICENSING_SEAT_FEATURES_V1 a non-owner's module gate reads their seat plan */
            if (%s.mode() !== "off") {
                const seatAnswer = yield %s.guardTree(auth, tree, planTree, key, decide, route);
                if (seatAnswer) {
                    source = seatAnswer.source;
                    tree = seatAnswer.tree;
                }
            }
''' % (SEAT, SEAT)

# --- E: DialTierGuard -------------------------------------------------------------------
DT_AT = '''            const companyTree = unwrap(auth.plan_features);
            const features = Object.keys(companyTree).length ? companyTree : unwrap(plan && plan.features);
            const line = plan && plan.product_line;
'''
DT = '''            const companyTree = unwrap(auth.plan_features);
            let features = Object.keys(companyTree).length ? companyTree : unwrap(plan && plan.features);
            let line = plan && plan.product_line;
            /*MCM_LICENSING_SEAT_FEATURES_V1 Sell tiers follow the campaign creator's seat plan */
            if (%s.mode() !== "off") {
                const seatInputs = await %s.dialTierInputs(auth, { features, line }, (u) => planRow(Plan, u), (f, l) => decideDialMode({ line: l, features: f, mode, storedMode: null }));
                features = seatInputs.features;
                line = seatInputs.line;
            }
''' % (SEAT, SEAT)

# --- F: UserController.info -------------------------------------------------------------
UC_AT = '''            const response = {
                uuid,
                status,
                user_info: user_data,
'''
UC = '''            /*MCM_LICENSING_SEAT_FEATURES_V1 the person's own trees (company_info is unchanged) */
            if (%s.mode() !== "off") {
                yield %s.userInfoOverlay(req.auth, user_data);
            }
''' % (SEAT, SEAT) + UC_AT

# --- G: VideoController (validateMeeting + validateMeetingLegacy) -------------------
VC_AT = '''                    if (getCompany) {
                        videoApiResponse.data.data.result.videoFeatures =
                            (_g = (_f = getCompany === null || getCompany === void 0 ? void 0 : getCompany.plan_features) === null || _f === void 0 ? void 0 : _f.plan_features) === null || _g === void 0 ? void 0 : _g.video;
                    }
'''
VC = VC_AT + '''                    /*MCM_LICENSING_SEAT_FEATURES_V1 a member of this company gets their seat plan's video */
                    if (getCompany && %s.mode() !== "off") {
                        videoApiResponse.data.data.result.videoFeatures = yield %s.videoFeatures(request.auth || requestedData.userDetail, company_id, videoApiResponse.data.data.result.videoFeatures);
                    }
''' % (SEAT, SEAT)

PATCHES = [
    ("middlewares/AuthMiddleware.js", [(AUTH_AT, AUTH, "AuthMiddleware req.auth = response", 1)]),
    ("services/PermissionTreeService.js", [
        (PTS_PLAN_AT, PTS_PLAN, "contextForCaller plan_uuid", 1),
        (PTS_RET_AT, PTS_RET, "contextForCaller return", 1),
        (PTS_CLEAR_AT, PTS_CLEAR, "clearCache", 1),
    ]),
    ("helpers/PlanEntitlementGuard.js", [(PEG_AT, PEG, "planEntitlementCheck plan fallback", 1)]),
    ("helpers/DialTierGuard.js", [(DT_AT, DT, "dialTierGuard features/line", 1)]),
    ("controllers/UserController.js", [(UC_AT, UC, "info() response", 1)]),
    ("controllers/VideoController.js", [(VC_AT, VC, "validateMeeting videoFeatures", 2)]),
]
PATCHED_FILES = [rel for rel, _ in PATCHES]


def require_licensing_kit(dist):
    """The licensing kit and its companies write-back must already be installed."""
    app = os.path.join(dist, "app.js")
    store = os.path.join(dist, "helpers/licensing/store.sequelize.js")
    svc = os.path.join(dist, "helpers/licensing/licensingService.js")
    if not os.path.isdir(os.path.join(dist, "helpers/licensing")):
        raise Stop("dist/helpers/licensing is missing - install the licensing kit (apply-licensing.sh) first")
    if "MCM_LICENSING_V1" not in open(app, encoding="utf-8").read():
        raise Stop("app.js does not carry MCM_LICENSING_V1 - install the licensing kit first")
    for f in (store, svc):
        if not os.path.isfile(f):
            raise Stop("%s is missing - the licensing kit is incomplete" % os.path.relpath(f, dist))
    s = open(store, encoding="utf-8").read()
    if "syncCompany" not in s or "plan_status" not in s or "plan_expiration_date" not in s:
        raise Stop("helpers/licensing/store.sequelize.js has no companies plan-status write-back (syncCompany) - "
                   "install the licensing kit version that keeps companies in step first")


def plan(dist):
    """Work out every write before doing any. Returns [(path, new_text, kind)]."""
    if not os.path.isfile(os.path.join(dist, "app.js")):
        raise Stop("%s does not look like default-api dist/ (no app.js)" % dist)
    require_licensing_kit(dist)
    for need in ("helpers/permissionTree.js", "services/RoleResolverService.js", "config/database.js"):
        if not os.path.isfile(os.path.join(dist, need)):
            raise Stop("missing %s - this patch was cut for a tree that has it" % need)
    writes = []
    for rel, edits in PATCHES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            raise Stop("missing %s" % rel)
        src = open(path, encoding="utf-8").read()
        if MARKER in src:
            continue
        out = src
        for anchor, repl, label, times in edits:
            out = edit(out, anchor, repl, label, times)
        writes.append((path, out, "patch"))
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
    for path, _, kind in writes:
        print("   would %s %s" % (kind, os.path.relpath(path, dist)) if check else "   %s %s" % (kind, os.path.relpath(path, dist)))
    if check:
        return 0
    for path, text, kind in writes:
        if os.path.isfile(path):
            shutil.copy2(path, "%s.bak-licensing-seat-%s" % (path, STAMP))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp-licensing-seat"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
