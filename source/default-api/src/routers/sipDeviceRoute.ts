import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import SipDeviceController from "../controllers/SipDeviceController";
import { RequireAdminRole } from "@/middlewares/RoleGuard";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { AuditTrail, DESK_PHONE_RULES } from "@/middlewares/AuditTrail";

/* Desk phones sit under People: seeing them needs the People view permission,
   changing them is an administrator's act, same as adding a person. */
const PEOPLE = "account_setting.access.USER.action";

const c = new SipDeviceController();
const sipDeviceRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
sipDeviceRoute.use(AuditTrail(DESK_PHONE_RULES));
sipDeviceRoute.post("/list", auth, RequirePermission(`${PEOPLE}.view`), catchErrors(c.list));
sipDeviceRoute.get("/catalogue", auth, catchErrors(c.catalogue));
/* A person's own phones: no admin role needed, the rows are filtered to them. */
sipDeviceRoute.post("/mine", auth, catchErrors(c.mine));
sipDeviceRoute.post("/mine/credentials", auth, catchErrors(c.mineCredentials));
/* Self setup: a person adds their own phone. No admin role - the company's
   "people may set up their own desk phone" switch is the gate, checked inside. */
sipDeviceRoute.post("/mine/add", auth, catchErrors(c.mineAdd));
sipDeviceRoute.get("/template.csv", auth, catchErrors(c.template));
sipDeviceRoute.post("/credentials", auth, RequireAdminRole, RequirePermission(`${PEOPLE}.view`), catchErrors(c.credentials));
sipDeviceRoute.post("/add", auth, RequireAdminRole, RequirePermission(`${PEOPLE}.add`), catchErrors(c.add));
sipDeviceRoute.post("/bulk-add", auth, RequireAdminRole, RequirePermission(`${PEOPLE}.add`), catchErrors(c.bulkAdd));
sipDeviceRoute.post("/update", auth, RequireAdminRole, RequirePermission(`${PEOPLE}.edit`), catchErrors(c.update));
sipDeviceRoute.post("/rotate-secret", auth, RequireAdminRole, RequirePermission(`${PEOPLE}.edit`), catchErrors(c.rotateSecret));
sipDeviceRoute.post("/remove", auth, RequireAdminRole, RequirePermission(`${PEOPLE}.delete`), catchErrors(c.remove));

export default sipDeviceRoute;
