"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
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
const database_1 = require("../config/database");
const AiWritingService_1 = require("../services/ai/AiWritingService");
const AiConversationService_1 = require("../services/ai/AiConversationService");
const AiReplySuggestionsService_1 = require("../services/ai/AiReplySuggestionsService");
const AiCallRecapService_1 = require("../services/ai/AiCallRecapService");
const AiQualityService_1 = require("../services/ai/AiQualityService");
/*MCM_GATEWAY_ANALYTICS_V1*/ const AiCallAgentResolver_1 = require("../services/ai/AiCallAgentResolver");
/*MCM_GATEWAY_ANALYTICS_V3*/ const AiAccessScope_1 = require("../services/ai/AiAccessScope");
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
/* ---------------------------------------------------------------------------
 * In-product AI writing features (composer + chat header).
 *
 * Written inline rather than added to AIController because that controller is
 * a very large file other work edits constantly; these handlers are small and
 * self-contained, and the logic they need already lives in the services.
 *
 * Auth: the same middleware every other /api/ai route uses, so the caller's
 * company comes from the session rather than the request body. That matters -
 * the company decides which brand's LLM key is used, and letting the browser
 * name it would let one tenant spend another tenant's AI budget.
 *
 * Every one of these returns text and NEVER sends a message. What happens to
 * a suggestion is the composer's decision.
 * ------------------------------------------------------------------------- */
/* The services throw messages that are already safe to show someone - "there
   is nothing to rewrite yet", "that message is too long". 422 rather than 500
   because every one of them is about the request. */
const aiFeatureError = (res, error, code, fallback) => res.status(422).json({
    success: false,
    message: (error === null || error === void 0 ? void 0 : error.message) || fallback,
    error: { code },
});
const aiFeatureOk = (res, result) => res.status(200).json({ success: true, data: { message: "Success", result } });
aiRoute.post("/message/rewrite", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    /* req.auth, NOT req.user - AuthMiddleware attaches the signed-in user
       as `req.auth` (it merges the user row with its company row). */
    const authData = req.auth || {};
    try {
        const result = yield (0, AiWritingService_1.rewriteDraft)({
            companyUuid: String(authData.company_uuid || "").trim(),
            websiteUuid: String(authData.website_uuid || "").trim(),
            text: (_a = req.body) === null || _a === void 0 ? void 0 : _a.text,
            mode: (_b = req.body) === null || _b === void 0 ? void 0 : _b.mode,
            instruction: (_c = req.body) === null || _c === void 0 ? void 0 : _c.instruction,
        });
        return aiFeatureOk(res, result);
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_REWRITE_FAILED", "The rewrite could not be generated.");
    }
})));
/* Records a thumbs up/down on a rewrite.
 *
 * DELIBERATELY STORES NO MESSAGE TEXT - only which preset was used and
 * whether it was liked. The screen says "Rate this suggestion", and a rating
 * that went nowhere would make that a lie; but keeping the draft would turn a
 * feedback table into a store of customers' private messages, which is a far
 * worse trade than losing some analytical detail.
 *
 * Always answers 200. A rating is not worth failing a request over, and the
 * person has already moved on by the time it lands. */
aiRoute.post("/message/rewrite/feedback", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const authData = req.auth || {};
    const rating = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.rating) || "").trim().toLowerCase();
    const mode = String(((_b = req.body) === null || _b === void 0 ? void 0 : _b.mode) || "").trim().toLowerCase().slice(0, 20);
    if (rating === "up" || rating === "down") {
        try {
            yield database_1.sequelize.query("INSERT INTO ai_writing_feedback (company_uuid, user_uuid, mode, rating) VALUES (?, ?, ?, ?)", {
                replacements: [
                    String(authData.company_uuid || "") || null,
                    String(authData.uuid || "") || null,
                    mode || "unknown",
                    rating,
                ],
            });
        }
        catch (error) {
            console.error("[AiWriting] feedback insert failed:", error === null || error === void 0 ? void 0 : error.message);
        }
    }
    return res.status(200).json({ success: true, data: { message: "Success" } });
})));
/* Turns the messages already loaded in someone's open chat into a short
   bullet-point recap. Nothing is stored: the transcript comes from the
   request body and is discarded once the response is sent. */
aiRoute.post("/conversation/summarize", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const authData = req.auth || {};
    try {
        const result = yield (0, AiConversationService_1.summarizeConversation)({
            companyUuid: String(authData.company_uuid || "").trim(),
            websiteUuid: String(authData.website_uuid || "").trim(),
            messages: (_a = req.body) === null || _a === void 0 ? void 0 : _a.messages,
        });
        return aiFeatureOk(res, result);
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_CONVERSATION_SUMMARY_FAILED", "The summary could not be generated.");
    }
})));
/* Answers a question grounded only in that same transcript. Kept separate
   from summarize so asking a second question doesn't require re-summarizing
   first. */
aiRoute.post("/conversation/ask", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const authData = req.auth || {};
    try {
        const result = yield (0, AiConversationService_1.answerConversationQuestion)({
            companyUuid: String(authData.company_uuid || "").trim(),
            websiteUuid: String(authData.website_uuid || "").trim(),
            messages: (_a = req.body) === null || _a === void 0 ? void 0 : _a.messages,
            question: (_b = req.body) === null || _b === void 0 ? void 0 : _b.question,
        });
        return aiFeatureOk(res, result);
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_CONVERSATION_ASK_FAILED", "The answer could not be generated.");
    }
})));
/* Suggests replies someone could send next. Returns candidate strings and
   nothing else - choosing one, or ignoring all of them, stays entirely the
   caller's decision. */
aiRoute.post("/conversation/suggest-replies", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const authData = req.auth || {};
    try {
        const result = yield (0, AiReplySuggestionsService_1.suggestReplies)({
            companyUuid: String(authData.company_uuid || "").trim(),
            websiteUuid: String(authData.website_uuid || "").trim(),
            messages: (_a = req.body) === null || _a === void 0 ? void 0 : _a.messages,
            draft: (_b = req.body) === null || _b === void 0 ? void 0 : _b.draft,
        });
        return aiFeatureOk(res, result);
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_REPLY_SUGGESTIONS_FAILED", "Reply suggestions could not be generated.");
    }
})));
/* AI Call Recap.
 *
 * Reads the transcript the switch produced after the call and turns it into a
 * summary, action items, purpose and outcome. Unlike the composer features,
 * the result is STORED - so it can be read back instantly, and edited.
 *
 * The company always comes from the session, never the body: it decides both
 * whose AI budget is spent and whose call may be read. */
aiRoute.post("/call/recap", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f;
    const authData = req.auth || {};
    const companyUuid = String(authData.company_uuid || "").trim();
    try {
        /*MCM_GATEWAY_ANALYTICS_V3 a call outside the caller's reach reads as not found */
        if (!(yield (0, AiAccessScope_1.callVisibleTo)(authData, String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.call_uuid) || "").trim())))
            return aiFeatureError(res, new Error("Call not found."), "AI_CALL_NOT_FOUND", "Call not found."); /*MCM_GATEWAY_ANALYTICS_V3*/
        const result = yield (0, AiCallRecapService_1.generateRecap)({
            companyUuid,
            websiteUuid: String(authData.website_uuid || "").trim(),
            callUuid: String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.call_uuid) || "").trim(),
            transcriptFile: (_b = req.body) === null || _b === void 0 ? void 0 : _b.transcript_file,
            force: Boolean((_c = req.body) === null || _c === void 0 ? void 0 : _c.force),
        });
        let quality = null;
        if (!result.unavailable_reason && process.env.TYPESAFE_API_KEY) {
            try {
                const transcript = yield (0, AiCallRecapService_1.getQualityTranscript)(companyUuid, String(((_d = req.body) === null || _d === void 0 ? void 0 : _d.call_uuid) || "").trim(), (_e = req.body) === null || _e === void 0 ? void 0 : _e.transcript_file);
                /*MCM_GATEWAY_ANALYTICS_V1 (17 Oct 2026): the scorecard names the agent ON
                   THE CALL (from the call record), not whoever opened the recap.
                   The opener is used only when the record names nobody. */
                const callAgent = transcript
                    ? yield (0, AiCallAgentResolver_1.resolveCallAgent)(companyUuid, String(((_f = req.body) === null || _f === void 0 ? void 0 : _f.call_uuid) || "").trim())
                    : null;
                if (transcript)
                    quality = yield (0, AiQualityService_1.evaluateCallQuality)({
                        companyUuid,
                        callUuid: String(((_f = req.body) === null || _f === void 0 ? void 0 : _f.call_uuid) || "").trim(),
                        agentUuid: callAgent ? callAgent.agentUuid : String(authData.uuid || "").trim(),
                        agentName: callAgent ? callAgent.agentName : [authData.first_name, authData.last_name].map((value) => String(value || "").trim()).filter(Boolean).join(" "),
                        transcript,
                        tags: [result.intent, ...(result.keywords || [])],
                    });
            }
            catch (qualityError) {
                /* Recap success must not be turned into failure by an
                   optional reporting evaluator. */
                console.error("[AiQuality] evaluation failed:", qualityError === null || qualityError === void 0 ? void 0 : qualityError.message);
            }
        }
        return aiFeatureOk(res, Object.assign(Object.assign({}, result), { quality }));
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_CALL_RECAP_FAILED", "The recap could not be generated.");
    }
})));
/* Reads a stored recap without ever calling the model, so a call history page
   can show what already exists for free. Answers 200 with recap:null when
   there is none, because "not generated yet" is a normal state, not an error. */
aiRoute.post("/call/recap/get", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const authData = req.auth || {};
    const companyUuid = String(authData.company_uuid || "").trim();
    const callUuid = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.call_uuid) || "").trim();
    try {
        const recap = companyUuid && callUuid && (yield (0, AiAccessScope_1.callVisibleTo)(authData, callUuid)) /*MCM_GATEWAY_ANALYTICS_V3*/
            ? yield (0, AiCallRecapService_1.getStoredRecap)(companyUuid, callUuid)
            : null;
        return aiFeatureOk(res, { recap });
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_CALL_RECAP_READ_FAILED", "The recap could not be read.");
    }
})));
/* Saves a person's edits. Flags the recap as edited so a later regeneration
   cannot silently discard them. */
aiRoute.post("/call/recap/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    const authData = req.auth || {};
    try {
        if (!(yield (0, AiAccessScope_1.callVisibleTo)(authData, String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.call_uuid) || "").trim())))
            return aiFeatureError(res, new Error("Call not found."), "AI_CALL_NOT_FOUND", "Call not found."); /*MCM_GATEWAY_ANALYTICS_V3*/
        const result = yield (0, AiCallRecapService_1.updateRecap)({
            companyUuid: String(authData.company_uuid || "").trim(),
            callUuid: String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.call_uuid) || "").trim(),
            summary: (_b = req.body) === null || _b === void 0 ? void 0 : _b.summary,
            action_items: Array.isArray((_c = req.body) === null || _c === void 0 ? void 0 : _c.action_items)
                ? req.body.action_items
                : undefined,
            purpose: (_d = req.body) === null || _d === void 0 ? void 0 : _d.purpose,
            outcome: (_e = req.body) === null || _e === void 0 ? void 0 : _e.outcome,
        });
        return aiFeatureOk(res, result);
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_CALL_RECAP_UPDATE_FAILED", "The recap could not be saved.");
    }
})));
/* Tenant-scoped, read-only report. The company comes from the authenticated
   session; accepting it from the browser would expose another tenant's data. */
aiRoute.post("/quality/report", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    const companyUuid = String(((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "").trim();
    try {
        const result = yield (0, AiAccessScope_1.scopedQualityReport)(req.auth /*MCM_GATEWAY_ANALYTICS_V3*/, String(((_b = req.body) === null || _b === void 0 ? void 0 : _b.date_from) || "").trim(), String(((_c = req.body) === null || _c === void 0 ? void 0 : _c.date_to) || "").trim());
        return aiFeatureOk(res, result);
    }
    catch (error) {
        return aiFeatureError(res, error, "AI_QUALITY_REPORT_FAILED", "The AI quality report could not be loaded.");
    }
})));
exports.default = aiRoute;
// /api/ingest/delete
