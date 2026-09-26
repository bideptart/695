"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const UserController_1 = __importDefault(require("../controllers/UserController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const rolesRoute_1 = __importDefault(require("./rolesRoute"));
const userRoute = express_1.default.Router();
const UserValidator_1 = require("../validators/UserValidator");
const validator_1 = require("../middlewares/validator");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const CompanyPolicyLock_1 = require("../middlewares/CompanyPolicyLock");
const RoleGuard_1 = require("../middlewares/RoleGuard");
const Main = new UserController_1.default();
/** Zapier Routes **/
userRoute.get("/me", (0, responseHelper_1.catchErrors)(Main.me));
userRoute.get("/send-message", (0, responseHelper_1.catchErrors)(Main.sendMessage));
userRoute.get("/get-virtual-number", (0, responseHelper_1.catchErrors)(Main.getVirtualNumber));
userRoute.post("/contacts", (0, responseHelper_1.catchErrors)(Main.addZapierContact));
userRoute.get("/info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.info));
userRoute.post("/info-by-id", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.userInfoById));
userRoute.post("/forwarded-assignments", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.forwardedAssignments));
userRoute.get("/detail/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getUserDetail));
userRoute.post("/info/via/email", (0, responseHelper_1.catchErrors)(Main.infoViaEmail));
userRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
userRoute.post("/list/chat", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(Main.listChat));
/* Administrators only (helpers/roleGuard.ts). The handler adds the per-target
   rules: not yourself, not the account owner. */
userRoute.delete("/delete/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.delete));
/* Removed in the last 72 hours, and bringing one back. */
userRoute.post("/list-deleted", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.listDeleted));
userRoute.post("/restore/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.restore));
userRoute.get("/cards", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.cardListing));
userRoute.post("/add-member", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(Main.addMember));
userRoute.put("/update-settings/", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.upateNotificationSettings));
userRoute.post("/update/:uuid?", AuthMiddleware_1.default, CompanyPolicyLock_1.CompanyPolicyLock, (0, responseHelper_1.catchErrors)(Main.update));
userRoute.post("/update-auto-recharge-settings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateAutoRecharge));
userRoute.post("/update-low-balance-settings", AuthMiddleware_1.default, (0, validator_1.validate)(UserValidator_1.updateLowBalanceSettings), (0, responseHelper_1.catchErrors)(Main.updateLowBalanceSettings));
userRoute.post("/assign-role-bulk-users", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, validator_1.validate)(UserValidator_1.assignBulkRoleByRoleId), (0, responseHelper_1.catchErrors)(Main.assignBulkRoleToUser));
userRoute.use("/role", rolesRoute_1.default);
// userRoute.post("/roles", auth, catchErrors(Main.roles));
userRoute.post("/rates", AuthMiddleware_1.default, (0, validator_1.validate)(UserValidator_1.rateV2Validation), (0, responseHelper_1.catchErrors)(Main.ratesV2));
userRoute.post("/rates/detail", (0, validator_1.validate)(UserValidator_1.rateDetailValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.rateDetail));
userRoute.get("/rates/search", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getCountryRateList));
userRoute.get("/temp-user/:uuid", (0, responseHelper_1.catchErrors)(Main.tempUser));
userRoute.post("/validate", AuthMiddleware_1.default, (0, validator_1.validate)(UserValidator_1.validateUser), (0, responseHelper_1.catchErrors)(Main.validateUser));
userRoute.post("/update-status", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateUserStatus));
userRoute.post("/update-caller-id", (0, validator_1.validate)(UserValidator_1.updateCallerId), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.updateCallerId));
userRoute.post("/licenses", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.companyLicenseList));
userRoute.post("/revoke-license", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.revokeCompanyLicense));
userRoute.post("/buy-license", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.buyCompanyLicense));
userRoute.post("/device-securities", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getDeviceSecurities));
userRoute.post("/current-plan-detail", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.userCurrentPlanDetail));
userRoute.post("/sms-info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.smsInfo));
exports.default = userRoute;
