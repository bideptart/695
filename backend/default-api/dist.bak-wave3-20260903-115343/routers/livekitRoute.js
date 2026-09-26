"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AIController_1 = __importDefault(require("../controllers/Ai/AIController"));
const livekitRoute = express_1.default.Router();
const { livekitAgentProfile, livekitScheduleCallProfile, livekitSessionEvent, livekitAgentKnowledge, livekitChargeChatReply, livekitCheckCallBilling, livekitEndCall } = new AIController_1.default();
livekitRoute.post("/agent/profile", (0, responseHelper_1.catchErrors)(livekitAgentProfile));
livekitRoute.post("/schedule-call/profile", (0, responseHelper_1.catchErrors)(livekitScheduleCallProfile));
livekitRoute.post("/agent/knowledge", (0, responseHelper_1.catchErrors)(livekitAgentKnowledge));
livekitRoute.post("/chat/reply-charge", (0, responseHelper_1.catchErrors)(livekitChargeChatReply));
livekitRoute.post("/call/billing-check", (0, responseHelper_1.catchErrors)(livekitCheckCallBilling));
livekitRoute.post("/session/event", (0, responseHelper_1.catchErrors)(livekitSessionEvent));
livekitRoute.post("/calls/:room/end", (0, responseHelper_1.catchErrors)(livekitEndCall));
exports.default = livekitRoute;
