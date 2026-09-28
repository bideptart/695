import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import AIController from "../controllers/Ai/AIController";
import auth from "@/middlewares/AuthMiddleware";
import {
    addUrlValidation,
    addContentValidation,
    aiChatAgentCreateValidation,
    aiChatAgentUpdateValidation,
    createAgentValidation,
    updateAgentValidation,
    aiSettingValidation,
    aiAttachedListValidation,
    aiReceptionistCreateValidation,
    aiReceptionistAnalyticsValidation,
    aiReceptionistUpdateValidation,
    aiAgentStatusValidation,
    aiAgentTypeValidation,
    aiTransferCallValidation,
    aiSessionListValidation,
    aiVoicePreviewValidation,
    aiChatAgentAnalyticsValidation,
    summarizeKnowledgeBaseValidation,
    generateKnowledgeBaseFaqValidation,
    knowledgeBaseReviewJobValidation,
    knowledgeBaseReviewJobStatusValidation,
    knowledgeBaseReviewJobCleanupValidation,
} from "@/validators/AiValidator";
import { validate } from "@/middlewares/validator";
import AISettingController from "@/controllers/Ai/AISettingController";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import { upload } from "@/middlewares/upload";
import { sequelize } from "@/config/database";
import { rewriteDraft } from "@/services/ai/AiWritingService";
import {
    answerConversationQuestion,
    summarizeConversation,
} from "@/services/ai/AiConversationService";
import { suggestReplies } from "@/services/ai/AiReplySuggestionsService";
import {
    generateRecap,
    getStoredRecap,
    updateRecap,
} from "@/services/ai/AiCallRecapService";

const aiRoute = express.Router();
const {
    enableDisableAiFeature,
    createAccount,
    login,
    knowledgeBase,
    summarizeKnowledgeBase,
    generateKnowledgeBaseFaq,
    startKnowledgeBaseReviewJob,
    getKnowledgeBaseReviewJob,
    cleanupKnowledgeBaseReviewJobs,
    extractKnowledgeReviewPdfText,
    addUrl,
    addContent,
    addPdf,

    aiScheduleCallback,
    aiTransferCall,

    aiReceptionistCreate,
    aiReceptionistDraftCreate,
    aiReceptionistList,
    aiReceptionistMetrics,
    aiReceptionistAnalytics,
    aiReceptionistUpdate,
    aiReceptionistDelete,
    addDidToReceptionist,
    removeDidToReceptionist,
    aiAgentType,

    getSiteCrawl,
    aiChatAgentCreate,
    aiChatAgentDraftCreate,
    aiChatAgentList,
    aiChatAgentMetrics,
    aiChatAgentAnalytics,
    aiChatAgentUpdate,
    aiChatAgentDelete,

    createAgent,
    aiAgentList,
    aiAgentUpdate,
    aiAgentDelete,

    createAccountDemo,
    aiAgentKnowledgeBaseList,
    aiIntegrationList,
    aiIntegrationAdd,
    aiIntegrationDelete,
    aiSessionList,
    aiSessionMessages,
    aiAttachMultiIngestion,
    aiAgentKnowledgeBaseDelete,
    aiAttachIngestion,
    aiAgentAttachedList,
    aiVoiceList,
    aiVoicePreview,
    aiAgentStatus,
    agentBillingList,
    kbSearch,
    runtimeAgentConfig,
} = new AIController();

const { aiSetting, aiSettingList } = new AISettingController();

aiRoute.post("/user/create-account-demo", catchErrors(createAccountDemo));
aiRoute.post("/user/create-account", auth, catchErrors(createAccount));
aiRoute.post("/user/login", auth, catchErrors(login));
aiRoute.post(
    "/user/ingest/url",
    auth,
    validate(addUrlValidation),
    catchErrors(addUrl),
);
aiRoute.post(
    "/user/add-content",
    auth,
    validate(addContentValidation),
    catchErrors(addContent),
);
aiRoute.post(
    "/user/ingest/pdf",
    auth,
    upload.array("files", 5),
    catchErrors(addPdf),
);
aiRoute.post("/user/knowledge-base", auth, catchErrors(knowledgeBase));
aiRoute.post("/knowledge-base/review-pdf-text", auth, upload.array("files", 5), catchErrors(extractKnowledgeReviewPdfText));
aiRoute.post("/knowledge-base/review-job", auth, validate(knowledgeBaseReviewJobValidation), catchErrors(startKnowledgeBaseReviewJob));
aiRoute.post("/knowledge-base/review-job/status", auth, validate(knowledgeBaseReviewJobStatusValidation), catchErrors(getKnowledgeBaseReviewJob));
aiRoute.post("/knowledge-base/review-job/cleanup", auth, validate(knowledgeBaseReviewJobCleanupValidation), catchErrors(cleanupKnowledgeBaseReviewJobs));
aiRoute.post("/knowledge-base/generate-faq", auth, validate(generateKnowledgeBaseFaqValidation), catchErrors(generateKnowledgeBaseFaq));
aiRoute.post("/summarize/knowledge-base", auth, validate(summarizeKnowledgeBaseValidation), catchErrors(summarizeKnowledgeBase));
aiRoute.post(
    "/user/enable-ai-feature",
    auth,
    catchErrors(enableDisableAiFeature),
);
aiRoute.post("/schedule/callback", PrivateCallAuth,catchErrors(aiScheduleCallback));
aiRoute.post("/transfer/call", PrivateCallAuth, validate(aiTransferCallValidation), catchErrors(aiTransferCall));

/**AI Receptionists */
aiRoute.post("/agent-type", auth, validate(aiAgentTypeValidation), catchErrors(aiAgentType));
aiRoute.post(
    "/receptionist/create",
    auth,
    validate(aiReceptionistCreateValidation),
    catchErrors(aiReceptionistCreate),
);
aiRoute.post("/receptionist/draft/create", auth, catchErrors(aiReceptionistDraftCreate));
aiRoute.post("/receptionist/list", auth, catchErrors(aiReceptionistList));
aiRoute.post("/receptionist/metrics", auth, catchErrors(aiReceptionistMetrics));
aiRoute.post(
    "/receptionist/analytics",
    auth,
    validate(aiReceptionistAnalyticsValidation),
    catchErrors(aiReceptionistAnalytics),
);
aiRoute.post(
    "/receptionist/update",
    auth,
    validate(aiReceptionistUpdateValidation),
    catchErrors(aiReceptionistUpdate),
);
aiRoute.post("/receptionist/delete", auth, catchErrors(aiReceptionistDelete));
aiRoute.post("/receptionist/add-did", auth, catchErrors(addDidToReceptionist));
aiRoute.post(
    "/receptionist/remove-did",
    auth,
    catchErrors(removeDidToReceptionist),
);
/**AI Receptionists */

/**AI Chat Agent */
aiRoute.post(
    "/chat-agent/create",
    auth,
    validate(aiChatAgentCreateValidation),
    catchErrors(aiChatAgentCreate),
);
aiRoute.post("/chat-agent/draft/create", auth, catchErrors(aiChatAgentDraftCreate));
aiRoute.post("/chat-agent/list", auth, catchErrors(aiChatAgentList));
aiRoute.post("/chat-agent/metrics", auth, catchErrors(aiChatAgentMetrics));
aiRoute.post(
    "/chat-agent/analytics",
    auth,
    validate(aiChatAgentAnalyticsValidation),
    catchErrors(aiChatAgentAnalytics),
);
aiRoute.post(
    "/chat-agent/update",
    auth,
    validate(aiChatAgentUpdateValidation),
    catchErrors(aiChatAgentUpdate),
);
aiRoute.post("/chat-agent/delete", auth, catchErrors(aiChatAgentDelete));
// aiRoute.post("/chat-agent/add-did", auth, catchErrors(addDidToReceptionist));
// aiRoute.post("/chat-agent/remove-did", auth, catchErrors(removeDidToReceptionist));
aiRoute.post("/chat-agent/site-crawl", auth, catchErrors(getSiteCrawl));

/**AI Chat Agent */

/**Chat Agents */
aiRoute.post(
    "/agent/create",
    auth,
    validate(createAgentValidation),
    catchErrors(createAgent),
);
aiRoute.post("/agent/list", auth, catchErrors(aiAgentList));
aiRoute.post(
    "/agent/update",
    auth,
    validate(updateAgentValidation),
    catchErrors(aiAgentUpdate),
);
aiRoute.post("/agent/delete", auth, catchErrors(aiAgentDelete));
/**Chat Agents */

aiRoute.post(
    "/agent/get-knowledge-base",
    auth,
    catchErrors(aiAgentKnowledgeBaseList),
);
aiRoute.post(
    "/agent/delete-knowledge-base",
    auth,
    catchErrors(aiAgentKnowledgeBaseDelete),
);

aiRoute.post(
    "/agent/get-integrations-list",
    auth,
    catchErrors(aiIntegrationList),
);
aiRoute.post("/agent/add-integration", auth, catchErrors(aiIntegrationAdd));
aiRoute.post(
    "/agent/delete-integration",
    auth,
    catchErrors(aiIntegrationDelete),
);
aiRoute.post(
    "/agent/session/list",
    auth,
    validate(aiSessionListValidation),
    catchErrors(aiSessionList),
);
aiRoute.post(
    "/agent/session/get",
    auth,
    catchErrors(aiSessionMessages),
);
aiRoute.post(
    "/agent/attach-multi-ingestion",
    auth,
    catchErrors(aiAttachMultiIngestion),
);
aiRoute.post("/agent/attach-ingestion", auth, catchErrors(aiAttachIngestion));
aiRoute.post(
    "/setting",
    validate(aiSettingValidation),
    auth,
    catchErrors(aiSetting),
);
aiRoute.get("/setting/list", auth, catchErrors(aiSettingList));
aiRoute.post("/agent/attached-list", auth, catchErrors(aiAgentAttachedList));
aiRoute.post("/voice/list", auth, catchErrors(aiVoiceList));
aiRoute.post("/voice/preview", validate(aiVoicePreviewValidation), auth, catchErrors(aiVoicePreview));
aiRoute.post("/agent/billing/list", auth, catchErrors(agentBillingList));
aiRoute.post(
    "/agent/status",
    auth,
    validate(aiAgentStatusValidation),
    catchErrors(aiAgentStatus),
);
aiRoute.post(
    "/kb/search",
    PrivateCallAuth,
    catchErrors(kbSearch),
);
aiRoute.post(
    "/runtime/agent-data",
    PrivateCallAuth,
    catchErrors(runtimeAgentConfig),
);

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
const aiFeatureError = (res: any, error: any, code: string, fallback: string) =>
    res.status(422).json({
        success: false,
        message: error?.message || fallback,
        error: { code },
    });

const aiFeatureOk = (res: any, result: unknown) =>
    res.status(200).json({ success: true, data: { message: "Success", result } });

aiRoute.post(
    "/message/rewrite",
    auth,
    catchErrors(async (req: any, res: any) => {
        /* req.auth, NOT req.user - AuthMiddleware attaches the signed-in user
           as `req.auth` (it merges the user row with its company row). */
        const authData = req.auth || {};
        try {
            const result = await rewriteDraft({
                companyUuid: String(authData.company_uuid || "").trim(),
                websiteUuid: String(authData.website_uuid || "").trim(),
                text: req.body?.text,
                mode: req.body?.mode,
                instruction: req.body?.instruction,
            });
            return aiFeatureOk(res, result);
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_REWRITE_FAILED",
                "The rewrite could not be generated.",
            );
        }
    }),
);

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
aiRoute.post(
    "/message/rewrite/feedback",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        const rating = String(req.body?.rating || "").trim().toLowerCase();
        const mode = String(req.body?.mode || "").trim().toLowerCase().slice(0, 20);

        if (rating === "up" || rating === "down") {
            try {
                await sequelize.query(
                    "INSERT INTO ai_writing_feedback (company_uuid, user_uuid, mode, rating) VALUES (?, ?, ?, ?)",
                    {
                        replacements: [
                            String(authData.company_uuid || "") || null,
                            String(authData.uuid || "") || null,
                            mode || "unknown",
                            rating,
                        ],
                    },
                );
            } catch (error: any) {
                console.error("[AiWriting] feedback insert failed:", error?.message);
            }
        }

        return res.status(200).json({ success: true, data: { message: "Success" } });
    }),
);

/* Turns the messages already loaded in someone's open chat into a short
   bullet-point recap. Nothing is stored: the transcript comes from the
   request body and is discarded once the response is sent. */
aiRoute.post(
    "/conversation/summarize",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        try {
            const result = await summarizeConversation({
                companyUuid: String(authData.company_uuid || "").trim(),
                websiteUuid: String(authData.website_uuid || "").trim(),
                messages: req.body?.messages,
            });
            return aiFeatureOk(res, result);
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_CONVERSATION_SUMMARY_FAILED",
                "The summary could not be generated.",
            );
        }
    }),
);

/* Answers a question grounded only in that same transcript. Kept separate
   from summarize so asking a second question doesn't require re-summarizing
   first. */
aiRoute.post(
    "/conversation/ask",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        try {
            const result = await answerConversationQuestion({
                companyUuid: String(authData.company_uuid || "").trim(),
                websiteUuid: String(authData.website_uuid || "").trim(),
                messages: req.body?.messages,
                question: req.body?.question,
            });
            return aiFeatureOk(res, result);
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_CONVERSATION_ASK_FAILED",
                "The answer could not be generated.",
            );
        }
    }),
);

/* Suggests replies someone could send next. Returns candidate strings and
   nothing else - choosing one, or ignoring all of them, stays entirely the
   caller's decision. */
aiRoute.post(
    "/conversation/suggest-replies",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        try {
            const result = await suggestReplies({
                companyUuid: String(authData.company_uuid || "").trim(),
                websiteUuid: String(authData.website_uuid || "").trim(),
                messages: req.body?.messages,
                draft: req.body?.draft,
            });
            return aiFeatureOk(res, result);
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_REPLY_SUGGESTIONS_FAILED",
                "Reply suggestions could not be generated.",
            );
        }
    }),
);

/* AI Call Recap.
 *
 * Reads the transcript the switch produced after the call and turns it into a
 * summary, action items, purpose and outcome. Unlike the composer features,
 * the result is STORED - so it can be read back instantly, and edited.
 *
 * The company always comes from the session, never the body: it decides both
 * whose AI budget is spent and whose call may be read. */
aiRoute.post(
    "/call/recap",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        const companyUuid = String(authData.company_uuid || "").trim();
        try {
            const result = await generateRecap({
                companyUuid,
                websiteUuid: String(authData.website_uuid || "").trim(),
                callUuid: String(req.body?.call_uuid || "").trim(),
                transcriptFile: req.body?.transcript_file,
                force: Boolean(req.body?.force),
            });
            return aiFeatureOk(res, result);
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_CALL_RECAP_FAILED",
                "The recap could not be generated.",
            );
        }
    }),
);

/* Reads a stored recap without ever calling the model, so a call history page
   can show what already exists for free. Answers 200 with recap:null when
   there is none, because "not generated yet" is a normal state, not an error. */
aiRoute.post(
    "/call/recap/get",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        const companyUuid = String(authData.company_uuid || "").trim();
        const callUuid = String(req.body?.call_uuid || "").trim();
        try {
            const recap = companyUuid && callUuid
                ? await getStoredRecap(companyUuid, callUuid)
                : null;
            return aiFeatureOk(res, { recap });
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_CALL_RECAP_READ_FAILED",
                "The recap could not be read.",
            );
        }
    }),
);

/* Saves a person's edits. Flags the recap as edited so a later regeneration
   cannot silently discard them. */
aiRoute.post(
    "/call/recap/update",
    auth,
    catchErrors(async (req: any, res: any) => {
        const authData = req.auth || {};
        try {
            const result = await updateRecap({
                companyUuid: String(authData.company_uuid || "").trim(),
                callUuid: String(req.body?.call_uuid || "").trim(),
                summary: req.body?.summary,
                action_items: Array.isArray(req.body?.action_items)
                    ? req.body.action_items
                    : undefined,
                purpose: req.body?.purpose,
                outcome: req.body?.outcome,
            });
            return aiFeatureOk(res, result);
        } catch (error) {
            return aiFeatureError(
                res,
                error,
                "AI_CALL_RECAP_UPDATE_FAILED",
                "The recap could not be saved.",
            );
        }
    }),
);

export default aiRoute;
// /api/ingest/delete
