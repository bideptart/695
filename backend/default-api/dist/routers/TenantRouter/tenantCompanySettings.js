"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantCompanySettingsController_1 = __importDefault(require("../../controllers/Tenant/TenantCompanySettingsController"));
const PermissionGuard_1 = require("../../middlewares/PermissionGuard");
const CompanySettingsSectionGuard_1 = require("../../middlewares/CompanySettingsSectionGuard");
const tenantCompanySettingsRoute = express_1.default.Router();
const { list, get, save, history, policy } = new TenantCompanySettingsController_1.default();
tenantCompanySettingsRoute.post("/user/company-settings/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
tenantCompanySettingsRoute.post("/user/company-settings/get", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(get));
/* Saving a company section needs the phone-system edit box in the caller's
   role tree (tenant-api separately refuses a non-admin role string), and the
   agent-workday sections (campaign_timers, break_reasons, duty_policy) their
   own "Agent workday" key on top; campaign_timers is range-checked here. */
tenantCompanySettingsRoute.post("/user/company-settings/save", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.edit"), (0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(), (0, responseHelper_1.catchErrors)(save));
tenantCompanySettingsRoute.post("/user/company-settings/history", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(history));
tenantCompanySettingsRoute.post("/user/company-settings/policy", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(policy));
exports.default = tenantCompanySettingsRoute;
