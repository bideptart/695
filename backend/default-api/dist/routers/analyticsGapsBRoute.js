"use strict";
/*MCM_GATEWAY_GAPS_B_V1 (20 Oct 2026): three Analytics report routes, mounted at /api by one
  marked line in app.js (before /api/call-queue, /api/video and /api/ai, so these exact paths
  are answered here; every other path falls through untouched). See
  controllers/Tenant/AnalyticsGapsBController.js. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const GapsB = require("../controllers/Tenant/AnalyticsGapsBController");
const gapsBRoute = express_1.default.Router();
gapsBRoute.post("/video/report/meetings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(GapsB.meetingsReport));
gapsBRoute.post("/ai/report/topics", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(GapsB.aiTopics));
gapsBRoute.post("/call-queue/monitor/sessions", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(GapsB.monitorSessions));
GapsB.installCapabilities();
exports.default = gapsBRoute;
