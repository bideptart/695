"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const SipDeviceController_1 = __importDefault(require("../controllers/SipDeviceController"));
const RoleGuard_1 = require("../middlewares/RoleGuard");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const AuditTrail_1 = require("../middlewares/AuditTrail");
/* Desk phones sit under People: seeing them needs the People view permission,
   changing them is an administrator's act, same as adding a person. */
const PEOPLE = "account_setting.access.USER.action";
const c = new SipDeviceController_1.default();
const sipDeviceRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
sipDeviceRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.DESK_PHONE_RULES));
sipDeviceRoute.post("/list", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.view`), (0, responseHelper_1.catchErrors)(c.list));
sipDeviceRoute.get("/catalogue", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.catalogue));
/* A person's own phones: no admin role needed, the rows are filtered to them. */
sipDeviceRoute.post("/mine", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mine));
sipDeviceRoute.post("/mine/credentials", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mineCredentials));
/* Self setup: a person adds their own phone. No admin role - the company's
   "people may set up their own desk phone" switch is the gate, checked inside. */
sipDeviceRoute.post("/mine/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mineAdd));
sipDeviceRoute.get("/template.csv", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.template));
sipDeviceRoute.post("/credentials", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.view`), (0, responseHelper_1.catchErrors)(c.credentials));
sipDeviceRoute.post("/add", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.add`), (0, responseHelper_1.catchErrors)(c.add));
sipDeviceRoute.post("/bulk-add", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.add`), (0, responseHelper_1.catchErrors)(c.bulkAdd));
sipDeviceRoute.post("/update", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.edit`), (0, responseHelper_1.catchErrors)(c.update));
sipDeviceRoute.post("/rotate-secret", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.edit`), (0, responseHelper_1.catchErrors)(c.rotateSecret));
sipDeviceRoute.post("/remove", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.delete`), (0, responseHelper_1.catchErrors)(c.remove));
exports.default = sipDeviceRoute;
