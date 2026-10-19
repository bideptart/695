"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantReportScheduleController_1 = __importDefault(require("../../controllers/Tenant/TenantReportScheduleController"));
const PermissionGuard_1 = require("../../middlewares/PermissionGuard");
const tenantReportScheduleRoute = express_1.default.Router();
const { types, list, get, create, update, toggle, remove, runNow } = new TenantReportScheduleController_1.default();
/* Scheduling a report is scheduling a call report, so it needs the same box in
   the caller's role tree that the reports themselves need. Who may CHANGE a
   schedule is decided in tenant-api, which refuses any role but ADMIN - the
   same division company settings uses. */
const canReport = (0, PermissionGuard_1.RequirePermission)("reports.action.call");
/*MCM_GATEWAY_ANALYTICS_V2 (19 Oct 2026): tenant-api gets the RESOLVED system role */
const MCM_RESOLVED_ROLE = require("../../controllers/Tenant/AnalyticsGatewayController").resolvedRoleForTenant;
tenantReportScheduleRoute.post("/report/schedules/types", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(types)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/list", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(list)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/get", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(get)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/create", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(create)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/update", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(update)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/toggle", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(toggle)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/delete", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(remove)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantReportScheduleRoute.post("/report/schedules/run-now", AuthMiddleware_1.default, canReport, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(runNow)); /*MCM_GATEWAY_ANALYTICS_V2*/
exports.default = tenantReportScheduleRoute;
