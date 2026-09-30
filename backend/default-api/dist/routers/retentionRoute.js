"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const RetentionPolicyController_1 = __importDefault(require("../controllers/RetentionPolicyController"));
const retentionRoute = express_1.default.Router();
const Main = new RetentionPolicyController_1.default();
const COMPANY_SETTINGS_EDIT = "phone_system_action.action.edit";
retentionRoute.get("/policies", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list.bind(Main)));
retentionRoute.get("/preview", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.preview.bind(Main)));
retentionRoute.post("/policies", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(COMPANY_SETTINGS_EDIT), (0, responseHelper_1.catchErrors)(Main.upsert.bind(Main)));
/* A hold is its own act, with its own route, so that saving the day counts can
   never drop one by accident. */
retentionRoute.post("/policies/:uuid/legal-hold", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(COMPANY_SETTINGS_EDIT), (0, responseHelper_1.catchErrors)(Main.setLegalHold.bind(Main)));
retentionRoute.delete("/policies/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(COMPANY_SETTINGS_EDIT), (0, responseHelper_1.catchErrors)(Main.remove.bind(Main)));
exports.default = retentionRoute;
