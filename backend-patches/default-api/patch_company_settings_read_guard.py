"""TS-2 - stop every signed-in person reading the company's security policy.

Applied to the COMPILED dist on 181 (104.194.8.181, hostname reliablesite):
    dist/middlewares/CompanySettingsReadGuard.js      (NEW FILE)
    dist/routers/TenantRouter/tenantCompanySettings.js
    dist/controllers/Tenant/TenantCompanySettingsController.js

WHAT IS WRONG
-------------
Read from the live compiled bytes on 181, 20 Sep 2026:

  tenantCompanySettings.js  md5 f4e1d0f0608908409aad6fab15b8f291
    :14  list     AuthMiddleware and nothing else
    :15  get      AuthMiddleware and nothing else
    :18  save     AuthMiddleware + RequirePermission + section guard   <- CONTROL
    :19  history  AuthMiddleware and nothing else
    :20  policy   AuthMiddleware and nothing else

The `save` line sitting between them, carrying two guards, is the control: this
router knows how to gate a route when it wants to.

It is deliberate. tenant-api's CompanySettingsController.js says so in its own
header, lines 4-9: "list ... everyone signed in", "get ... everyone signed in",
"history ... everyone signed in", "policy ... everyone signed in", against
"save ... ADMIN only". Deliberate is not the same as safe.

`company_security` matches tenant-api's SECTION_NAME_RE, so it is a valid
section, and the platform stores real secrets in it. dist/services/ScimService.js
reads, out of that one section:

    provisioning.scim.token_hash   sha256 of the SCIM bearer token
    allowed_domains                which e-mail domains may sign in
    idle_timeout                   {enabled, seconds}

plus the IP allowlist and its break-glass windows (services/IpAllowlistService.js,
lib/ip-allowlist.js). `list` hands all of it, unfiltered, to anyone signed in;
`history` hands over every previous version with the name of whoever changed it.

DOES A READ GUARD BREAK A LEGITIMATE SCREEN? YES - ONE OF THEM DOES.
--------------------------------------------------------------------
`list` MUST NOT be gated. On the website `listSections()` is called by
`fetchCompanyDefaults` (src/lib/company-defaults.ts), and `fetchCompanyDefaults`
has roughly sixty call sites. Two of them settle it:

  src/layout/auth-layout.tsx:34   useIdleTimeout()        - wraps EVERY page
  src/components/custom/company-logo-mark.tsx:26          - the header logo

An administrators-only `list` would leave every non-administrator on the
platform with no header logo, no idle timeout, no recording-access rule, no
transfer permissions and no messaging permissions. That is an outage, not a fix.

`get` must not be gated wholesale either. Its non-admin callers are
`getSection('duty_policy')` and `getSection('break_reasons')`
(src/hooks/use-agent-duty.ts:172,184), `getSection('campaign_timers')`
(src/hooks/use-campaign-timers.ts:22) and the queue grace read - all of which
ordinary agents legitimately need. None of them asks for `company_security`.

So the fix is by SHAPE, not by route:

    returns EVERYTHING  list, policy   -> redact for non-admins, never refuse
    names ONE section   get, history   -> refuse when the section is sensitive
    writes ONE section  save           -> refuse when the section is sensitive

`save` is included on purpose. Without it a caller who was redacted on read and
then saved the screen back would overwrite the SCIM token hash and the IP
allowlist with their reduced copy. Read and write are gated by one rule so that
cannot happen.

Non-admins keep `company_security.idle_timeout`, by allowlist, because the
idle-timeout hook on every page reads it and it is not a secret. The timeout is
enforced server-side in AuthMiddleware.js regardless of what a browser reads.

WHAT IS NOT TOUCHED
-------------------
- No guard MODE is changed anywhere. The report-mode guards are the security
  engineer's lane. This patch adds new guards; it re-modes nothing.
- PermissionGuard.js is not touched.
- tenant-api is not touched. The gateway is where this belongs: it is the only
  door the browser comes through, and it is the only place that already knows
  the caller's resolved system role.
- No schema change, no customer data read or written.

ONE THING THIS ENGINEER COULD NOT CHECK
---------------------------------------
The `policy` route has NO caller in this website: it has no entry in
src/services/api/routes.tsx and no import anywhere in src/. It is redacted
rather than gated for that reason - the mobile app lives in a separate
repository this session cannot see, and a redacted reply keeps an unknown
caller working while still closing the leak. If the mobile app turns out to
need the full security section, that is a product decision, not a bug in this
patch.

Usage
-----
    python3 patch_company_settings_read_guard.py [DIST_ROOT]          # dry run. THE DEFAULT.
    python3 patch_company_settings_read_guard.py --apply [DIST_ROOT]  # the only form that writes

`--check` is accepted and means the same as the default: nothing is written.

The new middleware file is shipped beside this script as
    backend-patches/default-api/CompanySettingsReadGuard.dist.js
and must be copied to /tmp/CompanySettingsReadGuard.js on the target before the
patcher runs; apply-company-settings-read-guard.sh does that.

Idempotent: a second run finds the marker in both patched files, prints ALREADY
APPLIED, writes nothing and leaves both md5s unchanged.
"""

import hashlib
import io
import os
import shutil
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
MARKER = "MCM_COMPANY_SETTINGS_READ_GUARD_V1"

GUARD_REL = "middlewares/CompanySettingsReadGuard.js"
ROUTER_REL = "routers/TenantRouter/tenantCompanySettings.js"
CONTROLLER_REL = "controllers/Tenant/TenantCompanySettingsController.js"

GUARD_SOURCE_DEFAULT = "/tmp/CompanySettingsReadGuard.js"

# ---------------------------------------------------------------- router ----
R_OLD_REQUIRE = """const CompanySettingsSectionGuard_1 = require("../../middlewares/CompanySettingsSectionGuard");
"""
R_NEW_REQUIRE = """const CompanySettingsSectionGuard_1 = require("../../middlewares/CompanySettingsSectionGuard");
/* MCM_COMPANY_SETTINGS_READ_GUARD_V1 - who may read and overwrite the
   `company_security` section. See middlewares/CompanySettingsReadGuard.js. */
const CompanySettingsReadGuard_1 = require("../../middlewares/CompanySettingsReadGuard");
"""

R_OLD_GET = """tenantCompanySettingsRoute.post("/user/company-settings/get", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(get));
"""
R_NEW_GET = """tenantCompanySettingsRoute.post("/user/company-settings/get", AuthMiddleware_1.default, (0, CompanySettingsReadGuard_1.RequireAdminForSensitiveSection)(), (0, responseHelper_1.catchErrors)(get));
"""

R_OLD_HISTORY = """tenantCompanySettingsRoute.post("/user/company-settings/history", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(history));
"""
R_NEW_HISTORY = """tenantCompanySettingsRoute.post("/user/company-settings/history", AuthMiddleware_1.default, (0, CompanySettingsReadGuard_1.RequireAdminForSensitiveSection)(), (0, responseHelper_1.catchErrors)(history));
"""

R_OLD_SAVE = """(0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(), (0, responseHelper_1.catchErrors)(save));
"""
R_NEW_SAVE = """(0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(), (0, CompanySettingsReadGuard_1.RequireAdminForSensitiveSection)(), (0, responseHelper_1.catchErrors)(save));
"""

# ------------------------------------------------------------ controller ----
C_OLD_IMPORT = """const CampaignApiService_1 = require("../../services/CampaignApiService");
"""
C_NEW_IMPORT = """const CampaignApiService_1 = require("../../services/CampaignApiService");
/* MCM_COMPANY_SETTINGS_READ_GUARD_V1 */
const CompanySettingsReadGuard_1 = require("../../middlewares/CompanySettingsReadGuard");
"""

C_OLD_PASSTHROUGH = """const passThrough = (req, res, endpoint, body) => __awaiter(void 0, void 0, void 0, function* () {
    const { db_name } = req.auth;
    try {
        const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/${endpoint}`, "POST", body, req === null || req === void 0 ? void 0 : req.auth);
        return res.status(200).json(tenantApiResponse.data);
    }
"""
C_NEW_PASSTHROUGH = """const passThrough = (req, res, endpoint, body, transform) => __awaiter(void 0, void 0, void 0, function* () {
    const { db_name } = req.auth;
    try {
        const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/${endpoint}`, "POST", body, req === null || req === void 0 ? void 0 : req.auth);
        /* MCM_COMPANY_SETTINGS_READ_GUARD_V1 - `list` and `policy` return every
           section, so they are redacted for a non-administrator rather than
           refused: `list` is the read that every page of the website depends
           on and must never fail for an ordinary member of the company. */
        const payload = transform
            ? yield transform(tenantApiResponse.data, req)
            : tenantApiResponse.data;
        return res.status(200).json(payload);
    }
"""

C_OLD_LIST = """    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "list", req.body || {});
        });
    }
"""
C_NEW_LIST = """    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            /* MCM_COMPANY_SETTINGS_READ_GUARD_V1 */
            return passThrough(req, res, "list", req.body || {}, (data, request) => __awaiter(this, void 0, void 0, function* () {
                var _a, _b;
                const sections = (_b = (_a = data === null || data === void 0 ? void 0 : data.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.sections;
                if (!sections)
                    return data;
                const admin = yield (0, CompanySettingsReadGuard_1.isAdminCaller)(request === null || request === void 0 ? void 0 : request.auth);
                if (admin)
                    return data;
                return Object.assign({}, data, {
                    data: Object.assign({}, data.data, {
                        result: Object.assign({}, data.data.result, {
                            sections: (0, CompanySettingsReadGuard_1.redactSectionsMap)(sections, false),
                        }),
                    }),
                });
            }));
        });
    }
"""

C_OLD_POLICY = """    policy(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "policy", {});
        });
    }
"""
C_NEW_POLICY = """    policy(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            /* MCM_COMPANY_SETTINGS_READ_GUARD_V1 */
            return passThrough(req, res, "policy", {}, (data, request) => __awaiter(this, void 0, void 0, function* () {
                var _a, _b;
                const result = (_a = data === null || data === void 0 ? void 0 : data.data) === null || _a === void 0 ? void 0 : _a.result;
                if (!result || ((_b = result) === null || _b === void 0 ? void 0 : _b.settings) === undefined)
                    return data;
                const admin = yield (0, CompanySettingsReadGuard_1.isAdminCaller)(request === null || request === void 0 ? void 0 : request.auth);
                if (admin)
                    return data;
                return Object.assign({}, data, {
                    data: Object.assign({}, data.data, {
                        result: Object.assign({}, result, {
                            settings: (0, CompanySettingsReadGuard_1.redactPolicySettings)(result.settings, false),
                        }),
                    }),
                });
            }));
        });
    }
"""

# Symbols that must survive untouched in each patched file.
ROUTER_CONTROLS = (
    'RequirePermission)("phone_system_action.action.edit")',   # save's existing guard
    'tenantCompanySettingsRoute.post("/user/company-settings/list"',
)
CONTROLLER_CONTROLS = (
    'String((body === null || body === void 0 ? void 0 : body.section) || "") === "queue"',  # queue mirror
    "error.statusCode === 409",                                                              # 409 conflict path
)


def md5_of(path):
    return hashlib.md5(io.open(path, "rb").read()).hexdigest()


def fit(label, source, pairs, controls):
    """Assert every anchor appears exactly once and every control is present."""
    for name, anchor in pairs:
        n = source.count(anchor)
        if n != 1:
            raise SystemExit(
                "ABORT: %s anchor '%s' matched %d times, expected exactly 1 - the "
                "compiled file has drifted; re-read it on 181 before patching."
                % (label, name, n)
            )
    for control in controls:
        if control not in source:
            raise SystemExit("ABORT: %s control %r is missing - wrong file?" % (label, control))
    print("OK    %s: %d anchors matched once, %d controls present"
          % (label, len(pairs), len(controls)))


def write_patched(path, patched, tag):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-" + tag + "-" + stamp
    shutil.copy2(path, backup)        # backup and rewrite, one operation
    io.open(path, "w", encoding="utf-8").write(patched)
    print("backup: %s" % backup)
    print("PATCHED %s  md5 after: %s" % (path, md5_of(path)))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in sys.argv
    dist = args[0] if args else DIST_DEFAULT
    guard_source = args[1] if len(args) > 1 else GUARD_SOURCE_DEFAULT

    guard_path = os.path.join(dist, GUARD_REL)
    router_path = os.path.join(dist, ROUTER_REL)
    controller_path = os.path.join(dist, CONTROLLER_REL)

    for p in (router_path, controller_path):
        if not os.path.exists(p):
            raise SystemExit("ABORT: missing file: %s" % p)
    if not os.path.exists(guard_source):
        raise SystemExit(
            "ABORT: the new middleware is not at %s - apply-company-settings-read-guard.sh "
            "ships it there before running this patcher." % guard_source
        )

    router = io.open(router_path, encoding="utf-8").read()
    controller = io.open(controller_path, encoding="utf-8").read()

    print("router:     %s  md5 before: %s" % (router_path, md5_of(router_path)))
    print("controller: %s  md5 before: %s" % (controller_path, md5_of(controller_path)))
    print("guard file: %s  %s" % (guard_path,
                                  "exists" if os.path.exists(guard_path) else "absent (will be installed)"))

    if MARKER in router and MARKER in controller and os.path.exists(guard_path):
        print("ALREADY APPLIED - marker %s present in both files and the middleware "
              "is installed. Nothing written." % MARKER)
        print("md5 after:  router %s  (unchanged)" % md5_of(router_path))
        print("md5 after:  controller %s  (unchanged)" % md5_of(controller_path))
        return 0
    if (MARKER in router) != (MARKER in controller):
        raise SystemExit(
            "ABORT: half-applied - the marker is in one file but not the other. "
            "Roll back with rollback-company-settings-read-guard.sh, then re-apply."
        )

    fit("router", router, (
        ("section-guard require", R_OLD_REQUIRE),
        ("get route", R_OLD_GET),
        ("history route", R_OLD_HISTORY),
        ("save route tail", R_OLD_SAVE),
    ), ROUTER_CONTROLS)

    fit("controller", controller, (
        ("campaign-api import", C_OLD_IMPORT),
        ("passThrough", C_OLD_PASSTHROUGH),
        ("list method", C_OLD_LIST),
        ("policy method", C_OLD_POLICY),
    ), CONTROLLER_CONTROLS)

    new_router = router
    for old, new in ((R_OLD_REQUIRE, R_NEW_REQUIRE), (R_OLD_GET, R_NEW_GET),
                     (R_OLD_HISTORY, R_NEW_HISTORY), (R_OLD_SAVE, R_NEW_SAVE)):
        new_router = new_router.replace(old, new, 1)

    new_controller = controller
    for old, new in ((C_OLD_IMPORT, C_NEW_IMPORT), (C_OLD_PASSTHROUGH, C_NEW_PASSTHROUGH),
                     (C_OLD_LIST, C_NEW_LIST), (C_OLD_POLICY, C_NEW_POLICY)):
        new_controller = new_controller.replace(old, new, 1)

    # Post-conditions.
    if new_router == router or new_controller == controller:
        raise SystemExit("ABORT: a replacement produced no change")
    if new_router.count("RequireAdminForSensitiveSection)()") != 3:
        raise SystemExit(
            "ABORT: expected the new guard on exactly 3 routes (get, history, save), found %d"
            % new_router.count("RequireAdminForSensitiveSection)()")
        )
    if "company-settings/list\", AuthMiddleware_1.default, (0, CompanySettingsReadGuard_1" in new_router:
        raise SystemExit(
            "ABORT: the guard landed on `list`. `list` must never be gated - every "
            "page of the website depends on it for non-administrators."
        )
    if "mode:" in R_NEW_GET + R_NEW_HISTORY + R_NEW_SAVE:
        raise SystemExit("ABORT: this patch must not set a guard mode")
    for label, before, after, controls in (
        ("router", router, new_router, ROUTER_CONTROLS),
        ("controller", controller, new_controller, CONTROLLER_CONTROLS),
    ):
        for control in controls:
            if after.count(control) != before.count(control):
                raise SystemExit("ABORT: this patch moved %s control %r" % (label, control))
    print("OK    post-conditions: guard on get/history/save only, `list` ungated, controls unmoved")

    if check_only:
        print("\n--check: the patch fits. NOTHING WRITTEN, NOTHING RELOADED.")
        return 0

    # The middleware is installed FIRST: a router that requires a file which is
    # not there yet will not load.
    shutil.copy2(guard_source, guard_path)
    print("installed: %s  md5 %s" % (guard_path, md5_of(guard_path)))
    write_patched(router_path, new_router, "csreadguard")
    write_patched(controller_path, new_controller, "csreadguard")
    print("\nNext: node --check each of the three files, then reload "
          "(deploy step, owner approval).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
