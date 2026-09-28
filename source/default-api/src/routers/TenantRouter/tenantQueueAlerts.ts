import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import TenantQueueAlertController from "@/controllers/Tenant/TenantQueueAlertController";

const tenantQueueAlertsRoute = express.Router();

const { rules, save, history } = new TenantQueueAlertController();
/* Reading the rules and the recent alerts needs a signed-in person of the
   company; changing the rules is refused inside `save` for any role but
   ADMIN (tenant-api refuses the section save on the same rule). */
tenantQueueAlertsRoute.post("/queue-alerts/rules", auth, catchErrors(rules));
tenantQueueAlertsRoute.post("/queue-alerts/save", auth, catchErrors(save));
tenantQueueAlertsRoute.post("/queue-alerts/history", auth, catchErrors(history));

export default tenantQueueAlertsRoute;
