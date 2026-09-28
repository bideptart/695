/* The configuration-change log reader.
 *
 * Read-only by design - there is no write or delete route here. Rows are
 * written by the features that make the change, never by a request to this
 * router, because a log an administrator can edit is not evidence.
 *
 * Permission key: reuses `phone_system_action.action.edit`, the key the other
 * company-settings routes already use. permissionTree.ts treats a missing key
 * as refusal, so a new `audit.*` key would exist in no saved role tree and
 * would refuse every role except the account owner on the day it shipped. If
 * the audit log should later have its own tick-box, the key has to be seeded
 * into existing trees in the same change that starts requiring it.
 *
 * Reading the log is an administrative act, so RequireAdminRole stands in front
 * of it - unlike the retention policies, where an ordinary person may see how
 * long their own calls are kept.
 */

import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import { RequireAdminRole } from "@/middlewares/RoleGuard";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import AuditLogController from "@/controllers/AuditLogController";

const auditRoute = express.Router();
const Main = new AuditLogController();

auditRoute.get(
    "/log",
    auth,
    RequireAdminRole,
    RequirePermission("phone_system_action.action.edit"),
    catchErrors(Main.list.bind(Main)),
);

export default auditRoute;
