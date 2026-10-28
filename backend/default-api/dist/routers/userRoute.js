"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const UserController_1 = __importDefault(require("../controllers/UserController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
/* MCM_LOGIN_SIP_AFTER_OTP_V1 */
const loginSipAfterOtp695_1 = require("../helpers/loginSipAfterOtp695");
const rolesRoute_1 = __importDefault(require("./rolesRoute"));
const AuditTrail_1 = require("../middlewares/AuditTrail");
const userRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
userRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.PEOPLE_RULES));
const UserValidator_1 = require("../validators/UserValidator");
const validator_1 = require("../middlewares/validator");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock");
const VoicemailPinPolicy_1 = require("../middlewares/VoicemailPinPolicy");
const RoleGuard_1 = require("../middlewares/RoleGuard");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
/* The role's own permission tree (Roles > Add role), read on the server for
   the first time. Keys under account_setting.access.USER.action.* are the
   ones the People page reads. Report mode by default: see
   middlewares/PermissionGuard.ts and PERMISSION_ENFORCE. */
const PEOPLE = "account_setting.access.USER.action";
const Main = new UserController_1.default();
/** Zapier Routes **/
userRoute.get("/me", (0, responseHelper_1.catchErrors)(Main.me));
userRoute.get("/send-message", (0, responseHelper_1.catchErrors)(Main.sendMessage));
userRoute.get("/get-virtual-number", (0, responseHelper_1.catchErrors)(Main.getVirtualNumber));
userRoute.post("/contacts", (0, responseHelper_1.catchErrors)(Main.addZapierContact));
/* MCM_LOGIN_SIP_AFTER_OTP_V1: a PLAN_RENEW session (handed out by /api/login
   before the e-mail code) reads its account here, but not the SIP credentials. */
userRoute.get("/info", AuthMiddleware_1.default, loginSipAfterOtp695_1.noSipForRestrictedSession, (0, responseHelper_1.catchErrors)(Main.info));
userRoute.post("/info-by-id", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.userInfoById));
userRoute.post("/forwarded-assignments", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.forwardedAssignments));
userRoute.get("/detail/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getUserDetail));
userRoute.post("/info/via/email", (0, responseHelper_1.catchErrors)(Main.infoViaEmail));
userRoute.post("/list", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.view`), (0, responseHelper_1.catchErrors)(Main.list));
userRoute.post("/list/chat", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.listChat));
/* Administrators only (helpers/roleGuard.ts). The handler adds the per-target
   rules: not yourself, not the account owner. `target` adds the scope question:
   is that person at one of my locations / in one of my groups? */
userRoute.delete("/delete/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.delete`, { target: (req) => { var _a; return (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid; } }), (0, responseHelper_1.catchErrors)(Main.delete));
/* Removed in the last 72 hours, and bringing one back. Restore has no tree key
   (see backend-patches/permissions/README.md); the scope question still applies. */
userRoute.post("/list-deleted", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.listDeleted));
userRoute.post("/restore/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequireInScope)(`${PEOPLE}.restore`, (req) => { var _a; return (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid; }), (0, responseHelper_1.catchErrors)(Main.restore));
userRoute.get("/cards", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.cardListing));
userRoute.post("/add-member", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.add`), (0, responseHelper_1.catchErrors)(Main.addMember));
userRoute.put("/update-settings/", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.upateNotificationSettings));
/* No uuid means "myself"; editing yourself never needs the edit box. */
userRoute.post("/update/:uuid?", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.edit`, { target: (req) => { var _a, _b; return ((_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid) || ((_b = req.auth) === null || _b === void 0 ? void 0 : _b.uuid); } }), CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(Main.update));
userRoute.post("/update-auto-recharge-settings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateAutoRecharge));
userRoute.post("/update-low-balance-settings", AuthMiddleware_1.default, (0, validator_1.validate)(UserValidator_1.updateLowBalanceSettings), (0, responseHelper_1.catchErrors)(Main.updateLowBalanceSettings));
userRoute.post("/assign-role-bulk-users", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, 
/* The tree has no "assign role" box; changing a person's role is an edit.
   Every uuid in the body is scope-checked. */
(0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.edit`, { target: (req) => { var _a; return (_a = req.body) === null || _a === void 0 ? void 0 : _a.users; } }), (0, validator_1.validate)(UserValidator_1.assignBulkRoleByRoleId), (0, responseHelper_1.catchErrors)(Main.assignBulkRoleToUser));
userRoute.use("/role", rolesRoute_1.default);
// userRoute.post("/roles", auth, catchErrors(Main.roles));
userRoute.post("/rates", AuthMiddleware_1.default, (0, validator_1.validate)(UserValidator_1.rateV2Validation), (0, responseHelper_1.catchErrors)(Main.ratesV2));
userRoute.post("/rates/detail", (0, validator_1.validate)(UserValidator_1.rateDetailValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.rateDetail));
userRoute.get("/rates/search", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getCountryRateList));
userRoute.get("/temp-user/:uuid", (0, responseHelper_1.catchErrors)(Main.tempUser));
userRoute.post("/validate", AuthMiddleware_1.default, (0, validator_1.validate)(UserValidator_1.validateUser), (0, responseHelper_1.catchErrors)(Main.validateUser));
userRoute.post("/update-status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateUserStatus));
/* MCM_CAMPAIGN_SESSION_MODE_V1: Protected campaign session, own row only (dist/mcm-campaign-session.js) */
userRoute.post("/campaign-session", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(require("../mcm-campaign-session").campaignSession));
userRoute.post("/update-caller-id", (0, validator_1.validate)(UserValidator_1.updateCallerId), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateCallerId));
userRoute.post("/licenses", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.companyLicenseList));
userRoute.post("/revoke-license", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, (0, responseHelper_1.catchErrors)(Main.revokeCompanyLicense));
userRoute.post("/buy-license", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, (0, responseHelper_1.catchErrors)(Main.buyCompanyLicense));
userRoute.post("/device-securities", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getDeviceSecurities));
userRoute.post("/current-plan-detail", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.userCurrentPlanDetail));
userRoute.post("/sms-info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.smsInfo));
exports.default = userRoute;
/*MCM_LOGIN_SIP_AFTER_OTP_CUT 730a58f81f6d*/
