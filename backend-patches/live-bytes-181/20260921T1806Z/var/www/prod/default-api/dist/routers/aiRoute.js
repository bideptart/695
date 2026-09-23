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
const AiWritingService_1 = require("../services/AiWritingService");
const AiConversationService_1 = require("../services/AiConversationService");
const AiReplySuggestionsService_1 = require("../services/ai/AiReplySuggestionsService");
const AiCallRecapService_1 = require("../services/ai/AiCallRecapService");



const database_1 = require("../config/database");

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

/* AI Writing - rewrite a draft message. Suggestion only: this returns text and
   never sends anything. See services/AiWritingService.js for why it calls the
   brand's own configured model rather than anything new. */
aiRoute.post("/message/rewrite", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    /* req.auth, NOT req.user - AuthMiddleware attaches the signed-in user as
       `req.auth`. req.user is undefined, and getAiDetails then rejects with
       "Either company_uuid or website_uuid is required." */
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const websiteUuid = String(auth.website_uuid || "").trim();
    try {
        const result = await AiWritingService_1.rewriteDraft({
            companyUuid,
            websiteUuid,
            text: req.body?.text,
            mode: req.body?.mode,
            instruction: req.body?.instruction,
        });
        return res.status(200).json({
            success: true,
            data: { message: "Success", result },
        });
    } catch (error) {
        /* The service throws messages that are already safe to show someone -
           "there is nothing to rewrite yet", "that message is too long". 422
           rather than 500 because every one of them is about the request. */
        return res.status(422).json({
            success: false,
            message: error?.message || "The rewrite could not be generated.",
            error: { code: "AI_REWRITE_FAILED" },
        });
    }
}));


/* Records a thumbs up/down on a rewrite. DELIBERATELY STORES NO MESSAGE TEXT -
   only which preset was used and whether it was liked. The screen says "Rate
   this suggestion", so the rating has to go somewhere; keeping the draft would
   turn this into a store of customers' private messages. Always answers 200 -
   a rating is not worth failing a request over. */
aiRoute.post("/message/rewrite/feedback", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    const rating = String(req.body?.rating || "").trim().toLowerCase();
    const mode = String(req.body?.mode || "").trim().toLowerCase().slice(0, 20);
    if (rating === "up" || rating === "down") {
        try {
            await database_1.sequelize.query(
                "INSERT INTO ai_writing_feedback (company_uuid, user_uuid, mode, rating) VALUES (?, ?, ?, ?)",
                { replacements: [
                    String(auth.company_uuid || "") || null,
                    String(auth.uuid || "") || null,
                    mode || "unknown",
                    rating,
                ] },
            );
        } catch (error) {
            console.error("[AiWriting] feedback insert failed:", error?.message);
        }
    }
    return res.status(200).json({ success: true, data: { message: "Success" } });
}));


/* AI conversation summary - turns the messages already loaded in someone's
   open chat into a short bullet-point recap. Nothing is stored: the
   transcript comes from the request body (what the browser already has) and
   is discarded once the response is sent. */
aiRoute.post("/conversation/summarize", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const websiteUuid = String(auth.website_uuid || "").trim();
    try {
        const result = await AiConversationService_1.summarizeConversation({
            companyUuid,
            websiteUuid,
            messages: req.body?.messages,
        });
        return res.status(200).json({
            success: true,
            data: { message: "Success", result },
        });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The summary could not be generated.",
            error: { code: "AI_CONVERSATION_SUMMARY_FAILED" },
        });
    }
}));

/* Answers a question grounded only in the same transcript. Kept as a
   separate call (rather than folded into summarize) so asking a second
   question doesn't require re-summarizing first. */
aiRoute.post("/conversation/ask", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const websiteUuid = String(auth.website_uuid || "").trim();
    try {
        const result = await AiConversationService_1.answerConversationQuestion({
            companyUuid,
            websiteUuid,
            messages: req.body?.messages,
            question: req.body?.question,
        });
        return res.status(200).json({
            success: true,
            data: { message: "Success", result },
        });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The answer could not be generated.",
            error: { code: "AI_CONVERSATION_ASK_FAILED" },
        });
    }
}));


/* Suggests replies someone could send next, from the messages already loaded
   in their open chat. Returns candidate strings and nothing else: the server
   never sends a message, so choosing one - or ignoring all of them - stays
   entirely the caller's decision. Nothing is stored. */
aiRoute.post("/conversation/suggest-replies", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const websiteUuid = String(auth.website_uuid || "").trim();
    try {
        const result = await AiReplySuggestionsService_1.suggestReplies({
            companyUuid,
            websiteUuid,
            messages: req.body?.messages,
            /* Present while someone is mid-sentence: suggestions then finish
               what they started rather than replacing it. */
            draft: req.body?.draft,
        });
        return res.status(200).json({
            success: true,
            data: { message: "Success", result },
        });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "Reply suggestions could not be generated.",
            error: { code: "AI_REPLY_SUGGESTIONS_FAILED" },
        });
    }
}));


/* AI Call Recap - summary, action items, purpose and outcome for a finished
   call, read from the transcript the switch produced. Unlike the composer
   features the result is STORED, so it reads back instantly and can be
   edited. The company always comes from the session: it decides both whose AI
   budget is spent and whose call may be read. */
aiRoute.post("/call/recap", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    try {
        const result = await AiCallRecapService_1.generateRecap({
            companyUuid: String(auth.company_uuid || "").trim(),
            websiteUuid: String(auth.website_uuid || "").trim(),
            callUuid: String(req.body?.call_uuid || "").trim(),
            transcriptFile: req.body?.transcript_file,
            force: Boolean(req.body?.force),
        });
        return res.status(200).json({ success: true, data: { message: "Success", result } });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The recap could not be generated.",
            error: { code: "AI_CALL_RECAP_FAILED" },
        });
    }
}));

/* Reads a stored recap without ever calling the model, so a call history list
   can show what already exists for free. Answers 200 with recap:null when
   there is none - "not generated yet" is a normal state, not an error. */
aiRoute.post("/call/recap/get", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const callUuid = String(req.body?.call_uuid || "").trim();
    try {
        const recap = (companyUuid && callUuid)
            ? await AiCallRecapService_1.getStoredRecap(companyUuid, callUuid)
            : null;
        return res.status(200).json({ success: true, data: { message: "Success", result: { recap } } });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The recap could not be read.",
            error: { code: "AI_CALL_RECAP_READ_FAILED" },
        });
    }
}));

/* Saves a person's edits, and flags the recap as edited so a later
   regeneration cannot silently discard them. */
aiRoute.post("/call/recap/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    try {
        const result = await AiCallRecapService_1.updateRecap({
            companyUuid: String(auth.company_uuid || "").trim(),
            callUuid: String(req.body?.call_uuid || "").trim(),
            summary: req.body?.summary,
            action_items: Array.isArray(req.body?.action_items) ? req.body.action_items : undefined,
            purpose: req.body?.purpose,
            outcome: req.body?.outcome,
        });
        return res.status(200).json({ success: true, data: { message: "Success", result } });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The recap could not be saved.",
            error: { code: "AI_CALL_RECAP_UPDATE_FAILED" },
        });
    }
}));

exports.default = aiRoute;
// /api/ingest/delete
