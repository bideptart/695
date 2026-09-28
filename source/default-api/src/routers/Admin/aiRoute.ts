import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import adminAuth from "@/middlewares/AdminMiddleware";
import AiController from "@/controllers/Admin/AiController";
import { validate } from "@/middlewares/validator";
import { activeAgentsListValidation, aiVoiceEnabledValidation, aiVoiceListValidation, aiVoicePreviewValidation, updateChatPromptValidation, updateVoicePromptValidation, updateWelcomeGreetingValidation } from "@/validators/AdminAiValidator";

const aiRoute = express.Router();
const Main = new AiController();

aiRoute.post("/active-agents-list", validate(activeAgentsListValidation), adminAuth, catchErrors(Main.getActiveAgents));
aiRoute.post("/company-usages", adminAuth, catchErrors(Main.getAiUsages));
aiRoute.post("/update-welcome-greeting", validate(updateWelcomeGreetingValidation), adminAuth, catchErrors(Main.updateWelcomeGreeting));
aiRoute.post("/update-voice-prompt", validate(updateVoicePromptValidation), adminAuth, catchErrors(Main.updateVoicePrompt));
aiRoute.post("/update-chat-prompt", validate(updateChatPromptValidation), adminAuth, catchErrors(Main.updateChatPrompt));
aiRoute.post("/voice-list", validate(aiVoiceListValidation), adminAuth, catchErrors(Main.aiVoiceList));
aiRoute.post("/voice-preview", validate(aiVoicePreviewValidation), adminAuth, catchErrors(Main.aiVoicePreview));
aiRoute.post("/voice-enabled", validate(aiVoiceEnabledValidation), adminAuth, catchErrors(Main.aiVoiceEnabled));

export default aiRoute;
