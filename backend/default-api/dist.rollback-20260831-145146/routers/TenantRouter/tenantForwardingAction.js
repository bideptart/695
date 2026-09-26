"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../../middlewares/AuthMiddleware"));
const TenantForwardingActionController_1 = __importDefault(require("../../controllers/Tenant/TenantForwardingActionController"));
const validator_1 = require("../../middlewares/validator");
const TenantValidator_1 = require("../../validators/TenantValidator");
const tenantForwardingActionRoute = express_1.default.Router();
const { list } = new TenantForwardingActionController_1.default();
tenantForwardingActionRoute.post("/forwarding-action/type", AuthMiddleware_1.default, (0, validator_1.validate)(TenantValidator_1.validateForwardingActionType), (0, responseHelper_1.catchErrors)(list));
exports.default = tenantForwardingActionRoute;
