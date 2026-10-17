"use strict";
/*MCM_GATEWAY_ANALYTICS_V1 (17 Oct 2026): /api/analytics - which optional
  Analytics reports this server has. See
  controllers/Tenant/AnalyticsGatewayController.js. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const AnalyticsGatewayController_1 = __importDefault(require("../controllers/Tenant/AnalyticsGatewayController"));
const analyticsRoute = express_1.default.Router();
const { capabilities } = new AnalyticsGatewayController_1.default();
analyticsRoute.get("/capabilities", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(capabilities));
exports.default = analyticsRoute;
