"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantDepartmentController_1 = __importDefault(require("../../controllers/Tenant/TenantDepartmentController"));
const tenantDepartmentRoute = express_1.default.Router();
const { list, upsert, remove, info, roleBasedDepartment } = new TenantDepartmentController_1.default();
tenantDepartmentRoute.post("/department/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
tenantDepartmentRoute.post("/department/upsert/:uuid?", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(upsert));
tenantDepartmentRoute.delete("/department/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(remove));
tenantDepartmentRoute.get("/department/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(info));
tenantDepartmentRoute.get("/department/role-based-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(roleBasedDepartment));
exports.default = tenantDepartmentRoute;
