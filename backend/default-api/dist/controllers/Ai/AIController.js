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
const ResponseModel_1 = require("../../base/ResponseModel");
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const AIApiService_1 = require("../../services/AIApiService");
const livekit_server_sdk_1 = require("livekit-server-sdk");
const BaseController_1 = __importDefault(require("../BaseController"));
const responseHelper_1 = require("../../helpers/responseHelper");
const paginate_1 = require("../../utils/paginate");
const AiMongoService_1 = __importDefault(require("../../services/AiMongoService"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const database_1 = require("../../config/database");
const axios_1 = __importDefault(require("axios"));
const AiAgentType_1 = __importDefault(require("../../models/AiAgentType"));
const sequelize_1 = require("sequelize");
const utils_1 = require("../../utils");
const ContactApiService_1 = require("../../services/ContactApiService");
const TenantApiService_1 = require("../../services/admin/TenantApiService");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const User_1 = __importDefault(require("../../models/User"));
const Company_1 = __importDefault(require("../../models/Company"));
const Plan_1 = __importDefault(require("../../models/Plan"));
const CalendarController_1 = require("../CalendarController");
const ContactController_1 = __importDefault(require("../Contact/ContactController"));
const AzureTtsVoice_1 = __importDefault(require("../../models/AzureTtsVoice"));
const LiveKitAgentSession_1 = __importDefault(require("../../models/LiveKitAgentSession"));
const LiveKitAgentDailyAnalytics_1 = __importDefault(require("../../models/LiveKitAgentDailyAnalytics"));
const AiWidgetRegistry_1 = __importDefault(require("../../models/AiWidgetRegistry"));
const AiKnowledgeReviewJob_1 = __importDefault(require("../../models/AiKnowledgeReviewJob"));
const AiKnowledgeReviewSource_1 = __importDefault(require("../../models/AiKnowledgeReviewSource"));
const azureTtsHelper_1 = require("../../helpers/azureTtsHelper");
const uuid_1 = require("uuid");
const aiKnowledgeVectorHelper_1 = require("../../helpers/aiKnowledgeVectorHelper");
const liveKitSentimentHelper_1 = require("../../helpers/liveKitSentimentHelper");
const SocketApiService_1 = require("../../services/SocketApiService");
const crypto_1 = require("crypto");
const geoip = require("geoip-lite");
const dotenv = require("dotenv");
const xml2js = require("xml2js");
dotenv.config();
const SITE_CRAWL_REQUEST_CONFIG = {
    timeout: 15000,
    maxRedirects: 5,
    headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        Accept: "application/xml,text/xml,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    },
};
class AIController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    static normalizeRuntimeDomain(value) {
        const rawValue = String(value || "").trim().toLowerCase();
        if (!rawValue)
            return "";
        try {
            const url = new URL(rawValue.includes("://") ? rawValue : `https://${rawValue}`);
            return String(url.hostname || "").replace(/\.$/, "");
        }
        catch (_a) {
            return "";
        }
    }
    static saveWidgetRegistry(userData, agent, agentType) {
        return __awaiter(this, void 0, void 0, function* () {
            const widgetKey = String((agent === null || agent === void 0 ? void 0 : agent.widgetKey) || "").trim();
            const companyUuid = String((agent === null || agent === void 0 ? void 0 : agent.company_uuid) || "").trim();
            const dbName = String((userData === null || userData === void 0 ? void 0 : userData.db_name) || "").trim();
            const agentUuid = String((agent === null || agent === void 0 ? void 0 : agent.agent_uuid) || "").trim();
            const status = String((agent === null || agent === void 0 ? void 0 : agent.status) || "").trim().toLowerCase();
            if (!widgetKey || !companyUuid || !dbName || !agentUuid || !status)
                return;
            yield AiWidgetRegistry_1.default.updateOne({ company_uuid: companyUuid, agent_uuid: agentUuid }, {
                $set: {
                    widget_key: widgetKey,
                    company_uuid: companyUuid,
                    db_name: dbName,
                    website_uuid: (userData === null || userData === void 0 ? void 0 : userData.website_uuid) || null,
                    agent_uuid: agentUuid,
                    agent_record_uuid: (agent === null || agent === void 0 ? void 0 : agent.uuid) || null,
                    agent_type: agentType,
                    status,
                },
            }, { upsert: true });
        });
    }
    static deleteWidgetRegistry(agent) {
        return __awaiter(this, void 0, void 0, function* () {
            const companyUuid = String((agent === null || agent === void 0 ? void 0 : agent.company_uuid) || "").trim();
            const widgetKey = String((agent === null || agent === void 0 ? void 0 : agent.widgetKey) || "").trim();
            if (companyUuid && widgetKey) {
                yield AiWidgetRegistry_1.default.deleteOne({
                    company_uuid: companyUuid,
                    widget_key: widgetKey,
                });
            }
        });
    }
    static updateWidgetRegistryStatus(userData, requestData) {
        return __awaiter(this, void 0, void 0, function* () {
            const companyUuid = String((userData === null || userData === void 0 ? void 0 : userData.company_uuid) || "").trim();
            const agentUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.agentId) || "").trim();
            const status = String((requestData === null || requestData === void 0 ? void 0 : requestData.status) || "").trim().toLowerCase();
            if (!companyUuid || !agentUuid || !status)
                return;
            yield AiWidgetRegistry_1.default.updateMany({ company_uuid: companyUuid, agent_uuid: agentUuid }, { $set: { status } });
        });
    }
    static attachAi360WidgetKeys(userData_1) {
        return __awaiter(this, arguments, void 0, function* (userData, rows = []) {
            if (!Array.isArray(rows) || rows.length === 0) {
                return rows;
            }
            return rows;
        });
    }
    static parseObjectJson(value) {
        if (value && typeof value === "object" && !Array.isArray(value)) {
            return value;
        }
        const rawValue = String(value !== null && value !== void 0 ? value : "").trim();
        if (!rawValue || !(0, utils_1.isValidJson)(rawValue)) {
            return null;
        }
        const parsed = JSON.parse(rawValue);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    }
    static buildCallbackBusinessHours(operationalHours) {
        var _a;
        const days = (operationalHours === null || operationalHours === void 0 ? void 0 : operationalHours.type) === "24_hours"
            ? {
                monday: { start: "00:00", end: "23:59" },
                tuesday: { start: "00:00", end: "23:59" },
                wednesday: { start: "00:00", end: "23:59" },
                thursday: { start: "00:00", end: "23:59" },
                friday: { start: "00:00", end: "23:59" },
                saturday: { start: "00:00", end: "23:59" },
                sunday: { start: "00:00", end: "23:59" },
            }
            : Object.fromEntries(Object.entries((_a = operationalHours === null || operationalHours === void 0 ? void 0 : operationalHours.value) !== null && _a !== void 0 ? _a : {})
                .filter(([_, d]) => d === null || d === void 0 ? void 0 : d.open)
                .map(([k, d]) => [
                k,
                { start: d === null || d === void 0 ? void 0 : d.start, end: d === null || d === void 0 ? void 0 : d.end },
            ]));
        const holidays = Array.isArray(operationalHours === null || operationalHours === void 0 ? void 0 : operationalHours.holidays)
            ? operationalHours.holidays.map((h) => ({
                start: h === null || h === void 0 ? void 0 : h.from,
                end: h === null || h === void 0 ? void 0 : h.to,
            }))
            : [];
        return { days, holidays };
    }
    static buildLiveKitAccountKeys(providerConfig) {
        return {
            gemini: {
                apiKey: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_gemini_key) || "").trim(),
            },
            azureOpenAI: {
                apiKey: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_azure_key) || "").trim(),
                endpoint: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_azure_endpoint) || "").trim(),
                deployment: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.chat_model) || "").trim(),
                embeddingDeployment: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.embedding_model) || "").trim(),
                apiVersion: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_azure_api_version) || "").trim(),
            },
            azureSpeech: {
                apiKey: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_azure_key) ||
                    (providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_azure_key) ||
                    "").trim(),
                region: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_azure_region) ||
                    (providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_azure_region) ||
                    "").trim(),
            },
            googleSpeech: {
                credentials: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_google_credentials) || "").trim(),
            },
            googleTTS: {
                credentials: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_google_credentials) || "").trim(),
            },
            deepgram: {
                apiKey: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_deepgram_key) || "").trim(),
            },
        };
    }
    createAccountDemo(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return response.status(410).json({
                success: false,
                message: "Legacy AI account creation has been removed.",
            });
        });
    }
    createAccount(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return response.status(410).json({
                success: false,
                message: "Legacy AI account creation has been removed.",
            });
        });
    }
    login(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return response.status(410).json({
                success: false,
                message: "Legacy AI login has been removed.",
            });
        });
    }
    addUrl(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            const { name, url, urls } = req.body;
            try {
                const urlValues = (Array.isArray(urls) ? urls : [url])
                    .map((item) => String(item || "").trim())
                    .filter(Boolean)
                    .slice(0, 100);
                if (!urlValues.length) {
                    throw new Error("At least one URL is required.");
                }
                const knowledgeBaseUuid = (0, uuid_1.v4)();
                const result = yield AIController.createProcessingKnowledgeBase(userData, {
                    uuid: knowledgeBaseUuid,
                    name,
                    sourceType: "url",
                    sourceUrl: urlValues[0],
                    metadata: {
                        urls: urlValues,
                        failed_urls: [],
                        ingestion_status: "processing",
                    },
                });
                AIController.processUrlKnowledgeBaseInBackground(userData, {
                    knowledgeBaseUuid,
                    sourceUrl: urlValues[0],
                    urls: urlValues,
                });
                return response.status(200).json(result);
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
                //return super.sendError(response, error.message || "AI error");
            }
        });
    }
    addContent(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            const { name, text, ingestionId, metadata } = req.body;
            try {
                const knowledgeBaseUuid = String(ingestionId || "").trim();
                const result = knowledgeBaseUuid
                    ? yield AIController.updateKnowledgeBaseRecord(userData, {
                        uuid: knowledgeBaseUuid,
                        sourceType: "text",
                        rawText: text,
                        metadata: metadata || {},
                        status: "ready",
                    })
                    : yield AIController.createKnowledgeBaseRecord(userData, {
                        name,
                        sourceType: "text",
                        rawText: text,
                        metadata: metadata || {},
                    });
                return response.status(200).json(result);
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
                //return super.sendError(response, error.message || "AI error");
            }
        });
    }
    addPdf(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const userData = req.auth;
            const files = (req.files || []);
            const name = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.name) || "PDF Knowledge Base").trim();
            try {
                if (!files.length) {
                    throw new Error("At least one PDF file is required.");
                }
                const pdfParse = require("pdf-parse");
                const parsedFiles = [];
                for (const file of files.slice(0, 10)) {
                    const parsed = yield pdfParse(file.buffer);
                    const text = String((parsed === null || parsed === void 0 ? void 0 : parsed.text) || "").trim();
                    if (text) {
                        parsedFiles.push({
                            name: file.originalname,
                            text,
                        });
                    }
                }
                if (!parsedFiles.length) {
                    throw new Error("No searchable text was extracted from the PDF file.");
                }
                const result = yield AIController.createKnowledgeBaseRecord(userData, {
                    name,
                    sourceType: "pdf",
                    fileName: parsedFiles.map((file) => file.name).join(", "),
                    rawText: parsedFiles
                        .map((file) => `File: ${file.name}\n${file.text}`)
                        .join("\n\n"),
                    metadata: {
                        files: parsedFiles.map((file) => file.name),
                    },
                });
                return response.status(200).json(result);
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
            }
        });
    }
    knowledgeBase(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { length = "25", page = "1", search = null, sort_col = "id", sort_dir = "DESC", } = req.body;
            const limit = parseInt(length, 25) || 25;
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.knowledgeBaseList(userData, {
                    page: parseInt(page),
                    limit,
                    search: search || undefined,
                    sort_col,
                    sort_dir,
                });
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Knowledge base list",
                        result,
                    },
                });
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    generateKnowledgeBaseFaq(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            const { crawl_url = [], url = [], text = [] } = req.body;
            try {
                const urlValues = Array.from(new Set([...crawl_url, ...url]
                    .map((item) => AIController.normalizeKnowledgeUrl(String(item || "")))
                    .filter(Boolean)));
                const sourceParts = [];
                for (const sourceUrl of urlValues) {
                    const sourceText = yield AIController.fetchKnowledgeUrlText(sourceUrl);
                    if (sourceText) {
                        sourceParts.push(`Source: ${sourceUrl}\n${sourceText}`);
                    }
                }
                text
                    .map((item) => String(item || "").trim())
                    .filter(Boolean)
                    .forEach((item, index) => {
                    sourceParts.push(`Source: Custom content ${index + 1}\n${item}`);
                });
                const sourceText = sourceParts.join("\n\n").trim();
                if (!sourceText) {
                    throw new Error("No content was found for FAQ generation.");
                }
                const aiDetails = yield CommonHelper_1.default.getAiDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid, userData === null || userData === void 0 ? void 0 : userData.website_uuid);
                const faqs = yield AIController.generateFaqWithSelectedLlm(aiDetails, sourceText);
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Knowledge base FAQ generated",
                        faqs,
                    },
                });
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }));
            }
        });
    }
    summarizeKnowledgeBase(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            const { crawl_url = [], url = [], text = [], pdf = [], } = req.body;
            try {
                const crawlUrlValues = Array.from(new Set(crawl_url
                    .map((item) => AIController.normalizeKnowledgeUrl(String(item || "")))
                    .filter(Boolean)));
                const directUrlValues = Array.from(new Set(url
                    .map((item) => AIController.normalizeKnowledgeUrl(String(item || "")))
                    .filter(Boolean)));
                const urlValues = Array.from(new Set([...crawlUrlValues, ...directUrlValues]));
                const sourceParts = [];
                for (const sourceUrl of urlValues) {
                    const sourceText = yield AIController.fetchKnowledgeUrlText(sourceUrl);
                    if (sourceText) {
                        sourceParts.push(`Source: ${sourceUrl}\n${sourceText}`);
                    }
                }
                text
                    .map((item) => String(item || "").trim())
                    .filter(Boolean)
                    .forEach((item, index) => {
                    sourceParts.push(`Source: Custom content ${index + 1}\n${item}`);
                });
                pdf
                    .map((item) => String(item || "").trim())
                    .filter(Boolean)
                    .forEach((item, index) => {
                    sourceParts.push(`Source: PDF content ${index + 1}\n${item}`);
                });
                const sourceText = sourceParts.join("\n\n").trim();
                if (!sourceText) {
                    throw new Error("No content was found for summary generation.");
                }
                const aiDetails = yield CommonHelper_1.default.getAiDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid, userData === null || userData === void 0 ? void 0 : userData.website_uuid);
                const summaryResult = yield AIController.generateSummaryWithSelectedLlm(aiDetails, sourceText);
                const urlSummarySet = new Set(urlValues);
                const pdfSourcePrefix = "PDF content ";
                const summaries = {
                    crawl_url: {
                        urls: crawlUrlValues,
                        summary: summaryResult.summary,
                    },
                    url: summaryResult.documents
                        .filter((item) => urlSummarySet.has(item.source))
                        .map((item) => ({
                        title: item.title,
                        url: item.source,
                        summary: item.summary,
                    })),
                    text: summaryResult.documents
                        .filter((item) => !urlSummarySet.has(item.source) && !item.source.startsWith(pdfSourcePrefix))
                        .map((item, index) => ({
                        title: item.title,
                        source: item.source || `Custom content ${index + 1}`,
                        summary: item.summary,
                    })),
                    pdf: summaryResult.documents
                        .filter((item) => item.source.startsWith(pdfSourcePrefix))
                        .map((item) => ({
                        title: item.title,
                        source: item.source,
                        summary: item.summary,
                    })),
                };
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Knowledge base summary generated",
                        summaries,
                        documents: summaryResult.documents,
                    },
                    summaries,
                    documents: summaryResult.documents,
                });
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }));
            }
        });
    }
    startKnowledgeBaseReviewJob(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            try {
                const sources = AIController.normalizeKnowledgeReviewSources(req.body);
                if (!sources.length) {
                    return response.status(422).json({
                        success: false,
                        message: "At least one knowledge source is required.",
                    });
                }
                const requestedReviewSessionId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.reviewSessionId) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.review_session_id) || "").trim();
                const reviewSessionId = (requestedReviewSessionId || (0, uuid_1.v4)()).slice(0, 128);
                const scopedSources = sources.map((source) => (Object.assign(Object.assign({}, source), { source_hash: AIController.getKnowledgeReviewScopedSourceHash(reviewSessionId, source.source_hash) })));
                const selectionHash = AIController.getKnowledgeReviewSelectionHash(scopedSources, reviewSessionId);
                const existingJob = yield AiKnowledgeReviewJob_1.default.findOne({
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    selection_hash: selectionHash,
                    status: { $in: ["queued", "processing", "completed"] },
                }).sort({ created_at: -1 });
                if (existingJob) {
                    AIController.queueKnowledgeReviewJob(existingJob.uuid, userData);
                    const payload = yield AIController.getKnowledgeReviewJobPayload(existingJob);
                    return response.status(200).json(payload);
                }
                for (const source of scopedSources) {
                    const existingSource = yield AiKnowledgeReviewSource_1.default.findOne({
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        source_hash: source.source_hash,
                    });
                    if (!existingSource) {
                        yield AiKnowledgeReviewSource_1.default.create({
                            company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                            source_hash: source.source_hash,
                            source_type: source.source_type,
                            source_value: source.source_value,
                            status: "queued",
                            documents: [],
                            faqs: [],
                        });
                    }
                }
                const job = yield AiKnowledgeReviewJob_1.default.create({
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    website_uuid: (userData === null || userData === void 0 ? void 0 : userData.website_uuid) || null,
                    db_name: (userData === null || userData === void 0 ? void 0 : userData.db_name) || null,
                    user_uuid: (userData === null || userData === void 0 ? void 0 : userData.uuid) || null,
                    selection_hash: selectionHash,
                    status: "queued",
                    sources: scopedSources.map((source) => ({
                        source_hash: source.source_hash,
                        source_type: source.source_type,
                        source_value: source.source_value,
                    })),
                });
                AIController.queueKnowledgeReviewJob(job.uuid, userData);
                const payload = yield AIController.getKnowledgeReviewJobPayload(job);
                return response.status(200).json(payload);
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }));
            }
        });
    }
    getKnowledgeBaseReviewJob(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            const jobId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.jobId) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.job_id) || "").trim();
            try {
                const job = yield AiKnowledgeReviewJob_1.default.findOne({
                    uuid: jobId,
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                });
                if (!job) {
                    return response.status(404).json({
                        success: false,
                        message: "Knowledge review job not found.",
                    });
                }
                AIController.queueKnowledgeReviewJob(job.uuid, userData);
                const payload = yield AIController.getKnowledgeReviewJobPayload(job);
                return response.status(200).json(payload);
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }));
            }
        });
    }
    cleanupKnowledgeBaseReviewJobs(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const userData = req.auth;
            const jobIds = Array.from(new Set((Array.isArray((_a = req.body) === null || _a === void 0 ? void 0 : _a.jobIds) ? req.body.jobIds : [])
                .map((item) => String(item || "").trim())
                .filter(Boolean)));
            try {
                if (!jobIds.length) {
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: "Knowledge review cleanup complete",
                            deletedJobs: 0,
                            deletedSources: 0,
                        },
                    });
                }
                const jobs = yield AiKnowledgeReviewJob_1.default.find({
                    company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                    uuid: { $in: jobIds },
                });
                const sourceHashes = Array.from(new Set(jobs.flatMap((job) => (Array.isArray(job.sources) ? job.sources : [])
                    .map((source) => String((source === null || source === void 0 ? void 0 : source.source_hash) || "").trim())
                    .filter(Boolean))));
                const deletedSources = sourceHashes.length
                    ? (yield AiKnowledgeReviewSource_1.default.deleteMany({
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        source_hash: { $in: sourceHashes },
                    })).deletedCount
                    : 0;
                const deletedJobs = jobs.length
                    ? (yield AiKnowledgeReviewJob_1.default.deleteMany({
                        company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                        uuid: { $in: jobs.map((job) => job.uuid) },
                    })).deletedCount
                    : 0;
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Knowledge review cleanup complete",
                        deletedJobs,
                        deletedSources,
                    },
                });
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }));
            }
        });
    }
    enableDisableAiFeature(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return response.status(410).json({
                success: false,
                message: "Legacy AI feature toggle has been removed.",
            });
        });
    }
    static decodeBasicHtmlEntities(value) {
        return value
            .replace(/&nbsp;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/&quot;/gi, "\"")
            .replace(/&#39;/gi, "'")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">");
    }
    static htmlToText(html) {
        return AIController.decodeBasicHtmlEntities(html
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim());
    }
    static normalizeKnowledgeUrl(url) {
        const trimmedUrl = String(url || "").trim();
        if (!trimmedUrl)
            return "";
        const withProtocol = /^https?:\/\//i.test(trimmedUrl)
            ? trimmedUrl
            : `https://${trimmedUrl}`;
        return new URL(withProtocol).toString();
    }
    static fetchKnowledgeUrlText(url) {
        return __awaiter(this, void 0, void 0, function* () {
            const normalizedUrl = AIController.normalizeKnowledgeUrl(url);
            const { data } = yield axios_1.default.get(normalizedUrl, Object.assign(Object.assign({}, SITE_CRAWL_REQUEST_CONFIG), { responseType: "text" }));
            return AIController.htmlToText(String(data || ""));
        });
    }
    static getAiAxiosErrorMessage(error) {
        var _a, _b, _c, _d, _e, _f;
        const status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
        const providerMessage = ((_d = (_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.error) === null || _d === void 0 ? void 0 : _d.message) ||
            ((_f = (_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.message) ||
            (error === null || error === void 0 ? void 0 : error.message);
        return [status ? `status ${status}` : "", providerMessage || ""]
            .filter(Boolean)
            .join(": ");
    }
    static normalizeGeminiChatModel(model) {
        return String(model || "")
            .trim()
            .replace(/^google\//i, "")
            .replace(/^gemini\//i, "")
            .replace(/^models\//i, "");
    }
    static getAzureOpenAiBaseEndpoint(endpoint) {
        const trimmed = String(endpoint || "").trim().replace(/\/+$/, "");
        const openAiIndex = trimmed.indexOf("/openai/");
        return openAiIndex >= 0 ? trimmed.slice(0, openAiIndex) : trimmed;
    }
    static normalizeAzureDeployment(model) {
        return String(model || "")
            .trim()
            .replace(/^azure\//i, "")
            .replace(/^openai\//i, "");
    }
    static extractJsonPayload(text, label = "AI generation") {
        const normalized = String(text || "")
            .trim()
            .replace(/^```(?:json)?/i, "")
            .replace(/```$/i, "")
            .trim();
        const start = normalized.indexOf("{");
        const end = normalized.lastIndexOf("}");
        if (start < 0 || end <= start) {
            throw new Error(`${label} did not return JSON.`);
        }
        return JSON.parse(normalized.slice(start, end + 1));
    }
    static normalizeFaqItems(payload) {
        const rows = Array.isArray(payload === null || payload === void 0 ? void 0 : payload.faqs) ? payload.faqs : [];
        return rows
            .map((item) => ({
            question: String((item === null || item === void 0 ? void 0 : item.question) || "").trim(),
            answer: String((item === null || item === void 0 ? void 0 : item.answer) || "").trim(),
            source: String((item === null || item === void 0 ? void 0 : item.source) || "").trim(),
        }))
            .filter((item) => item.question && item.answer)
            .slice(0, AIController.MAX_REVIEW_FAQS_PER_SOURCE);
    }
    static normalizeReviewSourceFaqRows(rows) {
        return (Array.isArray(rows) ? rows : [])
            .map((item, index) => (Object.assign(Object.assign({}, item), { id: String((item === null || item === void 0 ? void 0 : item.id) || `faq-${index + 1}`), question: String((item === null || item === void 0 ? void 0 : item.question) || "").trim(), answer: String((item === null || item === void 0 ? void 0 : item.answer) || "").trim(), source: String((item === null || item === void 0 ? void 0 : item.source) || "").trim() })))
            .filter((item) => item.question && item.answer)
            .slice(0, AIController.MAX_REVIEW_FAQS_PER_SOURCE);
    }
    static normalizeSummaryItems(payload) {
        const documents = Array.isArray(payload === null || payload === void 0 ? void 0 : payload.documents) ? payload.documents : [];
        return {
            summary: String((payload === null || payload === void 0 ? void 0 : payload.summary) || "").trim(),
            documents: documents
                .map((item) => ({
                title: String((item === null || item === void 0 ? void 0 : item.title) || (item === null || item === void 0 ? void 0 : item.source) || "Knowledge source").trim(),
                summary: String((item === null || item === void 0 ? void 0 : item.summary) || "").trim(),
                source: String((item === null || item === void 0 ? void 0 : item.source) || "").trim(),
            }))
                .filter((item) => item.summary),
        };
    }
    static buildFaqPrompt(sourceText) {
        return [
            "Create FAQ pairs from the source content.",
            "Use only the source content. Do not invent answers.",
            "Return JSON only in this exact shape:",
            "{\"faqs\":[{\"question\":\"Question text\",\"answer\":\"Answer text\",\"source\":\"Source label\"}]}",
            "Keep answers concise and useful.",
            "",
            "Source content:",
            sourceText.slice(0, AIController.FAQ_SOURCE_MAX_CHARS),
        ].join("\n");
    }
    static buildSummaryPrompt(sourceText) {
        return [
            "Create concise document summaries from the source content.",
            "Use only the source content. Do not invent facts.",
            "Create one document entry for each Source block.",
            "Return JSON only in this exact shape:",
            "{\"summary\":\"Overall summary of all sources\",\"documents\":[{\"title\":\"Short title\",\"source\":\"Exact Source label\",\"summary\":\"One concise paragraph\"}]}",
            "Keep each summary useful for review before ingestion.",
            "",
            "Source content:",
            sourceText.slice(0, AIController.FAQ_SOURCE_MAX_CHARS),
        ].join("\n");
    }
    static buildKnowledgeReviewPrompt(sourceText) {
        return [
            "Create a knowledge review from the source content.",
            "Use only the source content. Do not invent facts or answers.",
            "Create one document summary for this source.",
            `Create up to ${AIController.MAX_REVIEW_FAQS_PER_SOURCE} FAQ pairs for this source.`,
            "Only include FAQs that are directly useful for answering customer questions.",
            "If the source has no useful FAQ-worthy content, return an empty faqs array.",
            "Return JSON only in this exact shape:",
            "{\"summary\":\"Overall summary of this source\",\"documents\":[{\"title\":\"Short title\",\"source\":\"Exact Source label\",\"summary\":\"One concise paragraph\"}],\"faqs\":[{\"question\":\"Question text\",\"answer\":\"Answer text\",\"source\":\"Exact Source label\"}]}",
            "",
            "Source content:",
            sourceText.slice(0, AIController.FAQ_SOURCE_MAX_CHARS),
        ].join("\n");
    }
    static generateSummaryWithSelectedLlm(aiDetails, sourceText) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const provider = AIController.normalizeAiProvider(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_provider, "");
            const prompt = AIController.buildSummaryPrompt(sourceText);
            if (provider === "google") {
                const apiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_gemini_key) || "").trim();
                const model = AIController.normalizeGeminiChatModel(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model);
                if (!apiKey || !model) {
                    throw new Error("Gemini summary generation is not configured.");
                }
                const { data } = yield axios_1.default.post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                    systemInstruction: {
                        parts: [{ text: "Return valid JSON only." }],
                    },
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.2,
                        maxOutputTokens: 4000,
                        responseMimeType: "application/json",
                    },
                }, {
                    headers: { "content-type": "application/json" },
                    timeout: 45000,
                });
                const text = ((_d = (_c = (_b = (_a = data === null || data === void 0 ? void 0 : data.candidates) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.content) === null || _c === void 0 ? void 0 : _c.parts) === null || _d === void 0 ? void 0 : _d.map((part) => (part === null || part === void 0 ? void 0 : part.text) || "").join("")) || "";
                const summary = AIController.normalizeSummaryItems(AIController.extractJsonPayload(text, "Summary generation"));
                if (!summary.documents.length)
                    throw new Error("Summary generation returned no documents.");
                return summary;
            }
            if (provider === "azure") {
                const apiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_key) || "").trim();
                const endpoint = AIController.getAzureOpenAiBaseEndpoint(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_endpoint);
                const deployment = AIController.normalizeAzureDeployment(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model);
                const apiVersion = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_api_version) || "").trim();
                if (!apiKey || !endpoint || !deployment || !apiVersion) {
                    throw new Error("Azure OpenAI summary generation is not configured.");
                }
                const { data } = yield axios_1.default.post(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`, {
                    messages: [
                        { role: "system", content: "Return valid JSON only." },
                        { role: "user", content: prompt },
                    ],
                    temperature: 0.2,
                    max_tokens: 4000,
                }, {
                    headers: {
                        "api-key": apiKey,
                        "content-type": "application/json",
                    },
                    timeout: 45000,
                });
                const summary = AIController.normalizeSummaryItems(AIController.extractJsonPayload(((_g = (_f = (_e = data === null || data === void 0 ? void 0 : data.choices) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.message) === null || _g === void 0 ? void 0 : _g.content) || "", "Summary generation"));
                if (!summary.documents.length)
                    throw new Error("Summary generation returned no documents.");
                return summary;
            }
            throw new Error("Selected LLM provider is not configured for summary generation.");
        });
    }
    static generateFaqWithSelectedLlm(aiDetails, sourceText) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const provider = AIController.normalizeAiProvider(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_provider, "");
            const prompt = AIController.buildFaqPrompt(sourceText);
            if (provider === "google") {
                const apiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_gemini_key) || "").trim();
                const model = AIController.normalizeGeminiChatModel(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model);
                if (!apiKey || !model) {
                    throw new Error("Gemini FAQ generation is not configured.");
                }
                const { data } = yield axios_1.default.post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                    systemInstruction: {
                        parts: [{ text: "Return valid JSON only." }],
                    },
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.2,
                        maxOutputTokens: 4000,
                        responseMimeType: "application/json",
                    },
                }, {
                    headers: { "content-type": "application/json" },
                    timeout: 45000,
                });
                const text = ((_d = (_c = (_b = (_a = data === null || data === void 0 ? void 0 : data.candidates) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.content) === null || _c === void 0 ? void 0 : _c.parts) === null || _d === void 0 ? void 0 : _d.map((part) => (part === null || part === void 0 ? void 0 : part.text) || "").join("")) || "";
                const faqs = AIController.normalizeFaqItems(AIController.extractJsonPayload(text, "FAQ generation"));
                if (!faqs.length)
                    throw new Error("FAQ generation returned no questions.");
                return faqs;
            }
            if (provider === "azure") {
                const apiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_key) || "").trim();
                const endpoint = AIController.getAzureOpenAiBaseEndpoint(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_endpoint);
                const deployment = AIController.normalizeAzureDeployment(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model);
                const apiVersion = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_api_version) || "").trim();
                if (!apiKey || !endpoint || !deployment || !apiVersion) {
                    throw new Error("Azure OpenAI FAQ generation is not configured.");
                }
                const { data } = yield axios_1.default.post(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`, {
                    messages: [
                        { role: "system", content: "Return valid JSON only." },
                        { role: "user", content: prompt },
                    ],
                    temperature: 0.2,
                    max_tokens: 4000,
                }, {
                    headers: {
                        "api-key": apiKey,
                        "content-type": "application/json",
                    },
                    timeout: 45000,
                });
                const faqs = AIController.normalizeFaqItems(AIController.extractJsonPayload(((_g = (_f = (_e = data === null || data === void 0 ? void 0 : data.choices) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.message) === null || _g === void 0 ? void 0 : _g.content) || "", "FAQ generation"));
                if (!faqs.length)
                    throw new Error("FAQ generation returned no questions.");
                return faqs;
            }
            throw new Error("Selected LLM provider is not configured for FAQ generation.");
        });
    }
    static generateKnowledgeReviewWithSelectedLlm(aiDetails, sourceText) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const provider = AIController.normalizeAiProvider(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_provider, "");
            const prompt = AIController.buildKnowledgeReviewPrompt(sourceText);
            if (provider === "google") {
                const apiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_gemini_key) || "").trim();
                const model = AIController.normalizeGeminiChatModel(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model);
                if (!apiKey || !model) {
                    throw new Error("Gemini knowledge review generation is not configured.");
                }
                const { data } = yield axios_1.default.post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                    systemInstruction: {
                        parts: [{ text: "Return valid JSON only." }],
                    },
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.2,
                        maxOutputTokens: 5000,
                        responseMimeType: "application/json",
                    },
                }, {
                    headers: { "content-type": "application/json" },
                    timeout: 45000,
                });
                const text = ((_d = (_c = (_b = (_a = data === null || data === void 0 ? void 0 : data.candidates) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.content) === null || _c === void 0 ? void 0 : _c.parts) === null || _d === void 0 ? void 0 : _d.map((part) => (part === null || part === void 0 ? void 0 : part.text) || "").join("")) || "";
                const payload = AIController.extractJsonPayload(text, "Knowledge review generation");
                const summary = AIController.normalizeSummaryItems(payload);
                if (!summary.documents.length) {
                    throw new Error("Knowledge review generation returned no documents.");
                }
                return Object.assign(Object.assign({}, summary), { faqs: AIController.normalizeFaqItems(payload) });
            }
            if (provider === "azure") {
                const apiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_key) || "").trim();
                const endpoint = AIController.getAzureOpenAiBaseEndpoint(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_endpoint);
                const deployment = AIController.normalizeAzureDeployment(aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model);
                const apiVersion = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_api_version) || "").trim();
                if (!apiKey || !endpoint || !deployment || !apiVersion) {
                    throw new Error("Azure OpenAI knowledge review generation is not configured.");
                }
                const { data } = yield axios_1.default.post(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`, {
                    messages: [
                        { role: "system", content: "Return valid JSON only." },
                        { role: "user", content: prompt },
                    ],
                    temperature: 0.2,
                    max_tokens: 5000,
                }, {
                    headers: {
                        "api-key": apiKey,
                        "content-type": "application/json",
                    },
                    timeout: 45000,
                });
                const payload = AIController.extractJsonPayload(((_g = (_f = (_e = data === null || data === void 0 ? void 0 : data.choices) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.message) === null || _g === void 0 ? void 0 : _g.content) || "", "Knowledge review generation");
                const summary = AIController.normalizeSummaryItems(payload);
                if (!summary.documents.length) {
                    throw new Error("Knowledge review generation returned no documents.");
                }
                return Object.assign(Object.assign({}, summary), { faqs: AIController.normalizeFaqItems(payload) });
            }
            throw new Error("Selected LLM provider is not configured for knowledge review generation.");
        });
    }
    static normalizeKnowledgeReviewSources(body) {
        const sources = [];
        const seen = new Set();
        const addSource = (sourceType, value, hashType) => {
            const normalizedValue = hashType === "url"
                ? AIController.normalizeKnowledgeUrl(value)
                : String(value || "").trim();
            if (!normalizedValue)
                return;
            const sourceHash = (0, crypto_1.createHash)("sha256")
                .update(`${hashType}:${normalizedValue}`)
                .digest("hex");
            if (seen.has(sourceHash))
                return;
            seen.add(sourceHash);
            sources.push({
                source_type: sourceType,
                source_value: normalizedValue,
                source_hash: sourceHash,
            });
        };
        (Array.isArray(body === null || body === void 0 ? void 0 : body.crawl_url) ? body.crawl_url : []).forEach((item) => addSource("crawl_url", String(item || ""), "url"));
        (Array.isArray(body === null || body === void 0 ? void 0 : body.url) ? body.url : []).forEach((item) => addSource("url", String(item || ""), "url"));
        (Array.isArray(body === null || body === void 0 ? void 0 : body.text) ? body.text : []).forEach((item) => addSource("text", String(item || ""), "text"));
        (Array.isArray(body === null || body === void 0 ? void 0 : body.pdf) ? body.pdf : []).forEach((item) => addSource("pdf", String(item || ""), "pdf"));
        return sources;
    }
    static getKnowledgeReviewScopedSourceHash(reviewSessionId, sourceHash) {
        return (0, crypto_1.createHash)("sha256")
            .update(`${reviewSessionId}:${sourceHash}`)
            .digest("hex");
    }
    static getKnowledgeReviewSelectionHash(sources, reviewSessionId) {
        return (0, crypto_1.createHash)("sha256")
            .update([
            reviewSessionId,
            ...sources.map((source) => source.source_hash).sort(),
        ].join("|"))
            .digest("hex");
    }
    static queueKnowledgeReviewJob(jobUuid, userData) {
        if (!jobUuid || AIController.knowledgeReviewJobsInProgress.has(jobUuid))
            return;
        setImmediate(() => {
            AIController.processKnowledgeReviewJob(jobUuid, userData).catch((error) => {
                console.error("Knowledge review job failed:", error);
            });
        });
    }
    static getKnowledgeReviewJobPayload(job) {
        return __awaiter(this, void 0, void 0, function* () {
            const refreshedJob = yield AiKnowledgeReviewJob_1.default.findOne({ uuid: job.uuid });
            if (refreshedJob)
                job = refreshedJob;
            const jobSources = Array.isArray(job.sources) ? job.sources : [];
            const sourceHashes = jobSources
                .map((source) => String((source === null || source === void 0 ? void 0 : source.source_hash) || "").trim())
                .filter(Boolean);
            const sourceRows = sourceHashes.length
                ? yield AiKnowledgeReviewSource_1.default.find({
                    company_uuid: job.company_uuid,
                    source_hash: { $in: sourceHashes },
                })
                : [];
            const sourceByHash = new Map(sourceRows.map((source) => [String(source.source_hash), source]));
            const sources = jobSources
                .map((source) => sourceByHash.get(String((source === null || source === void 0 ? void 0 : source.source_hash) || "")))
                .filter(Boolean)
                .map((source) => AIController.serializeKnowledgeReviewSource(source));
            const documents = sources.flatMap((source) => source.documents);
            const faqs = sources.flatMap((source) => source.faqs);
            const failed = sources.filter((source) => source.status === "failed").length;
            const completed = sources.filter((source) => source.status === "completed").length;
            const processing = sources.filter((source) => source.status === "queued" || source.status === "processing").length;
            return {
                success: true,
                data: {
                    message: "Knowledge base review job",
                    jobId: job.uuid,
                    status: job.status,
                    documents,
                    faqs,
                    sources,
                    counts: {
                        sources: sources.length,
                        completed,
                        failed,
                        processing,
                        documents: documents.length,
                        faqs: faqs.length,
                    },
                    error: job.error,
                },
                jobId: job.uuid,
                status: job.status,
                documents,
                faqs,
            };
        });
    }
    static serializeKnowledgeReviewSource(source) {
        return {
            uuid: source.uuid,
            sourceHash: source.source_hash,
            sourceType: source.source_type,
            sourceValue: source.source_value,
            status: source.status,
            documents: Array.isArray(source.documents) ? source.documents : [],
            faqs: AIController.normalizeReviewSourceFaqRows(source.faqs),
            error: source.error,
        };
    }
    static buildKnowledgeReviewSourceText(source) {
        return __awaiter(this, void 0, void 0, function* () {
            const sourceType = String(source.source_type || "");
            const sourceValue = String(source.source_value || "").trim();
            if (sourceType === "crawl_url" || sourceType === "url") {
                const sourceText = yield AIController.fetchKnowledgeUrlText(sourceValue);
                return sourceText ? `Source: ${sourceValue}\n${sourceText}` : "";
            }
            if (sourceType === "pdf") {
                if (/^https?:\/\//i.test(sourceValue)) {
                    const { data } = yield axios_1.default.get(sourceValue, Object.assign(Object.assign({}, SITE_CRAWL_REQUEST_CONFIG), { responseType: "arraybuffer" }));
                    const pdfParse = require("pdf-parse");
                    const parsed = yield pdfParse(Buffer.from(data));
                    const text = String((parsed === null || parsed === void 0 ? void 0 : parsed.text) || "").trim();
                    return text ? `Source: PDF content\n${text}` : "";
                }
                return sourceValue ? `Source: PDF content\n${sourceValue}` : "";
            }
            return sourceValue ? `Source: Custom content\n${sourceValue}` : "";
        });
    }
    static processKnowledgeReviewSource(source, aiDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (source.status === "completed")
                return;
            source.status = "processing";
            source.error = null;
            yield source.save();
            try {
                const sourceText = yield AIController.buildKnowledgeReviewSourceText(source);
                if (!sourceText) {
                    throw new Error("No content was found for this source.");
                }
                const reviewResult = yield AIController.generateKnowledgeReviewWithSelectedLlm(aiDetails, sourceText);
                const sourceValue = String(source.source_value || "").trim();
                const documents = reviewResult.documents.map((document, index) => ({
                    id: `${source.source_hash}-document-${index + 1}`,
                    title: document.title || sourceValue || `Document ${index + 1}`,
                    copy: document.summary,
                    source: document.source || sourceValue,
                    status: "Just generated",
                    type: source.source_type,
                }));
                const faqRows = reviewResult.faqs.map((faq, index) => ({
                    id: `${source.source_hash}-faq-${index + 1}`,
                    question: faq.question,
                    answer: faq.answer,
                    source: faq.source || sourceValue,
                }));
                source.status = "completed";
                source.documents = documents;
                source.faqs = faqRows;
                source.error = null;
                yield source.save();
            }
            catch (error) {
                source.status = "failed";
                source.error = AIController.getAiAxiosErrorMessage(error) || error.message;
                yield source.save();
            }
        });
    }
    static processKnowledgeReviewJob(jobUuid, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!jobUuid || AIController.knowledgeReviewJobsInProgress.has(jobUuid))
                return;
            AIController.knowledgeReviewJobsInProgress.add(jobUuid);
            try {
                const job = yield AiKnowledgeReviewJob_1.default.findOne({ uuid: jobUuid });
                if (!job || job.status === "completed")
                    return;
                job.status = "processing";
                job.error = null;
                yield job.save();
                const jobSources = Array.isArray(job.sources) ? job.sources : [];
                const sourceHashes = jobSources
                    .map((source) => String((source === null || source === void 0 ? void 0 : source.source_hash) || "").trim())
                    .filter(Boolean);
                const sources = sourceHashes.length
                    ? yield AiKnowledgeReviewSource_1.default.find({
                        company_uuid: job.company_uuid,
                        source_hash: { $in: sourceHashes },
                    })
                    : [];
                const aiDetails = yield CommonHelper_1.default.getAiDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid, userData === null || userData === void 0 ? void 0 : userData.website_uuid);
                for (const sourceHash of sourceHashes) {
                    const source = sources.find((item) => String(item.source_hash) === sourceHash);
                    if (source) {
                        yield AIController.processKnowledgeReviewSource(source, aiDetails);
                    }
                }
                const refreshedSources = sourceHashes.length
                    ? yield AiKnowledgeReviewSource_1.default.find({
                        company_uuid: job.company_uuid,
                        source_hash: { $in: sourceHashes },
                    })
                    : [];
                const completed = refreshedSources.filter((source) => source.status === "completed").length;
                const failed = refreshedSources.filter((source) => source.status === "failed")
                    .length;
                const status = completed > 0 ? "completed" : "failed";
                const error = status === "failed"
                    ? refreshedSources
                        .map((source) => source.error)
                        .filter(Boolean)
                        .join("\n") || "Cannot generate knowledge base review."
                    : failed > 0
                        ? "Some sources could not be generated."
                        : null;
                job.status = status;
                job.error = error;
                yield job.save();
            }
            finally {
                AIController.knowledgeReviewJobsInProgress.delete(jobUuid);
            }
        });
    }
    static generatedKnowledgeContentHash(value) {
        return (0, crypto_1.createHash)("sha256").update(String(value || "")).digest("hex");
    }
    static generatedKnowledgeItemUuid(value, fallback) {
        const normalized = String(value || fallback || "")
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .replace(/_+/g, "_")
            .slice(0, 120);
        return normalized || fallback;
    }
    static normalizeGeneratedKnowledgeItems(metadata) {
        if (!metadata || metadata.source !== "generated_knowledge")
            return [];
        const items = [];
        (Array.isArray(metadata.documents) ? metadata.documents : []).forEach((document, index) => {
            const title = String((document === null || document === void 0 ? void 0 : document.title) || (document === null || document === void 0 ? void 0 : document.name) || `Summary ${index + 1}`).trim();
            const summary = String((document === null || document === void 0 ? void 0 : document.copy) || (document === null || document === void 0 ? void 0 : document.summary) || (document === null || document === void 0 ? void 0 : document.description) || (document === null || document === void 0 ? void 0 : document.content) || "").trim();
            const sourceUrl = String((document === null || document === void 0 ? void 0 : document.source) || (document === null || document === void 0 ? void 0 : document.url) || "").trim();
            if (!summary)
                return;
            const content = [
                "Summary fallback knowledge. Use this when no FAQ answer directly matches.",
                title ? `Title: ${title}` : "",
                `Summary: ${summary}`,
                sourceUrl ? `Source: ${sourceUrl}` : "",
            ].filter(Boolean).join("\n");
            items.push({
                itemUuid: AIController.generatedKnowledgeItemUuid((document === null || document === void 0 ? void 0 : document.item_uuid) || (document === null || document === void 0 ? void 0 : document.itemUuid) || (document === null || document === void 0 ? void 0 : document.id) || (document === null || document === void 0 ? void 0 : document.uuid), `summary-${index + 1}`),
                itemType: "summary",
                itemLabel: title || sourceUrl || `Summary ${index + 1}`,
                sourceUrl,
                question: "",
                answer: summary,
                content,
                contentHash: AIController.generatedKnowledgeContentHash(content),
            });
        });
        (Array.isArray(metadata.faqs) ? metadata.faqs : []).forEach((faq, index) => {
            const question = String((faq === null || faq === void 0 ? void 0 : faq.question) || "").trim();
            const answer = String((faq === null || faq === void 0 ? void 0 : faq.answer) || "").trim();
            const sourceUrl = String((faq === null || faq === void 0 ? void 0 : faq.source) || (faq === null || faq === void 0 ? void 0 : faq.url) || "").trim();
            if (!question || !answer)
                return;
            const content = [
                "FAQ priority knowledge. Use this first when the user question directly matches this FAQ.",
                `Q: ${question}`,
                `A: ${answer}`,
                sourceUrl ? `Source: ${sourceUrl}` : "",
            ].filter(Boolean).join("\n");
            items.push({
                itemUuid: AIController.generatedKnowledgeItemUuid((faq === null || faq === void 0 ? void 0 : faq.item_uuid) || (faq === null || faq === void 0 ? void 0 : faq.itemUuid) || (faq === null || faq === void 0 ? void 0 : faq.id) || (faq === null || faq === void 0 ? void 0 : faq.uuid), `faq-${index + 1}`),
                itemType: "faq",
                itemLabel: question,
                sourceUrl,
                question,
                answer,
                content,
                contentHash: AIController.generatedKnowledgeContentHash(content),
            });
        });
        return items;
    }
    static getExistingGeneratedChunkMetadata(chunk) {
        const metadata = (chunk === null || chunk === void 0 ? void 0 : chunk.metadata) && typeof chunk.metadata === "object" ? chunk.metadata : {};
        const itemUuid = String((metadata === null || metadata === void 0 ? void 0 : metadata.item_uuid) || (metadata === null || metadata === void 0 ? void 0 : metadata.itemUuid) || "").trim();
        const contentHash = String((metadata === null || metadata === void 0 ? void 0 : metadata.content_hash) || (metadata === null || metadata === void 0 ? void 0 : metadata.contentHash) || "").trim();
        return { itemUuid, contentHash, metadata };
    }
    static getKnowledgeChunks(userData, knowledgeBaseUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = String(knowledgeBaseUuid || "").trim();
            if (!uuid)
                return [];
            return AiMongoService_1.default.knowledgeChunks(userData, {
                knowledge_base_uuids: [uuid],
            });
        });
    }
    static buildGeneratedKnowledgeChunks(userData, params) {
        return __awaiter(this, void 0, void 0, function* () {
            const generatedItems = AIController.normalizeGeneratedKnowledgeItems(params.metadata);
            const existingChunks = Array.isArray(params.existingChunks) ? params.existingChunks : [];
            const existingItemUuids = new Set();
            const nextItemUuids = new Set(generatedItems.map((item) => item.itemUuid));
            const chunkPayloads = [];
            for (const chunk of existingChunks) {
                const { itemUuid } = AIController.getExistingGeneratedChunkMetadata(chunk);
                if (itemUuid)
                    existingItemUuids.add(itemUuid);
            }
            for (const itemUuid of existingItemUuids) {
                if (!nextItemUuids.has(itemUuid)) {
                    yield (0, aiKnowledgeVectorHelper_1.deleteKnowledgeItemVectors)({
                        companyUuid: userData.company_uuid,
                        kbUuid: params.knowledgeBaseUuid,
                        itemUuid,
                    });
                }
            }
            const aiDetails = yield CommonHelper_1.default.getAiDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid, userData === null || userData === void 0 ? void 0 : userData.website_uuid);
            for (const [itemIndex, item] of generatedItems.entries()) {
                const reusableChunks = existingChunks
                    .filter((chunk) => {
                    const { itemUuid, contentHash } = AIController.getExistingGeneratedChunkMetadata(chunk);
                    return itemUuid === item.itemUuid && contentHash === item.contentHash && (chunk === null || chunk === void 0 ? void 0 : chunk.vector_key);
                })
                    .sort((first, second) => Number((first === null || first === void 0 ? void 0 : first.chunk_index) || 0) - Number((second === null || second === void 0 ? void 0 : second.chunk_index) || 0));
                if (reusableChunks.length) {
                    reusableChunks.forEach((chunk, index) => {
                        chunkPayloads.push({
                            uuid: String(chunk.uuid || (0, uuid_1.v4)()),
                            content: String(chunk.content || ""),
                            token_count: Number(chunk.token_count || Math.ceil(String(chunk.content || "").length / 4)),
                            embedding_status: String(chunk.embedding_status || "indexed"),
                            vector_key: String(chunk.vector_key || ""),
                            metadata: Object.assign(Object.assign({}, (chunk.metadata || {})), { item_index: itemIndex, item_chunk_index: index, item_type: item.itemType, item_uuid: item.itemUuid, item_label: item.itemLabel, source_url: item.sourceUrl, question: item.question, answer: item.answer, content_hash: item.contentHash }),
                        });
                    });
                    continue;
                }
                yield (0, aiKnowledgeVectorHelper_1.deleteKnowledgeItemVectors)({
                    companyUuid: userData.company_uuid,
                    kbUuid: params.knowledgeBaseUuid,
                    itemUuid: item.itemUuid,
                });
                const itemChunks = item.itemType === "faq" ? [item.content] : (0, aiKnowledgeVectorHelper_1.splitKnowledgeText)(item.content);
                for (const [chunkIndex, content] of itemChunks.entries()) {
                    const chunkUuid = (0, uuid_1.v4)();
                    let vector = [];
                    let vectorKey = null;
                    let embeddingStatus = "indexed";
                    let vectorError = null;
                    try {
                        vector = yield (0, aiKnowledgeVectorHelper_1.embedKnowledgeText)(aiDetails, content);
                        vectorKey = yield (0, aiKnowledgeVectorHelper_1.storeKnowledgeVector)({
                            companyUuid: userData.company_uuid,
                            kbUuid: params.knowledgeBaseUuid,
                            chunkUuid,
                            sourceType: params.sourceType,
                            sourceUrl: item.sourceUrl,
                            itemType: item.itemType,
                            itemUuid: item.itemUuid,
                            itemLabel: item.itemLabel,
                            question: item.question,
                            answer: item.answer,
                            contentHash: item.contentHash,
                            content,
                            vector,
                        });
                    }
                    catch (error) {
                        embeddingStatus = "failed";
                        vectorError = (error === null || error === void 0 ? void 0 : error.message) || "Vector indexing failed";
                    }
                    chunkPayloads.push({
                        uuid: chunkUuid,
                        content,
                        token_count: Math.ceil(content.length / 4),
                        embedding_status: embeddingStatus,
                        vector_key: vectorKey,
                        metadata: {
                            item_index: itemIndex,
                            item_chunk_index: chunkIndex,
                            item_type: item.itemType,
                            item_uuid: item.itemUuid,
                            item_label: item.itemLabel,
                            source_url: item.sourceUrl,
                            question: item.question,
                            answer: item.answer,
                            content_hash: item.contentHash,
                            vector_dimension: vector.length,
                            vector_error: vectorError,
                        },
                    });
                }
            }
            return chunkPayloads;
        });
    }
    static buildKnowledgeChunks(userData, params) {
        return __awaiter(this, void 0, void 0, function* () {
            const generatedItems = AIController.normalizeGeneratedKnowledgeItems(params.metadata);
            if (generatedItems.length) {
                return AIController.buildGeneratedKnowledgeChunks(userData, params);
            }
            const rawText = String(params.rawText || "").trim();
            const chunks = (0, aiKnowledgeVectorHelper_1.splitKnowledgeText)(rawText);
            if (!chunks.length) {
                throw new Error("No searchable text was extracted from this knowledge base.");
            }
            const aiDetails = yield CommonHelper_1.default.getAiDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid, userData === null || userData === void 0 ? void 0 : userData.website_uuid);
            const chunkPayloads = [];
            for (const [index, content] of chunks.entries()) {
                const chunkUuid = (0, uuid_1.v4)();
                let vector = [];
                let vectorKey = null;
                let embeddingStatus = "indexed";
                let vectorError = null;
                try {
                    vector = yield (0, aiKnowledgeVectorHelper_1.embedKnowledgeText)(aiDetails, content);
                    vectorKey = yield (0, aiKnowledgeVectorHelper_1.storeKnowledgeVector)({
                        companyUuid: userData.company_uuid,
                        kbUuid: params.knowledgeBaseUuid,
                        chunkUuid,
                        sourceType: params.sourceType,
                        sourceUrl: params.sourceUrl || "",
                        content,
                        vector,
                    });
                }
                catch (error) {
                    embeddingStatus = "failed";
                    vectorError = (error === null || error === void 0 ? void 0 : error.message) || "Vector indexing failed";
                }
                chunkPayloads.push({
                    uuid: chunkUuid,
                    content,
                    token_count: Math.ceil(content.length / 4),
                    embedding_status: embeddingStatus,
                    vector_key: vectorKey,
                    metadata: {
                        chunk_index: index,
                        vector_dimension: vector.length,
                        vector_error: vectorError,
                    },
                });
            }
            return chunkPayloads;
        });
    }
    static createProcessingKnowledgeBase(userData, params) {
        return __awaiter(this, void 0, void 0, function* () {
            const knowledgeBase = yield AiMongoService_1.default.createKnowledgeBase(userData, {
                uuid: params.uuid,
                name: params.name,
                source_type: params.sourceType,
                source_url: params.sourceUrl || null,
                file_name: params.fileName || null,
                raw_text: null,
                metadata: params.metadata || {},
                status: "processing",
                chunks: [],
            });
            return {
                ingestionId: params.uuid,
                status: "processing",
                knowledgeBase,
            };
        });
    }
    static updateKnowledgeBaseRecord(userData, params) {
        return __awaiter(this, void 0, void 0, function* () {
            const rawText = String(params.rawText || "").trim();
            const generatedItems = AIController.normalizeGeneratedKnowledgeItems(params.metadata);
            const existingChunks = params.status === "ready" && generatedItems.length
                ? yield AIController.getKnowledgeChunks(userData, params.uuid)
                : [];
            if (!generatedItems.length || params.status !== "ready") {
                yield (0, aiKnowledgeVectorHelper_1.deleteKnowledgeVectors)({
                    companyUuid: userData.company_uuid,
                    kbUuid: params.uuid,
                });
            }
            const chunkPayloads = params.status === "ready"
                ? yield AIController.buildKnowledgeChunks(userData, {
                    knowledgeBaseUuid: params.uuid,
                    sourceType: params.sourceType,
                    sourceUrl: params.sourceUrl,
                    rawText,
                    metadata: params.metadata,
                    existingChunks,
                })
                : [];
            const knowledgeBase = yield AiMongoService_1.default.updateKnowledgeBase(userData, {
                uuid: params.uuid,
                raw_text: rawText || null,
                metadata: params.metadata || {},
                status: params.status,
                chunks: chunkPayloads,
            });
            return {
                ingestionId: params.uuid,
                status: params.status,
                knowledgeBase,
            };
        });
    }
    static processUrlKnowledgeBaseInBackground(userData, params) {
        setImmediate(() => __awaiter(this, void 0, void 0, function* () {
            const extractedParts = [];
            const failedUrls = [];
            try {
                for (const urlValue of params.urls) {
                    try {
                        const normalizedUrl = AIController.normalizeKnowledgeUrl(urlValue);
                        const pageText = yield AIController.fetchKnowledgeUrlText(normalizedUrl);
                        if (pageText) {
                            extractedParts.push(`Source: ${normalizedUrl}\n${pageText}`);
                        }
                    }
                    catch (error) {
                        failedUrls.push({
                            url: urlValue,
                            message: (error === null || error === void 0 ? void 0 : error.message) || "Could not extract URL",
                        });
                    }
                }
                if (!extractedParts.length) {
                    throw new Error("Could not extract text from the provided URL.");
                }
                yield AIController.updateKnowledgeBaseRecord(userData, {
                    uuid: params.knowledgeBaseUuid,
                    sourceType: "url",
                    sourceUrl: params.sourceUrl,
                    rawText: extractedParts.join("\n\n"),
                    status: "ready",
                    metadata: {
                        urls: params.urls,
                        failed_urls: failedUrls,
                        ingestion_status: "ready",
                    },
                });
            }
            catch (error) {
                const errorMessage = (error === null || error === void 0 ? void 0 : error.message) || "Knowledge base ingestion failed.";
                try {
                    yield AIController.updateKnowledgeBaseRecord(userData, {
                        uuid: params.knowledgeBaseUuid,
                        sourceType: "url",
                        sourceUrl: params.sourceUrl,
                        rawText: "",
                        status: "failed",
                        metadata: {
                            urls: params.urls,
                            failed_urls: failedUrls,
                            ingestion_status: "failed",
                            error: errorMessage,
                        },
                    });
                }
                catch (updateError) {
                    console.error(`Failed to mark knowledge base ${params.knowledgeBaseUuid} as failed: ${(updateError === null || updateError === void 0 ? void 0 : updateError.message) || updateError}`);
                }
                console.error(`Knowledge base ${params.knowledgeBaseUuid} URL ingestion failed: ${errorMessage}`);
            }
        }));
    }
    static createKnowledgeBaseRecord(userData, params) {
        return __awaiter(this, void 0, void 0, function* () {
            const rawText = String(params.rawText || "").trim();
            const knowledgeBaseUuid = (0, uuid_1.v4)();
            const chunkPayloads = yield AIController.buildKnowledgeChunks(userData, {
                knowledgeBaseUuid,
                sourceType: params.sourceType,
                sourceUrl: params.sourceUrl,
                rawText,
                metadata: params.metadata,
            });
            const knowledgeBase = yield AiMongoService_1.default.createKnowledgeBase(userData, {
                uuid: knowledgeBaseUuid,
                name: params.name,
                source_type: params.sourceType,
                source_url: params.sourceUrl || null,
                file_name: params.fileName || null,
                raw_text: rawText,
                metadata: params.metadata || {},
                status: "ready",
                chunks: chunkPayloads,
            });
            return {
                ingestionId: knowledgeBaseUuid,
                knowledgeBase,
            };
        });
    }
    static normalizeKnowledgeBaseIds(...values) {
        const ids = [];
        const addValue = (value) => {
            if (!value)
                return;
            if (Array.isArray(value)) {
                value.forEach(addValue);
                return;
            }
            if (typeof value === "string") {
                const trimmedValue = value.trim();
                if (!trimmedValue)
                    return;
                try {
                    const parsed = JSON.parse(trimmedValue);
                    if (Array.isArray(parsed)) {
                        parsed.forEach(addValue);
                        return;
                    }
                }
                catch (error) {
                    // Non-JSON string, treat it as one id.
                }
                ids.push(trimmedValue);
            }
        };
        values.forEach(addValue);
        return Array.from(new Set(ids));
    }
    static getAgentKnowledgeBaseIds(agent) {
        return AIController.normalizeKnowledgeBaseIds(agent === null || agent === void 0 ? void 0 : agent.text_uuid, agent === null || agent === void 0 ? void 0 : agent.url_uuid, agent === null || agent === void 0 ? void 0 : agent.pdf_uuid);
    }
    static deleteKnowledgeBaseAndVectors(userData, knowledgeBaseUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = String(knowledgeBaseUuid || "").trim();
            if (!uuid)
                return;
            yield AiMongoService_1.default.deleteKnowledgeBase(userData, { uuid });
            yield (0, aiKnowledgeVectorHelper_1.deleteKnowledgeVectors)({
                companyUuid: userData.company_uuid,
                kbUuid: uuid,
            });
        });
    }
    static deleteAgentKnowledgeBases(userData, agent) {
        return __awaiter(this, void 0, void 0, function* () {
            const knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(agent);
            for (const knowledgeBaseUuid of knowledgeBaseUuids) {
                yield AIController.deleteKnowledgeBaseAndVectors(userData, knowledgeBaseUuid);
            }
        });
    }
    static isLiveKitInternalRequest(req) {
        const expectedKey = String(process.env.PRIVATE_CALL_SECRET || "").trim();
        const providedKey = String(req.headers["x-internal-key"] || "").trim();
        return Boolean(expectedKey && providedKey && expectedKey === providedKey);
    }
    static emptySentimentCounts() {
        return { positive: 0, neutral: 0, negative: 0 };
    }
    static averageSentimentScores(totals, count) {
        if (!count)
            return AIController.emptySentimentCounts();
        return {
            positive: Number((Number((totals === null || totals === void 0 ? void 0 : totals.positive) || 0) / count).toFixed(2)),
            neutral: Number((Number((totals === null || totals === void 0 ? void 0 : totals.neutral) || 0) / count).toFixed(2)),
            negative: Number((Number((totals === null || totals === void 0 ? void 0 : totals.negative) || 0) / count).toFixed(2)),
        };
    }
    static sentimentLabelFromCounts(counts, total) {
        if (!total)
            return "";
        if (counts.positive >= counts.neutral && counts.positive >= counts.negative) {
            return "positive";
        }
        if (counts.negative >= counts.positive && counts.negative >= counts.neutral) {
            return "negative";
        }
        return "neutral";
    }
    static mergeIntentCounts(target, source = {}) {
        Object.entries(source || {}).forEach(([intent, count]) => {
            const label = String(intent || "").trim();
            const value = Number(count || 0);
            if (label && value) {
                target[label] = (target[label] || 0) + value;
            }
        });
    }
    static mergeFaqUsageCounts(target, source = {}) {
        Object.entries(source || {}).forEach(([question, count]) => {
            const label = String(question || "").trim();
            const value = Number(count || 0);
            if (label && value) {
                target[label] = (target[label] || 0) + value;
            }
        });
    }
    static faqUsageKey(value) {
        return String(value || "").trim().replace(/[.$]/g, "_").slice(0, 240);
    }
    static mergeLanguageCounts(target, source = {}) {
        Object.entries(source || {}).forEach(([language, count]) => {
            const label = String(language || "").trim();
            const value = Number(count || 0);
            if (label && value) {
                target[label] = (target[label] || 0) + value;
            }
        });
    }
    static mergeCountryCounts(target, source = {}) {
        Object.entries(source || {}).forEach(([country, count]) => {
            const code = String(country || "").trim().toUpperCase();
            const value = Number(count || 0);
            if (code && value) {
                target[code] = (target[code] || 0) + value;
            }
        });
    }
    static normalizeIpAddress(value) {
        return String(value || "")
            .split(",")[0]
            .trim()
            .replace(/^::ffff:/, "");
    }
    static countryNameFromCode(countryCode) {
        const code = String(countryCode || "").trim().toUpperCase();
        if (!code || code === "XX")
            return "";
        try {
            const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
            return String(displayNames.of(code) || code).trim();
        }
        catch (error) {
            return code;
        }
    }
    static lookupCountryFromIp(ipAddress) {
        const ip = AIController.normalizeIpAddress(ipAddress);
        if (!ip)
            return { countryCode: "", countryName: "" };
        const result = geoip.lookup(ip);
        const countryCode = String((result === null || result === void 0 ? void 0 : result.country) || "").trim().toUpperCase();
        return {
            countryCode,
            countryName: AIController.countryNameFromCode(countryCode),
        };
    }
    static liveKitSessionIntentLabels(session) {
        return (Array.isArray(session === null || session === void 0 ? void 0 : session.intents) ? session.intents : [])
            .map((item) => item === null || item === void 0 ? void 0 : item.intent_label)
            .map((label) => String(label || "").trim())
            .filter((label, index, labels) => Boolean(label) && labels.indexOf(label) === index);
    }
    static liveKitSessionFaqLabels(session) {
        return (Array.isArray(session === null || session === void 0 ? void 0 : session.faq_usage) ? session.faq_usage : [])
            .map((item) => AIController.faqUsageKey(item === null || item === void 0 ? void 0 : item.question))
            .filter((label) => Boolean(label));
    }
    static liveKitSessionLanguageLabel(session) {
        const language = (session === null || session === void 0 ? void 0 : session.language) || {};
        return String((language === null || language === void 0 ? void 0 : language.name) || (language === null || language === void 0 ? void 0 : language.code) || "").trim();
    }
    static liveKitSessionCountryCode(session) {
        const code = String((session === null || session === void 0 ? void 0 : session.country_code) || "").trim().toUpperCase();
        return code === "XX" ? "" : code;
    }
    static liveKitCsatMetric(session) {
        var _a;
        const score = Number((_a = session === null || session === void 0 ? void 0 : session.csat) === null || _a === void 0 ? void 0 : _a.score);
        if (!Number.isFinite(score) || score < 1 || score > 5) {
            return null;
        }
        return score;
    }
    static topIntentRows(intentCounts = {}, limit = 5) {
        const rows = Object.entries(intentCounts)
            .filter(([intent]) => String(intent || "").trim().toLowerCase() !== "other")
            .map(([intent, count]) => ({
            intent,
            count: Number(count || 0),
        }))
            .filter((item) => item.count > 0);
        const total = rows.reduce((sum, item) => sum + item.count, 0);
        return rows
            .map((item) => (Object.assign(Object.assign({}, item), { percentage: total ? `${Math.round((item.count / total) * 100)}%` : "0%" })))
            .sort((first, second) => second.count - first.count)
            .slice(0, limit);
    }
    static topFaqRows(faqCounts = {}, limit = 5) {
        const rows = Object.entries(faqCounts)
            .map(([question, count]) => ({
            question,
            count: Number(count || 0),
        }))
            .filter((item) => item.question && item.count > 0);
        const total = rows.reduce((sum, item) => sum + item.count, 0);
        return rows
            .map((item) => (Object.assign(Object.assign({}, item), { percentage: total ? `${Math.round((item.count / total) * 100)}%` : "0%" })))
            .sort((first, second) => second.count - first.count)
            .slice(0, limit);
    }
    static languageBreakdownRows(languageCounts = {}) {
        const rows = Object.entries(languageCounts)
            .map(([language, count]) => ({
            language,
            count: Number(count || 0),
        }))
            .filter((item) => item.language && item.count > 0);
        const total = rows.reduce((sum, item) => sum + item.count, 0);
        return rows
            .map((item) => (Object.assign(Object.assign({}, item), { percentage: total ? `${Math.round((item.count / total) * 100)}%` : "0%" })))
            .sort((first, second) => second.count - first.count);
    }
    static countryBreakdownRows(countryCounts = {}) {
        const rows = Object.entries(countryCounts)
            .map(([country, count]) => {
            const code = String(country || "").trim().toUpperCase();
            return {
                country: code,
                countryName: AIController.countryNameFromCode(code) || code,
                conversations: Number(count || 0),
            };
        })
            .filter((item) => item.country && item.conversations > 0);
        const total = rows.reduce((sum, item) => sum + item.conversations, 0);
        return rows
            .map((item) => (Object.assign(Object.assign({}, item), { percentage: total ? `${Math.round((item.conversations / total) * 100)}%` : "0%" })))
            .sort((first, second) => second.conversations - first.conversations);
    }
    static liveKitAnalyticsDate(value) {
        return (value instanceof Date ? value : new Date(value)).toISOString().slice(0, 10);
    }
    static normalizeAnalyticsTimeZone(value) {
        const timeZone = String(value || "").trim();
        if (!timeZone) {
            return "UTC";
        }
        try {
            new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
            return timeZone;
        }
        catch (error) {
            return "UTC";
        }
    }
    static getLiveKitSessionHourMap(_a) {
        return __awaiter(this, arguments, void 0, function* ({ companyUuid, channel, startDate, endDate, agentIds = [], agentId = "", timeZone = "UTC", }) {
            const match = { company_uuid: companyUuid, channel, status: "ended" };
            if (startDate && endDate) {
                match.started_at = { $gte: startDate, $lte: endDate };
            }
            if (agentId) {
                match.agent_id = agentId;
            }
            else if (agentIds.length) {
                match.agent_id = { $in: agentIds };
            }
            const rows = yield LiveKitAgentSession_1.default.aggregate([
                { $match: match },
                {
                    $project: {
                        hour: { $hour: { date: "$started_at", timezone: timeZone } },
                    },
                },
                {
                    $group: {
                        _id: "$hour",
                        conversations: { $sum: 1 },
                    },
                },
            ]);
            return new Map(rows
                .map((row) => [Number(row._id), Number(row.conversations || 0)])
                .filter(([hour, count]) => Number.isFinite(hour) && count > 0));
        });
    }
    static liveKitDurationSeconds(session) {
        const startedAt = (session === null || session === void 0 ? void 0 : session.started_at) ? new Date(session.started_at).getTime() : 0;
        const endedAt = (session === null || session === void 0 ? void 0 : session.ended_at) ? new Date(session.ended_at).getTime() : 0;
        return startedAt && endedAt
            ? Math.round(Math.max(0, endedAt - startedAt) / 1000)
            : 0;
    }
    static liveKitDurationLabel(durationSeconds) {
        const seconds = Math.max(0, Math.round(durationSeconds));
        const minutes = Math.floor(seconds / 60);
        return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
    }
    static liveKitSessionCost(session = {}) {
        const channel = String((session === null || session === void 0 ? void 0 : session.channel) || "").trim() === "chat" ? "chat" : "call";
        const storedTotal = Number(session === null || session === void 0 ? void 0 : session.cost_total_usd);
        const storedUnits = Number(session === null || session === void 0 ? void 0 : session.cost_units);
        const freeUnits = Math.max(0, Number((session === null || session === void 0 ? void 0 : session.cost_free_units) || 0));
        const paidUnits = Math.max(0, Number((session === null || session === void 0 ? void 0 : session.cost_paid_units) || 0));
        const hasBillingBreakdown = Object.prototype.hasOwnProperty.call(session, "cost_free_units") ||
            Object.prototype.hasOwnProperty.call(session, "cost_paid_units");
        if (channel === "chat") {
            const rateUsd = Number((session === null || session === void 0 ? void 0 : session.cost_unit_rate_usd) || 0);
            const units = Number.isFinite(storedUnits) && storedUnits > 0 ? storedUnits : 0;
            const totalUsd = Number.isFinite(storedTotal) && storedTotal > 0
                ? Number(storedTotal.toFixed(4))
                : 0;
            const freeLabel = `${freeUnits} free ${freeUnits === 1 ? "reply" : "replies"} used`;
            const paidLabel = `$${totalUsd.toFixed(4)} deducted from balance`;
            const deductionLabel = hasBillingBreakdown
                ? freeUnits > 0 && paidUnits > 0
                    ? `${freeLabel} + ${paidLabel}`
                    : freeUnits > 0
                        ? freeLabel
                        : paidUnits > 0 && totalUsd > 0
                            ? paidLabel
                            : "No billing deducted"
                : "";
            return {
                totalUsd,
                rateUsd,
                units,
                unitType: "response",
                basis: `${units} ${units === 1 ? "response" : "responses"} @ $${rateUsd.toFixed(3)}/response`,
                billing: hasBillingBreakdown
                    ? {
                        freeUnits,
                        paidUnits,
                        source: freeUnits > 0 && paidUnits > 0 ? "mixed" : freeUnits > 0 ? "free_allowance" : paidUnits > 0 && totalUsd > 0 ? "balance" : "none",
                        deductionLabel,
                    }
                    : null,
            };
        }
        if (Number.isFinite(storedUnits) && storedUnits > 0) {
            const rateUsd = Number((session === null || session === void 0 ? void 0 : session.cost_unit_rate_usd) || 0);
            const totalUsd = Number.isFinite(storedTotal)
                ? Number(storedTotal.toFixed(4))
                : 0;
            const roundedUnits = Number(storedUnits.toFixed(4));
            const roundedFreeUnits = Number(freeUnits.toFixed(4));
            const roundedPaidUnits = Number(paidUnits.toFixed(4));
            const freeLabel = `${roundedFreeUnits} free ${roundedFreeUnits === 1 ? "minute" : "minutes"} used`;
            const paidLabel = `$${totalUsd.toFixed(4)} deducted from balance`;
            const deductionLabel = hasBillingBreakdown
                ? roundedFreeUnits > 0 && roundedPaidUnits > 0
                    ? `${freeLabel} + ${paidLabel}`
                    : roundedFreeUnits > 0
                        ? freeLabel
                        : roundedPaidUnits > 0 && totalUsd > 0
                            ? paidLabel
                            : "No billing deducted"
                : "";
            return {
                totalUsd,
                rateUsd,
                units: roundedUnits,
                unitType: "minute",
                basis: `${roundedUnits} ${storedUnits === 1 ? "minute" : "minutes"} @ $${rateUsd.toFixed(3)}/min`,
                billing: hasBillingBreakdown
                    ? {
                        freeUnits: roundedFreeUnits,
                        paidUnits: roundedPaidUnits,
                        source: roundedFreeUnits > 0 && roundedPaidUnits > 0 ? "mixed" : roundedFreeUnits > 0 ? "free_allowance" : roundedPaidUnits > 0 && totalUsd > 0 ? "balance" : "none",
                        deductionLabel,
                    }
                    : null,
            };
        }
        return null;
    }
    static liveKitBillableCallMinutes(session, endedAt) {
        const startedAt = (session === null || session === void 0 ? void 0 : session.started_at) ? new Date(session.started_at).getTime() : 0;
        const ended = endedAt ? endedAt.getTime() : 0;
        if (!startedAt || !ended || ended <= startedAt) {
            return 0;
        }
        return Math.max(1, Math.ceil((ended - startedAt) / 60000));
    }
    static billLiveKitEndedCall(_a) {
        return __awaiter(this, arguments, void 0, function* ({ sessionId, agentId, companyUuid, endedAt, }) {
            const reservedSession = yield LiveKitAgentSession_1.default.findOneAndUpdate({
                session_id: sessionId,
                agent_id: agentId,
                company_uuid: companyUuid,
                channel: "call",
                call_billing_status: { $nin: ["charging", "charged"] },
            }, {
                $set: {
                    call_billing_status: "charging",
                    call_billing_error: "",
                },
            }, { returnDocument: "after" }).lean();
            if (!reservedSession) {
                return null;
            }
            const billableMinutes = AIController.liveKitBillableCallMinutes(reservedSession, endedAt);
            if (billableMinutes <= 0) {
                const costMetric = {
                    totalUsd: 0,
                    rateUsd: 0,
                    units: 0,
                    unitType: "minute",
                    basis: "0 minutes @ $0.000/min",
                };
                yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, {
                    $set: {
                        call_billing_status: "charged",
                        call_billed_at: endedAt,
                        call_billable_minutes: 0,
                        call_billing_error: "",
                        cost_total_usd: costMetric.totalUsd,
                        cost_unit_rate_usd: costMetric.rateUsd,
                        cost_unit_type: costMetric.unitType,
                        cost_units: costMetric.units,
                        cost_free_units: 0,
                        cost_paid_units: 0,
                    },
                });
                return costMetric;
            }
            try {
                const chargeResult = yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                    const company = yield Company_1.default.findOne({
                        where: { uuid: companyUuid },
                        attributes: ["uuid", "amount", "plan_uuid", "ai_call_free_minutes"],
                        transaction,
                        lock: transaction.LOCK.UPDATE,
                    });
                    if (!company) {
                        throw new Error("Company not found");
                    }
                    const freeMinutes = Math.max(0, Number(company.ai_call_free_minutes || 0));
                    const freeMinutesUsed = Math.min(freeMinutes, billableMinutes);
                    const paidMinutes = Math.max(0, billableMinutes - freeMinutesUsed);
                    const plan = yield Plan_1.default.findOne({
                        where: { uuid: company.plan_uuid },
                        attributes: ["uuid", "ai_call_rate"],
                        transaction,
                    });
                    const rateUsd = Math.max(0, Number((plan === null || plan === void 0 ? void 0 : plan.ai_call_rate) || 0));
                    const chargedAmount = Number((paidMinutes * rateUsd).toFixed(4));
                    const balance = Number(company.amount || 0);
                    const nextBalance = Number((balance - chargedAmount).toFixed(3));
                    yield company.update({
                        ai_call_free_minutes: freeMinutes - freeMinutesUsed,
                        amount: nextBalance,
                    }, { transaction });
                    return {
                        billableMinutes,
                        freeMinutesUsed,
                        paidMinutes,
                        chargedAmount,
                        rateUsd,
                        remainingFreeMinutes: freeMinutes - freeMinutesUsed,
                        remainingBalance: nextBalance,
                    };
                }));
                const costMetric = {
                    totalUsd: chargeResult.chargedAmount,
                    rateUsd: chargeResult.rateUsd,
                    units: chargeResult.billableMinutes,
                    unitType: "minute",
                    basis: `${chargeResult.billableMinutes} ${chargeResult.billableMinutes === 1 ? "minute" : "minutes"} @ $${Number(chargeResult.rateUsd || 0).toFixed(3)}/min`,
                };
                yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, {
                    $set: {
                        call_billing_status: "charged",
                        call_billed_at: endedAt,
                        call_billable_minutes: chargeResult.billableMinutes,
                        call_billing_error: "",
                        cost_total_usd: costMetric.totalUsd,
                        cost_unit_rate_usd: costMetric.rateUsd,
                        cost_unit_type: costMetric.unitType,
                        cost_units: costMetric.units,
                        cost_free_units: chargeResult.freeMinutesUsed,
                        cost_paid_units: chargeResult.paidMinutes,
                    },
                });
                return costMetric;
            }
            catch (error) {
                yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, {
                    $set: {
                        call_billing_status: "failed",
                        call_billing_error: String((error === null || error === void 0 ? void 0 : error.message) || "Call billing failed").slice(0, 1000),
                    },
                });
                return null;
            }
        });
    }
    static liveKitResponseTimeMetric(session = {}) {
        let totalMs = 0;
        let count = 0;
        for (const usage of (session === null || session === void 0 ? void 0 : session.usage) || []) {
            if (String((usage === null || usage === void 0 ? void 0 : usage.metric_type) || "").trim() !== "response_time")
                continue;
            const responseMs = Number(usage === null || usage === void 0 ? void 0 : usage.duration);
            if (Number.isFinite(responseMs) && responseMs >= 0) {
                totalMs += Math.round(responseMs);
                count += 1;
            }
        }
        return {
            totalMs,
            count,
            averageMs: count ? Math.round(totalMs / count) : null,
        };
    }
    static liveKitSentimentMetric(session) {
        const scores = (session === null || session === void 0 ? void 0 : session.sentiment_scores) || {};
        const positive = Number(scores.positive || 0);
        const neutral = Number(scores.neutral || 0);
        const negative = Number(scores.negative || 0);
        const hasScores = positive || neutral || negative;
        const sentiment = String((session === null || session === void 0 ? void 0 : session.sentiment) || "").trim().toLowerCase();
        const hasSentiment = ["positive", "neutral", "negative"].includes(sentiment);
        if (!hasScores && !hasSentiment) {
            return null;
        }
        const label = hasSentiment
            ? sentiment
            : positive >= neutral && positive >= negative
                ? "positive"
                : negative >= positive && negative >= neutral
                    ? "negative"
                    : "neutral";
        const score = hasScores
            ? positive + neutral * 0.5
            : label === "positive"
                ? 100
                : label === "neutral"
                    ? 50
                    : 0;
        const scoreTotals = hasScores
            ? { positive, neutral, negative }
            : {
                positive: label === "positive" ? 100 : 0,
                neutral: label === "neutral" ? 100 : 0,
                negative: label === "negative" ? 100 : 0,
            };
        return { label, score, scoreTotals };
    }
    static aggregateLiveKitEndedSession(sessionId_1) {
        return __awaiter(this, arguments, void 0, function* (sessionId, aggregatedAt = new Date()) {
            const session = yield LiveKitAgentSession_1.default.findOneAndUpdate({
                session_id: sessionId,
                status: "ended",
                $or: [
                    { analytics_aggregated_at: { $exists: false } },
                    { analytics_aggregated_at: null },
                ],
            }, { $set: { analytics_aggregated_at: aggregatedAt } }, { returnDocument: "after" }).lean();
            if (!session) {
                return;
            }
            try {
                const companyUuid = String(session.company_uuid || "").trim();
                const agentId = String(session.agent_id || "").trim();
                const channel = String(session.channel || "").trim() === "chat" ? "chat" : "call";
                const startedAt = session.started_at ? new Date(session.started_at) : null;
                if (!companyUuid || !agentId || !startedAt) {
                    yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, { $set: { analytics_aggregated_at: null } });
                    return;
                }
                const hasHandoff = Boolean(session.handoff);
                const durationSeconds = AIController.liveKitDurationSeconds(session);
                const sentimentMetric = AIController.liveKitSentimentMetric(session);
                const intentLabels = AIController.liveKitSessionIntentLabels(session);
                const faqLabels = AIController.liveKitSessionFaqLabels(session);
                const languageLabel = AIController.liveKitSessionLanguageLabel(session);
                const countryCode = AIController.liveKitSessionCountryCode(session);
                const csatScore = AIController.liveKitCsatMetric(session);
                const responseTimeMetric = AIController.liveKitResponseTimeMetric(session);
                const costMetric = AIController.liveKitSessionCost(session);
                const hasScheduledCallback = Boolean(session.scheduled_callback);
                const inc = {
                    total_sessions: 1,
                    resolved_sessions: hasHandoff ? 0 : 1,
                    handoff_sessions: hasHandoff ? 1 : 0,
                    scheduled_callback_sessions: hasScheduledCallback ? 1 : 0,
                    total_duration_seconds: durationSeconds,
                    duration_count: durationSeconds ? 1 : 0,
                    total_tokens: 0,
                    confidence_count: 0,
                    confidence_score_total: 0,
                    response_time_total_ms: responseTimeMetric.totalMs,
                    response_time_count: responseTimeMetric.count,
                    total_cost_usd: costMetric ? costMetric.totalUsd : 0,
                    sentiment_calls: sentimentMetric ? 1 : 0,
                    sentiment_score_total: sentimentMetric ? sentimentMetric.score : 0,
                    "sentiment_score_totals.positive": sentimentMetric ? sentimentMetric.scoreTotals.positive : 0,
                    "sentiment_score_totals.neutral": sentimentMetric ? sentimentMetric.scoreTotals.neutral : 0,
                    "sentiment_score_totals.negative": sentimentMetric ? sentimentMetric.scoreTotals.negative : 0,
                    csat_count: csatScore !== null ? 1 : 0,
                    csat_score_total: csatScore !== null ? csatScore : 0,
                    [`hour_counts.${startedAt.getUTCHours()}`]: 1,
                };
                for (const usage of session.usage || []) {
                    inc.total_tokens += Number((usage === null || usage === void 0 ? void 0 : usage.total_tokens) || 0);
                }
                for (const confidenceItem of session.confidence_scores || []) {
                    const confidence = Number(confidenceItem === null || confidenceItem === void 0 ? void 0 : confidenceItem.confidence);
                    if (!Number.isFinite(confidence))
                        continue;
                    inc.confidence_count += 1;
                    inc.confidence_score_total += confidence;
                }
                if (sentimentMetric) {
                    inc[`sentiment_counts.${sentimentMetric.label}`] = 1;
                }
                for (const intentLabel of intentLabels) {
                    inc[`intent_counts.${intentLabel}`] = 1;
                }
                for (const faqLabel of faqLabels) {
                    inc[`faq_usage_counts.${faqLabel}`] = 1;
                }
                if (languageLabel) {
                    inc[`language_counts.${languageLabel}`] = 1;
                }
                if (countryCode) {
                    inc[`country_counts.${countryCode}`] = 1;
                }
                const sessionUpdate = {
                    response_time_total_ms: responseTimeMetric.totalMs,
                    response_time_count: responseTimeMetric.count,
                    average_response_time_ms: responseTimeMetric.averageMs,
                };
                if (costMetric) {
                    sessionUpdate.cost_total_usd = costMetric.totalUsd;
                    sessionUpdate.cost_unit_rate_usd = costMetric.rateUsd;
                    sessionUpdate.cost_unit_type = costMetric.unitType;
                    sessionUpdate.cost_units = costMetric.units;
                }
                yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, { $set: sessionUpdate });
                const filter = {
                    company_uuid: companyUuid,
                    agent_id: agentId,
                    channel,
                    date: AIController.liveKitAnalyticsDate(startedAt),
                };
                const dailyUpdate = {
                    $set: {
                        company_uuid: companyUuid,
                        agent_id: agentId,
                        agent_name: String(session.agent_name || "").trim(),
                        channel,
                        date: AIController.liveKitAnalyticsDate(startedAt),
                        last_session_at: session.ended_at || aggregatedAt,
                    },
                    $inc: inc,
                };
                try {
                    yield LiveKitAgentDailyAnalytics_1.default.updateOne(filter, dailyUpdate, { upsert: true });
                }
                catch (error) {
                    if ((error === null || error === void 0 ? void 0 : error.code) !== 11000) {
                        throw error;
                    }
                    yield LiveKitAgentDailyAnalytics_1.default.updateOne(filter, dailyUpdate);
                }
            }
            catch (error) {
                yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, { $set: { analytics_aggregated_at: null } });
                throw error;
            }
        });
    }
    static aggregateUnaggregatedLiveKitSessions(_a) {
        return __awaiter(this, arguments, void 0, function* ({ companyUuid, channel, startDate, endDate, agentIds = [], agentId = "", }) {
            const query = {
                company_uuid: companyUuid,
                channel,
                status: "ended",
                $or: [
                    { analytics_aggregated_at: { $exists: false } },
                    { analytics_aggregated_at: null },
                ],
            };
            if (startDate && endDate) {
                query.started_at = { $gte: startDate, $lte: endDate };
            }
            if (agentId) {
                query.agent_id = agentId;
            }
            else if (agentIds.length) {
                query.agent_id = { $in: agentIds };
            }
            const sessions = yield LiveKitAgentSession_1.default.find(query)
                .select({ session_id: 1 })
                .lean();
            for (const session of sessions) {
                yield AIController.aggregateLiveKitEndedSession(String(session.session_id || "").trim());
            }
        });
    }
    static getLiveKitDailyAnalytics(_a) {
        return __awaiter(this, arguments, void 0, function* ({ companyUuid, channel, startDate, endDate, analyticsFrom = "", analyticsTo = "", agentIds = [], agentId = "", }) {
            const query = { company_uuid: companyUuid, channel };
            if (startDate && endDate) {
                query.date = {
                    $gte: analyticsFrom || AIController.liveKitAnalyticsDate(startDate),
                    $lte: analyticsTo || AIController.liveKitAnalyticsDate(endDate),
                };
            }
            if (agentId) {
                query.agent_id = agentId;
            }
            else if (agentIds.length) {
                query.agent_id = { $in: agentIds };
            }
            const rows = yield LiveKitAgentDailyAnalytics_1.default.find(query).lean();
            const agentMap = new Map();
            const dailyMap = new Map();
            const hourMap = new Map();
            const sentimentCounts = AIController.emptySentimentCounts();
            const sentimentScoreTotals = AIController.emptySentimentCounts();
            const intentCounts = {};
            const faqUsageCounts = {};
            const languageCounts = {};
            const countryCounts = {};
            let totalSessions = 0;
            let handoffs = 0;
            let scheduledCallbacks = 0;
            let durationTotal = 0;
            let durationCount = 0;
            let sentimentCalls = 0;
            let sentimentScoreTotal = 0;
            let csatCount = 0;
            let csatScoreTotal = 0;
            let confidenceCount = 0;
            let confidenceScoreTotal = 0;
            let responseTimeTotalMs = 0;
            let responseTimeCount = 0;
            let totalTokens = 0;
            let totalCostUsd = 0;
            for (const row of rows) {
                const agentUuid = String(row.agent_id || "").trim();
                const agentName = String(row.agent_name || "").trim();
                const sessions = Number(row.total_sessions || 0);
                const resolved = Number(row.resolved_sessions || 0);
                const rowHandoffs = Number(row.handoff_sessions || 0);
                const rowScheduledCallbacks = Number(row.scheduled_callback_sessions || 0);
                const rowDurationTotal = Number(row.total_duration_seconds || 0);
                const rowDurationCount = Number(row.duration_count || 0);
                const rowSentimentCalls = Number(row.sentiment_calls || 0);
                const rowSentimentScoreTotal = Number(row.sentiment_score_total || 0);
                const rowSentimentScoreTotals = Object.assign(Object.assign({}, AIController.emptySentimentCounts()), (row.sentiment_score_totals || {}));
                const rowCsatCount = Number(row.csat_count || 0);
                const rowCsatScoreTotal = Number(row.csat_score_total || 0);
                const rowConfidenceCount = Number(row.confidence_count || 0);
                const rowConfidenceScoreTotal = Number(row.confidence_score_total || 0);
                const rowResponseTimeTotalMs = Number(row.response_time_total_ms || 0);
                const rowResponseTimeCount = Number(row.response_time_count || 0);
                const rowTotalTokens = Number(row.total_tokens || 0);
                const rowTotalCostUsd = Number(row.total_cost_usd || 0);
                const rowSentimentCounts = Object.assign(Object.assign({}, AIController.emptySentimentCounts()), (row.sentiment_counts || {}));
                const rowIntentCounts = row.intent_counts || {};
                const rowFaqUsageCounts = row.faq_usage_counts || {};
                const rowLanguageCounts = row.language_counts || {};
                const rowCountryCounts = row.country_counts || {};
                totalSessions += sessions;
                handoffs += rowHandoffs;
                scheduledCallbacks += rowScheduledCallbacks;
                durationTotal += rowDurationTotal;
                durationCount += rowDurationCount;
                sentimentCalls += rowSentimentCalls;
                sentimentScoreTotal += rowSentimentScoreTotal;
                sentimentScoreTotals.positive += Number(rowSentimentScoreTotals.positive || 0);
                sentimentScoreTotals.neutral += Number(rowSentimentScoreTotals.neutral || 0);
                sentimentScoreTotals.negative += Number(rowSentimentScoreTotals.negative || 0);
                csatCount += rowCsatCount;
                csatScoreTotal += rowCsatScoreTotal;
                confidenceCount += rowConfidenceCount;
                confidenceScoreTotal += rowConfidenceScoreTotal;
                responseTimeTotalMs += rowResponseTimeTotalMs;
                responseTimeCount += rowResponseTimeCount;
                totalTokens += rowTotalTokens;
                totalCostUsd += rowTotalCostUsd;
                sentimentCounts.positive += Number(rowSentimentCounts.positive || 0);
                sentimentCounts.neutral += Number(rowSentimentCounts.neutral || 0);
                sentimentCounts.negative += Number(rowSentimentCounts.negative || 0);
                AIController.mergeIntentCounts(intentCounts, rowIntentCounts);
                AIController.mergeFaqUsageCounts(faqUsageCounts, rowFaqUsageCounts);
                AIController.mergeLanguageCounts(languageCounts, rowLanguageCounts);
                AIController.mergeCountryCounts(countryCounts, rowCountryCounts);
                const agentStats = agentMap.get(agentUuid) || {
                    agent_uuid: agentUuid,
                    agent_name: agentName,
                    session_calls: 0,
                    conversations: 0,
                    handoffs: 0,
                    scheduled_callbacks: 0,
                    resolved: 0,
                    total_duration_seconds: 0,
                    duration_count: 0,
                    sentiment_calls: 0,
                    sentiment_score_total: 0,
                    sentiment_score_totals: AIController.emptySentimentCounts(),
                    sentiment_counts: AIController.emptySentimentCounts(),
                    intent_counts: {},
                    faq_usage_counts: {},
                    language_counts: {},
                    country_counts: {},
                    csat_count: 0,
                    csat_score_total: 0,
                    confidence_count: 0,
                    confidence_score_total: 0,
                    response_time_total_ms: 0,
                    response_time_count: 0,
                    tokens_used: 0,
                    total_cost_usd: 0,
                };
                if (agentName && !agentStats.agent_name) {
                    agentStats.agent_name = agentName;
                }
                agentStats.session_calls += sessions;
                agentStats.conversations += sessions;
                agentStats.handoffs += rowHandoffs;
                agentStats.scheduled_callbacks += rowScheduledCallbacks;
                agentStats.resolved += resolved;
                agentStats.total_duration_seconds += rowDurationTotal;
                agentStats.duration_count += rowDurationCount;
                agentStats.sentiment_calls += rowSentimentCalls;
                agentStats.sentiment_score_total += rowSentimentScoreTotal;
                agentStats.sentiment_score_totals.positive += Number(rowSentimentScoreTotals.positive || 0);
                agentStats.sentiment_score_totals.neutral += Number(rowSentimentScoreTotals.neutral || 0);
                agentStats.sentiment_score_totals.negative += Number(rowSentimentScoreTotals.negative || 0);
                agentStats.sentiment_counts.positive += Number(rowSentimentCounts.positive || 0);
                agentStats.sentiment_counts.neutral += Number(rowSentimentCounts.neutral || 0);
                agentStats.sentiment_counts.negative += Number(rowSentimentCounts.negative || 0);
                AIController.mergeIntentCounts(agentStats.intent_counts, rowIntentCounts);
                AIController.mergeFaqUsageCounts(agentStats.faq_usage_counts, rowFaqUsageCounts);
                AIController.mergeLanguageCounts(agentStats.language_counts, rowLanguageCounts);
                AIController.mergeCountryCounts(agentStats.country_counts, rowCountryCounts);
                agentStats.csat_count += rowCsatCount;
                agentStats.csat_score_total += rowCsatScoreTotal;
                agentStats.confidence_count += rowConfidenceCount;
                agentStats.confidence_score_total += rowConfidenceScoreTotal;
                agentStats.response_time_total_ms += rowResponseTimeTotalMs;
                agentStats.response_time_count += rowResponseTimeCount;
                agentStats.tokens_used += rowTotalTokens;
                agentStats.total_cost_usd += rowTotalCostUsd;
                agentMap.set(agentUuid, agentStats);
                const day = String(row.date || "").slice(0, 10);
                if (day) {
                    const dayStats = dailyMap.get(day) || {
                        date: day,
                        session_calls: 0,
                        volume: 0,
                        resolved: 0,
                        handoffs: 0,
                        scheduled_callbacks: 0,
                        sentiment_calls: 0,
                        sentiment_score_total: 0,
                        sentiment_score_totals: AIController.emptySentimentCounts(),
                        sentiment_counts: AIController.emptySentimentCounts(),
                        intent_counts: {},
                        faq_usage_counts: {},
                        language_counts: {},
                        country_counts: {},
                        csat_count: 0,
                        csat_score_total: 0,
                        response_time_total_ms: 0,
                        response_time_count: 0,
                        total_cost_usd: 0,
                    };
                    dayStats.session_calls += sessions;
                    dayStats.volume += sessions;
                    dayStats.resolved += resolved;
                    dayStats.handoffs += rowHandoffs;
                    dayStats.scheduled_callbacks += rowScheduledCallbacks;
                    dayStats.sentiment_calls += rowSentimentCalls;
                    dayStats.sentiment_score_total += rowSentimentScoreTotal;
                    dayStats.sentiment_score_totals.positive += Number(rowSentimentScoreTotals.positive || 0);
                    dayStats.sentiment_score_totals.neutral += Number(rowSentimentScoreTotals.neutral || 0);
                    dayStats.sentiment_score_totals.negative += Number(rowSentimentScoreTotals.negative || 0);
                    dayStats.sentiment_counts.positive += Number(rowSentimentCounts.positive || 0);
                    dayStats.sentiment_counts.neutral += Number(rowSentimentCounts.neutral || 0);
                    dayStats.sentiment_counts.negative += Number(rowSentimentCounts.negative || 0);
                    AIController.mergeIntentCounts(dayStats.intent_counts, rowIntentCounts);
                    AIController.mergeFaqUsageCounts(dayStats.faq_usage_counts, rowFaqUsageCounts);
                    AIController.mergeLanguageCounts(dayStats.language_counts, rowLanguageCounts);
                    AIController.mergeCountryCounts(dayStats.country_counts, rowCountryCounts);
                    dayStats.csat_count += rowCsatCount;
                    dayStats.csat_score_total += rowCsatScoreTotal;
                    dayStats.response_time_total_ms += rowResponseTimeTotalMs;
                    dayStats.response_time_count += rowResponseTimeCount;
                    dayStats.total_cost_usd += rowTotalCostUsd;
                    dailyMap.set(day, dayStats);
                }
                Object.entries(row.hour_counts || {}).forEach(([hour, count]) => {
                    const hourNumber = Number(hour);
                    const calls = Number(count || 0);
                    if (Number.isFinite(hourNumber) && calls) {
                        hourMap.set(hourNumber, (hourMap.get(hourNumber) || 0) + calls);
                    }
                });
            }
            return {
                rows,
                agentMap,
                dailyMap,
                hourMap,
                totalSessions,
                handoffs,
                scheduledCallbacks,
                durationTotal,
                durationCount,
                sentimentCalls,
                sentimentScoreTotal,
                sentimentScoreTotals,
                sentimentCounts,
                intentCounts,
                faqUsageCounts,
                languageCounts,
                countryCounts,
                csatCount,
                csatScoreTotal,
                confidenceCount,
                confidenceScoreTotal,
                responseTimeTotalMs,
                responseTimeCount,
                totalTokens,
                totalCostUsd: Number(totalCostUsd.toFixed(4)),
            };
        });
    }
    static getLiveKitAssistantReplyCounts(_a) {
        return __awaiter(this, arguments, void 0, function* ({ companyUuid, channel, startDate, endDate, agentIds = [], agentId = "", }) {
            const match = { company_uuid: companyUuid, channel, status: "ended" };
            if (startDate && endDate) {
                match.started_at = { $gte: startDate, $lte: endDate };
            }
            if (agentId) {
                match.agent_id = agentId;
            }
            else if (agentIds.length) {
                match.agent_id = { $in: agentIds };
            }
            const rows = yield LiveKitAgentSession_1.default.aggregate([
                { $match: match },
                {
                    $project: {
                        agent_id: 1,
                        total_reply: {
                            $size: {
                                $filter: {
                                    input: { $ifNull: ["$messages", []] },
                                    as: "message",
                                    cond: { $eq: ["$$message.role", "assistant"] },
                                },
                            },
                        },
                    },
                },
                {
                    $group: {
                        _id: "$agent_id",
                        total_reply: { $sum: "$total_reply" },
                    },
                },
            ]);
            const agentMap = new Map();
            let totalReply = 0;
            for (const row of rows) {
                const replyCount = Number((row === null || row === void 0 ? void 0 : row.total_reply) || 0);
                const agentUuid = String((row === null || row === void 0 ? void 0 : row._id) || "").trim();
                totalReply += replyCount;
                if (agentUuid) {
                    agentMap.set(agentUuid, replyCount);
                }
            }
            return { totalReply, agentMap };
        });
    }
    static normalizeForwardActions(agent) {
        const raw = agent === null || agent === void 0 ? void 0 : agent.forward_call_actions;
        if (!raw)
            return {};
        if (typeof raw === "object")
            return raw;
        if (typeof raw === "string") {
            try {
                const parsed = JSON.parse(raw);
                return parsed && typeof parsed === "object" ? parsed : {};
            }
            catch (error) {
                return {};
            }
        }
        return {};
    }
    static parseMaybeJson(value) {
        if (!value || typeof value !== "string")
            return value;
        try {
            return JSON.parse(value);
        }
        catch (error) {
            return value;
        }
    }
    static normalizeAiProvider(value, fallback = "azure") {
        const normalized = String(value || "").trim().toLowerCase();
        if (["google", "gemini"].includes(normalized))
            return "google";
        if (normalized === "azure" || normalized === "azure speech" || normalized === "azure openai")
            return "azure";
        if (normalized === "deepgram")
            return "deepgram";
        return fallback;
    }
    static isEnabledFlag(value) {
        if (typeof value === "boolean")
            return value;
        if (typeof value === "number")
            return value !== 0;
        if (typeof value !== "string")
            return false;
        return ["true", "1", "yes", "y", "on", "enabled"].includes(value.trim().toLowerCase());
    }
    static normalizeDataFieldKey(value) {
        return String(value || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, "_")
            .replace(/^_+|_+$/g, "");
    }
    static dataFieldMeta(key) {
        const map = {
            name: { label: "Name", type: "text" },
            full_name: { label: "Name", type: "text" },
            email: { label: "Email", type: "email" },
            phone: { label: "Phone", type: "phone" },
            phone_number: { label: "Phone", type: "phone" },
            address: { label: "Address", type: "text" },
            dob: { label: "Date of birth", type: "date" },
            date_of_birth: { label: "Date of birth", type: "date" },
            company: { label: "Company", type: "text" },
            account: { label: "Account / Customer ID", type: "text" },
            account_id: { label: "Account / Customer ID", type: "text" },
            customer_id: { label: "Account / Customer ID", type: "text" },
        };
        return map[key] || {
            label: key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
            type: "text",
        };
    }
    static normalizeDataCollection(agent, forwardActions) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p;
        const direct = typeof (agent === null || agent === void 0 ? void 0 : agent.dataCollection) === "object" ? agent.dataCollection : {};
        const dataAgent = (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.data_agent) || (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.dataAgent) || {};
        const rawFields = (direct === null || direct === void 0 ? void 0 : direct.fields) ||
            (agent === null || agent === void 0 ? void 0 : agent.detailsToCollect) ||
            (agent === null || agent === void 0 ? void 0 : agent.details_to_collect) ||
            (dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.details_to_collect) ||
            (dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.detailsToCollect) ||
            ((_a = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.dataCollection) === null || _a === void 0 ? void 0 : _a.fields) ||
            (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.detailsToCollect) ||
            [];
        const dataAgentDetails = AIController.parseMaybeJson((dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.details_to_collect) || (dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.detailsToCollect));
        const explicitMandatoryMap = AIController.parseMaybeJson((dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.details_mandatory) || (dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.detailsMandatory));
        const mandatoryMap = explicitMandatoryMap && typeof explicitMandatoryMap === "object" && !Array.isArray(explicitMandatoryMap)
            ? explicitMandatoryMap
            : dataAgentDetails && typeof dataAgentDetails === "object" && !Array.isArray(dataAgentDetails)
                ? dataAgentDetails
                : {};
        const parsedFields = AIController.parseMaybeJson(rawFields);
        const fieldList = Array.isArray(parsedFields)
            ? parsedFields
            : parsedFields && typeof parsedFields === "object"
                ? Object.keys(parsedFields)
                : [];
        const fields = fieldList
            .map((item) => {
            const rawKey = typeof item === "object" ? item.key || item.name || item.label : item;
            const key = AIController.normalizeDataFieldKey(rawKey);
            if (!key)
                return null;
            const meta = AIController.dataFieldMeta(key);
            const configuredMode = mandatoryMap === null || mandatoryMap === void 0 ? void 0 : mandatoryMap[key];
            const configuredModeValue = configuredMode && typeof configuredMode === "object"
                ? configuredMode.mode || configuredMode.status || configuredMode.value
                : configuredMode;
            const mode = String(configuredModeValue || (item === null || item === void 0 ? void 0 : item.mode) || (item === null || item === void 0 ? void 0 : item.status) || "").toLowerCase();
            return {
                key,
                label: String((item === null || item === void 0 ? void 0 : item.label) || meta.label || key),
                type: String((item === null || item === void 0 ? void 0 : item.type) || meta.type || "text"),
                required: (item === null || item === void 0 ? void 0 : item.required) !== false && (item === null || item === void 0 ? void 0 : item.optional) !== true && mode !== "optional",
                question: String((item === null || item === void 0 ? void 0 : item.question) || (item === null || item === void 0 ? void 0 : item.description) || ""),
                helpText: String((item === null || item === void 0 ? void 0 : item.helpText) || (item === null || item === void 0 ? void 0 : item.help_text) || (mode === "optional" ? "Optional" : "")),
                options: Array.isArray(item === null || item === void 0 ? void 0 : item.options) ? item.options : [],
            };
        })
            .filter(Boolean);
        const enabledValue = (_f = (_e = (_d = (_c = (_b = direct === null || direct === void 0 ? void 0 : direct.enabled) !== null && _b !== void 0 ? _b : dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.data_collection) !== null && _c !== void 0 ? _c : dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.dataCollection) !== null && _d !== void 0 ? _d : agent === null || agent === void 0 ? void 0 : agent.dataCollectionEnabled) !== null && _e !== void 0 ? _e : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enableDataCollection) !== null && _f !== void 0 ? _f : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enable_data_collection;
        return {
            enabled: AIController.isEnabledFlag(enabledValue) && fields.length > 0,
            collectAtStart: AIController.isEnabledFlag(enabledValue) &&
                AIController.isEnabledFlag((_p = (_m = (_k = (_j = (_h = (_g = direct === null || direct === void 0 ? void 0 : direct.collectAtStart) !== null && _g !== void 0 ? _g : direct === null || direct === void 0 ? void 0 : direct.collect_at_start) !== null && _h !== void 0 ? _h : dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.collectAtStart) !== null && _j !== void 0 ? _j : dataAgent === null || dataAgent === void 0 ? void 0 : dataAgent.collect_at_start) !== null && _k !== void 0 ? _k : (_l = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.dataCollection) === null || _l === void 0 ? void 0 : _l.collectAtStart) !== null && _m !== void 0 ? _m : (_o = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.dataCollection) === null || _o === void 0 ? void 0 : _o.collect_at_start) !== null && _p !== void 0 ? _p : agent === null || agent === void 0 ? void 0 : agent.collectDataAtStart),
            fields,
        };
    }
    static normalizeCallSchedule(forwardActions) {
        var _a;
        const enabled = Boolean((_a = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enableCallbackScheduling) !== null && _a !== void 0 ? _a : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enable_callback_scheduling);
        const timezone = String((forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callbackBusinessTimezone) ||
            (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callback_business_timezone) ||
            (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.timezone) ||
            "UTC").trim() || "UTC";
        const businessHours = (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callbackBusinessHours) ||
            (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callback_business_hours) ||
            {};
        const rawDays = (businessHours === null || businessHours === void 0 ? void 0 : businessHours.days) && typeof businessHours.days === "object"
            ? businessHours.days
            : {};
        const dayKeys = [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
            "sunday",
        ];
        const days = Object.fromEntries(dayKeys.map((dayKey) => {
            var _a;
            const day = (rawDays === null || rawDays === void 0 ? void 0 : rawDays[dayKey]) || {};
            const start = String((day === null || day === void 0 ? void 0 : day.start) || "").trim();
            const end = String((day === null || day === void 0 ? void 0 : day.end) || "").trim();
            const allDay = Boolean((day === null || day === void 0 ? void 0 : day.allDay) || (start === "00:00" && end === "23:59"));
            return [
                dayKey,
                {
                    enabled: Boolean((_a = day === null || day === void 0 ? void 0 : day.enabled) !== null && _a !== void 0 ? _a : Boolean(start || end || allDay)),
                    allDay,
                    start,
                    end,
                },
            ];
        }));
        const hasCustomDays = Object.values(days).some((day) => day.enabled);
        return {
            enabled,
            mode: hasCustomDays ? "custom" : "all_day",
            timezone,
            days: hasCustomDays ? days : {},
        };
    }
    static liveKitApiUrl() {
        const configured = process.env.LIVEKIT_API_URL ||
            process.env.LIVEKIT_INTERNAL_WS_URL ||
            process.env.LIVEKIT_URL ||
            process.env.LIVEKIT_PUBLIC_URL ||
            "";
        return String(configured)
            .trim()
            .replace(/^wss:\/\//i, "https://")
            .replace(/^ws:\/\//i, "http://");
    }
    static normalizeRuntimeLanguage(language, voice) {
        var _a;
        const raw = String(language || "").trim();
        if (/^[a-z]{2}-[A-Z]{2}$/i.test(raw))
            return raw;
        if (/^[a-z]{2}$/i.test(raw)) {
            const aliases = {
                en: "en-US",
                hi: "hi-IN",
                es: "es-ES",
                fr: "fr-FR",
                de: "de-DE",
                pt: "pt-BR",
                ja: "ja-JP",
                zh: "zh-CN",
            };
            return aliases[raw.toLowerCase()] || raw;
        }
        const normalized = raw.toLowerCase();
        const labelAliases = {
            english: "en-US",
            hindi: "hi-IN",
            spanish: "es-ES",
            french: "fr-FR",
            german: "de-DE",
            portuguese: "pt-BR",
            japanese: "ja-JP",
            chinese: "zh-CN",
        };
        if (labelAliases[normalized])
            return labelAliases[normalized];
        const voiceLocale = (_a = String(voice || "").match(/^[a-z]{2}-[A-Z]{2}/i)) === null || _a === void 0 ? void 0 : _a[0];
        return voiceLocale || "en-US";
    }
    static normalizeRuntimeLanguageMode(value) {
        return String(value || "").trim().toLowerCase() === "multilingual"
            ? "multilingual"
            : "fixed";
    }
    static normalizeRuntimeAllowedLanguages(value) {
        const rawList = Array.isArray(value) ? value : [];
        return Array.from(new Set(rawList
            .map((language) => AIController.normalizeRuntimeLanguage(language, ""))
            .filter((language) => ["en-US", "hi-IN", "es-ES"].includes(language))));
    }
    static buildRuntimeLanguageConfig(requestData, forwardActions, voice) {
        var _a;
        const builderVoice = ((_a = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.receptionist_builder) === null || _a === void 0 ? void 0 : _a.voice) || {};
        const languageMode = AIController.normalizeRuntimeLanguageMode((requestData === null || requestData === void 0 ? void 0 : requestData.languageMode) ||
            (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.languageMode) ||
            (builderVoice === null || builderVoice === void 0 ? void 0 : builderVoice.languageMode));
        const allowedLanguages = AIController.normalizeRuntimeAllowedLanguages((requestData === null || requestData === void 0 ? void 0 : requestData.allowedLanguages) ||
            (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.allowedLanguages) ||
            (builderVoice === null || builderVoice === void 0 ? void 0 : builderVoice.allowedLanguages));
        const language = languageMode === "multilingual"
            ? "en-US"
            : AIController.normalizeRuntimeLanguage((requestData === null || requestData === void 0 ? void 0 : requestData.language) ||
                (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.language) ||
                (builderVoice === null || builderVoice === void 0 ? void 0 : builderVoice.language), voice);
        return {
            language,
            languageMode,
            allowedLanguages: languageMode === "multilingual"
                ? (allowedLanguages.length ? allowedLanguages : ["en-US", "hi-IN", "es-ES"])
                : [language],
        };
    }
    static buildLiveKitProfile(agent, company, providerConfig) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
        const forwardActions = AIController.normalizeForwardActions(agent);
        const agentId = String((agent === null || agent === void 0 ? void 0 : agent.agent_uuid) || (agent === null || agent === void 0 ? void 0 : agent.uuid) || "").trim();
        const llmProvider = AIController.normalizeAiProvider(providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_provider, "azure");
        const sttProvider = AIController.normalizeAiProvider(providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_provider, "azure");
        const ttsProvider = AIController.normalizeAiProvider(providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_provider, "azure");
        const chatModel = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.chat_model) || "").trim();
        const embeddingModel = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.embedding_model) || "").trim();
        const llmEndpoint = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_azure_endpoint) || "").trim();
        const llmApiVersion = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_azure_api_version) || "").trim();
        const sttKey = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_azure_key) || "").trim();
        const ttsKey = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_azure_key) || "").trim();
        const sttGoogleCredentials = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_google_credentials) || "").trim();
        const ttsGoogleCredentials = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_google_credentials) || "").trim();
        const speechKey = sttKey || ttsKey;
        const speechRegion = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_azure_region) ||
            (providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_azure_region) ||
            "").trim();
        const agentVoice = String((agent === null || agent === void 0 ? void 0 : agent.agentVoice) || "").trim();
        const agentVoiceGender = String((agent === null || agent === void 0 ? void 0 : agent.agentVoiceGender) || "").trim().toLowerCase();
        const configuredTtsVoice = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_model) || "").trim();
        const isAzureNeuralVoice = (voice) => /^[a-z]{2}-[A-Z]{2}-.+Neural$/i.test(voice);
        const azureVoice = isAzureNeuralVoice(agentVoice)
            ? agentVoice
            : isAzureNeuralVoice(configuredTtsVoice)
                ? configuredTtsVoice
                : "en-US-JennyNeural";
        const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(agent, forwardActions, azureVoice);
        const { language, languageMode, allowedLanguages } = runtimeLanguageConfig;
        const knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(agent);
        const dataCollection = AIController.normalizeDataCollection(agent, forwardActions);
        const callSchedule = AIController.normalizeCallSchedule(forwardActions);
        const businessHoursForward = ((_a = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.call_handling) === null || _a === void 0 ? void 0 : _a.business_hours) || {};
        const humanTransferDestination = String(((_b = businessHoursForward === null || businessHoursForward === void 0 ? void 0 : businessHoursForward.value) === null || _b === void 0 ? void 0 : _b.value) ||
            (businessHoursForward === null || businessHoursForward === void 0 ? void 0 : businessHoursForward.value) ||
            "").trim();
        const humanTransferType = String(((_c = businessHoursForward === null || businessHoursForward === void 0 ? void 0 : businessHoursForward.type) === null || _c === void 0 ? void 0 : _c.value) ||
            (businessHoursForward === null || businessHoursForward === void 0 ? void 0 : businessHoursForward.type) ||
            "").trim();
        const humanTransferEnabled = AIController.isEnabledFlag((_e = (_d = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enableHumanHandoff) !== null && _d !== void 0 ? _d : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enable_human_handoff) !== null && _e !== void 0 ? _e : false);
        const firstMessage = String((agent === null || agent === void 0 ? void 0 : agent.firstMessage) || "").trim();
        const configuredSttModel = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_model) || "").trim();
        const sttModel = sttProvider === "google" && configuredSttModel === "google-stt"
            ? "latest_long"
            : configuredSttModel || (sttProvider === "google" ? "latest_long" : "azure-speech");
        return {
            _id: agentId,
            agentId,
            agent_id: agentId,
            companyUuid: company === null || company === void 0 ? void 0 : company.uuid,
            company_uuid: company === null || company === void 0 ? void 0 : company.uuid,
            agentType: (agent === null || agent === void 0 ? void 0 : agent.agentType) || "default",
            agent_type: (agent === null || agent === void 0 ? void 0 : agent.agentType) || "default",
            name: (agent === null || agent === void 0 ? void 0 : agent.agentName) || "",
            agentName: (agent === null || agent === void 0 ? void 0 : agent.agentName) || "",
            instructions: (agent === null || agent === void 0 ? void 0 : agent.systemPrompt) || "",
            systemPrompt: (agent === null || agent === void 0 ? void 0 : agent.systemPrompt) || "",
            additionalSystemPrompt: (agent === null || agent === void 0 ? void 0 : agent.additionalSystemPrompt) || "",
            firstMessage,
            useMessageExactly: Boolean(agent === null || agent === void 0 ? void 0 : agent.useMessageExactly),
            welcomeMessageEnabled: Boolean(firstMessage),
            welcomeMessage: firstMessage,
            model: chatModel,
            agentModel: chatModel,
            language,
            languageMode,
            allowedLanguages,
            speechLanguage: language,
            voice: azureVoice,
            agentVoice: azureVoice,
            agentVoiceGender,
            azureSpeechVoice: azureVoice,
            text_uuid: agent === null || agent === void 0 ? void 0 : agent.text_uuid,
            url_uuid: agent === null || agent === void 0 ? void 0 : agent.url_uuid,
            pdf_uuid: agent === null || agent === void 0 ? void 0 : agent.pdf_uuid,
            site_uuid: agent === null || agent === void 0 ? void 0 : agent.site_uuid,
            knowledge_base_uuids: knowledgeBaseUuids,
            enableKnowledgeBase: knowledgeBaseUuids.length > 0,
            knowledgeBase: {
                enabled: knowledgeBaseUuids.length > 0,
                kbIds: knowledgeBaseUuids,
                embeddingProvider: llmProvider,
                embeddingModel,
            },
            llm: {
                provider: llmProvider,
                model: chatModel || (llmProvider === "google" ? "gemini-2.5-flash" : "gpt-4o"),
                reasoningEffort: String((agent === null || agent === void 0 ? void 0 : agent.reasoningEffort) || "low"),
                temperature: Number((agent === null || agent === void 0 ? void 0 : agent.temperature) || 0.7),
            },
            stt: {
                provider: sttProvider,
                model: sttModel,
                language,
                languages: allowedLanguages,
            },
            tts: {
                provider: ttsProvider,
                model: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_model) || (ttsProvider === "google" ? "standard" : "neural")).trim(),
                voice: azureVoice,
                voiceGender: agentVoiceGender,
                language,
                speed: Number((agent === null || agent === void 0 ? void 0 : agent.voiceSpeed) || 1),
            },
            dataCollection,
            consent: {
                enabled: dataCollection.enabled &&
                    AIController.isEnabledFlag((_g = (_f = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.consentRequired) !== null && _f !== void 0 ? _f : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.consent_required) !== null && _g !== void 0 ? _g : dataCollection.enabled),
                endCallOnRefusal: Boolean((_h = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.endCallOnConsentRefusal) !== null && _h !== void 0 ? _h : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.end_call_on_consent_refusal),
            },
            callSchedule,
            enableDataCollection: Boolean((_j = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enableDataCollection) !== null && _j !== void 0 ? _j : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enable_data_collection),
            detailsToCollect: (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.detailsToCollect) ||
                (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.details_to_collect) ||
                [],
            consentRequired: Boolean((_k = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.consentRequired) !== null && _k !== void 0 ? _k : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.consent_required),
            dataPostUrl: (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.dataPostUrl) || (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.data_post_url) || "",
            enableCallbackScheduling: Boolean((_l = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enableCallbackScheduling) !== null && _l !== void 0 ? _l : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enable_callback_scheduling),
            humanTransfer: {
                enabled: humanTransferEnabled && Boolean(humanTransferDestination),
                destinationType: humanTransferType,
                destination: humanTransferDestination,
                label: String((businessHoursForward === null || businessHoursForward === void 0 ? void 0 : businessHoursForward.label) || ((_m = businessHoursForward === null || businessHoursForward === void 0 ? void 0 : businessHoursForward.value) === null || _m === void 0 ? void 0 : _m.label) || "").trim(),
                warmTransfer: true,
                notes: "",
            },
            enableAppointmentScheduling: Boolean((_o = forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enableAppointmentScheduling) !== null && _o !== void 0 ? _o : forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.enable_appointment_scheduling),
            callbackBusinessHours: (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callbackBusinessHours) ||
                (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callback_business_hours) ||
                {},
            callbackBusinessTimezone: (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callbackBusinessTimezone) ||
                (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.callback_business_timezone) ||
                (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.timezone) ||
                "",
            sipOutboundTrunkId: (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.sipOutboundTrunkId) ||
                (forwardActions === null || forwardActions === void 0 ? void 0 : forwardActions.sip_outbound_trunk_id) ||
                "",
            forward_call_actions: forwardActions,
            runtime: {
                google: {
                    apiKey: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_gemini_key) || "").trim(),
                    sttCredentials: sttGoogleCredentials,
                    ttsCredentials: ttsGoogleCredentials,
                },
                azure: {
                    apiKey: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_azure_key) || "").trim(),
                    endpoint: llmEndpoint,
                    deployment: chatModel,
                    embeddingDeployment: embeddingModel,
                    apiVersion: llmApiVersion,
                    chatEndpoint: llmEndpoint,
                    embeddingEndpoint: llmEndpoint,
                    chatModel,
                    chatApiVersion: llmApiVersion,
                },
                speech: {
                    key: speechKey,
                    region: speechRegion,
                    language,
                    voice: azureVoice,
                    voiceGender: agentVoiceGender,
                },
            },
        };
    }
    static resolveLiveKitAgentRuntime(requestData) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String((requestData === null || requestData === void 0 ? void 0 : requestData.agentId) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.agent_id) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.agent_uuid) ||
                "").trim();
            const widgetKey = String((requestData === null || requestData === void 0 ? void 0 : requestData.widgetKey) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.widget_key) ||
                "").trim();
            const requestedCompanyUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.company_uuid) || "").trim();
            const requestDomain = AIController.normalizeRuntimeDomain((requestData === null || requestData === void 0 ? void 0 : requestData.parentOrigin) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.parent_origin) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.domain));
            if (!agentId && !widgetKey) {
                return { status: 422, error: "agentId or widgetKey is required" };
            }
            let company = null;
            let agentPayload = null;
            if (requestedCompanyUuid) {
                company = yield Company_1.default.findOne({
                    where: { uuid: requestedCompanyUuid },
                    attributes: ["uuid", "db_name", "website_uuid"],
                    raw: true,
                });
                agentPayload = agentId
                    ? { uuid: agentId }
                    : { widgetKey, domain: requestDomain };
            }
            else {
                const registry = yield AiWidgetRegistry_1.default.findOne(widgetKey
                    ? { widget_key: widgetKey, status: "active" }
                    : { agent_uuid: agentId, status: "active" }).lean();
                if (!registry) {
                    return { status: 404, error: "Agent not found" };
                }
                company = {
                    uuid: registry.company_uuid,
                    db_name: registry.db_name,
                    website_uuid: registry.website_uuid,
                };
                agentPayload = registry.widget_key
                    ? { widgetKey: registry.widget_key, domain: requestDomain }
                    : { uuid: registry.agent_uuid };
            }
            if (!(company === null || company === void 0 ? void 0 : company.db_name) || !(company === null || company === void 0 ? void 0 : company.uuid)) {
                return { status: 404, error: "Agent not found" };
            }
            try {
                const agent = yield AiMongoService_1.default.findAgentAnyChannel({ company_uuid: company.uuid }, agentPayload);
                if (!agent) {
                    return { status: 404, error: "Agent not found" };
                }
                if (widgetKey) {
                    const domainAllowed = yield AiMongoService_1.default.isDomainAllowed({ company_uuid: company.uuid }, agent.agent_uuid, requestDomain);
                    if (!domainAllowed) {
                        return { status: 404, error: "Agent not found" };
                    }
                }
                const agentStatus = String((agent === null || agent === void 0 ? void 0 : agent.status) || "").trim().toLowerCase();
                if (agentStatus && agentStatus !== "active" && agentStatus !== "live") {
                    return { status: 404, error: "Agent not found" };
                }
                const providerConfig = yield CommonHelper_1.default.getAiDetails(company.uuid, company.website_uuid);
                return { status: 200, agent, company, providerConfig };
            }
            catch (error) {
                return {
                    status: (error === null || error === void 0 ? void 0 : error.statusCode) || 500,
                    error: (error === null || error === void 0 ? void 0 : error.message) || "Could not load runtime agent config",
                };
            }
        });
    }
    livekitAgentProfile(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const resolved = yield AIController.resolveLiveKitAgentRuntime(req.body || {});
            if (resolved.status !== 200) {
                return response.status(resolved.status).json({
                    success: false,
                    error: { message: resolved.error },
                });
            }
            return response.status(200).json({
                profile: AIController.buildLiveKitProfile(resolved.agent, resolved.company, resolved.providerConfig),
                accountKeys: AIController.buildLiveKitAccountKeys(resolved.providerConfig),
                source: "mcm-api",
            });
        });
    }
    livekitScheduleCallProfile(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const requestData = req.body || {};
            const companyUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.company_uuid) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.companyUuid) ||
                "").trim();
            const ivrUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.ivr_uuid) ||
                (requestData === null || requestData === void 0 ? void 0 : requestData.ivrUuid) ||
                "").trim();
            if (!companyUuid || !ivrUuid) {
                return response.status(422).json({
                    success: false,
                    error: { message: "company_uuid and ivr_uuid are required" },
                });
            }
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "db_name", "website_uuid"],
                raw: true,
            });
            if (!(company === null || company === void 0 ? void 0 : company.db_name) || !(company === null || company === void 0 ? void 0 : company.uuid)) {
                return response.status(404).json({
                    success: false,
                    error: { message: "Company not found" },
                });
            }
            const userData = yield User_1.default.findOne({
                where: { company_uuid: companyUuid, role: "ADMIN" },
                attributes: ["uuid", "company_uuid", "role", "extension", "caller_id"],
                raw: true,
            });
            if (!(userData === null || userData === void 0 ? void 0 : userData.uuid)) {
                return response.status(404).json({
                    success: false,
                    error: { message: "Company admin not found" },
                });
            }
            const providerConfig = yield CommonHelper_1.default.getAiDetails(company.uuid, company.website_uuid);
            if (!providerConfig) {
                return response.status(422).json({
                    success: false,
                    error: { message: "AI profile is not configured" },
                });
            }
            const tenantResponse = yield TenantApiService_1.TenantApiService.callTenantApi(company.db_name, `ivr/info/${ivrUuid}`, "POST", {}, userData);
            const ivrRow = ((_c = (_b = (_a = tenantResponse === null || tenantResponse === void 0 ? void 0 : tenantResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.response) ||
                ((_e = (_d = tenantResponse === null || tenantResponse === void 0 ? void 0 : tenantResponse.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.response) ||
                null;
            const settings = AIController.parseObjectJson(ivrRow === null || ivrRow === void 0 ? void 0 : ivrRow.settings);
            const operationalHours = settings === null || settings === void 0 ? void 0 : settings.operational_hours;
            const timezone = String(((_g = (_f = operationalHours === null || operationalHours === void 0 ? void 0 : operationalHours.regional) === null || _f === void 0 ? void 0 : _f.timezone) === null || _g === void 0 ? void 0 : _g.value) ||
                "").trim();
            if (!operationalHours || !timezone) {
                return response.status(422).json({
                    success: false,
                    error: { message: "IVR business hours are not configured" },
                });
            }
            const callbackBusinessHours = AIController.buildCallbackBusinessHours(operationalHours);
            const callSchedule = AIController.normalizeCallSchedule({
                enableCallbackScheduling: true,
                callbackBusinessHours,
                callbackBusinessTimezone: timezone,
            });
            const llmProvider = AIController.normalizeAiProvider(providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.llm_provider, "azure");
            const sttProvider = AIController.normalizeAiProvider(providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_provider, "azure");
            const ttsProvider = AIController.normalizeAiProvider(providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_provider, "azure");
            const configuredTtsVoice = String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.tts_model) || "").trim();
            const azureVoice = /^[a-z]{2}-[A-Z]{2}-.+Neural$/i.test(configuredTtsVoice)
                ? configuredTtsVoice
                : "en-US-JennyNeural";
            const language = AIController.normalizeRuntimeLanguage(ivrRow === null || ivrRow === void 0 ? void 0 : ivrRow.language, azureVoice);
            return response.status(200).json({
                profile: {
                    scheduleOnly: true,
                    scheduleCall: true,
                    companyUuid: company.uuid,
                    company_uuid: company.uuid,
                    ivrUuid,
                    ivr_uuid: ivrUuid,
                    name: "Callback scheduler",
                    agentName: "Callback scheduler",
                    instructions: "You are a schedule-only callback agent. Schedule callbacks only.",
                    systemPrompt: "You are a schedule-only callback agent. Schedule callbacks only.",
                    firstMessage: "Hi, I can help schedule a callback.",
                    welcomeMessage: "Hi, I can help schedule a callback.",
                    welcomeMessageEnabled: true,
                    useMessageExactly: true,
                    sentimentEnabled: false,
                    language,
                    languageMode: "fixed",
                    allowedLanguages: [],
                    model: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.chat_model) || "").trim(),
                    agentModel: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.chat_model) || "").trim(),
                    llm: {
                        provider: llmProvider,
                        model: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.chat_model) || "").trim(),
                        reasoningEffort: "low",
                        temperature: 0.3,
                    },
                    stt: {
                        provider: sttProvider,
                        model: String((providerConfig === null || providerConfig === void 0 ? void 0 : providerConfig.stt_model) || "").trim(),
                        language,
                        languages: [language],
                    },
                    tts: {
                        provider: ttsProvider,
                        model: ttsProvider === "google" ? "standard" : "neural",
                        voice: azureVoice,
                        voiceGender: "",
                        language,
                        speed: 1,
                    },
                    dataCollection: {
                        enabled: false,
                        collectAtStart: false,
                        fields: [],
                    },
                    consent: {
                        enabled: false,
                        endCallOnRefusal: false,
                        message: "",
                    },
                    knowledgeBase: {
                        enabled: false,
                        kbIds: [],
                    },
                    enableKnowledgeBase: false,
                    humanTransfer: {
                        enabled: false,
                        destinationType: "",
                        destination: "",
                        warmTransfer: false,
                        notes: "",
                    },
                    callSchedule,
                    enableCallbackScheduling: true,
                    callbackBusinessHours,
                    callbackBusinessTimezone: timezone,
                },
                accountKeys: AIController.buildLiveKitAccountKeys(providerConfig),
                source: "mcm-api",
            });
        });
    }
    livekitAgentKnowledge(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const requestData = req.body || {};
            const query = String(requestData.userText || requestData.query || "").trim();
            const agentId = String(requestData.agentId || requestData.agent_id || "").trim();
            const requestedCompanyUuid = String(requestData.company_uuid || "").trim();
            if (!query) {
                return response.status(422).json({
                    success: false,
                    error: { message: "query is required" },
                });
            }
            const companies = yield Company_1.default.findAll({
                where: requestedCompanyUuid ? { uuid: requestedCompanyUuid } : {},
                attributes: ["uuid", "db_name", "website_uuid"],
                raw: true,
            });
            for (const company of companies) {
                if (!(company === null || company === void 0 ? void 0 : company.uuid) || !(company === null || company === void 0 ? void 0 : company.db_name))
                    continue;
                let knowledgeBaseUuids = AIController.normalizeKnowledgeBaseIds(requestData.knowledge_base_uuids, requestData.kb_uuids, requestData.kb_ids, requestData.ingestionIds);
                if (!knowledgeBaseUuids.length && agentId) {
                    try {
                        knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(yield AiMongoService_1.default.findAgentAnyChannel({ company_uuid: company.uuid }, { uuid: agentId }));
                    }
                    catch (error) {
                        if (requestedCompanyUuid)
                            throw error;
                    }
                }
                if (!knowledgeBaseUuids.length) {
                    continue;
                }
                const aiDetails = yield CommonHelper_1.default.getAiDetails(company.uuid, company.website_uuid);
                const queryVector = yield (0, aiKnowledgeVectorHelper_1.embedKnowledgeText)(aiDetails, query, "RETRIEVAL_QUERY");
                const chunks = yield (0, aiKnowledgeVectorHelper_1.searchKnowledgeVectors)({
                    companyUuid: company.uuid,
                    knowledgeBaseUuids,
                    queryVector,
                    limit: Number(requestData.limit || 5),
                });
                const knowledgeContext = chunks
                    .map((chunk) => String((chunk === null || chunk === void 0 ? void 0 : chunk.text) || (chunk === null || chunk === void 0 ? void 0 : chunk.content) || "").trim())
                    .filter(Boolean)
                    .join("\n\n");
                return response.status(200).json({
                    knowledgeContext,
                    mode: "redis-vector",
                    chunks,
                });
            }
            return response.status(200).json({
                knowledgeContext: "",
                mode: "none",
                chunks: [],
            });
        });
    }
    livekitSessionEvent(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const requestData = req.body || {};
            const sessionId = String(requestData.sessionId ||
                requestData.session_id ||
                requestData.room ||
                "").trim();
            if (!sessionId) {
                return response.status(422).json({
                    success: false,
                    error: { message: "sessionId is required" },
                });
            }
            const existingSession = yield LiveKitAgentSession_1.default.findOne({
                session_id: sessionId,
            });
            const agentId = String(requestData.agentId ||
                requestData.agent_id ||
                (existingSession === null || existingSession === void 0 ? void 0 : existingSession.agent_id) ||
                "").trim();
            const companyUuid = String(requestData.company_uuid ||
                requestData.companyUuid ||
                (existingSession === null || existingSession === void 0 ? void 0 : existingSession.company_uuid) ||
                "").trim();
            const agentName = String(requestData.agentName ||
                requestData.agent_name ||
                (existingSession === null || existingSession === void 0 ? void 0 : existingSession.agent_name) ||
                "").trim();
            const ipAddress = AIController.normalizeIpAddress(requestData.ip_address ||
                requestData.ipAddress ||
                (existingSession === null || existingSession === void 0 ? void 0 : existingSession.ip_address) ||
                "");
            const providedCountryCode = String(requestData.country_code ||
                requestData.countryCode ||
                "").trim().toUpperCase();
            const providedCountryName = String(requestData.country_name ||
                requestData.countryName ||
                "").trim();
            const ipCountry = providedCountryCode ? { countryCode: "", countryName: "" } : AIController.lookupCountryFromIp(ipAddress);
            const countryCode = providedCountryCode || ipCountry.countryCode || String((existingSession === null || existingSession === void 0 ? void 0 : existingSession.country_code) || "").trim().toUpperCase();
            const countryName = providedCountryName ||
                AIController.countryNameFromCode(countryCode) ||
                ipCountry.countryName ||
                String((existingSession === null || existingSession === void 0 ? void 0 : existingSession.country_name) || "").trim();
            if (!agentId || !companyUuid) {
                return response.status(422).json({
                    success: false,
                    error: { message: "agentId and company_uuid are required" },
                });
            }
            const eventType = String(requestData.type || requestData.eventType || "").trim();
            const eventAt = Number.isNaN(Date.parse(String(requestData.at || "")))
                ? new Date()
                : new Date(requestData.at);
            const callUuid = String(requestData.call_uuid || "").trim();
            const callerId = String(requestData.caller_id || "").trim();
            const update = {
                $setOnInsert: {
                    session_id: sessionId,
                    started_at: eventAt,
                },
                $set: Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ room: String(requestData.room || (existingSession === null || existingSession === void 0 ? void 0 : existingSession.room) || "").trim(), agent_id: agentId }, (agentName ? { agent_name: agentName } : {})), { company_uuid: companyUuid, channel: String(requestData.channel || "call").trim() === "chat" ? "chat" : "call" }), (ipAddress ? { ip_address: ipAddress } : {})), (countryCode ? { country_code: countryCode } : {})), (countryName ? { country_name: countryName } : {})), { last_event_at: eventAt }),
            };
            if (callUuid) {
                update.$set.call_uuid = callUuid;
            }
            if (callerId) {
                update.$set.caller_id = callerId;
            }
            const sentimentEnabled = (_a = requestData.sentimentEnabled) !== null && _a !== void 0 ? _a : requestData.sentiment_enabled;
            if (sentimentEnabled !== undefined) {
                update.$set.sentiment_enabled = ![false, "false", 0, "0"].includes(sentimentEnabled);
            }
            const dataCollection = requestData.dataCollection || requestData.data_collection;
            if (dataCollection && typeof dataCollection === "object" && !Array.isArray(dataCollection)) {
                const fields = (Array.isArray(dataCollection.fields) ? dataCollection.fields : [])
                    .map((field) => ({
                    key: String((field === null || field === void 0 ? void 0 : field.key) || "").trim(),
                    label: String((field === null || field === void 0 ? void 0 : field.label) || (field === null || field === void 0 ? void 0 : field.key) || "").trim(),
                    type: String((field === null || field === void 0 ? void 0 : field.type) || "text").trim(),
                    required: (field === null || field === void 0 ? void 0 : field.required) !== false,
                    question: String((field === null || field === void 0 ? void 0 : field.question) || "").trim(),
                    options: Array.isArray(field === null || field === void 0 ? void 0 : field.options) ? field.options : [],
                    helpText: String((field === null || field === void 0 ? void 0 : field.helpText) || (field === null || field === void 0 ? void 0 : field.help_text) || "").trim(),
                }))
                    .filter((field) => field.key && field.label);
                const enabled = AIController.isEnabledFlag(dataCollection.enabled) && fields.length > 0;
                const missingFields = enabled
                    ? fields
                        .filter((field) => field.required)
                        .map((field) => field.key)
                    : [];
                update.$set.data_collection = {
                    enabled,
                    collectAtStart: Boolean(dataCollection.collectAtStart || dataCollection.collect_at_start),
                    fields,
                };
                update.$set.data_collection_status = enabled
                    ? missingFields.length
                        ? "not_started"
                        : "complete"
                    : "disabled";
                update.$set.missing_data_fields = missingFields;
            }
            if (eventType === "session_end" || eventType === "call_end") {
                update.$set.status = "ended";
                update.$set.ended_at = eventAt;
                if (!(existingSession === null || existingSession === void 0 ? void 0 : existingSession.insight_analyzed_at)) {
                    let insightProvider = "selected_llm";
                    try {
                        const aiDetails = yield CommonHelper_1.default.getAiDetails(companyUuid);
                        const llmProvider = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_provider) || "azure").trim().toLowerCase();
                        insightProvider = ["google", "gemini"].includes(llmProvider) ? "google" : "azure_openai";
                        const result = yield (0, liveKitSentimentHelper_1.analyzeLiveKitSessionInsights)((existingSession === null || existingSession === void 0 ? void 0 : existingSession.messages) || [], {
                            provider: llmProvider,
                            apiKey: String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_key) || "").trim(),
                            endpoint: String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_endpoint) || "").trim(),
                            deployment: String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model) || "").trim(),
                            apiVersion: String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_api_version) || "").trim(),
                            googleApiKey: String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_gemini_key) || "").trim(),
                            googleModel: String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.chat_model) || "").trim(),
                        });
                        if ((existingSession === null || existingSession === void 0 ? void 0 : existingSession.sentiment_enabled) !== false) {
                            update.$set.sentiment = result.sentiment;
                            update.$set.sentiment_scores = result.sentiment_scores;
                            update.$set.sentiment_provider = insightProvider;
                            update.$set.sentiment_analyzed_at = eventAt;
                            update.$set.sentiment_error = "";
                        }
                        update.$set.summary = result.summary;
                        update.$set.language = result.language;
                        update.$set.csat = result.csat;
                        update.$set.intents = result.intents;
                        update.$set.intent_provider = insightProvider;
                        update.$set.intent_analyzed_at = eventAt;
                        update.$set.intent_error = "";
                        update.$set.insight_provider = insightProvider;
                        update.$set.insight_analyzed_at = eventAt;
                        update.$set.insight_error = "";
                        const insightUsage = result.usage || {};
                        const totalTokens = Number(insightUsage.total_tokens || 0);
                        if (Number.isFinite(totalTokens) && totalTokens > 0) {
                            update.$push = Object.assign(Object.assign({}, (update.$push || {})), { usage: {
                                    metric_type: "session_insights",
                                    label: insightProvider,
                                    prompt_tokens: Number(insightUsage.prompt_tokens || 0),
                                    completion_tokens: Number(insightUsage.completion_tokens || 0),
                                    total_tokens: totalTokens,
                                    duration: 0,
                                    audio_duration: 0,
                                    at: eventAt,
                                } });
                        }
                    }
                    catch (error) {
                        const result = (0, liveKitSentimentHelper_1.defaultLiveKitSessionInsights)();
                        if ((existingSession === null || existingSession === void 0 ? void 0 : existingSession.sentiment_enabled) !== false) {
                            update.$set.sentiment = result.sentiment;
                            update.$set.sentiment_scores = result.sentiment_scores;
                            update.$set.sentiment_provider = insightProvider;
                            update.$set.sentiment_analyzed_at = eventAt;
                            update.$set.sentiment_error = String((error === null || error === void 0 ? void 0 : error.message) || "Session insight analysis failed.").slice(0, 1000);
                        }
                        update.$set.summary = result.summary;
                        update.$set.language = result.language;
                        update.$set.csat = result.csat;
                        update.$set.intents = result.intents;
                        update.$set.intent_provider = insightProvider;
                        update.$set.intent_analyzed_at = eventAt;
                        update.$set.intent_error = String((error === null || error === void 0 ? void 0 : error.message) || "Session insight analysis failed.").slice(0, 1000);
                        update.$set.insight_provider = insightProvider;
                        update.$set.insight_analyzed_at = eventAt;
                        update.$set.insight_error = String((error === null || error === void 0 ? void 0 : error.message) || "Session insight analysis failed.").slice(0, 1000);
                    }
                }
            }
            else {
                update.$set.status = (existingSession === null || existingSession === void 0 ? void 0 : existingSession.status) || "active";
            }
            if (eventType === "message") {
                const text = String(requestData.text || "").trim();
                const role = String(requestData.role || "").trim();
                const senderName = String(requestData.senderName ||
                    requestData.sender_name ||
                    requestData.displayName ||
                    requestData.display_name ||
                    "").trim();
                if (text && role) {
                    update.$push = {
                        messages: {
                            role,
                            text,
                            at: eventAt,
                            sender_name: senderName,
                            item_id: String(requestData.itemId || requestData.item_id || "").trim(),
                            order_ns: String(requestData.orderNs || requestData.order_ns || "").trim(),
                        },
                    };
                }
            }
            if (eventType === "usage") {
                update.$push = Object.assign(Object.assign({}, (update.$push || {})), { usage: {
                        metric_type: String(requestData.metricType || requestData.metric_type || "").trim(),
                        label: String(requestData.label || "").trim(),
                        prompt_tokens: Number(requestData.promptTokens || requestData.prompt_tokens || 0),
                        completion_tokens: Number(requestData.completionTokens || requestData.completion_tokens || 0),
                        total_tokens: Number(requestData.totalTokens || requestData.total_tokens || 0),
                        duration: Number(requestData.duration || 0),
                        audio_duration: Number(requestData.audioDuration || requestData.audio_duration || 0),
                        at: eventAt,
                    } });
            }
            if (eventType === "confidence") {
                const confidence = Number(requestData.confidence);
                const rawVectorScore = (_b = requestData.vectorScore) !== null && _b !== void 0 ? _b : requestData.vector_score;
                const vectorScore = rawVectorScore !== undefined &&
                    rawVectorScore !== null &&
                    String(rawVectorScore).trim() !== ""
                    ? Number(rawVectorScore)
                    : null;
                if (Number.isFinite(confidence)) {
                    update.$push = Object.assign(Object.assign({}, (update.$push || {})), { confidence_scores: {
                            confidence: Math.max(0, Math.min(100, confidence)),
                            vector_score: vectorScore !== null && Number.isFinite(vectorScore) ? vectorScore : null,
                            source: String(requestData.source || "").trim(),
                            at: eventAt,
                        } });
                }
            }
            if (eventType === "faq_usage") {
                const question = AIController.faqUsageKey(requestData.question || requestData.faq_question);
                const rawScore = (_d = (_c = requestData.score) !== null && _c !== void 0 ? _c : requestData.vectorScore) !== null && _d !== void 0 ? _d : requestData.vector_score;
                const score = rawScore !== undefined &&
                    rawScore !== null &&
                    String(rawScore).trim() !== ""
                    ? Number(rawScore)
                    : null;
                if (question) {
                    update.$push = Object.assign(Object.assign({}, (update.$push || {})), { faq_usage: {
                            question,
                            answer: String(requestData.answer || requestData.faq_answer || "").trim().slice(0, 2000),
                            kb_uuid: String(requestData.kb_uuid || requestData.knowledgeBaseUuid || "").trim(),
                            chunk_uuid: String(requestData.chunk_uuid || requestData.chunkUuid || "").trim(),
                            source_url: String(requestData.source_url || requestData.sourceUrl || "").trim(),
                            score: score !== null && Number.isFinite(score) ? score : null,
                            at: eventAt,
                        } });
                }
            }
            if (eventType === "session_end" || eventType === "call_end") {
                const existingSessionData = (existingSession === null || existingSession === void 0 ? void 0 : existingSession.toObject)
                    ? existingSession.toObject()
                    : existingSession || {};
                let costMetric = null;
                if (update.$set.channel === "call") {
                    costMetric = yield AIController.billLiveKitEndedCall({
                        sessionId,
                        agentId,
                        companyUuid,
                        endedAt: eventAt,
                    });
                    if (!costMetric && Number(existingSessionData.cost_units || 0) > 0) {
                        costMetric = AIController.liveKitSessionCost(Object.assign(Object.assign({}, existingSessionData), { channel: update.$set.channel, ended_at: eventAt }));
                    }
                }
                else {
                    costMetric = AIController.liveKitSessionCost(Object.assign(Object.assign({}, existingSessionData), { channel: update.$set.channel, ended_at: eventAt }));
                }
                if (costMetric) {
                    update.$set.cost_total_usd = costMetric.totalUsd;
                    update.$set.cost_unit_rate_usd = costMetric.rateUsd;
                    update.$set.cost_unit_type = costMetric.unitType;
                    update.$set.cost_units = costMetric.units;
                }
            }
            if (eventType === "data_collection") {
                const currentDataCollection = update.$set.data_collection || (existingSession === null || existingSession === void 0 ? void 0 : existingSession.data_collection) || {};
                const fields = Array.isArray(currentDataCollection.fields)
                    ? currentDataCollection.fields
                    : [];
                const bulkValues = requestData.values || requestData.collectedData || requestData.collected_data;
                if (bulkValues && typeof bulkValues === "object" && !Array.isArray(bulkValues)) {
                    const collectedData = Object.assign({}, ((existingSession === null || existingSession === void 0 ? void 0 : existingSession.collected_data) || {}));
                    Object.entries(bulkValues).forEach(([rawKey, rawValue]) => {
                        const fieldKey = String(rawKey || "").trim().replace(/[.$]/g, "_");
                        const value = String(rawValue || "").trim();
                        if (!fieldKey || !value)
                            return;
                        const field = fields.find((item) => item.key === fieldKey);
                        collectedData[fieldKey] = {
                            key: fieldKey,
                            label: String((field === null || field === void 0 ? void 0 : field.label) || fieldKey).trim(),
                            type: String((field === null || field === void 0 ? void 0 : field.type) || "").trim(),
                            required: (field === null || field === void 0 ? void 0 : field.required) !== false,
                            value,
                            confidence: 1,
                            notes: String(requestData.notes || "Submitted from call data collection.").trim(),
                            updatedAt: eventAt.toISOString(),
                        };
                    });
                    if (requestData.consentAccepted !== undefined || requestData.consent_accepted !== undefined) {
                        const consentAccepted = ![false, "false", 0, "0"].includes((_e = requestData.consentAccepted) !== null && _e !== void 0 ? _e : requestData.consent_accepted);
                        collectedData.consent_to_save_data = {
                            key: "consent_to_save_data",
                            label: "Consent to save data",
                            type: "checkbox",
                            required: false,
                            value: consentAccepted ? "accepted" : "declined",
                            confidence: 1,
                            notes: String(requestData.notes || "Submitted from call data collection.").trim(),
                            updatedAt: eventAt.toISOString(),
                        };
                    }
                    const missingFields = fields
                        .filter((item) => { var _a; return item.required !== false && !((_a = collectedData[item.key]) === null || _a === void 0 ? void 0 : _a.value); })
                        .map((item) => item.key);
                    const hasCollectedData = Object.values(collectedData).some((item) => (item === null || item === void 0 ? void 0 : item.key) !== "consent_to_save_data" && Boolean(String((item === null || item === void 0 ? void 0 : item.value) || "").trim()));
                    update.$set.collected_data = collectedData;
                    update.$set.data_collection_status = fields.length
                        ? missingFields.length
                            ? hasCollectedData
                                ? "partial"
                                : "not_started"
                            : "complete"
                        : "complete";
                    update.$set.missing_data_fields = missingFields;
                }
                else {
                    const fieldKey = String(requestData.fieldKey ||
                        requestData.field_key ||
                        requestData.key ||
                        "")
                        .trim()
                        .replace(/[.$]/g, "_");
                    const value = String(requestData.value || "").trim();
                    if (fieldKey && value) {
                        const field = fields.find((item) => item.key === fieldKey);
                        const collectedValue = {
                            key: fieldKey,
                            label: String(requestData.label || (field === null || field === void 0 ? void 0 : field.label) || fieldKey).trim(),
                            type: String(requestData.fieldType || requestData.field_type || (field === null || field === void 0 ? void 0 : field.type) || "").trim(),
                            required: requestData.required !== undefined
                                ? ![false, "false", 0, "0"].includes(requestData.required)
                                : (field === null || field === void 0 ? void 0 : field.required) !== false,
                            value,
                            confidence: Number(requestData.confidence || 1),
                            notes: String(requestData.notes || "").trim(),
                            updatedAt: eventAt.toISOString(),
                        };
                        const collectedData = Object.assign(Object.assign({}, ((existingSession === null || existingSession === void 0 ? void 0 : existingSession.collected_data) || {})), { [fieldKey]: collectedValue });
                        const missingFields = fields
                            .filter((item) => { var _a; return item.required !== false && !((_a = collectedData[item.key]) === null || _a === void 0 ? void 0 : _a.value); })
                            .map((item) => item.key);
                        const hasCollectedData = Object.values(collectedData).some((item) => Boolean(String((item === null || item === void 0 ? void 0 : item.value) || "").trim()));
                        update.$set.collected_data = collectedData;
                        update.$set.data_collection_status = fields.length
                            ? missingFields.length
                                ? hasCollectedData
                                    ? "partial"
                                    : "not_started"
                                : "complete"
                            : "complete";
                        update.$set.missing_data_fields = missingFields;
                    }
                }
            }
            if (eventType === "scheduled_callback" && requestData.callback && typeof requestData.callback === "object") {
                const callback = requestData.callback;
                update.$set.scheduled_callback = {
                    id: String(callback.id || "").trim(),
                    name: String(callback.name || "").trim(),
                    contact: String(callback.contact || "").trim(),
                    date: String(callback.date || "").trim(),
                    time: String(callback.time || "").trim(),
                    timezone: String(callback.timezone || "").trim(),
                    scheduledFor: String(callback.scheduledFor || callback.scheduled_for || "").trim(),
                    reason: String(callback.reason || "").trim(),
                    notes: String(callback.notes || "").trim(),
                    status: String(callback.status || "scheduled").trim(),
                    updatedAt: String(callback.updatedAt || callback.updated_at || eventAt.toISOString()).trim(),
                };
            }
            if (eventType === "handoff") {
                update.$set.handoff = {
                    destination: String(requestData.destination || "").trim(),
                    reason: String(requestData.reason || "").trim(),
                    warmSummary: String(requestData.warmSummary || requestData.warm_summary || "").trim(),
                    at: eventAt,
                };
            }
            if (eventType === "sentiment" || requestData.sentiment || requestData.sentiment_scores) {
                update.$set.sentiment = requestData.sentiment
                    ? String(requestData.sentiment).trim()
                    : (existingSession === null || existingSession === void 0 ? void 0 : existingSession.sentiment) || null;
                update.$set.sentiment_scores =
                    requestData.sentiment_scores && typeof requestData.sentiment_scores === "object"
                        ? requestData.sentiment_scores
                        : (existingSession === null || existingSession === void 0 ? void 0 : existingSession.sentiment_scores) || null;
                update.$set.sentiment_provider = String(requestData.sentimentProvider || requestData.sentiment_provider || "").trim();
                update.$set.sentiment_analyzed_at = eventAt;
                update.$set.sentiment_error = String(requestData.sentimentError || requestData.sentiment_error || "").trim();
            }
            yield LiveKitAgentSession_1.default.findOneAndUpdate({ session_id: sessionId }, update, { upsert: true, returnDocument: "after" });
            if (eventType === "session_end" || eventType === "call_end") {
                yield AIController.aggregateLiveKitEndedSession(sessionId, eventAt);
            }
            return response.status(200).json({
                success: true,
                data: {
                    message: "LiveKit session event accepted",
                    result: {
                        eventType,
                        sessionId,
                    },
                },
            });
        });
    }
    livekitEndCall(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const room = String(((_a = req.params) === null || _a === void 0 ? void 0 : _a.room) || "").trim();
            if (!room) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Room is required" },
                });
            }
            const apiUrl = AIController.liveKitApiUrl();
            const apiKey = String(process.env.LIVEKIT_API_KEY || "").trim();
            const apiSecret = String(process.env.LIVEKIT_API_SECRET || "").trim();
            if (!apiUrl || !apiKey || !apiSecret) {
                return response.status(500).json({
                    success: false,
                    error: { message: "LiveKit is not configured" },
                });
            }
            try {
                const roomClient = new livekit_server_sdk_1.RoomServiceClient(apiUrl, apiKey, apiSecret);
                yield roomClient.deleteRoom(room);
                return response.status(200).json({
                    success: true,
                    ended: true,
                    room,
                });
            }
            catch (error) {
                const message = String((error === null || error === void 0 ? void 0 : error.message) || "Could not end call");
                if (/not found|does not exist|404/i.test(message)) {
                    return response.status(200).json({
                        success: true,
                        ended: true,
                        alreadyEnded: true,
                        room,
                    });
                }
                return response.status(500).json({
                    success: false,
                    error: { message },
                });
            }
        });
    }
    kbSearch(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const requestData = req.body || {};
                const query = String(requestData.query || "").trim();
                const agentId = String(requestData.agentId ||
                    requestData.agent_id ||
                    requestData.agent_uuid ||
                    "").trim();
                const requestedCompanyUuid = String(requestData.company_uuid || "").trim();
                if (!query) {
                    return response.status(422).json({
                        success: false,
                        error: { message: "query is required" },
                    });
                }
                const companies = yield Company_1.default.findAll({
                    where: requestedCompanyUuid ? { uuid: requestedCompanyUuid } : {},
                    attributes: ["uuid", "db_name", "website_uuid"],
                    raw: true,
                });
                for (const company of companies) {
                    if (!(company === null || company === void 0 ? void 0 : company.uuid) || !(company === null || company === void 0 ? void 0 : company.db_name))
                        continue;
                    let knowledgeBaseUuids = AIController.normalizeKnowledgeBaseIds(requestData.knowledge_base_uuids, requestData.kb_uuids, requestData.kb_ids, requestData.ingestionIds);
                    if (!knowledgeBaseUuids.length && agentId) {
                        try {
                            knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(yield AiMongoService_1.default.findAgentAnyChannel({ company_uuid: company.uuid }, { uuid: agentId }));
                        }
                        catch (error) {
                            if (requestedCompanyUuid)
                                throw error;
                        }
                    }
                    if (!knowledgeBaseUuids.length) {
                        if (requestedCompanyUuid) {
                            return response.status(422).json({
                                success: false,
                                error: {
                                    message: "No knowledge bases selected for search.",
                                },
                            });
                        }
                        continue;
                    }
                    const aiDetails = yield CommonHelper_1.default.getAiDetails(company.uuid, company.website_uuid);
                    const queryVector = yield (0, aiKnowledgeVectorHelper_1.embedKnowledgeText)(aiDetails, query, "RETRIEVAL_QUERY");
                    const chunks = yield (0, aiKnowledgeVectorHelper_1.searchKnowledgeVectors)({
                        companyUuid: company.uuid,
                        knowledgeBaseUuids,
                        queryVector,
                        limit: Number(requestData.limit || 5),
                    });
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: "Knowledge search results",
                            result: {
                                chunks,
                                knowledge_base_uuids: knowledgeBaseUuids,
                            },
                        },
                    });
                }
                return response.status(404).json({
                    success: false,
                    error: { message: "Company or agent not found" },
                });
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: (error === null || error === void 0 ? void 0 : error.message) || "Knowledge search failed",
                    },
                }));
            }
        });
    }
    livekitChargeChatReply(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const requestData = req.body || {};
            const sessionId = String(requestData.sessionId || requestData.session_id || "").trim();
            const agentId = String(requestData.agentId || requestData.agent_id || "").trim();
            const companyUuid = String(requestData.company_uuid || requestData.companyUuid || "").trim();
            const replyId = String(requestData.replyId || requestData.reply_id || requestData.itemId || requestData.item_id || "").trim();
            if (!sessionId || !agentId || !companyUuid || !replyId) {
                return response.status(422).json({
                    success: false,
                    error: { message: "sessionId, agentId, company_uuid and replyId are required" },
                });
            }
            const reservedSession = yield LiveKitAgentSession_1.default.findOneAndUpdate({
                session_id: sessionId,
                agent_id: agentId,
                company_uuid: companyUuid,
                channel: "chat",
                charged_reply_ids: { $ne: replyId },
            }, { $addToSet: { charged_reply_ids: replyId } }, { returnDocument: "after" }).lean();
            if (!reservedSession) {
                const alreadyCharged = yield LiveKitAgentSession_1.default.exists({
                    session_id: sessionId,
                    charged_reply_ids: replyId,
                });
                if (alreadyCharged) {
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: "Chat reply charge already recorded",
                            result: {
                                allowed: true,
                                duplicate: true,
                                chargedAmount: 0,
                            },
                        },
                    });
                }
                return response.status(404).json({
                    success: false,
                    error: { message: "Chat session not found" },
                });
            }
            const chargeResult = yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "amount", "plan_uuid", "ai_message_free_reply"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!company) {
                    return {
                        allowed: false,
                        status: 404,
                        message: "Company not found",
                        chargedAmount: 0,
                        rateUsd: 0,
                    };
                }
                const freeReplies = Math.max(0, Number(company.ai_message_free_reply || 0));
                if (freeReplies > 0) {
                    yield company.update({ ai_message_free_reply: freeReplies - 1 }, { transaction });
                    return {
                        allowed: true,
                        freeReplyUsed: true,
                        chargedAmount: 0,
                        rateUsd: 0,
                        remainingFreeReplies: freeReplies - 1,
                        remainingBalance: Number(company.amount || 0),
                    };
                }
                const plan = yield Plan_1.default.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "ai_message_rate"],
                    transaction,
                });
                const rateUsd = Math.max(0, Number((plan === null || plan === void 0 ? void 0 : plan.ai_message_rate) || 0));
                const balance = Math.max(0, Number(company.amount || 0));
                if (rateUsd > 0 && balance < rateUsd) {
                    return {
                        allowed: false,
                        status: 402,
                        message: "Insufficient AI chat balance",
                        chargedAmount: 0,
                        rateUsd,
                        remainingFreeReplies: 0,
                        remainingBalance: balance,
                    };
                }
                const nextBalance = Number((balance - rateUsd).toFixed(3));
                yield company.update({ amount: nextBalance }, { transaction });
                return {
                    allowed: true,
                    freeReplyUsed: false,
                    chargedAmount: Number(rateUsd.toFixed(4)),
                    rateUsd,
                    remainingFreeReplies: 0,
                    remainingBalance: nextBalance,
                };
            }));
            if (!chargeResult.allowed) {
                yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, { $pull: { charged_reply_ids: replyId } });
                return response.status(chargeResult.status || 402).json({
                    success: false,
                    error: {
                        message: chargeResult.message || "AI chat is not available for this account",
                        code: "ai_chat_balance_unavailable",
                    },
                    data: {
                        result: chargeResult,
                    },
                });
            }
            yield LiveKitAgentSession_1.default.updateOne({ session_id: sessionId }, {
                $inc: {
                    cost_total_usd: chargeResult.chargedAmount,
                    cost_units: 1,
                    cost_free_units: chargeResult.freeReplyUsed ? 1 : 0,
                    cost_paid_units: chargeResult.freeReplyUsed ? 0 : 1,
                },
                $set: {
                    cost_unit_rate_usd: chargeResult.rateUsd,
                    cost_unit_type: "response",
                },
            });
            return response.status(200).json({
                success: true,
                data: {
                    message: "Chat reply charge recorded",
                    result: chargeResult,
                },
            });
        });
    }
    livekitCheckCallBilling(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!AIController.isLiveKitInternalRequest(req)) {
                return response.status(422).json({
                    success: false,
                    error: { message: "Unauthorized Access" },
                });
            }
            const requestData = req.body || {};
            const agentId = String(requestData.agentId || requestData.agent_id || "").trim();
            const companyUuid = String(requestData.company_uuid || requestData.companyUuid || "").trim();
            if (!agentId || !companyUuid) {
                return response.status(422).json({
                    success: false,
                    error: { message: "agentId and company_uuid are required" },
                });
            }
            const checkResult = yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "amount", "plan_uuid", "ai_call_free_minutes"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!company) {
                    return {
                        allowed: false,
                        status: 404,
                        message: "Company not found",
                        rateUsd: 0,
                    };
                }
                const freeMinutes = Math.max(0, Number(company.ai_call_free_minutes || 0));
                const plan = yield Plan_1.default.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "ai_call_rate"],
                    transaction,
                });
                const rateUsd = Math.max(0, Number((plan === null || plan === void 0 ? void 0 : plan.ai_call_rate) || 0));
                const balance = Math.max(0, Number(company.amount || 0));
                if (freeMinutes <= 0 && rateUsd > 0 && balance < rateUsd) {
                    return {
                        allowed: false,
                        status: 402,
                        message: "Insufficient AI call balance",
                        rateUsd,
                        remainingFreeMinutes: 0,
                        remainingBalance: balance,
                    };
                }
                return {
                    allowed: true,
                    rateUsd,
                    remainingFreeMinutes: freeMinutes,
                    remainingBalance: balance,
                };
            }));
            if (!checkResult.allowed) {
                return response.status(checkResult.status || 402).json({
                    success: false,
                    error: {
                        message: checkResult.message || "AI call is not available for this account",
                        code: "ai_call_balance_unavailable",
                    },
                    data: {
                        result: checkResult,
                    },
                });
            }
            return response.status(200).json({
                success: true,
                data: {
                    message: "Call billing check passed",
                    result: checkResult,
                },
            });
        });
    }
    runtimeAgentConfig(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const resolved = yield AIController.resolveLiveKitAgentRuntime((_a = req.body) !== null && _a !== void 0 ? _a : {});
            if (resolved.status !== 200) {
                return response.status(resolved.status).json({
                    success: false,
                    error: { message: resolved.error },
                });
            }
            return response.status(200).json({
                success: true,
                data: {
                    message: "Runtime agent config",
                    result: {
                        agent: resolved.agent,
                        company: {
                            uuid: resolved.company.uuid,
                            db_name: resolved.company.db_name,
                            website_uuid: resolved.company.website_uuid,
                        },
                        providerConfig: resolved.providerConfig,
                    },
                },
            });
        });
    }
    aiScheduleCallback(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s;
            try {
                const requestData = (_a = req.body) !== null && _a !== void 0 ? _a : {};
                const ivrUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.ivr_uuid) || (requestData === null || requestData === void 0 ? void 0 : requestData.ivrUuid) || "").trim();
                const agentId = String((requestData === null || requestData === void 0 ? void 0 : requestData.agentId) || (requestData === null || requestData === void 0 ? void 0 : requestData.agent_id) || ivrUuid || "").trim();
                let companyUuid = String((requestData === null || requestData === void 0 ? void 0 : requestData.company_uuid) || (requestData === null || requestData === void 0 ? void 0 : requestData.companyUuid) || "").trim();
                if (!companyUuid && agentId) {
                    const registry = yield AiWidgetRegistry_1.default.findOne({
                        agent_uuid: agentId,
                        status: "active",
                    }).lean();
                    companyUuid = String((registry === null || registry === void 0 ? void 0 : registry.company_uuid) || "").trim();
                }
                if (!companyUuid) {
                    return response.status(422).json({
                        success: false,
                        message: "company_uuid is required",
                    });
                }
                const name = (requestData === null || requestData === void 0 ? void 0 : requestData.type) === 'callback' ? 'Callback scheduled from AI' : 'Appointment scheduled from AI';
                const source = (requestData === null || requestData === void 0 ? void 0 : requestData.type) === 'callback' ? 'CALLBACK' : 'APPOINTMENT';
                const userData = yield User_1.default.findOne({
                    where: { company_uuid: companyUuid, role: "ADMIN" },
                    include: [
                        {
                            model: Company_1.default,
                            as: "company",
                            attributes: [
                                "amount",
                                "stripe_token",
                                "plan_uuid",
                                "db_name",
                                "plan_status",
                            ],
                            required: true,
                        },
                    ],
                    attributes: {
                        exclude: ["auto_recharge_setting", "low_balance_settings"],
                    },
                });
                if (!userData) {
                    return response.status(404).json({
                        success: false,
                        message: "Company admin not found",
                    });
                }
                if ((requestData === null || requestData === void 0 ? void 0 : requestData.type) === 'callback') {
                    const agentData = yield AiMongoService_1.default.findAgentAnyChannel({ company_uuid: companyUuid }, { uuid: agentId });
                    const managerId = (_c = (_b = agentData === null || agentData === void 0 ? void 0 : agentData.forward_call_actions) === null || _b === void 0 ? void 0 : _b.manager) === null || _c === void 0 ? void 0 : _c.id;
                    const members = [];
                    let managerData = userData;
                    if (managerId) {
                        const managerResult = yield User_1.default.findOne({ where: { uuid: managerId },
                            include: [
                                {
                                    model: Company_1.default,
                                    as: "company",
                                    attributes: [
                                        "amount",
                                        "stripe_token",
                                        "plan_uuid",
                                        "db_name",
                                        "plan_status",
                                    ],
                                    required: true,
                                },
                            ],
                            attributes: {
                                exclude: ["auto_recharge_setting", "low_balance_settings"],
                            }, });
                        if (managerResult) {
                            managerData = managerResult;
                        }
                    }
                    let eventTicketPayload = {
                        name: name,
                        startTime: requestData === null || requestData === void 0 ? void 0 : requestData.datetime,
                        timezone: requestData === null || requestData === void 0 ? void 0 : requestData.timezone,
                        category: 'TASK',
                        reminderMode: [
                            "EMAIL",
                            "NOTIFICATION"
                        ],
                        description: requestData === null || requestData === void 0 ? void 0 : requestData.description,
                        reminder: true,
                        mode: 'AI',
                        members: members,
                        details: {
                            contactName: requestData === null || requestData === void 0 ? void 0 : requestData.name,
                            contactPhone: requestData === null || requestData === void 0 ? void 0 : requestData.phone,
                            agentId,
                            sessionId: requestData === null || requestData === void 0 ? void 0 : requestData.sessionId,
                            ivrUuid,
                        },
                        source: source,
                    };
                    const calendarController = new CalendarController_1.CalendarController();
                    req.auth = managerData;
                    req.body = eventTicketPayload;
                    return yield calendarController.saveCalendarEventTask(req, response);
                }
                else {
                    const contactController = new ContactController_1.default();
                    const authUserData = typeof (userData === null || userData === void 0 ? void 0 : userData.toJSON) === "function" ? userData.toJSON() : userData;
                    const authCompanyData = (_d = authUserData === null || authUserData === void 0 ? void 0 : authUserData.company) !== null && _d !== void 0 ? _d : {};
                    const dbName = (authCompanyData === null || authCompanyData === void 0 ? void 0 : authCompanyData.db_name) || (authUserData === null || authUserData === void 0 ? void 0 : authUserData.db_name);
                    const domain = dbName ? dbName.replace("mcm_", "").concat((_e = process.env.DOMAIN_SUFFIX) !== null && _e !== void 0 ? _e : "").replace("@", ".") : "";
                    req.auth = Object.assign(Object.assign(Object.assign({}, authUserData), authCompanyData), { company_uuid: (authUserData === null || authUserData === void 0 ? void 0 : authUserData.company_uuid) || companyUuid, db_name: dbName, domain: (authUserData === null || authUserData === void 0 ? void 0 : authUserData.domain) || domain });
                    const groupListResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/list", "POST", {
                        displayType: "dropdown",
                        generatedBy: "SYSTEM",
                        type: "CONTACT"
                    }, req.auth);
                    const groups = (_s = (_q = (_m = (_j = (_h = (_g = (_f = groupListResponse === null || groupListResponse === void 0 ? void 0 : groupListResponse.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result) === null || _h === void 0 ? void 0 : _h.rows) !== null && _j !== void 0 ? _j : (_l = (_k = groupListResponse === null || groupListResponse === void 0 ? void 0 : groupListResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.result) !== null && _m !== void 0 ? _m : (_p = (_o = groupListResponse === null || groupListResponse === void 0 ? void 0 : groupListResponse.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.rows) !== null && _q !== void 0 ? _q : (_r = groupListResponse === null || groupListResponse === void 0 ? void 0 : groupListResponse.data) === null || _r === void 0 ? void 0 : _r.data) !== null && _s !== void 0 ? _s : [];
                    const aiGroup = Array.isArray(groups)
                        ? groups.find((group) => { var _a; return String((_a = group === null || group === void 0 ? void 0 : group.slug) !== null && _a !== void 0 ? _a : "").toLowerCase() === "ai"; })
                        : null;
                    const contactPayload = Object.assign(Object.assign({ "name": {
                            "first": (requestData === null || requestData === void 0 ? void 0 : requestData.first_name) || 'Unknown',
                            "last": (requestData === null || requestData === void 0 ? void 0 : requestData.last_name) || 'Unknown'
                        }, "contact": {
                            "email": requestData === null || requestData === void 0 ? void 0 : requestData.email,
                            "phone": requestData === null || requestData === void 0 ? void 0 : requestData.phone,
                        }, "profile": {
                            "gender": "",
                            "dob": requestData === null || requestData === void 0 ? void 0 : requestData.dob,
                            "title": "",
                            "company": "",
                            "webpage": "",
                            "contactPic": ""
                        }, "address": {
                            "street": requestData === null || requestData === void 0 ? void 0 : requestData.address,
                            "city": "",
                            "state": "",
                            "zipcode": ""
                        }, "social": {
                            "twitter": "",
                            "facebook": "",
                            "linkedin": ""
                        } }, ((aiGroup === null || aiGroup === void 0 ? void 0 : aiGroup._id) ? { "belongsTo": aiGroup._id } : {})), { "type": "CONTACT" });
                    req.body = contactPayload;
                    return yield contactController.upsert(req, response);
                }
            }
            catch (error) {
                console.error("AIController ~ aiScheduleCallback ~ error:", error);
                if (response === null || response === void 0 ? void 0 : response.headersSent) {
                    return;
                }
                return response.status(500).json({
                    success: false,
                    message: "Failed to schedule callback",
                });
            }
        });
    }
    aiTransferCall(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const requestData = (_a = req.body) !== null && _a !== void 0 ? _a : {};
            void SocketApiService_1.SocketApiService.callSocketApi("transfer-call", "POST", requestData).catch((error) => {
                console.error("AIController ~ aiTransferCall ~ error:", error);
            });
            return response.status(200).json({
                success: true,
                message: "Request processed successfully.",
            });
        });
    }
    /**AI Receptionists */
    aiReceptionistCreate(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t;
            try {
                const userData = req.auth;
                const { agentName, agentType, systemPrompt, agentVoice, agentVoiceGender, forward_call_actions, firstMessage, site_uuid, text_uuid, url_uuid, pdf_uuid, } = req.body;
                const widgetHeaderColor = "#171717";
                const widgetBubbleBackground = "#E9E9E9";
                const widgetBubbleTextColor = "#171717";
                const widgetIconColor = "#171717";
                const widgetSendButtonColor = "#171717";
                const widgetLoaderColor = "#171717";
                const additionalSystemPrompt = ``;
                req.body.additionalSystemPrompt = additionalSystemPrompt;
                const callbackBusinessHours = AIController.buildCallbackBusinessHours((_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.condition) === null || _a === void 0 ? void 0 : _a.operational_hours);
                const timezone = (_d = (_c = (_b = forward_call_actions.condition.operational_hours) === null || _b === void 0 ? void 0 : _b.regional) === null || _c === void 0 ? void 0 : _c.timezone) === null || _d === void 0 ? void 0 : _d.value;
                const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
                const rawDetailsToCollect = forward_call_actions.data_agent.details_to_collect;
                const detailsToCollect = Array.isArray(rawDetailsToCollect)
                    ? rawDetailsToCollect
                    : Object.keys(rawDetailsToCollect);
                const enableDataCollection = AIController.isEnabledFlag((_j = (_h = (_f = (_e = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _e === void 0 ? void 0 : _e.data_collection) !== null && _f !== void 0 ? _f : (_g = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _g === void 0 ? void 0 : _g.dataCollection) !== null && _h !== void 0 ? _h : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableDataCollection) !== null && _j !== void 0 ? _j : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enable_data_collection) && detailsToCollect.length > 0;
                const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(req.body, forward_call_actions, agentVoice);
                const activeForwardCallActions = Object.assign(Object.assign({}, forward_call_actions), { languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages, receptionist_builder: Object.assign(Object.assign({}, ((forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.receptionist_builder) || {})), { draft: false, voice: Object.assign(Object.assign({}, (((_k = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.receptionist_builder) === null || _k === void 0 ? void 0 : _k.voice) || {})), { language: runtimeLanguageConfig.language, languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages }) }) });
                req.body.language = runtimeLanguageConfig.language;
                req.body.languageMode = runtimeLanguageConfig.languageMode;
                req.body.allowedLanguages = runtimeLanguageConfig.allowedLanguages;
                const RequestPayload = {
                    agentName: agentName,
                    agentType: agentType,
                    agentMode: "voice",
                    firstMessage: firstMessage,
                    systemPrompt: systemPrompt,
                    language: runtimeLanguageConfig.language,
                    languageMode: runtimeLanguageConfig.languageMode,
                    allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                    agentVoice: agentVoice,
                    agentVoiceGender,
                    temperature: forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.temperature,
                    detailsToCollect,
                    agentAudioRecording: (_l = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentAudioRecording) !== null && _l !== void 0 ? _l : "",
                    agentTranscript: (_m = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentTranscript) !== null && _m !== void 0 ? _m : "",
                    idleReminder: (_o = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminder) !== null && _o !== void 0 ? _o : 15,
                    idleReminderRetry: (_p = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminderRetry) !== null && _p !== void 0 ? _p : 3,
                    widgetHeaderColor,
                    widgetBubbleBackground,
                    widgetBubbleTextColor,
                    widgetIconColor,
                    widgetSendButtonColor,
                    widgetLoaderColor,
                    additionalSystemPrompt: additionalSystemPrompt,
                    useMessageExactly: true,
                    maxSessionDuration: (forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.maxSessionDuration) || 5,
                    enableKnowledgeBase: true,
                    enableHumanHandoff: (_q = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableHumanHandoff) !== null && _q !== void 0 ? _q : true,
                    enableCallbackScheduling: (_r = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableCallbackScheduling) !== null && _r !== void 0 ? _r : true,
                    enableAppointmentScheduling: false,
                    enableDataCollection: enableDataCollection,
                    dataPostUrl: dataPostUrl,
                    callbackBusinessHours,
                    timezone: timezone,
                    callbackBusinessTimezone: timezone,
                };
                try {
                    const agentId = String(((_s = req.body) === null || _s === void 0 ? void 0 : _s.agentId) || ((_t = req.body) === null || _t === void 0 ? void 0 : _t.agent_uuid) || (0, uuid_1.v4)());
                    const tenantPayload = Object.assign(Object.assign({}, req.body), { agent_uuid: agentId, status: "active", language: runtimeLanguageConfig.language, languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages, useMessageExactly: false, forward_call_actions: activeForwardCallActions });
                    delete tenantPayload.token;
                    const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "call", tenantPayload);
                    yield AIController.saveWidgetRegistry(userData, savedAgent, "voice");
                    return response.status(200).json({ agentId });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
            }
        });
    }
    aiReceptionistDraftCreate(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const userData = req.auth;
            try {
                const agentId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentId) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.agent_uuid) || (0, uuid_1.v4)());
                const forwardCallActions = ((_c = req.body) === null || _c === void 0 ? void 0 : _c.forward_call_actions) || {};
                const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(req.body, forwardCallActions, (_d = req.body) === null || _d === void 0 ? void 0 : _d.agentVoice);
                const tenantPayload = Object.assign(Object.assign({}, req.body), { agent_uuid: agentId, status: "inactive", language: runtimeLanguageConfig.language, languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages, useMessageExactly: false, forward_call_actions: Object.assign(Object.assign({}, forwardCallActions), { languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages, receptionist_builder: Object.assign(Object.assign({}, ((forwardCallActions === null || forwardCallActions === void 0 ? void 0 : forwardCallActions.receptionist_builder) || {})), { draft: true, draft_saved_at: new Date().toISOString(), voice: Object.assign(Object.assign({}, (((_e = forwardCallActions === null || forwardCallActions === void 0 ? void 0 : forwardCallActions.receptionist_builder) === null || _e === void 0 ? void 0 : _e.voice) || {})), { language: runtimeLanguageConfig.language, languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages }) }) }) });
                delete tenantPayload.token;
                const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "call", tenantPayload);
                return response.status(200).json({
                    agentId,
                    data: savedAgent,
                });
            }
            catch (error) {
                return response.status((error === null || error === void 0 ? void 0 : error.statusCode) || 500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    },
                }));
            }
        });
    }
    aiAgentType(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { type } = req.body;
                const data = yield AiAgentType_1.default.findAll({
                    where: { active: true },
                    attributes: [
                        "label",
                        "value",
                        "welcome_greeting",
                        [(0, sequelize_1.literal)(type === "voice" ? "voicePrompt" : "chatPrompt"), "systemPrompt"],
                    ],
                });
                return response.status(200).json(data);
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
            }
        });
    }
    aiReceptionistList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.listAgents(userData, "call", req.body);
                const responseData = {
                    success: true,
                    data: {
                        message: "Agent List",
                        result,
                    },
                };
                const rows = ((_b = (_a = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.rows) || [];
                for (const row of rows) {
                    const did_uuids = row.did_uuid;
                    const finalDids = [];
                    if (did_uuids && did_uuids.length) {
                        for (let did_uuid of did_uuids) {
                            const did_number = yield DIDNumber_1.default.findOne({
                                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's numbers only */
                                where: { uuid: did_uuid, company_uuid: require("../../helpers/exposureStore").callerCompany(userData) },
                                attributes: ["uuid", "did_number"],
                            });
                            finalDids.push(did_number);
                        }
                    }
                    row.did_uuid = finalDids;
                }
                responseData.data.result.rows = yield AIController.attachAi360WidgetKeys(userData, rows);
                return response.status(200).json(responseData);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiReceptionistMetrics(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const userData = req.auth;
            const companyUuid = String((userData === null || userData === void 0 ? void 0 : userData.company_uuid) || "").trim();
            const agentIds = Array.isArray((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentIds)
                ? req.body.agentIds.map((id) => String(id || "").trim()).filter(Boolean)
                : [];
            const dateFilters = ((_b = req.body) === null || _b === void 0 ? void 0 : _b.date_filters) || {};
            const from = ((_c = req.body) === null || _c === void 0 ? void 0 : _c.startDate) || dateFilters.from;
            const to = ((_d = req.body) === null || _d === void 0 ? void 0 : _d.endDate) || dateFilters.to;
            const startDate = from
                ? new Date(`${from}T00:00:00.000Z`)
                : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            const endDate = to ? new Date(`${to}T23:59:59.999Z`) : new Date();
            yield AIController.aggregateUnaggregatedLiveKitSessions({
                companyUuid,
                channel: "call",
                startDate,
                endDate,
                agentIds,
            });
            const liveKitAnalytics = yield AIController.getLiveKitDailyAnalytics({
                companyUuid,
                channel: "call",
                startDate,
                endDate,
                agentIds,
            });
            const rows = Array.from(liveKitAnalytics.agentMap.values()).map((stats) => {
                const callsHandled = stats.session_calls || 0;
                const handoffs = stats.handoffs || 0;
                const sentimentCalls = stats.sentiment_calls || 0;
                const sentimentCounts = stats.sentiment_counts || AIController.emptySentimentCounts();
                const sentimentScores = AIController.averageSentimentScores(stats.sentiment_score_totals || AIController.emptySentimentCounts(), sentimentCalls);
                const confidenceCount = stats.confidence_count || 0;
                const responseTimeCount = stats.response_time_count || 0;
                const csatCount = stats.csat_count || 0;
                const totalCostUsd = Number(stats.total_cost_usd || 0);
                return {
                    agent_uuid: stats.agent_uuid,
                    agentId: stats.agent_uuid,
                    agent_name: stats.agent_name,
                    calls_handled: callsHandled,
                    calls_handled_7d: callsHandled,
                    handoffs,
                    resolution_rate: callsHandled
                        ? Number((((callsHandled - handoffs) / callsHandled) * 100).toFixed(2))
                        : 0,
                    average_call_duration: stats.duration_count
                        ? Math.round((stats.total_duration_seconds || 0) / stats.duration_count)
                        : 0,
                    sentiment_calls: sentimentCalls,
                    avg_sentiment: sentimentCalls
                        ? Number((stats.sentiment_score_total / sentimentCalls).toFixed(2))
                        : 0,
                    sentiment_counts: sentimentCounts,
                    sentiment_scores: sentimentScores,
                    sentiment_label: AIController.sentimentLabelFromCounts(sentimentCounts, sentimentCalls),
                    csat_count: csatCount,
                    csat: csatCount
                        ? Number((stats.csat_score_total / csatCount).toFixed(2))
                        : null,
                    avg_csat: csatCount
                        ? Number((stats.csat_score_total / csatCount).toFixed(2))
                        : null,
                    language_counts: stats.language_counts || {},
                    language_breakdown: AIController.languageBreakdownRows(stats.language_counts || {}),
                    country_counts: stats.country_counts || {},
                    country_breakdown: AIController.countryBreakdownRows(stats.country_counts || {}),
                    confidence_count: confidenceCount,
                    avg_confidence: confidenceCount
                        ? Number((stats.confidence_score_total / confidenceCount).toFixed(2))
                        : null,
                    average_response_time: responseTimeCount
                        ? Math.round(stats.response_time_total_ms / responseTimeCount)
                        : null,
                    total_cost_usd: Number(totalCostUsd.toFixed(4)),
                };
            });
            const totalSentimentCalls = liveKitAnalytics.sentimentCalls;
            const totalConfidenceCount = liveKitAnalytics.confidenceCount;
            const totalCsatCount = liveKitAnalytics.csatCount;
            const avgCsat = totalCsatCount
                ? Number((liveKitAnalytics.csatScoreTotal / totalCsatCount).toFixed(2))
                : null;
            const result = {
                rows,
                calls_handled: liveKitAnalytics.totalSessions,
                calls_handled_7d: liveKitAnalytics.totalSessions,
                handoffs: liveKitAnalytics.handoffs,
                resolution_rate: liveKitAnalytics.totalSessions
                    ? Number((((liveKitAnalytics.totalSessions - liveKitAnalytics.handoffs) / liveKitAnalytics.totalSessions) * 100).toFixed(2))
                    : 0,
                average_call_duration: liveKitAnalytics.durationCount
                    ? Math.round(liveKitAnalytics.durationTotal / liveKitAnalytics.durationCount)
                    : 0,
                sentiment_calls: totalSentimentCalls,
                avg_sentiment: totalSentimentCalls
                    ? Number((liveKitAnalytics.sentimentScoreTotal / totalSentimentCalls).toFixed(2))
                    : 0,
                sentiment_counts: liveKitAnalytics.sentimentCounts,
                sentiment_scores: AIController.averageSentimentScores(liveKitAnalytics.sentimentScoreTotals, totalSentimentCalls),
                sentiment_label: AIController.sentimentLabelFromCounts(liveKitAnalytics.sentimentCounts, totalSentimentCalls),
                csat_count: totalCsatCount,
                csat: avgCsat,
                avg_csat: avgCsat,
                language_counts: liveKitAnalytics.languageCounts,
                language_breakdown: AIController.languageBreakdownRows(liveKitAnalytics.languageCounts),
                country_counts: liveKitAnalytics.countryCounts,
                country_breakdown: AIController.countryBreakdownRows(liveKitAnalytics.countryCounts),
                confidence_count: totalConfidenceCount,
                avg_confidence: totalConfidenceCount
                    ? Number((liveKitAnalytics.confidenceScoreTotal / totalConfidenceCount).toFixed(2))
                    : null,
                average_response_time: liveKitAnalytics.responseTimeCount
                    ? Math.round(liveKitAnalytics.responseTimeTotalMs / liveKitAnalytics.responseTimeCount)
                    : null,
                total_cost_usd: liveKitAnalytics.totalCostUsd,
            };
            return response.status(200).json({
                success: true,
                data: {
                    message: "AI receptionist metrics",
                    result,
                },
            });
        });
    }
    aiReceptionistAnalytics(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            const { agentId, startDate, endDate } = req.body;
            const selectedAgentId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.agent_uuid) || agentId || "").trim();
            const viewerTimeZone = AIController.normalizeAnalyticsTimeZone((_b = req.body) === null || _b === void 0 ? void 0 : _b.timezone);
            const responseData = {};
            const analyticsData = responseData;
            const companyUuid = String((userData === null || userData === void 0 ? void 0 : userData.company_uuid) || "").trim();
            const sentimentStart = new Date(`${startDate}T00:00:00.000Z`);
            const sentimentEnd = new Date(`${endDate}T23:59:59.999Z`);
            yield AIController.aggregateUnaggregatedLiveKitSessions({
                companyUuid,
                channel: "call",
                startDate: sentimentStart,
                endDate: sentimentEnd,
                agentId: selectedAgentId,
            });
            const [liveKitAnalytics, viewerHourMap] = yield Promise.all([
                AIController.getLiveKitDailyAnalytics({
                    companyUuid,
                    channel: "call",
                    startDate: sentimentStart,
                    endDate: sentimentEnd,
                    agentId: selectedAgentId,
                }),
                AIController.getLiveKitSessionHourMap({
                    companyUuid,
                    channel: "call",
                    startDate: sentimentStart,
                    endDate: sentimentEnd,
                    agentId: selectedAgentId,
                    timeZone: viewerTimeZone,
                }),
            ]);
            const sentimentCounts = liveKitAnalytics.sentimentCounts;
            const agentSentimentMap = new Map();
            const dailySentimentMap = new Map();
            const sessionAgentMap = liveKitAnalytics.agentMap;
            const sessionDailyMap = liveKitAnalytics.dailyMap;
            const sessionHourMap = viewerHourMap;
            const sentimentScoreTotal = liveKitAnalytics.sentimentScoreTotal;
            const sentimentCalls = liveKitAnalytics.sentimentCalls;
            const sessionHandoffs = liveKitAnalytics.handoffs;
            const sessionDurationTotal = liveKitAnalytics.durationTotal;
            const sessionDurationCount = liveKitAnalytics.durationCount;
            const confidenceCount = liveKitAnalytics.confidenceCount;
            const confidenceScoreTotal = liveKitAnalytics.confidenceScoreTotal;
            const csatCount = liveKitAnalytics.csatCount;
            const csatScoreTotal = liveKitAnalytics.csatScoreTotal;
            for (const item of sessionAgentMap.values()) {
                if (!item.sentiment_calls)
                    continue;
                agentSentimentMap.set(item.agent_uuid, {
                    agent_uuid: item.agent_uuid,
                    agent_name: item.agent_name,
                    sentiment_calls: item.sentiment_calls,
                    sentiment_score_total: item.sentiment_score_total,
                    sentiment_counts: item.sentiment_counts,
                });
            }
            for (const item of sessionDailyMap.values()) {
                if (!item.sentiment_calls)
                    continue;
                dailySentimentMap.set(item.date, {
                    date: item.date,
                    sentiment_calls: item.sentiment_calls,
                    sentiment_score_total: item.sentiment_score_total,
                    sentiment_counts: item.sentiment_counts,
                });
            }
            const agentSentiments = Array.from(agentSentimentMap.values()).map((item) => ({
                agent_uuid: item.agent_uuid,
                agent_name: item.agent_name,
                sentiment_calls: item.sentiment_calls,
                avg_sentiment: item.sentiment_calls
                    ? Number((item.sentiment_score_total / item.sentiment_calls).toFixed(2))
                    : 0,
                sentiment_counts: item.sentiment_counts,
            }));
            const agentSentimentById = new Map(agentSentiments.map((item) => [item.agent_uuid, item]));
            const baseAgentBreakdown = Array.isArray(analyticsData.agent_breakdown)
                ? analyticsData.agent_breakdown
                : Array.isArray(analyticsData.per_receptionist_breakdown)
                    ? analyticsData.per_receptionist_breakdown
                    : [];
            const filteredBaseAgentBreakdown = selectedAgentId
                ? baseAgentBreakdown.filter((item) => String(item.agent_uuid || item.id || "").trim() === selectedAgentId)
                : baseAgentBreakdown;
            const agentBreakdown = filteredBaseAgentBreakdown.map((item) => {
                const itemAgentId = String(item.agent_uuid || item.id || "").trim();
                const sentiment = agentSentimentById.get(itemAgentId);
                const sessionStats = sessionAgentMap.get(itemAgentId);
                const totalCalls = sessionStats ? Number(sessionStats.session_calls || 0) : 0;
                const handoffs = sessionStats ? Number(sessionStats.handoffs || 0) : 0;
                const sessionCsatCount = Number((sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.csat_count) || 0);
                return Object.assign(Object.assign(Object.assign(Object.assign({}, item), (sessionStats || {})), (sentiment || {})), { total_calls: totalCalls, calls_handled: totalCalls, handoffs, resolution_rate: totalCalls
                        ? Number((((totalCalls - handoffs) / totalCalls) * 100).toFixed(2))
                        : 0, average_call_duration: (sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.duration_count)
                        ? Math.round(sessionStats.total_duration_seconds / sessionStats.duration_count)
                        : 0, avg_confidence: (sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.confidence_count)
                        ? Number((sessionStats.confidence_score_total / sessionStats.confidence_count).toFixed(2))
                        : null, csat_count: sessionCsatCount, csat: sessionCsatCount
                        ? Number((Number((sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.csat_score_total) || 0) / sessionCsatCount).toFixed(2))
                        : null, avg_csat: sessionCsatCount
                        ? Number((Number((sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.csat_score_total) || 0) / sessionCsatCount).toFixed(2))
                        : null });
            });
            const existingAgentIds = new Set(agentBreakdown.map((item) => String(item.agent_uuid || item.id || "").trim()).filter(Boolean));
            for (const item of agentSentiments) {
                if (!existingAgentIds.has(item.agent_uuid)) {
                    const sessionStats = sessionAgentMap.get(item.agent_uuid);
                    const totalCalls = Number((sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.session_calls) || 0);
                    const handoffs = Number((sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.handoffs) || 0);
                    const sessionCsatCount = Number((sessionStats === null || sessionStats === void 0 ? void 0 : sessionStats.csat_count) || 0);
                    agentBreakdown.push(sessionStats ? Object.assign(Object.assign(Object.assign({}, sessionStats), item), { total_calls: totalCalls, calls_handled: totalCalls, handoffs, resolution_rate: totalCalls
                            ? Number((((totalCalls - handoffs) / totalCalls) * 100).toFixed(2))
                            : 0, average_call_duration: sessionStats.duration_count
                            ? Math.round(sessionStats.total_duration_seconds / sessionStats.duration_count)
                            : 0, avg_confidence: sessionStats.confidence_count
                            ? Number((sessionStats.confidence_score_total / sessionStats.confidence_count).toFixed(2))
                            : null, csat_count: sessionCsatCount, csat: sessionCsatCount
                            ? Number((Number(sessionStats.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                            : null, avg_csat: sessionCsatCount
                            ? Number((Number(sessionStats.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                            : null }) : item);
                    existingAgentIds.add(item.agent_uuid);
                }
            }
            for (const item of sessionAgentMap.values()) {
                if (!existingAgentIds.has(item.agent_uuid)) {
                    const totalCalls = Number(item.session_calls || 0);
                    const handoffs = Number(item.handoffs || 0);
                    const sessionCsatCount = Number(item.csat_count || 0);
                    agentBreakdown.push(Object.assign(Object.assign({}, item), { total_calls: totalCalls, calls_handled: totalCalls, resolution_rate: totalCalls
                            ? Number((((totalCalls - handoffs) / totalCalls) * 100).toFixed(2))
                            : 0, average_call_duration: item.duration_count
                            ? Math.round(item.total_duration_seconds / item.duration_count)
                            : 0, avg_confidence: item.confidence_count
                            ? Number((item.confidence_score_total / item.confidence_count).toFixed(2))
                            : null, csat_count: sessionCsatCount, csat: sessionCsatCount
                            ? Number((Number(item.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                            : null, avg_csat: sessionCsatCount
                            ? Number((Number(item.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                            : null }));
                    existingAgentIds.add(item.agent_uuid);
                }
            }
            const sessionCalls = liveKitAnalytics.totalSessions;
            const dailyBreakdown = [];
            for (const item of sessionDailyMap.values()) {
                if (!dailyBreakdown.some((day) => String(day.date || "").slice(0, 10) === item.date)) {
                    dailyBreakdown.push(Object.assign({ date: item.date, calls_handled: item.session_calls }, item));
                }
            }
            dailyBreakdown.sort((left, right) => String(left.date).localeCompare(String(right.date)));
            const hourBreakdown = Array.from(sessionHourMap, ([hour, calls_handled]) => ({ hour, calls_handled }))
                .sort((first, second) => first.hour - second.hour);
            const totalCalls = sessionCalls;
            const resolutionRate = totalCalls
                ? Number((((totalCalls - sessionHandoffs) / totalCalls) * 100).toFixed(2))
                : 0;
            analyticsData.agent_breakdown = agentBreakdown;
            analyticsData.daily_breakdown = dailyBreakdown;
            analyticsData.hour_of_day_breakdown = hourBreakdown;
            analyticsData.calls_handled = totalCalls;
            analyticsData.livekit_calls = sessionCalls;
            analyticsData.handoffs = sessionHandoffs;
            analyticsData.resolution_rate = resolutionRate;
            analyticsData.average_call_duration = sessionDurationCount
                ? Math.round(sessionDurationTotal / sessionDurationCount)
                : 0;
            analyticsData.confidence_count = confidenceCount;
            analyticsData.avg_confidence = confidenceCount
                ? Number((confidenceScoreTotal / confidenceCount).toFixed(2))
                : null;
            analyticsData.csat_count = csatCount;
            analyticsData.csat = csatCount
                ? Number((csatScoreTotal / csatCount).toFixed(2))
                : null;
            analyticsData.avg_csat = analyticsData.csat;
            analyticsData.outcome_breakdown = {
                resolved: sessionCalls
                    ? Math.max(0, totalCalls - sessionHandoffs)
                    : Number(analyticsData.resolved || analyticsData.resolved_calls || 0),
                live_transfer: sessionHandoffs,
                voicemail: Number(analyticsData.voicemails || analyticsData.voicemail || 0),
                missed: Number(analyticsData.missed_calls || analyticsData.missed || 0),
            };
            analyticsData.sentiment_calls = sentimentCalls;
            analyticsData.avg_sentiment = sentimentCalls
                ? Number((sentimentScoreTotal / sentimentCalls).toFixed(2))
                : 0;
            analyticsData.sentiment_counts = sentimentCounts;
            analyticsData.sentiment_buckets = ["positive", "neutral", "negative"].map((label) => ({
                label,
                count: sentimentCounts[label],
                percent: sentimentCalls ? Math.round((sentimentCounts[label] / sentimentCalls) * 100) : 0,
            }));
            analyticsData.top_user_intents = AIController.topIntentRows(liveKitAnalytics.intentCounts);
            analyticsData.conversation_topics = analyticsData.top_user_intents.map((item) => ({
                name: item.intent,
                count: item.count,
                percentage: item.percentage,
            }));
            analyticsData.sentiment_trend = Array.from(dailySentimentMap.values())
                .sort((left, right) => String(left.date).localeCompare(String(right.date)))
                .map((item) => ({
                date: item.date,
                score: item.sentiment_calls
                    ? Number((item.sentiment_score_total / item.sentiment_calls).toFixed(2))
                    : 0,
                count: item.sentiment_calls,
                sentiment_counts: item.sentiment_counts,
            }));
            return response.status(200).json(responseData);
        });
    }
    aiReceptionistUpdate(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
            try {
                const userData = req.auth;
                const { agentName, agentType, systemPrompt, firstMessage, agentVoice, agentVoiceGender, forward_call_actions, agentId, } = req.body;
                const additionalSystemPrompt = ``;
                req.body.systemPrompt = systemPrompt;
                req.body.additionalSystemPrompt = additionalSystemPrompt;
                const callbackBusinessHours = AIController.buildCallbackBusinessHours((_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.condition) === null || _a === void 0 ? void 0 : _a.operational_hours);
                const timezone = (_d = (_c = (_b = forward_call_actions.condition.operational_hours) === null || _b === void 0 ? void 0 : _b.regional) === null || _c === void 0 ? void 0 : _c.timezone) === null || _d === void 0 ? void 0 : _d.value;
                const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
                const rawDetailsToCollect = forward_call_actions.data_agent.details_to_collect;
                const detailsToCollect = Array.isArray(rawDetailsToCollect)
                    ? rawDetailsToCollect
                    : Object.keys(rawDetailsToCollect);
                const enableDataCollection = AIController.isEnabledFlag((_j = (_h = (_f = (_e = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _e === void 0 ? void 0 : _e.data_collection) !== null && _f !== void 0 ? _f : (_g = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _g === void 0 ? void 0 : _g.dataCollection) !== null && _h !== void 0 ? _h : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableDataCollection) !== null && _j !== void 0 ? _j : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enable_data_collection) && detailsToCollect.length > 0;
                const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(req.body, forward_call_actions, agentVoice);
                const shouldPublishDraft = String(((_k = req.body) === null || _k === void 0 ? void 0 : _k.status) || "").toLowerCase() === "active";
                const updateForwardCallActions = Object.assign(Object.assign({}, forward_call_actions), { languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages, receptionist_builder: Object.assign(Object.assign(Object.assign({}, ((forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.receptionist_builder) || {})), (shouldPublishDraft ? { draft: false } : {})), { voice: Object.assign(Object.assign({}, (((_l = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.receptionist_builder) === null || _l === void 0 ? void 0 : _l.voice) || {})), { language: runtimeLanguageConfig.language, languageMode: runtimeLanguageConfig.languageMode, allowedLanguages: runtimeLanguageConfig.allowedLanguages }) }) });
                req.body.language = runtimeLanguageConfig.language;
                req.body.languageMode = runtimeLanguageConfig.languageMode;
                req.body.allowedLanguages = runtimeLanguageConfig.allowedLanguages;
                const agentUpdatePayload = {
                    agentId,
                    agentName: agentName,
                    agentType: agentType,
                    agentMode: "voice",
                    firstMessage: firstMessage,
                    systemPrompt: systemPrompt,
                    additionalSystemPrompt: additionalSystemPrompt,
                    language: runtimeLanguageConfig.language,
                    languageMode: runtimeLanguageConfig.languageMode,
                    allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                    useMessageExactly: true,
                    agentVoice: agentVoice,
                    agentVoiceGender,
                    temperature: forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.temperature,
                    detailsToCollect,
                    agentAudioRecording: forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentAudioRecording,
                    agentTranscript: forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentTranscript,
                    idleReminder: (forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminder) || 15,
                    idleReminderRetry: (forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminderRetry) || 3,
                    maxSessionDuration: (forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.maxSessionDuration) || 5,
                    enableKnowledgeBase: true,
                    enableHumanHandoff: (_m = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableHumanHandoff) !== null && _m !== void 0 ? _m : true,
                    enableCallbackScheduling: (_o = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableCallbackScheduling) !== null && _o !== void 0 ? _o : true,
                    enableAppointmentScheduling: false,
                    enableDataCollection: enableDataCollection,
                    dataPostUrl: dataPostUrl,
                    callbackBusinessHours,
                    timezone: timezone,
                    callbackBusinessTimezone: timezone,
                };
                try {
                    const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "call", Object.assign(Object.assign({ agent_uuid: agentUpdatePayload === null || agentUpdatePayload === void 0 ? void 0 : agentUpdatePayload.agentId }, req.body), { forward_call_actions: updateForwardCallActions, useMessageExactly: false }));
                    yield AIController.saveWidgetRegistry(userData, savedAgent, "voice");
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: savedAgent,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiReceptionistDelete(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { agentId } = req.body;
            const userData = req.auth;
            try {
                try {
                    const agent = yield AiMongoService_1.default.findAgent(userData, "call", { uuid: agentId });
                    if (!agent) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }));
                    }
                    const linkedAgentId = (agent === null || agent === void 0 ? void 0 : agent.agent_uuid) || agentId;
                    yield AIController.deleteAgentKnowledgeBases(userData, agent);
                    yield AIController.clearReceptionistDidMappings(userData === null || userData === void 0 ? void 0 : userData.company_uuid, linkedAgentId);
                    yield AiMongoService_1.default.deleteAgent(userData, "call", agentId);
                    yield AIController.deleteWidgetRegistry(agent);
                    return (0, responseHelper_1.sendSuccess)(response, globalResponse_1.default.SUCCESS, null, 200);
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    addDidToReceptionist(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { agentId, did_uuid, forward_call_actions } = req.body;
            const userData = req.auth;
            try {
                try {
                    const agent = yield AiMongoService_1.default.findAgent(userData, "call", { uuid: agentId });
                    if (!agent) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }));
                    }
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The number must be the caller's company's. The call
                       handling in the body was written onto the number with
                       that uuid - ANY company's - so anybody signed in could
                       send another company's calls wherever they liked.
                       Another company's number is answered as one that is not
                       there (helpers/exposureStore: ownNumber). */
                    const ownNumber = yield require("../../helpers/exposureStore").ownNumber(userData, did_uuid);
                    if (!ownNumber) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: require("../../helpers/exposure").NUMBER_NOT_FOUND,
                            },
                        }));
                    }
                    // const forward_call_actions = agent?.data?.data?.result?.forward_call_actions
                    forward_call_actions.call_handling.business_hours = {
                        // "ai_forward_to": {
                        //   "type": "HANGUP",
                        //   "value": "HANGUP",
                        //   "label": "Hangup",
                        //   "name": "Hangup"
                        // },
                        label: agent === null || agent === void 0 ? void 0 : agent.agentName,
                        name: agent === null || agent === void 0 ? void 0 : agent.agentName,
                        type: "AI",
                        value: agent === null || agent === void 0 ? void 0 : agent.agent_uuid,
                    };
                    yield DIDNumber_1.default.update({
                        forward_call_actions: JSON.stringify(forward_call_actions),
                        site_uuid: (_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.did_info) === null || _a === void 0 ? void 0 : _a.site,
                    }, {
                        where: { uuid: ownNumber.uuid, company_uuid: ownNumber.company_uuid }, // Condition to match the record
                    });
                    const savedAgent = yield AiMongoService_1.default.setAgentDid(userData, agentId, ownNumber.uuid);
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: savedAgent,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    removeDidToReceptionist(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { agentId, did_uuid } = req.body;
            const userData = req.auth;
            try {
                try {
                    const agent = yield AiMongoService_1.default.findAgent(userData, "call", { uuid: agentId });
                    if (!agent) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }));
                    }
                    /*MCM_NUMBERS_ROUND3_V1*/
                    /* The caller's company's number, or none: this cleared the
                       business-hours handling of any company's number. The id
                       is plain text or it finds nothing - a list found any
                       one of its members (helpers/exposureStore: ownNumber). */
                    const findDid = yield require("../../helpers/exposureStore").ownNumber(userData, did_uuid);
                    if (!findDid) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }));
                    }
                    const forward_call_actions = JSON.parse(findDid === null || findDid === void 0 ? void 0 : findDid.forward_call_actions);
                    forward_call_actions.call_handling.business_hours = {
                        label: null,
                        name: null,
                        type: null,
                        value: null,
                    };
                    findDid.forward_call_actions =
                        JSON.stringify(forward_call_actions);
                    yield findDid.save();
                    const savedAgent = yield AiMongoService_1.default.removeAgentDid(userData, agentId, findDid.uuid);
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: savedAgent,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    static clearForwardingActionFields(action) {
        if (!action || typeof action !== "object") {
            return false;
        }
        let isUpdated = false;
        for (const key of ["type", "value", "label", "name"]) {
            if (Object.prototype.hasOwnProperty.call(action, key)) {
                action[key] = "";
                isUpdated = true;
            }
        }
        return isUpdated;
    }
    static clearReceptionistDidMappings(companyUuid, agentId) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (!companyUuid || !agentId) {
                return;
            }
            const didNumbers = yield DIDNumber_1.default.findAll({
                where: {
                    company_uuid: companyUuid,
                    [sequelize_1.Op.and]: [
                        database_1.sequelize.where(database_1.sequelize.literal(`JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value'))`), agentId),
                    ],
                },
            });
            for (const didNumber of didNumbers) {
                const rawForwardCallActions = didNumber.forward_call_actions;
                if (!rawForwardCallActions ||
                    typeof rawForwardCallActions !== "string" ||
                    !(0, utils_1.isValidJson)(rawForwardCallActions)) {
                    continue;
                }
                const forwardCallActions = JSON.parse(rawForwardCallActions);
                const businessHours = (_a = forwardCallActions === null || forwardCallActions === void 0 ? void 0 : forwardCallActions.call_handling) === null || _a === void 0 ? void 0 : _a.business_hours;
                if ((businessHours === null || businessHours === void 0 ? void 0 : businessHours.value) !== agentId) {
                    continue;
                }
                const businessHoursUpdated = AIController.clearForwardingActionFields(businessHours);
                if (!businessHoursUpdated) {
                    continue;
                }
                didNumber.forward_call_actions = JSON.stringify(forwardCallActions);
                yield didNumber.save();
            }
        });
    }
    /**AI Receptionists */
    /**AI Chat Agents */
    getSiteCrawl(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const siteUrl = `${((_a = req.body) === null || _a === void 0 ? void 0 : _a.site_url) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.siteUrl) || ((_c = req.body) === null || _c === void 0 ? void 0 : _c.url) || ""}`.trim();
            if (!siteUrl) {
                return (0, responseHelper_1.sendError)(response, "site_url is required");
            }
            try {
                const urls = yield AIController.getSiteUrls(siteUrl);
                return response
                    .status(200)
                    .json(AIController.sortCrawledUrls(urls));
            }
            catch (error) {
                return (0, responseHelper_1.sendError)(response, error.message || "AI error");
            }
        });
    }
    static getSiteUrls(siteUrl) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const normalizedSiteUrl = AIController.normalizeSiteUrl(siteUrl);
            const sitemapCandidates = yield AIController.resolveSitemapCandidates(normalizedSiteUrl);
            let notFoundDetected = false;
            for (const sitemapUrl of sitemapCandidates) {
                try {
                    const urls = yield AIController.parseSitemap(sitemapUrl, new Set());
                    if (urls.length > 0) {
                        return Array.from(new Set(urls));
                    }
                }
                catch (error) {
                    if (axios_1.default.isAxiosError(error) &&
                        [401, 403, 404].includes(Number((_a = error.response) === null || _a === void 0 ? void 0 : _a.status))) {
                        notFoundDetected = true;
                        continue;
                    }
                    console.error("AIController.getSiteCrawl error:", error);
                    throw error;
                }
            }
            if (notFoundDetected) {
                return [siteUrl];
            }
            return [siteUrl];
        });
    }
    static sortCrawledUrls(urls) {
        const collator = new Intl.Collator(undefined, {
            sensitivity: "base",
            numeric: true,
        });
        const normalizePath = (pathname) => {
            if (!pathname || pathname === "/") {
                return "/";
            }
            const trimmedPath = pathname.endsWith("/") && pathname.length > 1
                ? pathname.slice(0, -1)
                : pathname;
            const lowerPath = trimmedPath.toLowerCase();
            if (lowerPath === "/index" ||
                lowerPath === "/index.html" ||
                lowerPath === "/home") {
                return "/";
            }
            return lowerPath;
        };
        const parseSortableUrl = (rawUrl) => {
            try {
                const parsed = new URL(rawUrl);
                const normalizedPath = normalizePath(parsed.pathname);
                return {
                    origin: parsed.origin.toLowerCase(),
                    path: normalizedPath,
                    segments: normalizedPath.split("/").filter(Boolean),
                    search: parsed.search.toLowerCase(),
                    hash: parsed.hash.toLowerCase(),
                    isRoot: normalizedPath === "/",
                };
            }
            catch (error) {
                return null;
            }
        };
        return Array.from(new Set(urls.filter(Boolean)))
            .map((url) => ({ raw: url, parsed: parseSortableUrl(url) }))
            .sort((a, b) => {
            if (a.parsed && b.parsed) {
                const originCompare = collator.compare(a.parsed.origin, b.parsed.origin);
                if (originCompare !== 0) {
                    return originCompare;
                }
                if (a.parsed.isRoot !== b.parsed.isRoot) {
                    return a.parsed.isRoot ? -1 : 1;
                }
                const sharedDepth = Math.min(a.parsed.segments.length, b.parsed.segments.length);
                for (let index = 0; index < sharedDepth; index += 1) {
                    const segmentCompare = collator.compare(a.parsed.segments[index], b.parsed.segments[index]);
                    if (segmentCompare !== 0) {
                        return segmentCompare;
                    }
                }
                if (a.parsed.segments.length !== b.parsed.segments.length) {
                    return (a.parsed.segments.length - b.parsed.segments.length);
                }
                const pathCompare = collator.compare(a.parsed.path, b.parsed.path);
                if (pathCompare !== 0) {
                    return pathCompare;
                }
                const searchCompare = collator.compare(a.parsed.search, b.parsed.search);
                if (searchCompare !== 0) {
                    return searchCompare;
                }
                const hashCompare = collator.compare(a.parsed.hash, b.parsed.hash);
                if (hashCompare !== 0) {
                    return hashCompare;
                }
            }
            else if (a.parsed || b.parsed) {
                return a.parsed ? -1 : 1;
            }
            return collator.compare(a.raw.toLowerCase(), b.raw.toLowerCase());
        })
            .map(({ raw }) => raw);
    }
    static normalizeSiteUrl(siteUrl) {
        const trimmedUrl = siteUrl.trim();
        const urlWithProtocol = /^https?:\/\//i.test(trimmedUrl)
            ? trimmedUrl
            : `https://${trimmedUrl}`;
        try {
            return new URL(urlWithProtocol);
        }
        catch (error) {
            throw new Error("Invalid site_url provided");
        }
    }
    static resolveSitemapCandidates(siteUrl) {
        return __awaiter(this, void 0, void 0, function* () {
            const candidates = [];
            const addUniqueCandidate = (url) => {
                if (!candidates.includes(url)) {
                    candidates.push(url);
                }
            };
            const pathname = siteUrl.pathname || "/";
            const pathnameEndsWithXml = pathname.toLowerCase().endsWith(".xml");
            if (pathnameEndsWithXml) {
                addUniqueCandidate(siteUrl.toString());
            }
            else {
                const cleanPath = pathname.endsWith("/")
                    ? pathname.slice(0, -1)
                    : pathname;
                if (cleanPath && cleanPath !== "/") {
                    addUniqueCandidate(new URL(`${cleanPath}/sitemap.xml`, siteUrl.origin).toString());
                }
            }
            addUniqueCandidate(new URL("/sitemap.xml", siteUrl.origin).toString());
            const robotsSitemaps = yield AIController.getSitemapUrlsFromRobots(siteUrl.origin);
            for (const robotsSitemap of robotsSitemaps) {
                addUniqueCandidate(robotsSitemap);
            }
            return candidates;
        });
    }
    static getSitemapUrlsFromRobots(origin) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const robotsUrl = new URL("/robots.txt", origin).toString();
            try {
                const { data } = yield axios_1.default.get(robotsUrl, SITE_CRAWL_REQUEST_CONFIG);
                if (typeof data !== "string") {
                    return [];
                }
                const lines = data.split(/\r?\n/);
                const sitemapUrls = [];
                for (const line of lines) {
                    const match = line.match(/^\s*sitemap:\s*(\S+)\s*$/i);
                    if (!match || !match[1]) {
                        continue;
                    }
                    try {
                        sitemapUrls.push(new URL(match[1], origin).toString());
                    }
                    catch (error) {
                        continue;
                    }
                }
                return sitemapUrls;
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error) &&
                    [401, 403, 404].includes(Number((_a = error.response) === null || _a === void 0 ? void 0 : _a.status))) {
                    return [];
                }
                throw error;
            }
        });
    }
    static parseSitemap(url, visitedSitemaps) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const normalizedUrl = url.trim();
            if (!normalizedUrl || visitedSitemaps.has(normalizedUrl)) {
                return [];
            }
            visitedSitemaps.add(normalizedUrl);
            const { data } = yield axios_1.default.get(normalizedUrl, SITE_CRAWL_REQUEST_CONFIG);
            const parser = new xml2js.Parser();
            let result = null;
            try {
                result = yield parser.parseStringPromise(data);
            }
            catch (error) {
                return [];
            }
            if (result.urlset) {
                const urls = Array.isArray(result.urlset.url)
                    ? result.urlset.url
                    : [];
                return urls
                    .map((u) => { var _a; return (_a = u === null || u === void 0 ? void 0 : u.loc) === null || _a === void 0 ? void 0 : _a[0]; })
                    .filter((sitemapUrl) => Boolean(sitemapUrl));
            }
            if (result.sitemapindex) {
                const sitemaps = Array.isArray(result.sitemapindex.sitemap)
                    ? result.sitemapindex.sitemap
                    : [];
                let all = [];
                for (const sm of sitemaps) {
                    if (!((_a = sm === null || sm === void 0 ? void 0 : sm.loc) === null || _a === void 0 ? void 0 : _a[0])) {
                        continue;
                    }
                    const childSitemapUrl = new URL(sm.loc[0], normalizedUrl).toString();
                    const childUrls = yield AIController.parseSitemap(childSitemapUrl, visitedSitemaps);
                    all = all.concat(childUrls);
                }
                return all;
            }
            return [];
        });
    }
    aiChatAgentCreate(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u;
            const userData = req.auth;
            const { agentName, agentType, firstMessage, systemPrompt, language, agentVoice, widgetHeaderColor, widgetBubbleBackground, widgetBubbleTextColor, widgetIconColor, widgetSendButtonColor, widgetLoaderColor, text_uuid, url_uuid, pdf_uuid, forward_call_actions, } = req.body;
            const origin = req.headers.origin;
            const referer = req.headers.referer;
            let domain = null;
            if (origin) {
                domain = new URL(origin).hostname;
            }
            else if (referer) {
                domain = new URL(referer).hostname;
            }
            req.body.domain = domain;
            try {
                const additionalSystemPrompt = ``;
                req.body.additionalSystemPrompt = additionalSystemPrompt;
                const callbackBusinessHours = AIController.buildCallbackBusinessHours((_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.condition) === null || _a === void 0 ? void 0 : _a.operational_hours);
                const timezone = (_d = (_c = (_b = forward_call_actions.condition.operational_hours) === null || _b === void 0 ? void 0 : _b.regional) === null || _c === void 0 ? void 0 : _c.timezone) === null || _d === void 0 ? void 0 : _d.value;
                const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
                const rawDetailsToCollect = forward_call_actions.data_agent.details_to_collect;
                const detailsToCollect = Array.isArray(rawDetailsToCollect)
                    ? rawDetailsToCollect
                    : Object.keys(rawDetailsToCollect);
                const enableDataCollection = AIController.isEnabledFlag((_j = (_h = (_f = (_e = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _e === void 0 ? void 0 : _e.data_collection) !== null && _f !== void 0 ? _f : (_g = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _g === void 0 ? void 0 : _g.dataCollection) !== null && _h !== void 0 ? _h : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableDataCollection) !== null && _j !== void 0 ? _j : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enable_data_collection) && detailsToCollect.length > 0;
                const activeForwardCallActions = Object.assign(Object.assign({}, forward_call_actions), { chatbot_builder: Object.assign(Object.assign({}, ((forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.chatbot_builder) || {})), { draft: false }) });
                const RequestPayload = {
                    agentName: agentName,
                    agentType: agentType,
                    agentMode: "chat",
                    firstMessage: firstMessage,
                    systemPrompt: systemPrompt,
                    additionalSystemPrompt: additionalSystemPrompt,
                    domain: domain,
                    language: language,
                    agentVoice: agentVoice,
                    temperature: forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.temperature,
                    detailsToCollect,
                    agentAudioRecording: (_k = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentAudioRecording) !== null && _k !== void 0 ? _k : "",
                    agentTranscript: (_l = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentTranscript) !== null && _l !== void 0 ? _l : "",
                    idleReminder: (_m = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminder) !== null && _m !== void 0 ? _m : 15,
                    idleReminderRetry: (_o = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminderRetry) !== null && _o !== void 0 ? _o : 3,
                    widgetHeaderColor,
                    widgetBubbleBackground,
                    widgetBubbleTextColor,
                    widgetIconColor,
                    widgetSendButtonColor,
                    widgetLoaderColor,
                    useMessageExactly: true,
                    maxSessionDuration: (_p = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.maxSessionDuration) !== null && _p !== void 0 ? _p : 5,
                    enableKnowledgeBase: true,
                    enableHumanHandoff: (_q = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableHumanHandoff) !== null && _q !== void 0 ? _q : true,
                    enableCallbackScheduling: (_r = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableCallbackScheduling) !== null && _r !== void 0 ? _r : true,
                    enableAppointmentScheduling: false,
                    enableDataCollection: enableDataCollection,
                    dataPostUrl: dataPostUrl,
                    callbackBusinessHours,
                    timezone: timezone,
                    callbackBusinessTimezone: timezone,
                };
                try {
                    const agentId = String(((_s = req.body) === null || _s === void 0 ? void 0 : _s.agentId) || ((_t = req.body) === null || _t === void 0 ? void 0 : _t.agent_uuid) || (0, uuid_1.v4)());
                    const tenantPayload = Object.assign(Object.assign({}, req.body), { agent_uuid: agentId, integration_uuid: ((_u = req.body) === null || _u === void 0 ? void 0 : _u.integration_uuid) || "", status: "active", useMessageExactly: false, forward_call_actions: activeForwardCallActions });
                    delete tenantPayload.token;
                    const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "chat", tenantPayload);
                    yield AIController.saveWidgetRegistry(userData, savedAgent, "chat");
                    return response.status(200).json({ agentId });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
                //return super.sendError(response, error.message || "AI error");
            }
        });
    }
    extractKnowledgeReviewPdfText(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const files = (req.files || []);
            try {
                if (!files.length) {
                    throw new Error("At least one PDF file is required.");
                }
                const pdfParse = require("pdf-parse");
                const pdf = [];
                for (const file of files.slice(0, 10)) {
                    const parsed = yield pdfParse(file.buffer);
                    const text = String((parsed === null || parsed === void 0 ? void 0 : parsed.text) || "").trim();
                    if (text) {
                        pdf.push(`File: ${file.originalname}\n${text}`);
                    }
                }
                if (!pdf.length) {
                    throw new Error("No searchable text was extracted from the PDF file.");
                }
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "PDF text extracted for knowledge review",
                        pdf,
                    },
                    pdf,
                });
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
            }
        });
    }
    aiChatAgentDraftCreate(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const userData = req.auth;
            try {
                const agentId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentId) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.agent_uuid) || (0, uuid_1.v4)());
                const forwardCallActions = ((_c = req.body) === null || _c === void 0 ? void 0 : _c.forward_call_actions) || {};
                const tenantPayload = Object.assign(Object.assign({}, req.body), { agent_uuid: agentId, status: "inactive", useMessageExactly: false, forward_call_actions: Object.assign(Object.assign({}, forwardCallActions), { chatbot_builder: Object.assign(Object.assign({}, ((forwardCallActions === null || forwardCallActions === void 0 ? void 0 : forwardCallActions.chatbot_builder) || {})), { draft: true, draft_saved_at: new Date().toISOString() }) }) });
                delete tenantPayload.token;
                const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "chat", tenantPayload);
                return response.status(200).json({
                    agentId,
                    data: savedAgent,
                });
            }
            catch (error) {
                return response.status((error === null || error === void 0 ? void 0 : error.statusCode) || 500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error === null || error === void 0 ? void 0 : error.message}`,
                    },
                }));
            }
        });
    }
    aiChatAgentList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            // const {
            //     length = "25",
            //     page = "1",
            //     search = null,
            //     sort_col = "id",
            //     sort_dir = "DESC",
            //     type,
            // } = req.body as Record<string, string | undefined>;
            var _a, _b;
            // const limit = parseInt(length, 25) || 25;
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.listAgents(userData, "chat", req.body);
                const responseData = {
                    success: true,
                    data: {
                        message: "Agent List",
                        result,
                    },
                };
                const rows = ((_b = (_a = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.rows) || [];
                responseData.data.result.rows = yield AIController.attachAi360WidgetKeys(userData, rows);
                return response.status(200).json(responseData);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    agentBillingList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const userData = req.auth;
                const result = yield AiMongoService_1.default.listAgents(userData, "all", req.body);
                const responseData = {
                    success: true,
                    data: {
                        message: "Agent List",
                        result,
                    },
                };
                const resultData = responseData.data.result;
                const rows = (resultData === null || resultData === void 0 ? void 0 : resultData.rows) || [];
                const agentIds = rows
                    .map((row) => String((row === null || row === void 0 ? void 0 : row.agent_uuid) || "").trim())
                    .filter(Boolean);
                const agentUsageRows = agentIds.length
                    ? yield LiveKitAgentSession_1.default.aggregate([
                        {
                            $match: {
                                company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                                agent_id: { $in: agentIds },
                            },
                        },
                        {
                            $group: {
                                _id: "$agent_id",
                                cost_total_usd: { $sum: { $ifNull: ["$cost_total_usd", 0] } },
                                used_minutes: {
                                    $sum: {
                                        $cond: [
                                            {
                                                $and: [
                                                    { $eq: ["$channel", "call"] },
                                                    { $ne: ["$started_at", null] },
                                                    { $ne: ["$ended_at", null] },
                                                ],
                                            },
                                            {
                                                $ceil: {
                                                    $divide: [
                                                        { $subtract: ["$ended_at", "$started_at"] },
                                                        60000,
                                                    ],
                                                },
                                            },
                                            0,
                                        ],
                                    },
                                },
                                used_messages: {
                                    $sum: {
                                        $cond: [
                                            { $eq: ["$channel", "chat"] },
                                            {
                                                $size: {
                                                    $filter: {
                                                        input: { $ifNull: ["$messages", []] },
                                                        as: "message",
                                                        cond: { $eq: ["$$message.role", "assistant"] },
                                                    },
                                                },
                                            },
                                            0,
                                        ],
                                    },
                                },
                            },
                        },
                    ])
                    : [];
                const agentUsageMap = new Map(agentUsageRows.map((item) => [String((item === null || item === void 0 ? void 0 : item._id) || ""), item]));
                resultData.rows = rows.map((row) => {
                    const usage = agentUsageMap.get(String((row === null || row === void 0 ? void 0 : row.agent_uuid) || ""));
                    return {
                        agent_uuid: row === null || row === void 0 ? void 0 : row.agent_uuid,
                        agentName: row === null || row === void 0 ? void 0 : row.agentName,
                        agentType: row === null || row === void 0 ? void 0 : row.agentType,
                        channel: row === null || row === void 0 ? void 0 : row.channel,
                        cost_total_usd: Number(Number((usage === null || usage === void 0 ? void 0 : usage.cost_total_usd) || 0).toFixed(4)),
                        used_minutes: (row === null || row === void 0 ? void 0 : row.channel) === "call" ? Number((usage === null || usage === void 0 ? void 0 : usage.used_minutes) || 0) : 0,
                        used_messages: (row === null || row === void 0 ? void 0 : row.channel) === "chat" ? Number((usage === null || usage === void 0 ? void 0 : usage.used_messages) || 0) : 0,
                    };
                });
                return response.status(200).json(responseData);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiChatAgentMetrics(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const userData = req.auth;
            const companyUuid = String((userData === null || userData === void 0 ? void 0 : userData.company_uuid) || "").trim();
            const agentIds = Array.isArray((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentIds)
                ? req.body.agentIds.map((id) => String(id || "").trim()).filter(Boolean)
                : [];
            const dateFilters = ((_b = req.body) === null || _b === void 0 ? void 0 : _b.date_filters) || {};
            const from = ((_c = req.body) === null || _c === void 0 ? void 0 : _c.startDate) || dateFilters.from;
            const to = ((_d = req.body) === null || _d === void 0 ? void 0 : _d.endDate) || dateFilters.to;
            const rangeStart = String(dateFilters.range_start || "").trim();
            const rangeEnd = String(dateFilters.range_end || "").trim();
            const analyticsFrom = String(dateFilters.analytics_from || "").trim();
            const analyticsTo = String(dateFilters.analytics_to || "").trim();
            const startDate = rangeStart
                ? new Date(rangeStart)
                : from
                    ? new Date(`${from}T00:00:00.000Z`)
                    : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            const endDate = rangeEnd
                ? new Date(rangeEnd)
                : to
                    ? new Date(`${to}T23:59:59.999Z`)
                    : new Date();
            yield AIController.aggregateUnaggregatedLiveKitSessions({
                companyUuid,
                channel: "chat",
                startDate,
                endDate,
                agentIds,
            });
            const liveKitAnalytics = yield AIController.getLiveKitDailyAnalytics({
                companyUuid,
                channel: "chat",
                startDate,
                endDate,
                agentIds,
                analyticsFrom,
                analyticsTo,
            });
            const rows = Array.from(liveKitAnalytics.agentMap.values()).map((stats) => {
                const conversations = stats.conversations || 0;
                const handoffs = stats.handoffs || 0;
                const sentimentCalls = stats.sentiment_calls || 0;
                const sentimentCounts = stats.sentiment_counts || AIController.emptySentimentCounts();
                const sentimentScores = AIController.averageSentimentScores(stats.sentiment_score_totals || AIController.emptySentimentCounts(), sentimentCalls);
                const confidenceCount = stats.confidence_count || 0;
                const responseTimeCount = stats.response_time_count || 0;
                const csatCount = stats.csat_count || 0;
                const totalCostUsd = Number(stats.total_cost_usd || 0);
                return {
                    agent_uuid: stats.agent_uuid,
                    agentId: stats.agent_uuid,
                    agent_name: stats.agent_name,
                    conversations,
                    conversation_count: conversations,
                    handoffs,
                    top_faqs: AIController.topFaqRows(stats.faq_usage_counts || {}),
                    resolution_rate: conversations
                        ? Number((((conversations - handoffs) / conversations) * 100).toFixed(2))
                        : 0,
                    sentiment_calls: sentimentCalls,
                    avg_sentiment: sentimentCalls
                        ? Number((stats.sentiment_score_total / sentimentCalls).toFixed(2))
                        : 0,
                    sentiment_counts: sentimentCounts,
                    sentiment_scores: sentimentScores,
                    sentiment_label: AIController.sentimentLabelFromCounts(sentimentCounts, sentimentCalls),
                    csat_count: csatCount,
                    csat: csatCount
                        ? Number((stats.csat_score_total / csatCount).toFixed(2))
                        : null,
                    avg_csat: csatCount
                        ? Number((stats.csat_score_total / csatCount).toFixed(2))
                        : null,
                    language_counts: stats.language_counts || {},
                    language_breakdown: AIController.languageBreakdownRows(stats.language_counts || {}),
                    confidence_count: confidenceCount,
                    avg_confidence: confidenceCount
                        ? Number((stats.confidence_score_total / confidenceCount).toFixed(2))
                        : null,
                    average_response_time: responseTimeCount
                        ? Math.round(stats.response_time_total_ms / responseTimeCount)
                        : null,
                    total_cost_usd: Number(totalCostUsd.toFixed(4)),
                };
            });
            const totalSentimentCalls = liveKitAnalytics.sentimentCalls;
            const totalConfidenceCount = liveKitAnalytics.confidenceCount;
            const totalCsatCount = liveKitAnalytics.csatCount;
            const avgCsat = totalCsatCount
                ? Number((liveKitAnalytics.csatScoreTotal / totalCsatCount).toFixed(2))
                : null;
            const result = {
                rows,
                conversations: liveKitAnalytics.totalSessions,
                conversation_count: liveKitAnalytics.totalSessions,
                handoffs: liveKitAnalytics.handoffs,
                scheduled_callbacks: liveKitAnalytics.scheduledCallbacks,
                resolution_rate: liveKitAnalytics.totalSessions
                    ? Number((((liveKitAnalytics.totalSessions - liveKitAnalytics.handoffs) / liveKitAnalytics.totalSessions) * 100).toFixed(2))
                    : 0,
                sentiment_calls: totalSentimentCalls,
                avg_sentiment: totalSentimentCalls
                    ? Number((liveKitAnalytics.sentimentScoreTotal / totalSentimentCalls).toFixed(2))
                    : 0,
                sentiment_counts: liveKitAnalytics.sentimentCounts,
                sentiment_scores: AIController.averageSentimentScores(liveKitAnalytics.sentimentScoreTotals, totalSentimentCalls),
                sentiment_label: AIController.sentimentLabelFromCounts(liveKitAnalytics.sentimentCounts, totalSentimentCalls),
                csat_count: totalCsatCount,
                csat: avgCsat,
                avg_csat: avgCsat,
                language_counts: liveKitAnalytics.languageCounts,
                language_breakdown: AIController.languageBreakdownRows(liveKitAnalytics.languageCounts),
                confidence_count: totalConfidenceCount,
                avg_confidence: totalConfidenceCount
                    ? Number((liveKitAnalytics.confidenceScoreTotal / totalConfidenceCount).toFixed(2))
                    : null,
                average_response_time: liveKitAnalytics.responseTimeCount
                    ? Math.round(liveKitAnalytics.responseTimeTotalMs / liveKitAnalytics.responseTimeCount)
                    : null,
                total_cost_usd: liveKitAnalytics.totalCostUsd,
                top_user_intents: AIController.topIntentRows(liveKitAnalytics.intentCounts),
                top_faqs: AIController.topFaqRows(liveKitAnalytics.faqUsageCounts),
            };
            return response.status(200).json({
                success: true,
                data: {
                    message: "AI chat agent metrics",
                    result,
                },
            });
        });
    }
    aiChatAgentAnalytics(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            const { agentId, startDate, endDate } = req.body;
            const selectedAgentId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.agent_uuid) || agentId || "").trim();
            const viewerTimeZone = AIController.normalizeAnalyticsTimeZone((_b = req.body) === null || _b === void 0 ? void 0 : _b.timezone);
            const companyUuid = String((userData === null || userData === void 0 ? void 0 : userData.company_uuid) || "").trim();
            const analyticsStart = new Date(`${startDate}T00:00:00.000Z`);
            const analyticsEnd = new Date(`${endDate}T23:59:59.999Z`);
            yield AIController.aggregateUnaggregatedLiveKitSessions({
                companyUuid,
                channel: "chat",
                startDate: analyticsStart,
                endDate: analyticsEnd,
                agentId: selectedAgentId,
            });
            const [liveKitAnalytics, assistantReplyCounts, viewerHourMap] = yield Promise.all([
                AIController.getLiveKitDailyAnalytics({
                    companyUuid,
                    channel: "chat",
                    startDate: analyticsStart,
                    endDate: analyticsEnd,
                    agentId: selectedAgentId,
                }),
                AIController.getLiveKitAssistantReplyCounts({
                    companyUuid,
                    channel: "chat",
                    startDate: analyticsStart,
                    endDate: analyticsEnd,
                    agentId: selectedAgentId,
                }),
                AIController.getLiveKitSessionHourMap({
                    companyUuid,
                    channel: "chat",
                    startDate: analyticsStart,
                    endDate: analyticsEnd,
                    agentId: selectedAgentId,
                    timeZone: viewerTimeZone,
                }),
            ]);
            const dailyMap = new Map();
            const hourlyMap = new Map();
            const agentMap = liveKitAnalytics.agentMap;
            const sentimentCounts = liveKitAnalytics.sentimentCounts;
            const handoffs = liveKitAnalytics.handoffs;
            const scheduledCallbacks = liveKitAnalytics.scheduledCallbacks;
            const sentimentCalls = liveKitAnalytics.sentimentCalls;
            const sentimentScoreTotal = liveKitAnalytics.sentimentScoreTotal;
            const totalTokens = liveKitAnalytics.totalTokens;
            const confidenceCount = liveKitAnalytics.confidenceCount;
            const confidenceScoreTotal = liveKitAnalytics.confidenceScoreTotal;
            const csatCount = liveKitAnalytics.csatCount;
            const csatScoreTotal = liveKitAnalytics.csatScoreTotal;
            const responseTimeCount = liveKitAnalytics.responseTimeCount;
            const responseTimeTotalMs = liveKitAnalytics.responseTimeTotalMs;
            for (let cursor = new Date(analyticsStart); cursor <= analyticsEnd; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
                const date = cursor.toISOString().slice(0, 10);
                dailyMap.set(date, {
                    date,
                    volume: 0,
                    resolved: 0,
                    handoffs: 0,
                    scheduled_callbacks: 0,
                });
            }
            for (const item of liveKitAnalytics.dailyMap.values()) {
                const day = dailyMap.get(item.date) || {
                    date: item.date,
                    volume: 0,
                    resolved: 0,
                    handoffs: 0,
                    scheduled_callbacks: 0,
                };
                day.volume = item.volume;
                day.resolved = item.resolved;
                day.handoffs = item.handoffs;
                day.scheduled_callbacks = item.scheduled_callbacks;
                dailyMap.set(item.date, day);
            }
            for (const [hour, conversations] of viewerHourMap) {
                hourlyMap.set(hour, conversations);
            }
            const conversationsHandled = liveKitAnalytics.totalSessions;
            const agentBreakdown = Array.from(agentMap.values()).map((item) => {
                const sentimentLabel = item.sentiment_calls
                    ? item.sentiment_counts.positive >= item.sentiment_counts.neutral &&
                        item.sentiment_counts.positive >= item.sentiment_counts.negative
                        ? "positive"
                        : item.sentiment_counts.negative >= item.sentiment_counts.positive &&
                            item.sentiment_counts.negative >= item.sentiment_counts.neutral
                            ? "negative"
                            : "neutral"
                    : "";
                return Object.assign(Object.assign({}, item), { resolution_rate: item.conversations
                        ? Number((((item.conversations - item.handoffs) / item.conversations) * 100).toFixed(2))
                        : 0, avg_sentiment: item.sentiment_calls
                        ? Number((item.sentiment_score_total / item.sentiment_calls).toFixed(2))
                        : 0, sentiment_label: sentimentLabel, scheduled_callbacks: item.scheduled_callbacks || 0, top_faqs: AIController.topFaqRows(item.faq_usage_counts || {}), csat_count: item.csat_count, csat: item.csat_count
                        ? Number((item.csat_score_total / item.csat_count).toFixed(2))
                        : null, avg_csat: item.csat_count
                        ? Number((item.csat_score_total / item.csat_count).toFixed(2))
                        : null, language_counts: item.language_counts || {}, language_breakdown: AIController.languageBreakdownRows(item.language_counts || {}), country_counts: item.country_counts || {}, country_breakdown: AIController.countryBreakdownRows(item.country_counts || {}), avg_confidence: item.confidence_count
                        ? Number((item.confidence_score_total / item.confidence_count).toFixed(2))
                        : null, average_response_time: item.response_time_count
                        ? Math.round(item.response_time_total_ms / item.response_time_count)
                        : null });
            });
            const dailyBreakdown = Array.from(dailyMap.values()).sort((first, second) => first.date.localeCompare(second.date));
            const hourOfDayBreakdown = Array.from(hourlyMap, ([hour, conversations]) => ({
                hour,
                conversations,
            })).sort((first, second) => first.hour - second.hour);
            const sentimentTotal = sentimentCounts.positive + sentimentCounts.neutral + sentimentCounts.negative;
            const sentimentBreakdown = ["positive", "neutral", "negative"].map((sentiment) => ({
                sentiment,
                count: sentimentCounts[sentiment],
                percentage: sentimentTotal
                    ? `${Math.round((sentimentCounts[sentiment] / sentimentTotal) * 100)}%`
                    : "0%",
            }));
            const performanceRows = agentBreakdown.map((item) => ({
                agent_uuid: item.agent_uuid,
                agent_name: item.agent_name,
                conversation: item.conversations,
                average_response_time: item.average_response_time,
                handoffs: item.handoffs,
                resolution_rate: item.resolution_rate,
                avg_sentiment: item.avg_sentiment,
                sentiment_calls: item.sentiment_calls,
                sentiment_label: item.sentiment_label,
                csat_count: item.csat_count,
                csat: item.csat,
                avg_csat: item.avg_csat,
                avg_confidence: item.avg_confidence,
                confidence_count: item.confidence_count,
            }));
            const avgSentiment = sentimentCalls
                ? Number((sentimentScoreTotal / sentimentCalls).toFixed(2))
                : 0;
            const topUserIntents = AIController.topIntentRows(liveKitAnalytics.intentCounts);
            const topFaqs = AIController.topFaqRows(liveKitAnalytics.faqUsageCounts);
            const avgCsat = csatCount
                ? Number((csatScoreTotal / csatCount).toFixed(2))
                : null;
            const sentimentLabel = sentimentCalls
                ? sentimentCounts.positive >= sentimentCounts.neutral &&
                    sentimentCounts.positive >= sentimentCounts.negative
                    ? "positive"
                    : sentimentCounts.negative >= sentimentCounts.positive &&
                        sentimentCounts.negative >= sentimentCounts.neutral
                        ? "negative"
                        : "neutral"
                : "";
            const funnelPercentage = (value) => conversationsHandled ? Math.round((value / conversationsHandled) * 100) : 0;
            const handoffFunnel = [
                {
                    label: "1. Started by visitor",
                    count: conversationsHandled,
                    percentage: conversationsHandled ? 100 : 0,
                },
                {
                    label: "2. Got a confident answer",
                    count: conversationsHandled,
                    percentage: funnelPercentage(conversationsHandled),
                },
                {
                    label: "3. Resolved without handoff",
                    count: conversationsHandled - handoffs,
                    percentage: funnelPercentage(conversationsHandled - handoffs),
                },
                {
                    label: "4. Asked for human",
                    count: handoffs,
                    percentage: funnelPercentage(handoffs),
                },
                {
                    label: "5. Scheduled callback",
                    count: scheduledCallbacks,
                    percentage: funnelPercentage(scheduledCallbacks),
                },
            ];
            return response.status(200).json({
                conversations_handled: conversationsHandled,
                average_response_time: responseTimeCount
                    ? Math.round(responseTimeTotalMs / responseTimeCount)
                    : null,
                handoffs,
                scheduled_callbacks: scheduledCallbacks,
                handoff_funnel: handoffFunnel,
                resolution_rate: conversationsHandled
                    ? Number((((conversationsHandled - handoffs) / conversationsHandled) * 100).toFixed(2))
                    : 0,
                sentiment_calls: sentimentCalls,
                avg_sentiment: avgSentiment,
                sentiment_label: sentimentLabel,
                sentiment_counts: sentimentCounts,
                csat_count: csatCount,
                csat: avgCsat,
                avg_csat: avgCsat,
                language_counts: liveKitAnalytics.languageCounts,
                language_breakdown: AIController.languageBreakdownRows(liveKitAnalytics.languageCounts),
                country_counts: liveKitAnalytics.countryCounts,
                country_breakdown: AIController.countryBreakdownRows(liveKitAnalytics.countryCounts),
                confidence_count: confidenceCount,
                avg_confidence: confidenceCount
                    ? Number((confidenceScoreTotal / confidenceCount).toFixed(2))
                    : null,
                sentiment_breakdown: sentimentBreakdown,
                top_user_intents: topUserIntents,
                top_faqs: topFaqs,
                daily_breakdown: dailyBreakdown,
                channel_breakdown: conversationsHandled
                    ? [{
                            channel: "Web widget",
                            conversations: conversationsHandled,
                            percentage: "100%",
                        }]
                    : [],
                hour_of_day_breakdown: hourOfDayBreakdown,
                resolution_breakdown: dailyBreakdown.map((day) => ({
                    week: day.date,
                    conversations: day.volume,
                    resolved: day.resolved,
                    handoffs: day.handoffs,
                    scheduled_callbacks: day.scheduled_callbacks,
                    percentage: day.volume
                        ? `${Math.round((day.resolved / day.volume) * 100)}%`
                        : "0%",
                })),
                agent_breakdown: agentBreakdown,
                agent_performance_breakdown: {
                    last_7_days: performanceRows,
                    last_30_days: performanceRows,
                },
                cost_usage_breakdown: {
                    total_spend: liveKitAnalytics.totalCostUsd,
                    tokens_used: totalTokens,
                    total_reply: assistantReplyCounts.totalReply,
                    agent_breakdown: agentBreakdown.map((item) => ({
                        agent_uuid: item.agent_uuid,
                        agent_name: item.agent_name,
                        total_spend: Number(Number(item.total_cost_usd || 0).toFixed(4)),
                        tokens_used: item.tokens_used,
                        total_reply: assistantReplyCounts.agentMap.get(item.agent_uuid) || 0,
                    })),
                },
            });
        });
    }
    aiChatAgentUpdate(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2;
            const userData = req.auth;
            const { agentName, agentType, firstMessage, systemPrompt, language, agentVoice, widgetHeaderColor, widgetBubbleBackground, widgetBubbleTextColor, widgetIconColor, widgetSendButtonColor, widgetLoaderColor, agentId, allowedDomain, forward_call_actions, } = req.body;
            const origin = req.headers.origin;
            const referer = req.headers.referer;
            let domain = null;
            if (origin) {
                domain = new URL(origin).hostname;
            }
            else if (referer) {
                domain = new URL(referer).hostname;
            }
            req.body.domain = domain;
            try {
                const additionalSystemPrompt = ``;
                req.body.additionalSystemPrompt = additionalSystemPrompt;
                const callbackBusinessHours = AIController.buildCallbackBusinessHours((_a = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.condition) === null || _a === void 0 ? void 0 : _a.operational_hours);
                const timezone = (_d = (_c = (_b = forward_call_actions.condition.operational_hours) === null || _b === void 0 ? void 0 : _b.regional) === null || _c === void 0 ? void 0 : _c.timezone) === null || _d === void 0 ? void 0 : _d.value;
                const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
                const rawDetailsToCollect = forward_call_actions.data_agent.details_to_collect;
                const detailsToCollect = Array.isArray(rawDetailsToCollect)
                    ? rawDetailsToCollect
                    : Object.keys(rawDetailsToCollect);
                const enableDataCollection = AIController.isEnabledFlag((_j = (_h = (_f = (_e = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _e === void 0 ? void 0 : _e.data_collection) !== null && _f !== void 0 ? _f : (_g = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.data_agent) === null || _g === void 0 ? void 0 : _g.dataCollection) !== null && _h !== void 0 ? _h : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableDataCollection) !== null && _j !== void 0 ? _j : forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enable_data_collection) && detailsToCollect.length > 0;
                const shouldPublishDraft = String(((_k = req.body) === null || _k === void 0 ? void 0 : _k.status) || "").toLowerCase() === "active";
                const updateForwardCallActions = shouldPublishDraft
                    ? Object.assign(Object.assign({}, forward_call_actions), { chatbot_builder: Object.assign(Object.assign({}, ((forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.chatbot_builder) || {})), { draft: false }) }) : forward_call_actions;
                const agentUpdatePayload = {
                    agentId: agentId,
                    agentName: agentName,
                    agentType: agentType,
                    agentMode: "chat",
                    firstMessage: firstMessage,
                    systemPrompt: systemPrompt,
                    additionalSystemPrompt: additionalSystemPrompt,
                    language: language,
                    agentVoice: agentVoice,
                    temperature: forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.temperature,
                    detailsToCollect,
                    agentAudioRecording: (_l = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentAudioRecording) !== null && _l !== void 0 ? _l : "",
                    agentTranscript: (_m = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.agentTranscript) !== null && _m !== void 0 ? _m : "",
                    idleReminder: (_o = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminder) !== null && _o !== void 0 ? _o : 15,
                    idleReminderRetry: (_p = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.idleReminderRetry) !== null && _p !== void 0 ? _p : 3,
                    domain: domain,
                    widgetHeaderColor,
                    widgetBubbleBackground,
                    widgetBubbleTextColor,
                    widgetIconColor,
                    widgetSendButtonColor,
                    widgetLoaderColor,
                    useMessageExactly: true,
                    maxSessionDuration: (_q = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.maxSessionDuration) !== null && _q !== void 0 ? _q : 5,
                    enableKnowledgeBase: true,
                    enableHumanHandoff: (_r = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableHumanHandoff) !== null && _r !== void 0 ? _r : true,
                    enableCallbackScheduling: (_s = forward_call_actions === null || forward_call_actions === void 0 ? void 0 : forward_call_actions.enableCallbackScheduling) !== null && _s !== void 0 ? _s : true,
                    enableAppointmentScheduling: false,
                    enableDataCollection: enableDataCollection,
                    dataPostUrl: dataPostUrl,
                    callbackBusinessHours,
                    timezone: timezone,
                    callbackBusinessTimezone: timezone,
                };
                try {
                    const tenantPayload = {
                        agent_uuid: agentUpdatePayload === null || agentUpdatePayload === void 0 ? void 0 : agentUpdatePayload.agentId,
                        agentName,
                        agentType,
                        company: (_t = req.body) === null || _t === void 0 ? void 0 : _t.company,
                        role: (_u = req.body) === null || _u === void 0 ? void 0 : _u.role,
                        description: (_v = req.body) === null || _v === void 0 ? void 0 : _v.description,
                        status: (_w = req.body) === null || _w === void 0 ? void 0 : _w.status,
                        firstMessage,
                        systemPrompt,
                        additionalSystemPrompt,
                        language,
                        agentVoice,
                        useMessageExactly: false,
                        text_uuid: (_x = req.body) === null || _x === void 0 ? void 0 : _x.text_uuid,
                        url_uuid: (_y = req.body) === null || _y === void 0 ? void 0 : _y.url_uuid,
                        pdf_uuid: (_z = req.body) === null || _z === void 0 ? void 0 : _z.pdf_uuid,
                        site_uuid: (_0 = req.body) === null || _0 === void 0 ? void 0 : _0.site_uuid,
                        did_uuid: (_1 = req.body) === null || _1 === void 0 ? void 0 : _1.did_uuid,
                        forward_call_actions: updateForwardCallActions,
                        widgetHeaderColor,
                        widgetBubbleBackground,
                        widgetBubbleTextColor,
                        widgetIconColor,
                        widgetSendButtonColor,
                        widgetLoaderColor,
                        allowedDomain,
                    };
                    if (((_2 = req.body) === null || _2 === void 0 ? void 0 : _2.integration_uuid) !== undefined) {
                        tenantPayload.integration_uuid = req.body.integration_uuid;
                    }
                    const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "chat", tenantPayload);
                    yield AIController.saveWidgetRegistry(userData, savedAgent, "chat");
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: savedAgent,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiChatAgentDelete(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { agentId } = req.body;
            const userData = req.auth;
            try {
                try {
                    const agent = yield AiMongoService_1.default.findAgent(userData, "chat", { uuid: agentId });
                    if (!agent) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }));
                    }
                    yield AIController.deleteAgentKnowledgeBases(userData, agent);
                    yield AiMongoService_1.default.deleteAgent(userData, "chat", agentId);
                    yield AIController.deleteWidgetRegistry(agent);
                    return (0, responseHelper_1.sendSuccess)(response, globalResponse_1.default.SUCCESS, null, 200);
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    /**AI Chat Agents */
    /**Legacy Chat Agents */
    createAgent(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            try {
                try {
                    const agentId = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentId) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.agent_uuid) || (0, uuid_1.v4)());
                    const tenantPayload = Object.assign(Object.assign({ agent_uuid: agentId }, req.body), { useMessageExactly: false });
                    delete tenantPayload.token;
                    yield AiMongoService_1.default.createOrUpdateAgent(userData, "call", tenantPayload);
                    return response.status(200).json({ agentId });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
                //return super.sendError(response, error.message || "AI error");
            }
        });
    }
    aiAgentList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.listAgents(userData, "call", req.body);
                const responseData = {
                    success: true,
                    data: {
                        message: "Agent List",
                        result,
                    },
                };
                const rows = ((_b = (_a = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.rows) || [];
                for (const row of rows) {
                    const did_uuids = row.did_uuid;
                    const finalDids = [];
                    if (did_uuids && did_uuids.length) {
                        for (let did_uuid of did_uuids) {
                            const did_number = yield DIDNumber_1.default.findOne({
                                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's numbers only */
                                where: { uuid: did_uuid, company_uuid: require("../../helpers/exposureStore").callerCompany(userData) },
                                attributes: ["uuid", "did_number"],
                            });
                            finalDids.push(did_number);
                        }
                    }
                    row.did_uuid = finalDids;
                }
                responseData.data.result.rows = yield AIController.attachAi360WidgetKeys(userData, rows);
                return response.status(200).json(responseData);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiAgentUpdate(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            try {
                try {
                    const tenantPayload = Object.assign(Object.assign({ agent_uuid: ((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentId) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.agent_uuid) }, req.body), { useMessageExactly: false });
                    delete tenantPayload.token;
                    const savedAgent = yield AiMongoService_1.default.createOrUpdateAgent(userData, "call", tenantPayload);
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: savedAgent,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiAgentDelete(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { agentId } = req.body;
            const userData = req.auth;
            try {
                try {
                    const agent = yield AiMongoService_1.default.findAgentAnyChannel(userData, { uuid: agentId });
                    if (!agent) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }));
                    }
                    yield AIController.deleteAgentKnowledgeBases(userData, agent);
                    yield AiMongoService_1.default.deleteAgent(userData, (agent === null || agent === void 0 ? void 0 : agent.channel) === "chat" ? "chat" : "call", agentId);
                    return (0, responseHelper_1.sendSuccess)(response, globalResponse_1.default.SUCCESS, null, 200);
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiAgentStatus(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const userData = req.auth;
            const agentType = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.agentType) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.agent_type) || "").toLowerCase();
            const savedAgent = yield AiMongoService_1.default.updateStatus(userData, agentType === "chat" ? "chat" : "call", req.body);
            yield AIController.updateWidgetRegistryStatus(userData, req.body);
            return response.status(200).json({
                success: true,
                data: {
                    message: savedAgent,
                },
            });
        });
    }
    /**Legacy Chat Agents */
    aiAgentListtest(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.listAgents(userData, "call", req.body);
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Agent List",
                        result,
                    },
                });
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiAgentKnowledgeBaseList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.knowledgeBaseList(userData, req.body);
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Knowledge base list",
                        result,
                    },
                });
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiAgentKnowledgeBaseDelete(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const userData = req.auth;
            try {
                const knowledgeBaseUuid = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) ||
                    ((_b = req.body) === null || _b === void 0 ? void 0 : _b.ingestionId) ||
                    ((_c = req.body) === null || _c === void 0 ? void 0 : _c.knowledge_base_uuid) ||
                    "").trim();
                const result = yield AiMongoService_1.default.deleteKnowledgeBase(userData, Object.assign(Object.assign({}, req.body), { uuid: knowledgeBaseUuid }));
                yield (0, aiKnowledgeVectorHelper_1.deleteKnowledgeVectors)({
                    companyUuid: userData.company_uuid,
                    kbUuid: knowledgeBaseUuid,
                });
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Knowledge base deleted",
                        result,
                    },
                });
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiIntegrationList(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            try {
                try {
                    const result = yield AiMongoService_1.default.integrationList(userData, req.body);
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: "Integration list",
                            result,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiIntegrationAdd(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            try {
                const result = yield AiMongoService_1.default.addIntegration(userData, req.body);
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Integration added",
                        result,
                    },
                });
            }
            catch (error) {
                if (error instanceof AIApiService_1.AIApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
    aiIntegrationDelete(req, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const userData = req.auth;
            try {
                try {
                    const result = yield AiMongoService_1.default.deleteIntegration(userData, req.body);
                    return response.status(200).json({
                        success: true,
                        data: {
                            message: "Integration deleted",
                            result,
                        },
                    });
                }
                catch (error) {
                    if (error instanceof AIApiService_1.AIApiError) {
                        return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: error === null || error === void 0 ? void 0 : error.message,
                                service: error === null || error === void 0 ? void 0 : error.service,
                            },
                        }));
                    }
                    else {
                        return response.status(500).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: `${error === null || error === void 0 ? void 0 : error.message}`,
                            },
                        }));
                    }
                }
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "AI error");
            }
        });
    }
    aiSessionList(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const requestData = req.body || {};
            const agentId = String(requestData.agentId || requestData.agent_id || "").trim();
            const channel = String(requestData.channel || "").trim();
            const callUuid = String(requestData.callUuid || requestData.call_uuid || "").trim();
            const companyUuid = String(((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "").trim();
            const page = Math.max(1, Number(requestData.page || 1));
            const limit = Math.max(1, Math.min(200, Number(requestData.limit || 25)));
            const query = Object.assign(Object.assign(Object.assign({ company_uuid: companyUuid }, (agentId ? { agent_id: agentId } : {})), (channel === "call" || channel === "chat" ? { channel } : {})), (callUuid ? { call_uuid: callUuid } : {}));
            const [sessions, total] = yield Promise.all([
                LiveKitAgentSession_1.default.find(query)
                    .sort({ updated_at: -1 })
                    .skip((page - 1) * limit)
                    .limit(limit)
                    .lean(),
                LiveKitAgentSession_1.default.countDocuments(query),
            ]);
            const rows = sessions.map((session) => {
                var _a, _b;
                const messages = Array.isArray(session.messages) ? session.messages : [];
                const usage = Array.isArray(session.usage) ? session.usage : [];
                const startedAt = session.started_at ? new Date(session.started_at).getTime() : 0;
                const endedAt = session.ended_at
                    ? new Date(session.ended_at).getTime()
                    : session.last_event_at
                        ? new Date(session.last_event_at).getTime()
                        : 0;
                const durationMs = startedAt && endedAt ? Math.max(0, endedAt - startedAt) : 0;
                const hasStoredCost = Object.prototype.hasOwnProperty.call(session, "cost_total_usd");
                const costMetric = hasStoredCost
                    ? AIController.liveKitSessionCost(Object.assign(Object.assign({}, session), { ended_at: session.ended_at || session.last_event_at || null }))
                    : null;
                return {
                    sessionId: session.session_id,
                    callUuid: session.call_uuid || "",
                    call_uuid: session.call_uuid || "",
                    room: session.room,
                    agentId: session.agent_id,
                    agentName: session.agent_name || "",
                    agent_name: session.agent_name || "",
                    channel: session.channel,
                    callerId: session.caller_id || "",
                    caller_id: session.caller_id || "",
                    status: session.status,
                    startedAt: session.started_at,
                    endedAt: session.ended_at,
                    lastEventAt: session.last_event_at,
                    createdAt: session.started_at,
                    updatedAt: session.updated_at,
                    durationMs,
                    totalMessages: messages.length,
                    totalUserMessages: messages.filter((message) => message.role === "user").length,
                    totalBotMessages: messages.filter((message) => message.role === "assistant").length,
                    totalTokens: usage.reduce((total, item) => total + Number(item.total_tokens || 0), 0),
                    totalCostUSD: costMetric ? costMetric.totalUsd : null,
                    cost: costMetric
                        ? {
                            total: costMetric.totalUsd,
                            rate: costMetric.rateUsd,
                            unit: costMetric.unitType,
                            units: costMetric.units,
                            basis: costMetric.basis,
                            billing: costMetric.billing,
                        }
                        : null,
                    costBasis: costMetric ? costMetric.basis : "",
                    costBilling: costMetric ? costMetric.billing : null,
                    costDeductionLabel: ((_a = costMetric === null || costMetric === void 0 ? void 0 : costMetric.billing) === null || _a === void 0 ? void 0 : _a.deductionLabel) || "",
                    costUnitRateUSD: costMetric ? costMetric.rateUsd : null,
                    costUnitType: costMetric ? costMetric.unitType : "",
                    costUnits: costMetric ? costMetric.units : null,
                    averageResponseTimeMs: (_b = session.average_response_time_ms) !== null && _b !== void 0 ? _b : null,
                    responseTimeCount: session.response_time_count || 0,
                    sentimentEnabled: session.sentiment_enabled !== false,
                    sentiment: session.sentiment || null,
                    sentiment_scores: session.sentiment_scores || null,
                    summary: session.summary || "",
                    language: session.language || {},
                    csat: session.csat || {},
                    insightProvider: session.insight_provider || "",
                    insightAnalyzedAt: session.insight_analyzed_at || null,
                    insightError: session.insight_error || "",
                    intents: Array.isArray(session.intents) ? session.intents : [],
                    intentProvider: session.intent_provider || "",
                    intentAnalyzedAt: session.intent_analyzed_at || null,
                    intentError: session.intent_error || "",
                    handoff: session.handoff || null,
                    scheduledCallback: session.scheduled_callback || null,
                    dataCollection: session.data_collection || { enabled: false, fields: [] },
                    collectedData: session.collected_data || {},
                    dataCollectionStatus: session.data_collection_status || "disabled",
                    missingDataFields: session.missing_data_fields || [],
                };
            });
            return response.status(200).json({
                success: true,
                data: {
                    message: "Agent session list",
                    sessions: rows,
                    count: rows.length,
                    result: {
                        count: rows.length,
                        total,
                        totalItems: total,
                        totalPages: Math.max(1, Math.ceil(total / limit)),
                        page,
                        limit,
                        rows,
                    },
                },
            });
        });
    }
    aiSessionMessages(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const requestData = req.body || {};
            const sessionId = String(requestData.sessionId || requestData.session_id || "").trim();
            const companyUuid = String(((_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) || "").trim();
            const session = yield LiveKitAgentSession_1.default.findOne({
                session_id: sessionId,
                company_uuid: companyUuid,
            }).lean();
            if (!session) {
                return response.status(404).json({
                    success: false,
                    error: { message: "Session not found" },
                });
            }
            const collectedData = session.collected_data || {};
            const userName = String(((_b = collectedData === null || collectedData === void 0 ? void 0 : collectedData.name) === null || _b === void 0 ? void 0 : _b.value) ||
                ((_c = collectedData === null || collectedData === void 0 ? void 0 : collectedData.full_name) === null || _c === void 0 ? void 0 : _c.value) ||
                [(_d = collectedData === null || collectedData === void 0 ? void 0 : collectedData.first_name) === null || _d === void 0 ? void 0 : _d.value, (_e = collectedData === null || collectedData === void 0 ? void 0 : collectedData.last_name) === null || _e === void 0 ? void 0 : _e.value].filter(Boolean).join(" ") ||
                "").trim();
            const responseTimeByItemId = new Map();
            for (const usage of session.usage || []) {
                if (String((usage === null || usage === void 0 ? void 0 : usage.metric_type) || "").trim() !== "response_time")
                    continue;
                const itemId = String((usage === null || usage === void 0 ? void 0 : usage.label) || "").trim();
                const responseMs = Number(usage === null || usage === void 0 ? void 0 : usage.duration);
                if (itemId && Number.isFinite(responseMs) && responseMs >= 0) {
                    responseTimeByItemId.set(itemId, Math.round(responseMs));
                }
            }
            const messages = (session.messages || [])
                .slice()
                .sort((first, second) => {
                const firstAt = new Date(first.at).getTime();
                const secondAt = new Date(second.at).getTime();
                if (firstAt !== secondAt)
                    return firstAt - secondAt;
                const firstOrder = Number(first.order_ns || 0);
                const secondOrder = Number(second.order_ns || 0);
                return firstOrder - secondOrder;
            })
                .map((message) => {
                var _a;
                const role = String(message.role || "").trim();
                const itemId = String(message.item_id || "").trim();
                const responseTimeMs = role === "assistant" && itemId && responseTimeByItemId.has(itemId)
                    ? (_a = responseTimeByItemId.get(itemId)) !== null && _a !== void 0 ? _a : null
                    : null;
                return {
                    role: message.role,
                    displayName: String(message.sender_name || "").trim() || (role === "user"
                        ? userName
                            ? `${userName} (You)`
                            : "User"
                        : "Agent"),
                    data: message.text,
                    at: message.at,
                    responseTimeMs,
                };
            });
            return response.status(200).json({
                success: true,
                data: {
                    message: "Agent session messages",
                    summary: session.summary || "",
                    language: session.language || {},
                    csat: session.csat || {},
                    insightProvider: session.insight_provider || "",
                    insightAnalyzedAt: session.insight_analyzed_at || null,
                    insightError: session.insight_error || "",
                    sentiment: session.sentiment || null,
                    sentiment_scores: session.sentiment_scores || null,
                    intents: Array.isArray(session.intents) ? session.intents : [],
                    messages,
                },
                messages,
            });
        });
    }
    aiAttachMultiIngestion(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return response.status(410).send(new ResponseModel_1.ResponseModel({
                success: false,
                error: {
                    message: "Legacy AI token ingestion attach flow has been removed.",
                },
            }));
        });
    }
    aiAttachIngestion(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            return response.status(410).send(new ResponseModel_1.ResponseModel({
                success: false,
                error: {
                    message: "Legacy AI token ingestion attach flow has been removed.",
                },
            }));
        });
    }
    aiAgentAttachedList(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const { length = "25", page = "1" } = req.body;
            const limit = parseInt(length, 25) || 25;
            return (0, responseHelper_1.sendSuccess)(response, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, {
                count: 0,
                rows: [],
            }, { limit, page: parseInt(page) }), 200);
        });
    }
    aiVoiceList(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            const voices = yield AzureTtsVoice_1.default.findAll({
                where: {
                    enabled: true,
                },
                attributes: [
                    "uuid",
                    "display_name",
                    "local_name",
                    "short_name",
                    "gender",
                    "locale",
                    "voice_type",
                    [
                        (0, sequelize_1.literal)("CASE WHEN JSON_SEARCH(voice_tag_model_series, 'one', '%Multilingual%') IS NOT NULL THEN true ELSE false END"),
                        "multilingual",
                    ],
                ],
                order: [
                    ["locale", "ASC"],
                    ["display_name", "ASC"],
                ],
                raw: true,
            });
            const voiceList = voices.map((voice) => (Object.assign(Object.assign({}, voice), { multilingual: Boolean(voice === null || voice === void 0 ? void 0 : voice.multilingual) })));
            return response.status(200).json({
                success: true,
                data: {
                    message: globalResponse_1.default.SUCCESS,
                    result: voiceList,
                },
            });
        });
    }
    aiVoicePreview(req, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const short_name = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.short_name) !== null && _b !== void 0 ? _b : "").trim();
            const userData = req.auth;
            const aiDetails = yield CommonHelper_1.default.getAiDetails(userData === null || userData === void 0 ? void 0 : userData.company_uuid, userData === null || userData === void 0 ? void 0 : userData.website_uuid);
            const voiceDetails = yield AzureTtsVoice_1.default.findOne({
                where: {
                    short_name,
                    enabled: true,
                },
                attributes: ["short_name", "locale"],
                raw: true,
            });
            if (!voiceDetails) {
                const error = new Error("Voice not found or disabled");
                error.statusCode = 422;
                throw error;
            }
            const locale = String(voiceDetails.locale);
            const previewTextByLocale = {
                "en-US": "Hello, this is a preview of the voice. Please listen to this voice sample before selecting your preferred voice.",
                "hi-IN": "नमस्ते, यह आवाज़ का पूर्वावलोकन है। कृपया अपनी पसंदीदा आवाज़ चुनने से पहले यह नमूना सुनें।",
                "es-ES": "Hola, esta es una vista previa de la voz. Escucha esta muestra antes de elegir tu voz preferida.",
            };
            const text = (_c = previewTextByLocale[locale]) !== null && _c !== void 0 ? _c : previewTextByLocale["en-US"];
            const audioBuffer = yield (0, azureTtsHelper_1.synthesizeAzureTtsSpeech)({
                text,
                shortName: String(voiceDetails.short_name),
                locale: String(voiceDetails.locale),
                speechKey: aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.tts_azure_key,
                speechRegion: aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.tts_azure_region,
            });
            return response.status(200).json({
                success: true,
                data: {
                    message: "Success.",
                    result: audioBuffer.toString("base64"),
                },
            });
        });
    }
}
AIController.FAQ_SOURCE_MAX_CHARS = 60000;
AIController.MAX_REVIEW_FAQS_PER_SOURCE = 3;
AIController.knowledgeReviewJobsInProgress = new Set();
exports.default = AIController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
