"use strict";

const fs = require("fs");
const path = require("path");
const root = process.argv[2];
if (!root) throw new Error("usage: node patch-live-dist.cjs /path/to/default-api/dist");

const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const write = (relative, value) => fs.writeFileSync(path.join(root, relative), value);
const insertAfter = (source, marker, addition, label) => {
  if (source.includes(addition.trim())) return source;
  const at = source.indexOf(marker);
  if (at === -1 || source.indexOf(marker, at + marker.length) !== -1) {
    throw new Error(`${label} marker missing or not unique`);
  }
  return source.slice(0, at + marker.length) + addition + source.slice(at + marker.length);
};

function patchCompanyPolicy() {
  const relative = "services/CompanyPolicyService.js";
  let source = read(relative);
  source = insertAfter(
    source,
    'const companySection_1 = require("../lib/companySection");\n',
    'const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));\n',
    "CompanyPolicyService import",
  );
  if (!source.includes("CompanyPolicyService.seedNewUserSettings = (auth, defaults, explicit, siteUuid)")) {
    const startMarker = "CompanyPolicyService.seedNewUserSettings = ";
    const endMarker = "\n/**\n * Which locked rules an update would change.";
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    if (start === -1 || end === -1) throw new Error("CompanyPolicyService seed block not found");
    const replacement = `CompanyPolicyService.seedNewUserSettings = (auth, defaults, explicit, siteUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const policy = yield _a.readPolicy(auth);
    let seeded = (0, companyRuleFlags_1.applyCompanyRules)(policy.source === "none" ? null : policy.settings, defaults);
    if (policy.source !== "none") {
        seeded = (0, exports.seedInternationalCalling)(seeded, policy.settings, explicit);
        seeded = (0, newUserSeeds_1.seedTranscriptionDefault)(seeded, policy.settings, explicit);
    }
    const office = yield SitePolicyService_1.default.effective((auth === null || auth === void 0 ? void 0 : auth.company_uuid) || "", siteUuid);
    const withOffice = (0, companyRuleFlags_1.applyCompanyRules)(office.source === "none" ? null : office.settings, seeded.settings, explicit);
    return {
        settings: withOffice.settings,
        applied: Array.from(new Set([...seeded.applied, ...withOffice.applied])),
    };
});`;
    source = source.slice(0, start) + replacement + source.slice(end);
  }
  write(relative, source);
}

function patchUserController() {
  const relative = "controllers/UserController.js";
  let source = read(relative);
  const start = source.indexOf(".seedNewUserSettings(userData, defaultGeneralSetting,");
  if (start === -1) throw new Error("UserController seed call not found");
  const end = source.indexOf(").settings;", start);
  if (end === -1) throw new Error("UserController seed call ending not found");
  const block = source.slice(start, end + ").settings;".length);
  if (!block.includes(", site_uuid)).settings;")) {
    const patched = block.replace(/(void 0 : _[a-z]+\.settings)\)\)\.settings;$/, "$1, site_uuid)).settings;");
    if (patched === block) throw new Error("UserController seed arguments did not match expected live shape");
    source = source.slice(0, start) + patched + source.slice(end + ").settings;".length);
  }
  write(relative, source);
}

function patchPolicyLock() {
  const relative = "middlewares/CompanyPolicyLock.js";
  let source = read(relative);
  source = insertAfter(
    source,
    'const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));\n',
    'const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));\n',
    "CompanyPolicyLock import",
  );
  source = source.replace('attributes: ["uuid", "settings"],', 'attributes: ["uuid", "site_uuid", "settings"],');
  const oldLine = '        const violations = (yield CompanyPolicyService_1.default.lockedViolations(auth, parseSettings(stored.settings) || {}, incoming)).filter((field) => field !== "role");';
  if (source.includes(oldLine)) {
    const next = `        const [companyViolations, officeViolations] = yield Promise.all([
            CompanyPolicyService_1.default.lockedViolations(auth, parseSettings(stored.settings) || {}, incoming),
            SitePolicyService_1.default.lockedViolations(auth.company_uuid, stored.site_uuid, parseSettings(stored.settings) || {}, incoming),
        ]);
        const companyMode = String(process.env.COMPANY_POLICY_LOCK || "report").trim().toLowerCase();
        const officeMode = String(process.env.OFFICE_POLICY_LOCK || "enforce").trim().toLowerCase();
        const enforced = Array.from(new Set([
            ...(companyMode === "enforce" ? companyViolations : []),
            ...(officeMode === "enforce" ? officeViolations : []),
        ])).filter((field) => field !== "role");
        if (enforced.length) {
            return res.status(403).json({
                success: false,
                message: "Your company or office has locked these settings. Ask an admin to change them.",
                locked_fields: enforced,
            });
        }
        const reported = Array.from(new Set([
            ...(companyMode === "enforce" ? [] : companyViolations),
            ...(officeMode === "enforce" ? [] : officeViolations),
        ]))
            .filter((field) => field !== "role");`;
    source = source.replace(oldLine, next);
  } else if (!source.includes("officeViolations")) {
    throw new Error("CompanyPolicyLock violation block not found");
  }
  const oldIf = `        if (violations.length) {
            /* Two modes. \`report\` (the default) only writes a log line, so the
               first days on a live box show whether ordinary saves trip the
               comparison on a harmless shape difference - a person's own
               settings page rewrites several of these objects on every save,
               and a false 403 there would stop everybody who is not an admin
               from saving anything. \`enforce\` refuses. Flip it with
               COMPANY_POLICY_LOCK=enforce once the log has stayed quiet. */
            const mode = String(process.env.COMPANY_POLICY_LOCK || "report").trim().toLowerCase();
            if (mode === "enforce") {
                return res.status(403).json({
                    success: false,
                    message: "Your company has locked these settings. Ask an admin to change them.",
                    locked_fields: violations,
                });
            }
            console.warn("companyPolicyLock: report mode, would have refused", JSON.stringify({
                user: auth.uuid,
                target: targetUuid,
                company: auth.company_uuid,
                locked_fields: violations,
            }));
        }`;
  const newIf = `        if (reported.length) {
            console.warn("companyPolicyLock: report mode, would have refused", JSON.stringify({
                user: auth.uuid,
                target: targetUuid,
                company: auth.company_uuid,
                locked_fields: reported,
            }));
        }`;
  if (source.includes(oldIf)) source = source.replace(oldIf, newIf);
  else if (!source.includes("if (reported.length)")) throw new Error("CompanyPolicyLock mode block not found");
  write(relative, source);
}

function patchSiteRoute() {
  const relative = "routers/siteRoute.js";
  let source = read(relative);
  source = insertAfter(
    source,
    'const PermissionGuard_1 = require("../middlewares/PermissionGuard");\n',
    'const RoleGuard_1 = require("../middlewares/RoleGuard");\nconst SitePolicyController_1 = __importDefault(require("../controllers/SitePolicyController"));\n',
    "siteRoute imports",
  );
  source = insertAfter(
    source,
    "const { list, upsert, rDelete, siteUserList } = new SiteController_1.default();\n",
    "const policy = new SitePolicyController_1.default();\n",
    "siteRoute controller",
  );
  if (!source.includes('siteRoute.post("/policy/effective"')) {
    const marker = 'siteRoute.post("/user", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(siteUserList));\n';
    const routes = `siteRoute.post("/policy/effective", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(policy.effective));
siteRoute.post("/policy/effective/user/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)("account_setting.access.USER.action.view", { target: (req) => req.params.uuid, mode: "report" }), (0, responseHelper_1.catchErrors)(policy.effective));
siteRoute.post("/policy/list/:site_uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(policy.list));
siteRoute.post("/policy/get/:site_uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(policy.get));
siteRoute.post("/policy/save/:site_uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)("account_setting.access.SITE.action.edit", { mode: "report" }), (0, responseHelper_1.catchErrors)(policy.save));
siteRoute.post("/policy/history/:site_uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(policy.history));
`;
    source = insertAfter(source, marker, routes, "siteRoute policy routes");
  }
  write(relative, source);
}

patchCompanyPolicy();
patchUserController();
patchPolicyLock();
patchSiteRoute();
console.log("live dist office-policy integration patched without replacing unrelated artifacts");
