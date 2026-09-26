"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantCallHandlingController_1 = __importDefault(require("../../controllers/Tenant/TenantCallHandlingController"));
const tenantCallHandlingRoute = express_1.default.Router();
const { list, upsert, remove, info } = new TenantCallHandlingController_1.default();
tenantCallHandlingRoute.post("/call-handling/template/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));
tenantCallHandlingRoute.post("/call-handling/template/upsert/:uuid?", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(upsert));
tenantCallHandlingRoute.delete("/call-handling/template/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(remove));
tenantCallHandlingRoute.get("/call-handling/template/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(info));
exports.default = tenantCallHandlingRoute;
