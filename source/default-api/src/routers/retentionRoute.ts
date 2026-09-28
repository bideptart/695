/* Retention policy routes.
 *
 * PERMISSION KEY - why this reuses an existing one rather than inventing
 * `compliance_action.*`. helpers/permissionTree.ts is explicit that a missing
 * key is NOT permission: "a role that never had the key is refused, not waved
 * through". A brand-new key exists in no role's saved tree, so every role
 * except the account owner would be refused the moment this shipped, and it
 * would read as a bug rather than as a policy. `phone_system_action.action.edit`
 * is the key the other company-settings writers already use
 * (tenantCompanySettings, tenantUserTemplate) and is present in real trees.
 *
 * If retention should later be its own tick-box, the key has to be seeded into
 * existing role trees in the same change that starts requiring it - not before.
 *
 * Reading is behind `auth` only, deliberately: a person being told how long
 * their own calls are kept is not an administrative act, and the screens that
 * show it are not admin screens.
 */

import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import { RequireAdminRole } from "@/middlewares/RoleGuard";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import RetentionPolicyController from "@/controllers/RetentionPolicyController";

const retentionRoute = express.Router();
const Main = new RetentionPolicyController();

const COMPANY_SETTINGS_EDIT = "phone_system_action.action.edit";

retentionRoute.get("/policies", auth, catchErrors(Main.list.bind(Main)));
retentionRoute.get("/preview", auth, catchErrors(Main.preview.bind(Main)));

retentionRoute.post(
    "/policies",
    auth,
    RequireAdminRole,
    RequirePermission(COMPANY_SETTINGS_EDIT),
    catchErrors(Main.upsert.bind(Main)),
);

/* A hold is its own act, with its own route, so that saving the day counts can
   never drop one by accident. */
retentionRoute.post(
    "/policies/:uuid/legal-hold",
    auth,
    RequireAdminRole,
    RequirePermission(COMPANY_SETTINGS_EDIT),
    catchErrors(Main.setLegalHold.bind(Main)),
);

retentionRoute.delete(
    "/policies/:uuid",
    auth,
    RequireAdminRole,
    RequirePermission(COMPANY_SETTINGS_EDIT),
    catchErrors(Main.remove.bind(Main)),
);

export default retentionRoute;
