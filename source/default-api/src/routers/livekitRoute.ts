import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import AIController from "../controllers/Ai/AIController";

const livekitRoute = express.Router();
const { livekitAgentProfile, livekitScheduleCallProfile, livekitSessionEvent, livekitAgentKnowledge, livekitChargeChatReply, livekitCheckCallBilling, livekitEndCall } = new AIController();

livekitRoute.post("/agent/profile", catchErrors(livekitAgentProfile));
livekitRoute.post("/schedule-call/profile", catchErrors(livekitScheduleCallProfile));
livekitRoute.post("/agent/knowledge", catchErrors(livekitAgentKnowledge));
livekitRoute.post("/chat/reply-charge", catchErrors(livekitChargeChatReply));
livekitRoute.post("/call/billing-check", catchErrors(livekitCheckCallBilling));
livekitRoute.post("/session/event", catchErrors(livekitSessionEvent));
livekitRoute.post("/calls/:room/end", catchErrors(livekitEndCall));

export default livekitRoute;
