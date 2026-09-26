"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AIController_1 = __importDefault(require("../controllers/Ai/AIController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const AiValidator_1 = require("../validators/AiValidator");
const validator_1 = require("../middlewares/validator");
const AISettingController_1 = __importDefault(require("../controllers/Ai/AISettingController"));
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const upload_1 = require("../middlewares/upload");
const aiRoute = express_1.default.Router();
const { enableDisableAiFeature, createAccount, login, knowledgeBase, summarizeKnowledgeBase, generateKnowledgeBaseFaq, startKnowledgeBaseReviewJob, getKnowledgeBaseReviewJob, cleanupKnowledgeBaseReviewJobs, extractKnowledgeReviewPdfText, addUrl, addContent, addPdf, aiScheduleCallback, aiTransferCall, aiReceptionistCreate, aiReceptionistDraftCreate, aiReceptionistList, aiReceptionistMetrics, aiReceptionistAnalytics, aiReceptionistUpdate, aiReceptionistDelete, addDidToReceptionist, removeDidToReceptionist, aiAgentType, getSiteCrawl, aiChatAgentCreate, aiChatAgentDraftCreate, aiChatAgentList, aiChatAgentMetrics, aiChatAgentAnalytics, aiChatAgentUpdate, aiChatAgentDelete, createAgent, aiAgentList, aiAgentUpdate, aiAgentDelete, createAccountDemo, aiAgentKnowledgeBaseList, aiIntegrationList, aiIntegrationAdd, aiIntegrationDelete, aiSessionList, aiSessionMessages, aiAttachMultiIngestion, aiAgentKnowledgeBaseDelete, aiAttachIngestion, aiAgentAttachedList, aiVoiceList, aiVoicePreview, aiAgentStatus, agentBillingList, kbSearch, runtimeAgentConfig, } = new AIController_1.default();
const { aiSetting, aiSettingList } = new AISettingController_1.default();
aiRoute.post("/user/create-account-demo", (0, responseHelper_1.catchErrors)(createAccountDemo));
aiRoute.post("/user/create-account", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(createAccount));
aiRoute.post("/user/login", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(login));
aiRoute.post("/user/ingest/url", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.addUrlValidation), (0, responseHelper_1.catchErrors)(addUrl));
aiRoute.post("/user/add-content", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.addContentValidation), (0, responseHelper_1.catchErrors)(addContent));
aiRoute.post("/user/ingest/pdf", AuthMiddleware_1.default, upload_1.upload.array("files", 5), (0, responseHelper_1.catchErrors)(addPdf));
aiRoute.post("/user/knowledge-base", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(knowledgeBase));
aiRoute.post("/knowledge-base/review-pdf-text", AuthMiddleware_1.default, upload_1.upload.array("files", 5), (0, responseHelper_1.catchErrors)(extractKnowledgeReviewPdfText));
aiRoute.post("/knowledge-base/review-job", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.knowledgeBaseReviewJobValidation), (0, responseHelper_1.catchErrors)(startKnowledgeBaseReviewJob));
aiRoute.post("/knowledge-base/review-job/status", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.knowledgeBaseReviewJobStatusValidation), (0, responseHelper_1.catchErrors)(getKnowledgeBaseReviewJob));
aiRoute.post("/knowledge-base/review-job/cleanup", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.knowledgeBaseReviewJobCleanupValidation), (0, responseHelper_1.catchErrors)(cleanupKnowledgeBaseReviewJobs));
aiRoute.post("/knowledge-base/generate-faq", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.generateKnowledgeBaseFaqValidation), (0, responseHelper_1.catchErrors)(generateKnowledgeBaseFaq));
aiRoute.post("/summarize/knowledge-base", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.summarizeKnowledgeBaseValidation), (0, responseHelper_1.catchErrors)(summarizeKnowledgeBase));
aiRoute.post("/user/enable-ai-feature", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(enableDisableAiFeature));
aiRoute.post("/schedule/callback", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(aiScheduleCallback));
aiRoute.post("/transfer/call", PrivateCallAuth_1.PrivateCallAuth, (0, validator_1.validate)(AiValidator_1.aiTransferCallValidation), (0, responseHelper_1.catchErrors)(aiTransferCall));
/**AI Receptionists */
aiRoute.post("/agent-type", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiAgentTypeValidation), (0, responseHelper_1.catchErrors)(aiAgentType));
aiRoute.post("/receptionist/create", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiReceptionistCreateValidation), (0, responseHelper_1.catchErrors)(aiReceptionistCreate));
aiRoute.post("/receptionist/draft/create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiReceptionistDraftCreate));
aiRoute.post("/receptionist/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiReceptionistList));
aiRoute.post("/receptionist/metrics", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiReceptionistMetrics));
aiRoute.post("/receptionist/analytics", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiReceptionistAnalyticsValidation), (0, responseHelper_1.catchErrors)(aiReceptionistAnalytics));
aiRoute.post("/receptionist/update", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiReceptionistUpdateValidation), (0, responseHelper_1.catchErrors)(aiReceptionistUpdate));
aiRoute.post("/receptionist/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiReceptionistDelete));
aiRoute.post("/receptionist/add-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(addDidToReceptionist));
aiRoute.post("/receptionist/remove-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(removeDidToReceptionist));
/**AI Receptionists */
/**AI Chat Agent */
aiRoute.post("/chat-agent/create", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiChatAgentCreateValidation), (0, responseHelper_1.catchErrors)(aiChatAgentCreate));
aiRoute.post("/chat-agent/draft/create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiChatAgentDraftCreate));
aiRoute.post("/chat-agent/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiChatAgentList));
aiRoute.post("/chat-agent/metrics", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiChatAgentMetrics));
aiRoute.post("/chat-agent/analytics", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiChatAgentAnalyticsValidation), (0, responseHelper_1.catchErrors)(aiChatAgentAnalytics));
aiRoute.post("/chat-agent/update", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiChatAgentUpdateValidation), (0, responseHelper_1.catchErrors)(aiChatAgentUpdate));
aiRoute.post("/chat-agent/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiChatAgentDelete));
// aiRoute.post("/chat-agent/add-did", auth, catchErrors(addDidToReceptionist));
// aiRoute.post("/chat-agent/remove-did", auth, catchErrors(removeDidToReceptionist));
aiRoute.post("/chat-agent/site-crawl", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getSiteCrawl));
/**AI Chat Agent */
/**Chat Agents */
aiRoute.post("/agent/create", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.createAgentValidation), (0, responseHelper_1.catchErrors)(createAgent));
aiRoute.post("/agent/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAgentList));
aiRoute.post("/agent/update", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.updateAgentValidation), (0, responseHelper_1.catchErrors)(aiAgentUpdate));
aiRoute.post("/agent/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAgentDelete));
/**Chat Agents */
aiRoute.post("/agent/get-knowledge-base", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAgentKnowledgeBaseList));
aiRoute.post("/agent/delete-knowledge-base", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAgentKnowledgeBaseDelete));
aiRoute.post("/agent/get-integrations-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiIntegrationList));
aiRoute.post("/agent/add-integration", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiIntegrationAdd));
aiRoute.post("/agent/delete-integration", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiIntegrationDelete));
aiRoute.post("/agent/session/list", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiSessionListValidation), (0, responseHelper_1.catchErrors)(aiSessionList));
aiRoute.post("/agent/session/get", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiSessionMessages));
aiRoute.post("/agent/attach-multi-ingestion", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAttachMultiIngestion));
aiRoute.post("/agent/attach-ingestion", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAttachIngestion));
aiRoute.post("/setting", (0, validator_1.validate)(AiValidator_1.aiSettingValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiSetting));
aiRoute.get("/setting/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiSettingList));
aiRoute.post("/agent/attached-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiAgentAttachedList));
aiRoute.post("/voice/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiVoiceList));
aiRoute.post("/voice/preview", (0, validator_1.validate)(AiValidator_1.aiVoicePreviewValidation), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(aiVoicePreview));
aiRoute.post("/agent/billing/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(agentBillingList));
aiRoute.post("/agent/status", AuthMiddleware_1.default, (0, validator_1.validate)(AiValidator_1.aiAgentStatusValidation), (0, responseHelper_1.catchErrors)(aiAgentStatus));
aiRoute.post("/kb/search", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(kbSearch));
aiRoute.post("/runtime/agent-data", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(runtimeAgentConfig));
exports.default = aiRoute;
// /api/ingest/delete
