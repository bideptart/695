#!/usr/bin/env python3
"""Company-settings read guard (MCM_COMPANY_SETTINGS_READ_GUARD_V1) re-cut for 104.131.68.96; usage in README.md."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import _s1_engine as engine  # noqa: E402

MARKER = "MCM_COMPANY_SETTINGS_READ_GUARD_V1"
ROUTER = "routers/TenantRouter/tenantCompanySettings.js"
CONTROLLER = "controllers/Tenant/TenantCompanySettingsController.js"
GUARD = "middlewares/CompanySettingsReadGuard.js"
PAYLOAD = os.path.join(HERE, "payload", "CompanySettingsReadGuard.js")
# Read on 104.131.68.96 at 2026-09-25T12:22:38Z.
PRE_ROUTER = "505119ba506810fced05d2ba7d76fcb3"
PRE_CONTROLLER = "ccaf353e8c6968ed7c728629b12fe40f"
POST_ROUTER = "b7d2c89734f1efc49e1991a569cb9f8a"
POST_CONTROLLER = "8518f1de5988a45d355d1f1e7b654cc9"

# Copied from ../default-api/patch_company_settings_read_guard.py; only the controller import anchor is new.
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

# This host's controller has no campaign-api import (no queue mirror), so the require goes after TenantApiService.
C_OLD_IMPORT = """const TenantApiService_1 = require("../../services/TenantApiService");
"""
C_NEW_IMPORT = """const TenantApiService_1 = require("../../services/TenantApiService");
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


def postcheck(before, after):
    r = after[ROUTER]
    if r.count("RequireAdminForSensitiveSection)()") != 3:
        raise engine.Refused("expected the guard on exactly get, history and save")
    for route in ("list", "policy"):
        if 'company-settings/%s", AuthMiddleware_1.default, (0, CompanySettingsReadGuard_1' % route in r:
            raise engine.Refused("the guard landed on `%s`, which must stay open and be redacted instead" % route)
    if after[CONTROLLER].count("redactSectionsMap)(sections, false)") != 1 or after[CONTROLLER].count("redactPolicySettings)(result.settings, false)") != 1:
        raise engine.Refused("list and policy must each redact exactly once")


SPEC = engine.Spec(
    marker=MARKER,
    edits={
        ROUTER: [(R_OLD_REQUIRE, R_NEW_REQUIRE), (R_OLD_GET, R_NEW_GET),
                 (R_OLD_HISTORY, R_NEW_HISTORY), (R_OLD_SAVE, R_NEW_SAVE)],
        CONTROLLER: [(C_OLD_IMPORT, C_NEW_IMPORT), (C_OLD_PASSTHROUGH, C_NEW_PASSTHROUGH),
                     (C_OLD_LIST, C_NEW_LIST), (C_OLD_POLICY, C_NEW_POLICY)],
    },
    installs={GUARD: PAYLOAD},
    accept_pre={ROUTER: [PRE_ROUTER], CONTROLLER: [PRE_CONTROLLER]},
    expect_post={ROUTER: {PRE_ROUTER: POST_ROUTER}, CONTROLLER: {PRE_CONTROLLER: POST_CONTROLLER}},
    controls={
        ROUTER: ['RequirePermission)("phone_system_action.action.edit")',
                 'tenantCompanySettingsRoute.post("/user/company-settings/list"',
                 'tenantCompanySettingsRoute.post("/user/company-settings/policy", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(policy));'],
        CONTROLLER: ['const BASE = "user/company-settings";', "error.statusCode === 409"],
    },
    postcheck=postcheck,
)

if __name__ == "__main__":
    sys.exit(engine.main(SPEC, sys.argv[1:]))
