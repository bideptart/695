"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const Roles_1 = __importDefault(require("../controllers/Roles"));
const validator_1 = require("../middlewares/validator");
const RoleValidation_1 = require("../validators/RoleValidation");
const RoleGuard_1 = require("../middlewares/RoleGuard");
const AuditTrail_1 = require("../middlewares/AuditTrail");
const roleRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
roleRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.ROLE_RULES));
const { info, list, upsert, remove, predefined, getRoleList, upsertCustomRole, removeCustomRole, getCustomRoles, checkUserPermission } = new Roles_1.default();
roleRoute.get("/predefined/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(predefined));
roleRoute.get("/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(info));
// roleRoute.post("/list/:type?", auth, catchErrors(list));
/* Writing routes are administrators only (helpers/roleGuard.ts). */
roleRoute.post("/upsert/:uuid?", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(upsert));
roleRoute.delete("/delete/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(remove));
// roleRoute.get("/list", auth, catchErrors(getRoleList));
// Custom role routes
roleRoute.post("/custom/list", (0, validator_1.validate)(RoleValidation_1.customRoleListValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getCustomRoles));
roleRoute.post("/custom/upsert", (0, validator_1.validate)(RoleValidation_1.customRoleUpsertValidation), AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(upsertCustomRole));
roleRoute.delete("/custom/remove/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(removeCustomRole));
roleRoute.post("/check-user-permission", (0, validator_1.validate)(RoleValidation_1.checkUserPermissionValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(checkUserPermission));
// Role features
roleRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getRoleList));
exports.default = roleRoute;
