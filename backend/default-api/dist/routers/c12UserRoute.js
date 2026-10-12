"use strict";
/* The manager verb, on a router of its own mounted at /api/user.
 *
 * WHY A SEPARATE ROUTER AND NOT A LINE IN userRoute.ts. Both mount at
 * /api/user, and userRoute is registered first, so a PUT to
 * /api/user/<uuid>/manager walks userRoute, matches nothing there - it has no
 * top-level /:param route at all - and falls through to this one. The result
 * is the same URL with no edit to a live file.
 *
 * WHY NOT A FIELD ON /api/user/update. That handler destructures a fixed key
 * list - first_name, last_name, profile, job_title, settings, greetings,
 * caller_id, role_uuid, custom_role_uuid, call_forwarding - and REPLACES the
 * record, and eight other callers share it. Widening the list means every one
 * of them can now write manager_uuid, including the ones that send a whole
 * person object back and would blank it by omission. One field, one verb.
 *
 * `target` brings the scope check with it: an office admin sets a manager only
 * for people at their own offices.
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
const AuditTrail_1 = require("../middlewares/AuditTrail");
const auditRules_1 = require("../lib/c12/auditRules");
const C12StructureController_1 = __importDefault(require("../controllers/C12StructureController"));
const c12Permissions_1 = require("../constants/c12Permissions");
const c12UserRoute = express_1.default.Router();
c12UserRoute.use((0, AuditTrail_1.AuditTrail)(auditRules_1.C12_USER_RULES));
const Main = new C12StructureController_1.default();
c12UserRoute.put("/:uuid/manager", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.manager_edit, { mode: "report" }), /* MCM_ADMIN_SCOPE_HARDENING_V1: the scope is refused, not recorded. */ (0, PermissionGuard_1.RequireInScope)(c12Permissions_1.C12_KEYS.manager_edit, (req) => { var _a; return (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid; }), (0, responseHelper_1.catchErrors)(Main.setManager));
exports.default = c12UserRoute;
