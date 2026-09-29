import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import SiteController from "../controllers/SiteController";
import auth from "../middlewares/AuthMiddleware";
import { AuditTrail, SITE_RULES } from "@/middlewares/AuditTrail";
import { RequirePermission } from "@/middlewares/PermissionGuard";
const SITES = "account_setting.access.SITE.action";
const enforce = { mode: "enforce" as const };
const siteUpsertKey = (req: any) => (req?.params?.uuid ? `${SITES}.edit` : `${SITES}.add`);
const { list, upsert, rDelete, siteUserList } = new SiteController();
const siteRoute = express.Router();
siteRoute.use(AuditTrail(SITE_RULES));
// List is also used by personal location selectors; controller narrows by role.
siteRoute.post("/list", auth, catchErrors(list));
siteRoute.post("/upsert/:uuid?", auth, (req: any, res: any, next: any) => RequirePermission(siteUpsertKey(req), enforce)(req, res, next), catchErrors(upsert));
siteRoute.delete("/delete/:uuid", auth, RequirePermission(`${SITES}.delete`, enforce), catchErrors(rDelete));
siteRoute.post("/user", auth, RequirePermission(`${SITES}.view`, enforce), catchErrors(siteUserList));
export default siteRoute;
