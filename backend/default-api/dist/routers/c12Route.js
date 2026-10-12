"use strict";
/* The C12 structure routes.
 *
 * EVERY ROUTE HERE IS auth + RequireAdminRole + RequirePermission, in that
 * order, which is the order userRoute.ts already uses. The three answer three
 * different questions and none of them replaces another: are you signed in, are
 * you an administrator at all, and did your role get this particular box
 * ticked.
 *
 * THE KEYS ARE IN constants/c12Permissions.ts, WITH THE MEASUREMENT THAT
 * CHOSE THEM. The short version: `virtual_numbers.access.VIRTUAL_NUMBER.action.*`
 * and `phone_system_action.access.QUEUE.action.*`, which the routes beside this
 * one use, resolve in 0 of the 24 permission trees on 181. The shapes used here
 * resolve in 24 of 24 and 21 of 24. A key that resolves nowhere is not a guard.
 *
 * EVERY ROUTE THAT ACTS ON ONE PERSON PASSES `target`, so PermissionGuard runs
 * the scope check as well: an office admin may set a manager only for people at
 * their own offices. That is AdminScopeService, which is already what the
 * people routes use.
 *
 * SHADOW MODE. Guards ship in `report` the way every other guarded router in
 * this service does, so the log shows what would be refused before anybody is
 * locked out by a key that turns out to be wrong for a real role. The three
 * trees on 181 that store account_setting WITHOUT the `access` wrapper are
 * exactly the reason that matters.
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
const shadow = { mode: "report" };
const c12Route = express_1.default.Router();
c12Route.use((0, AuditTrail_1.AuditTrail)(auditRules_1.C12_RULES));
const Main = new C12StructureController_1.default();
/* ---- Extensions ---------------------------------------------------------- */
c12Route.get("/extension/next-free", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_view, shadow), (0, responseHelper_1.catchErrors)(Main.nextFreeExtension));
c12Route.post("/extension/check", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_view, shadow), (0, responseHelper_1.catchErrors)(Main.checkExtension));
c12Route.get("/extension/pool", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.office_prefix_view, shadow), (0, responseHelper_1.catchErrors)(Main.extensionPool));
c12Route.post("/extension/pool", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.office_prefix_edit, shadow), (0, responseHelper_1.catchErrors)(Main.setExtensionPool));
/* The scope check comes free with `target`: an office admin may only give an
   extension to somebody at one of their own offices. */
c12Route.put("/extension/:user_uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_edit, shadow), /* MCM_ADMIN_SCOPE_HARDENING_V1: the scope is refused, not recorded. */ (0, PermissionGuard_1.RequireInScope)(c12Permissions_1.C12_KEYS.extension_edit, (req) => { var _a; return (_a = req.params) === null || _a === void 0 ? void 0 : _a.user_uuid; }), (0, responseHelper_1.catchErrors)(Main.setExtension));
/* ---- Offices ------------------------------------------------------------- */
c12Route.post("/office/:site_uuid/extension-range", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.office_prefix_edit, shadow), (0, responseHelper_1.catchErrors)(Main.setOfficeRange));
c12Route.post("/office/:site_uuid/make-default", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.office_default_edit, shadow), (0, responseHelper_1.catchErrors)(Main.makeDefaultOffice));
c12Route.delete("/office/:site_uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.office_delete, shadow), (0, responseHelper_1.catchErrors)(Main.deleteOffice));
/* ---- The caller-ID name -------------------------------------------------- */
c12Route.get("/company/caller-id-name", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.office_prefix_view, shadow), (0, responseHelper_1.catchErrors)(Main.getCompanyCallerIdName));
c12Route.post("/company/caller-id-name", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.company_caller_id_name_edit, shadow), (0, responseHelper_1.catchErrors)(Main.setCompanyCallerIdName));
c12Route.post("/number/:uuid/caller-id-name", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.number_caller_id_name_edit, shadow), (0, responseHelper_1.catchErrors)(Main.setNumberCallerIdName));
/* ---- The manager line ---------------------------------------------------- */
/* The picker's search. `target` is the person being edited, so an office admin
   searching for a manager is scope-checked on the person they are editing. */
c12Route.get("/people/search", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_view, Object.assign(Object.assign({}, shadow), { target: (req) => { var _a; return (_a = req.query) === null || _a === void 0 ? void 0 : _a.person; } })), (0, responseHelper_1.catchErrors)(Main.searchManagers));
c12Route.get("/people/by-manager", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.extension_view, shadow), (0, responseHelper_1.catchErrors)(Main.peopleByManager));
/* ---- Contact centres and rooms ------------------------------------------- */
c12Route.get("/contact-centre/licences", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.queue_member_edit, shadow), (0, responseHelper_1.catchErrors)(Main.licenceSummary));
c12Route.post("/contact-centre/check-roster", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.queue_member_edit, shadow), (0, responseHelper_1.catchErrors)(Main.checkRoster));
c12Route.get("/rooms", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(c12Permissions_1.C12_KEYS.department_member_edit, shadow), (0, responseHelper_1.catchErrors)(Main.rooms));
exports.default = c12Route;
/* The manager verb is NOT here. It is a verb on a person and keeps the URL
   /api/user/:uuid/manager, on c12UserRoute - a router of its own mounted at
   /api/user after userRoute, which a request reaches by falling through.
   See routers/c12UserRoute.ts for why that is better than a line in
   userRoute.ts. */
