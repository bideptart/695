import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import TenantReportScheduleController from "@/controllers/Tenant/TenantReportScheduleController";
import { RequirePermission } from "@/middlewares/PermissionGuard";
const tenantReportScheduleRoute = express.Router();

const { types, list, get, create, update, toggle, remove, runNow } =
    new TenantReportScheduleController();

/* Scheduling a report is scheduling a call report, so it needs the same box in
   the caller's role tree that the reports themselves need. Who may CHANGE a
   schedule is decided in tenant-api, which refuses any role but ADMIN - the
   same division company settings uses. */
const canReport = RequirePermission("reports.action.call");

tenantReportScheduleRoute.post("/report/schedules/types", auth, canReport, catchErrors(types));
tenantReportScheduleRoute.post("/report/schedules/list", auth, canReport, catchErrors(list));
tenantReportScheduleRoute.post("/report/schedules/get", auth, canReport, catchErrors(get));
tenantReportScheduleRoute.post("/report/schedules/create", auth, canReport, catchErrors(create));
tenantReportScheduleRoute.post("/report/schedules/update", auth, canReport, catchErrors(update));
tenantReportScheduleRoute.post("/report/schedules/toggle", auth, canReport, catchErrors(toggle));
tenantReportScheduleRoute.post("/report/schedules/delete", auth, canReport, catchErrors(remove));
tenantReportScheduleRoute.post("/report/schedules/run-now", auth, canReport, catchErrors(runNow));

export default tenantReportScheduleRoute;
