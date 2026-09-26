"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantUserTemplateController_1 = __importDefault(require("../../controllers/Tenant/TenantUserTemplateController"));
const RoleGuard_1 = require("../../middlewares/RoleGuard");
const tenantUserTemplateRoute = express_1.default.Router();
const { list, upsert, remove, info } = new TenantUserTemplateController_1.default();
tenantUserTemplateRoute.post("/user/template/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
/* The company template (the "Company Default" rule, admin scopes, default
   role) is written by administrators only (helpers/roleGuard.ts). */
tenantUserTemplateRoute.post("/user/template/upsert/:uuid?", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(upsert));
tenantUserTemplateRoute.delete("/user/template/delete/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(remove));
tenantUserTemplateRoute.get("/user/template/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(info));
exports.default = tenantUserTemplateRoute;
