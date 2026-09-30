"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_2 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const AuditLogController_1 = __importDefault(require("../controllers/AuditLogController"));
const auditRoute = express_2.default.Router();
const Main = new AuditLogController_1.default();
const { listCentralAuditHistory } = require("../controllers/CentralAuditHistoryController");
auditRoute.get("/timeline", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.edit"), (0, responseHelper_1.catchErrors)(listCentralAuditHistory));
auditRoute.get("/log", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.edit"), (0, responseHelper_1.catchErrors)(Main.list.bind(Main)));
exports.default = auditRoute;
