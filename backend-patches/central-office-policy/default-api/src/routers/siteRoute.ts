import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import SiteController from "../controllers/SiteController";
import auth from "../middlewares/AuthMiddleware"
import { AuditTrail, SITE_RULES } from "@/middlewares/AuditTrail";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { RequireAdminRole } from "@/middlewares/RoleGuard";
import SitePolicyController from "@/controllers/SitePolicyController";
/* Per-operation permissions (audit row 9.4), shadow mode - see didRoute. */
const SITES = "account_setting.access.SITE.action";
const shadow = { mode: "report" as const };
const siteUpsertKey = (req: any) => (req?.params?.uuid ? `${SITES}.edit` : `${SITES}.add`);

const { list, upsert, rDelete, siteUserList } = new SiteController();
const policy = new SitePolicyController();

const siteRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
siteRoute.use(AuditTrail(SITE_RULES));
siteRoute.post("/list", auth, catchErrors(list));

siteRoute.post("/upsert/:uuid?", auth, (req: any, res: any, next: any) => RequirePermission(siteUpsertKey(req), shadow)(req, res, next), catchErrors(upsert));

siteRoute.delete("/delete/:uuid", auth, RequirePermission(`${SITES}.delete`, shadow), catchErrors(rDelete));

siteRoute.post("/user", auth, catchErrors(siteUserList));

/* Versioned company -> office -> user policy hierarchy. Office writes are
   administrator-only and reuse the existing Site edit permission key. */
siteRoute.post("/policy/effective", auth, catchErrors(policy.effective));
siteRoute.post(
  "/policy/catalog",
  auth,
  RequireAdminRole,
  RequirePermission(`${SITES}.view`, shadow),
  catchErrors(policy.catalog),
);
siteRoute.post(
  "/policy/effective/user/:uuid",
  auth,
  RequireAdminRole,
  RequirePermission("account_setting.access.USER.action.view", { target: (req: any) => req.params.uuid, mode: "report" }),
  catchErrors(policy.effective),
);
siteRoute.post("/policy/list/:site_uuid", auth, RequireAdminRole, catchErrors(policy.list));
siteRoute.post(
  "/policy/company",
  auth,
  RequireAdminRole,
  RequirePermission(`${SITES}.view`, shadow),
  catchErrors(policy.listCompany),
);
siteRoute.post(
  "/policy/propagation",
  auth,
  RequireAdminRole,
  RequirePermission(`${SITES}.view`, shadow),
  catchErrors(policy.propagation),
);
siteRoute.post("/policy/get/:site_uuid", auth, RequireAdminRole, catchErrors(policy.get));
siteRoute.post(
  "/policy/save/:site_uuid",
  auth,
  RequireAdminRole,
  RequirePermission(`${SITES}.edit`, shadow),
  catchErrors(policy.save),
);
siteRoute.post(
  "/policy/bulk/preview",
  auth,
  RequireAdminRole,
  RequirePermission(`${SITES}.edit`, shadow),
  catchErrors(policy.bulkPreview),
);
siteRoute.post(
  "/policy/bulk",
  auth,
  RequireAdminRole,
  RequirePermission(`${SITES}.edit`, shadow),
  catchErrors(policy.bulkSave),
);
siteRoute.post("/policy/history/:site_uuid", auth, RequireAdminRole, catchErrors(policy.history));


export default siteRoute;
