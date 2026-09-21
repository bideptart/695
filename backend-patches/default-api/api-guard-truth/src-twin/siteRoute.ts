import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import SiteController from "../controllers/SiteController";
import auth from "../middlewares/AuthMiddleware"
import { AuditTrail, SITE_RULES } from "@/middlewares/AuditTrail";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { routeGuardMode } from "@/helpers/routeGuardMode";
// Per-operation permissions (audit row 9.4) - see didRoute for the switch.
const SITES = "account_setting.access.SITE.action";
const shadow = routeGuardMode("sites");
const siteUpsertKey = (req: any) => (req?.params?.uuid ? `${SITES}.edit` : `${SITES}.add`);

const { list, upsert, rDelete, siteUserList } = new SiteController();

const siteRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
siteRoute.use(AuditTrail(SITE_RULES));
siteRoute.post("/list", auth, catchErrors(list));

siteRoute.post("/upsert/:uuid?", auth, (req: any, res: any, next: any) => RequirePermission(siteUpsertKey(req), shadow)(req, res, next), catchErrors(upsert));

siteRoute.delete("/delete/:uuid", auth, RequirePermission(`${SITES}.delete`, shadow), catchErrors(rDelete));

siteRoute.post("/user", auth, catchErrors(siteUserList));


export default siteRoute;
