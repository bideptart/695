import express from "express";
import AiV2Controller from "@/controllers/Ai/AiV2Controller";
import { catchErrors } from "@/helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";

const aiV2Route = express.Router();
const controller = new AiV2Controller();

aiV2Route.post("/chat-agent/create", auth, catchErrors(controller.createAgent));
aiV2Route.post("/chat-agent/draft/create", auth, catchErrors(controller.createDraftAgent));
aiV2Route.post("/chat-agent/list", auth, catchErrors(controller.listAgents));
aiV2Route.post("/chat-agent/get", auth, catchErrors(controller.getAgent));
aiV2Route.post("/chat-agent/update", auth, catchErrors(controller.updateAgent));
aiV2Route.post("/chat-agent/delete", auth, catchErrors(controller.deleteAgent));
aiV2Route.post("/chat-agent/draft/delete", auth, catchErrors(controller.deleteDraftAgent));
aiV2Route.post("/chat-agent/duplicate", auth, catchErrors(controller.duplicateAgent));
aiV2Route.post("/chat-agent/status", auth, catchErrors(controller.updateStatus));
aiV2Route.post("/chat-agent/site-crawl", auth, catchErrors(controller.siteCrawl));
aiV2Route.post("/chat-agent/site-crawl/start", auth, catchErrors(controller.startSiteCrawlJob));
aiV2Route.post("/chat-agent/site-crawl/job", auth, catchErrors(controller.getSiteCrawlJob));

aiV2Route.post("/chat-agent/knowledge/list", auth, catchErrors(controller.listKnowledge));
aiV2Route.post("/chat-agent/knowledge/add", auth, catchErrors(controller.addKnowledge));
aiV2Route.post("/chat-agent/knowledge/update", auth, catchErrors(controller.updateKnowledge));
aiV2Route.post("/chat-agent/knowledge/delete", auth, catchErrors(controller.deleteKnowledge));
aiV2Route.post("/chat-agent/knowledge/duplicate", auth, catchErrors(controller.duplicateKnowledge));
aiV2Route.post("/chat-agent/knowledge/generate", auth, catchErrors(controller.generateKnowledge));

aiV2Route.post("/chat-agent/domain/add", auth, catchErrors(controller.addDomain));
aiV2Route.post("/chat-agent/domain/list", auth, catchErrors(controller.listDomains));
aiV2Route.post("/chat-agent/domain/delete", auth, catchErrors(controller.deleteDomain));

aiV2Route.post("/chat-agent/playground/message", auth, catchErrors(controller.playgroundMessage));

aiV2Route.post("/chat-agent/sessions/list", auth, catchErrors(controller.listSessions));
aiV2Route.post("/chat-agent/sessions/get", auth, catchErrors(controller.getSession));
aiV2Route.post("/chat-agent/sessions/create", auth, catchErrors(controller.createSession));

aiV2Route.post("/chat-agent/analytics", auth, catchErrors(controller.analytics));

aiV2Route.post("/chat-agent/unanswered/list", auth, catchErrors(controller.listUnanswered));
aiV2Route.post("/chat-agent/unanswered/create", auth, catchErrors(controller.createUnanswered));
aiV2Route.post("/chat-agent/unanswered/save-faq", auth, catchErrors(controller.answerUnanswered));

aiV2Route.post("/settings/get", auth, catchErrors(controller.settingsGet));
aiV2Route.post("/settings/update", auth, catchErrors(controller.settingsUpdate));

export default aiV2Route;
