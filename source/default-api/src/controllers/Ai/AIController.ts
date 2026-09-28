     
import { ResponseModel } from "@/base/ResponseModel";
import API_RESPONSE from "@/responses/globalResponse";
import { AIApiError } from "@/services/AIApiService";
import { Request, Response } from "express";
import { RoomServiceClient } from "livekit-server-sdk";
import { IAuth, IRequest } from "../../interfaces/IRequest";
import BaseController from "../BaseController";

import { sendError, sendSuccess } from "@/helpers/responseHelper";
import { paginate } from "@/utils/paginate";
import AiMongoService from "@/services/AiMongoService";
import DIDNumber from "@/models/DIDNumber";
import { sequelize } from "@/config/database";
import axios from "axios";
import { SitemapIndex, UrlSet } from "@/interfaces/IAiAgent";
import AiAgentType from "@/models/AiAgentType";
import { and, literal, Op } from "sequelize";
import { isValidJson } from "@/utils";
import { CalendarApiService } from "@/services/CalendarApiService";
import { ContactApiService } from "@/services/ContactApiService";
import { TenantApiService } from "@/services/admin/TenantApiService";
import CommonHelper from "@/helpers/CommonHelper";
import User from "@/models/User";
import Company from "@/models/Company";
import Plan from "@/models/Plan";
import { CalendarController } from "../CalendarController";
import ContactController from "../Contact/ContactController";
import AzureTtsVoice from "@/models/AzureTtsVoice";
import LiveKitAgentSession from "@/models/LiveKitAgentSession";
import LiveKitAgentDailyAnalytics from "@/models/LiveKitAgentDailyAnalytics";
import AiWidgetRegistry from "@/models/AiWidgetRegistry";
import AiKnowledgeReviewJob from "@/models/AiKnowledgeReviewJob";
import AiKnowledgeReviewSource from "@/models/AiKnowledgeReviewSource";
import { synthesizeAzureTtsSpeech } from "@/helpers/azureTtsHelper";
import { v4 as uuidv4 } from "uuid";
import {
    embedKnowledgeText,
    splitKnowledgeText,
    storeKnowledgeVector,
    searchKnowledgeVectors,
    deleteKnowledgeVectors,
    deleteKnowledgeItemVectors,
} from "@/helpers/aiKnowledgeVectorHelper";
import {
    analyzeLiveKitSessionInsights,
    defaultLiveKitSessionInsights,
} from "@/helpers/liveKitSentimentHelper";
import { SocketApiService } from "@/services/SocketApiService";
import { createHash } from "crypto";

const geoip = require("geoip-lite");
const dotenv = require("dotenv");
const xml2js = require("xml2js");

dotenv.config();

const SITE_CRAWL_REQUEST_CONFIG = {
    timeout: 15000,
    maxRedirects: 5,
    headers: {
        "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        Accept:
            "application/xml,text/xml,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    },
};

export default class AIController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

    private static readonly FAQ_SOURCE_MAX_CHARS = 60000;
    private static readonly MAX_REVIEW_FAQS_PER_SOURCE = 3;
    private static readonly knowledgeReviewJobsInProgress = new Set<string>();

    private static normalizeRuntimeDomain(value: any) {
        const rawValue = String(value || "").trim().toLowerCase();
        if (!rawValue) return "";

        try {
            const url = new URL(rawValue.includes("://") ? rawValue : `https://${rawValue}`);
            return String(url.hostname || "").replace(/\.$/, "");
        } catch {
            return "";
        }
    }

    private static async saveWidgetRegistry(
        userData: IAuth,
        agent: any,
        agentType: string,
    ) {
        const widgetKey = String(agent?.widgetKey || "").trim();
        const companyUuid = String(agent?.company_uuid || "").trim();
        const dbName = String(userData?.db_name || "").trim();
        const agentUuid = String(agent?.agent_uuid || "").trim();
        const status = String(agent?.status || "").trim().toLowerCase();

        if (!widgetKey || !companyUuid || !dbName || !agentUuid || !status) return;

        await AiWidgetRegistry.updateOne(
            { company_uuid: companyUuid, agent_uuid: agentUuid },
            {
                $set: {
                    widget_key: widgetKey,
                    company_uuid: companyUuid,
                    db_name: dbName,
                    website_uuid: userData?.website_uuid || null,
                    agent_uuid: agentUuid,
                    agent_record_uuid: agent?.uuid || null,
                    agent_type: agentType,
                    status,
                },
            },
            { upsert: true },
        );
    }

    private static async deleteWidgetRegistry(agent: any) {
        const companyUuid = String(agent?.company_uuid || "").trim();
        const widgetKey = String(agent?.widgetKey || "").trim();

        if (companyUuid && widgetKey) {
            await AiWidgetRegistry.deleteOne({
                company_uuid: companyUuid,
                widget_key: widgetKey,
            });
        }
    }

    private static async updateWidgetRegistryStatus(userData: IAuth, requestData: any) {
        const companyUuid = String(userData?.company_uuid || "").trim();
        const agentUuid = String(requestData?.agentId || "").trim();
        const status = String(requestData?.status || "").trim().toLowerCase();

        if (!companyUuid || !agentUuid || !status) return;

        await AiWidgetRegistry.updateMany(
            { company_uuid: companyUuid, agent_uuid: agentUuid },
            { $set: { status } },
        );
    }

    private static async attachAi360WidgetKeys(userData: IAuth, rows: any[] = []) {
        if (!Array.isArray(rows) || rows.length === 0) {
            return rows;
        }

        return rows;
    }

    private static parseObjectJson(value: any): Record<string, any> | null {
        if (value && typeof value === "object" && !Array.isArray(value)) {
            return value;
        }

        const rawValue = String(value ?? "").trim();
        if (!rawValue || !isValidJson(rawValue)) {
            return null;
        }

        const parsed = JSON.parse(rawValue);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    }

    private static buildCallbackBusinessHours(operationalHours: any) {
        const days =
            operationalHours?.type === "24_hours"
                ? {
                      monday: { start: "00:00", end: "23:59" },
                      tuesday: { start: "00:00", end: "23:59" },
                      wednesday: { start: "00:00", end: "23:59" },
                      thursday: { start: "00:00", end: "23:59" },
                      friday: { start: "00:00", end: "23:59" },
                      saturday: { start: "00:00", end: "23:59" },
                      sunday: { start: "00:00", end: "23:59" },
                  }
                : Object.fromEntries(
                      Object.entries(operationalHours?.value ?? {})
                          .filter(([_, d]: any) => d?.open)
                          .map(([k, d]: any) => [
                              k,
                              { start: d?.start, end: d?.end },
                          ]),
                  );

        const holidays = Array.isArray(operationalHours?.holidays)
            ? operationalHours.holidays.map((h: any) => ({
                  start: h?.from,
                  end: h?.to,
              }))
            : [];

        return { days, holidays };
    }

    private static buildLiveKitAccountKeys(providerConfig: any) {
        return {
            gemini: {
                apiKey: String(providerConfig?.llm_gemini_key || "").trim(),
            },
            azureOpenAI: {
                apiKey: String(providerConfig?.llm_azure_key || "").trim(),
                endpoint: String(providerConfig?.llm_azure_endpoint || "").trim(),
                deployment: String(providerConfig?.chat_model || "").trim(),
                embeddingDeployment: String(providerConfig?.embedding_model || "").trim(),
                apiVersion: String(providerConfig?.llm_azure_api_version || "").trim(),
            },
            azureSpeech: {
                apiKey: String(
                    providerConfig?.stt_azure_key ||
                    providerConfig?.tts_azure_key ||
                    "",
                ).trim(),
                region: String(
                    providerConfig?.stt_azure_region ||
                    providerConfig?.tts_azure_region ||
                    "",
                ).trim(),
            },
            googleSpeech: {
                credentials: String(providerConfig?.stt_google_credentials || "").trim(),
            },
            googleTTS: {
                credentials: String(providerConfig?.tts_google_credentials || "").trim(),
            },
            deepgram: {
                apiKey: String(providerConfig?.stt_deepgram_key || "").trim(),
            },
        };
    }

    public async createAccountDemo(req: Request, response: Response) {
        return response.status(410).json({
            success: false,
            message: "Legacy AI account creation has been removed.",
        });
    }

    public async createAccount(req: IRequest, response: Response) {
        return response.status(410).json({
            success: false,
            message: "Legacy AI account creation has been removed.",
        });
    }

    public async login(req: IRequest, response: Response) {
        return response.status(410).json({
            success: false,
            message: "Legacy AI login has been removed.",
        });
    }

    public async addUrl(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        const { name, url, urls } = req.body;

        try {
            const urlValues = (Array.isArray(urls) ? urls : [url])
                .map((item) => String(item || "").trim())
                .filter(Boolean)
                .slice(0, 100);

            if (!urlValues.length) {
                throw new Error("At least one URL is required.");
            }

            const knowledgeBaseUuid = uuidv4();

            const result = await AIController.createProcessingKnowledgeBase(userData, {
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
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
            //return super.sendError(response, error.message || "AI error");
        }
    }

    public async addContent(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        const { name, text, ingestionId, metadata } = req.body;

        try {
            const knowledgeBaseUuid = String(ingestionId || "").trim();
            const result = knowledgeBaseUuid
                ? await AIController.updateKnowledgeBaseRecord(userData, {
                      uuid: knowledgeBaseUuid,
                      sourceType: "text",
                      rawText: text,
                      metadata: metadata || {},
                      status: "ready",
                  })
                : await AIController.createKnowledgeBaseRecord(userData, {
                      name,
                      sourceType: "text",
                      rawText: text,
                      metadata: metadata || {},
                  });

            return response.status(200).json(result);
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
            //return super.sendError(response, error.message || "AI error");
        }
    }

    public async addPdf(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const files = (req.files || []) as Express.Multer.File[];
        const name = String(req.body?.name || "PDF Knowledge Base").trim();

        try {
            if (!files.length) {
                throw new Error("At least one PDF file is required.");
            }

            const pdfParse = require("pdf-parse");
            const parsedFiles: Array<{ name: string; text: string }> = [];

            for (const file of files.slice(0, 10)) {
                const parsed = await pdfParse(file.buffer);
                const text = String(parsed?.text || "").trim();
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

            const result = await AIController.createKnowledgeBaseRecord(userData, {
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
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
        }
    }

    public async knowledgeBase(req: IRequest, response: Response) {
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length, 25) || 25;
        const userData = req.auth as IAuth;

        try {
            const result = await AiMongoService.knowledgeBaseList(userData, {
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
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async generateKnowledgeBaseFaq(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const { crawl_url = [], url = [], text = [] } = req.body;

        try {
            const urlValues = Array.from(
                new Set(
                    [...crawl_url, ...url]
                        .map((item) => AIController.normalizeKnowledgeUrl(String(item || "")))
                        .filter(Boolean),
                ),
            );
            const sourceParts: string[] = [];

            for (const sourceUrl of urlValues) {
                const sourceText = await AIController.fetchKnowledgeUrlText(sourceUrl);
                if (sourceText) {
                    sourceParts.push(`Source: ${sourceUrl}\n${sourceText}`);
                }
            }

            text
                .map((item: any) => String(item || "").trim())
                .filter(Boolean)
                .forEach((item: string, index: number) => {
                    sourceParts.push(`Source: Custom content ${index + 1}\n${item}`);
                });

            const sourceText = sourceParts.join("\n\n").trim();
            if (!sourceText) {
                throw new Error("No content was found for FAQ generation.");
            }

            const aiDetails = await CommonHelper.getAiDetails(
                userData?.company_uuid,
                userData?.website_uuid,
            );
            const faqs = await AIController.generateFaqWithSelectedLlm(aiDetails, sourceText);

            return response.status(200).json({
                success: true,
                data: {
                    message: "Knowledge base FAQ generated",
                    faqs,
                },
            });
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }),
            );
        }
    }

    public async summarizeKnowledgeBase(req: IRequest, response: Response){
        const userData = req.auth as IAuth;
        const {
            crawl_url = [],
            url = [],
            text = [],
            pdf = [],
        } = req.body;

        try {
            const crawlUrlValues: string[] = Array.from(
                new Set(
                    crawl_url
                        .map((item: any) => AIController.normalizeKnowledgeUrl(String(item || "")))
                        .filter(Boolean),
                ),
            );
            const directUrlValues: string[] = Array.from(
                new Set(
                    url
                        .map((item: any) => AIController.normalizeKnowledgeUrl(String(item || "")))
                        .filter(Boolean),
                ),
            );
            const urlValues: string[] = Array.from(new Set([...crawlUrlValues, ...directUrlValues]));
            const sourceParts: string[] = [];

            for (const sourceUrl of urlValues) {
                const sourceText = await AIController.fetchKnowledgeUrlText(sourceUrl);
                if (sourceText) {
                    sourceParts.push(`Source: ${sourceUrl}\n${sourceText}`);
                }
            }

            text
                .map((item: any) => String(item || "").trim())
                .filter(Boolean)
                .forEach((item: string, index: number) => {
                    sourceParts.push(`Source: Custom content ${index + 1}\n${item}`);
                });

            pdf
                .map((item: any) => String(item || "").trim())
                .filter(Boolean)
                .forEach((item: string, index: number) => {
                    sourceParts.push(`Source: PDF content ${index + 1}\n${item}`);
                });

            const sourceText = sourceParts.join("\n\n").trim();
            if (!sourceText) {
                throw new Error("No content was found for summary generation.");
            }

            const aiDetails = await CommonHelper.getAiDetails(
                userData?.company_uuid,
                userData?.website_uuid,
            );
            const summaryResult = await AIController.generateSummaryWithSelectedLlm(
                aiDetails,
                sourceText,
            );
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
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }),
            );
        }
    }

    public async startKnowledgeBaseReviewJob(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            const sources = AIController.normalizeKnowledgeReviewSources(req.body);
            if (!sources.length) {
                return response.status(422).json({
                    success: false,
                    message: "At least one knowledge source is required.",
                });
            }

            const requestedReviewSessionId = String(
                req.body?.reviewSessionId || req.body?.review_session_id || "",
            ).trim();
            const reviewSessionId = (requestedReviewSessionId || uuidv4()).slice(0, 128);
            const scopedSources = sources.map((source) => ({
                ...source,
                source_hash: AIController.getKnowledgeReviewScopedSourceHash(
                    reviewSessionId,
                    source.source_hash,
                ),
            }));
            const selectionHash = AIController.getKnowledgeReviewSelectionHash(
                scopedSources,
                reviewSessionId,
            );
            const existingJob = await AiKnowledgeReviewJob.findOne({
                company_uuid: userData?.company_uuid,
                selection_hash: selectionHash,
                status: { $in: ["queued", "processing", "completed"] },
            }).sort({ created_at: -1 });

            if (existingJob) {
                AIController.queueKnowledgeReviewJob(existingJob.uuid, userData);
                const payload = await AIController.getKnowledgeReviewJobPayload(existingJob);
                return response.status(200).json(payload);
            }

            for (const source of scopedSources) {
                const existingSource = await AiKnowledgeReviewSource.findOne({
                    company_uuid: userData?.company_uuid,
                    source_hash: source.source_hash,
                });

                if (!existingSource) {
                    await AiKnowledgeReviewSource.create({
                        company_uuid: userData?.company_uuid,
                        source_hash: source.source_hash,
                        source_type: source.source_type,
                        source_value: source.source_value,
                        status: "queued",
                        documents: [],
                        faqs: [],
                    });
                }
            }

            const job = await AiKnowledgeReviewJob.create({
                company_uuid: userData?.company_uuid,
                website_uuid: userData?.website_uuid || null,
                db_name: userData?.db_name || null,
                user_uuid: userData?.uuid || null,
                selection_hash: selectionHash,
                status: "queued",
                sources: scopedSources.map((source) => ({
                    source_hash: source.source_hash,
                    source_type: source.source_type,
                    source_value: source.source_value,
                })),
            });

            AIController.queueKnowledgeReviewJob(job.uuid, userData);
            const payload = await AIController.getKnowledgeReviewJobPayload(job);
            return response.status(200).json(payload);
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }),
            );
        }
    }

    public async getKnowledgeBaseReviewJob(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const jobId = String(req.body?.jobId || req.body?.job_id || "").trim();

        try {
            const job = await AiKnowledgeReviewJob.findOne({
                uuid: jobId,
                company_uuid: userData?.company_uuid,
            });

            if (!job) {
                return response.status(404).json({
                    success: false,
                    message: "Knowledge review job not found.",
                });
            }

            AIController.queueKnowledgeReviewJob(job.uuid, userData);
            const payload = await AIController.getKnowledgeReviewJobPayload(job);
            return response.status(200).json(payload);
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }),
            );
        }
    }

    public async cleanupKnowledgeBaseReviewJobs(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const jobIds: string[] = Array.from(
            new Set(
                (Array.isArray(req.body?.jobIds) ? req.body.jobIds : [])
                    .map((item: any) => String(item || "").trim())
                    .filter(Boolean),
            ),
        );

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

            const jobs = await AiKnowledgeReviewJob.find({
                company_uuid: userData?.company_uuid,
                uuid: { $in: jobIds },
            });
            const sourceHashes = Array.from(
                new Set(
                    jobs.flatMap((job: any) =>
                        (Array.isArray(job.sources) ? job.sources : [])
                            .map((source: any) => String(source?.source_hash || "").trim())
                            .filter(Boolean),
                    ),
                ),
            );
            const deletedSources = sourceHashes.length
                ? (
                      await AiKnowledgeReviewSource.deleteMany({
                          company_uuid: userData?.company_uuid,
                          source_hash: { $in: sourceHashes },
                      })
                  ).deletedCount
                : 0;
            const deletedJobs = jobs.length
                ? (
                      await AiKnowledgeReviewJob.deleteMany({
                          company_uuid: userData?.company_uuid,
                          uuid: { $in: jobs.map((job: any) => job.uuid) },
                      })
                  ).deletedCount
                : 0;

            return response.status(200).json({
                success: true,
                data: {
                    message: "Knowledge review cleanup complete",
                    deletedJobs,
                    deletedSources,
                },
            });
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${AIController.getAiAxiosErrorMessage(error) || error.message}`,
                    },
                }),
            );
        }
    }

    public async enableDisableAiFeature(req: IRequest, response: Response) {
        return response.status(410).json({
            success: false,
            message: "Legacy AI feature toggle has been removed.",
        });
    }

    private static decodeBasicHtmlEntities(value: string): string {
        return value
            .replace(/&nbsp;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/&quot;/gi, "\"")
            .replace(/&#39;/gi, "'")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">");
    }

    private static htmlToText(html: string): string {
        return AIController.decodeBasicHtmlEntities(
            html
                .replace(/<script[\s\S]*?<\/script>/gi, " ")
                .replace(/<style[\s\S]*?<\/style>/gi, " ")
                .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
                .replace(/<[^>]+>/g, " ")
                .replace(/\s+/g, " ")
                .trim(),
        );
    }

    private static normalizeKnowledgeUrl(url: string): string {
        const trimmedUrl = String(url || "").trim();
        if (!trimmedUrl) return "";

        const withProtocol = /^https?:\/\//i.test(trimmedUrl)
            ? trimmedUrl
            : `https://${trimmedUrl}`;

        return new URL(withProtocol).toString();
    }

    private static async fetchKnowledgeUrlText(url: string): Promise<string> {
        const normalizedUrl = AIController.normalizeKnowledgeUrl(url);
        const { data } = await axios.get(normalizedUrl, {
            ...SITE_CRAWL_REQUEST_CONFIG,
            responseType: "text",
        });

        return AIController.htmlToText(String(data || ""));
    }

    private static getAiAxiosErrorMessage(error: any): string {
        const status = error?.response?.status;
        const providerMessage =
            error?.response?.data?.error?.message ||
            error?.response?.data?.message ||
            error?.message;

        return [status ? `status ${status}` : "", providerMessage || ""]
            .filter(Boolean)
            .join(": ");
    }

    private static normalizeGeminiChatModel(model: string): string {
        return String(model || "")
            .trim()
            .replace(/^google\//i, "")
            .replace(/^gemini\//i, "")
            .replace(/^models\//i, "");
    }

    private static getAzureOpenAiBaseEndpoint(endpoint: string): string {
        const trimmed = String(endpoint || "").trim().replace(/\/+$/, "");
        const openAiIndex = trimmed.indexOf("/openai/");
        return openAiIndex >= 0 ? trimmed.slice(0, openAiIndex) : trimmed;
    }

    private static normalizeAzureDeployment(model: string): string {
        return String(model || "")
            .trim()
            .replace(/^azure\//i, "")
            .replace(/^openai\//i, "");
    }

    private static extractJsonPayload(text: string, label = "AI generation"): any {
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

    private static normalizeFaqItems(payload: any): Array<{ question: string; answer: string; source: string }> {
        const rows = Array.isArray(payload?.faqs) ? payload.faqs : [];

        return rows
            .map((item: any) => ({
                question: String(item?.question || "").trim(),
                answer: String(item?.answer || "").trim(),
                source: String(item?.source || "").trim(),
            }))
            .filter((item: any) => item.question && item.answer)
            .slice(0, AIController.MAX_REVIEW_FAQS_PER_SOURCE);
    }

    private static normalizeReviewSourceFaqRows(rows: any[]) {
        return (Array.isArray(rows) ? rows : [])
            .map((item: any, index: number) => ({
                ...item,
                id: String(item?.id || `faq-${index + 1}`),
                question: String(item?.question || "").trim(),
                answer: String(item?.answer || "").trim(),
                source: String(item?.source || "").trim(),
            }))
            .filter((item: any) => item.question && item.answer)
            .slice(0, AIController.MAX_REVIEW_FAQS_PER_SOURCE);
    }

    private static normalizeSummaryItems(payload: any): {
        summary: string;
        documents: Array<{ title: string; summary: string; source: string }>;
    } {
        const documents = Array.isArray(payload?.documents) ? payload.documents : [];

        return {
            summary: String(payload?.summary || "").trim(),
            documents: documents
                .map((item: any) => ({
                    title: String(item?.title || item?.source || "Knowledge source").trim(),
                    summary: String(item?.summary || "").trim(),
                    source: String(item?.source || "").trim(),
                }))
                .filter((item: any) => item.summary),
        };
    }

    private static buildFaqPrompt(sourceText: string): string {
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

    private static buildSummaryPrompt(sourceText: string): string {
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

    private static buildKnowledgeReviewPrompt(sourceText: string): string {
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

    private static async generateSummaryWithSelectedLlm(
        aiDetails: any,
        sourceText: string,
    ): Promise<{ summary: string; documents: Array<{ title: string; summary: string; source: string }> }> {
        const provider = AIController.normalizeAiProvider(aiDetails?.llm_provider, "");
        const prompt = AIController.buildSummaryPrompt(sourceText);

        if (provider === "google") {
            const apiKey = String(aiDetails?.llm_gemini_key || "").trim();
            const model = AIController.normalizeGeminiChatModel(aiDetails?.chat_model);

            if (!apiKey || !model) {
                throw new Error("Gemini summary generation is not configured.");
            }

            const { data } = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    systemInstruction: {
                        parts: [{ text: "Return valid JSON only." }],
                    },
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.2,
                        maxOutputTokens: 4000,
                        responseMimeType: "application/json",
                    },
                },
                {
                    headers: { "content-type": "application/json" },
                    timeout: 45000,
                },
            );

            const text =
                data?.candidates?.[0]?.content?.parts
                    ?.map((part: any) => part?.text || "")
                    .join("") || "";
            const summary = AIController.normalizeSummaryItems(
                AIController.extractJsonPayload(text, "Summary generation"),
            );
            if (!summary.documents.length) throw new Error("Summary generation returned no documents.");
            return summary;
        }

        if (provider === "azure") {
            const apiKey = String(aiDetails?.llm_azure_key || "").trim();
            const endpoint = AIController.getAzureOpenAiBaseEndpoint(aiDetails?.llm_azure_endpoint);
            const deployment = AIController.normalizeAzureDeployment(aiDetails?.chat_model);
            const apiVersion = String(aiDetails?.llm_azure_api_version || "").trim();

            if (!apiKey || !endpoint || !deployment || !apiVersion) {
                throw new Error("Azure OpenAI summary generation is not configured.");
            }

            const { data } = await axios.post(
                `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
                {
                    messages: [
                        { role: "system", content: "Return valid JSON only." },
                        { role: "user", content: prompt },
                    ],
                    temperature: 0.2,
                    max_tokens: 4000,
                },
                {
                    headers: {
                        "api-key": apiKey,
                        "content-type": "application/json",
                    },
                    timeout: 45000,
                },
            );

            const summary = AIController.normalizeSummaryItems(
                AIController.extractJsonPayload(
                    data?.choices?.[0]?.message?.content || "",
                    "Summary generation",
                ),
            );
            if (!summary.documents.length) throw new Error("Summary generation returned no documents.");
            return summary;
        }

        throw new Error("Selected LLM provider is not configured for summary generation.");
    }

    private static async generateFaqWithSelectedLlm(
        aiDetails: any,
        sourceText: string,
    ): Promise<Array<{ question: string; answer: string; source: string }>> {
        const provider = AIController.normalizeAiProvider(aiDetails?.llm_provider, "");
        const prompt = AIController.buildFaqPrompt(sourceText);

        if (provider === "google") {
            const apiKey = String(aiDetails?.llm_gemini_key || "").trim();
            const model = AIController.normalizeGeminiChatModel(aiDetails?.chat_model);

            if (!apiKey || !model) {
                throw new Error("Gemini FAQ generation is not configured.");
            }

            const { data } = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    systemInstruction: {
                        parts: [{ text: "Return valid JSON only." }],
                    },
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.2,
                        maxOutputTokens: 4000,
                        responseMimeType: "application/json",
                    },
                },
                {
                    headers: { "content-type": "application/json" },
                    timeout: 45000,
                },
            );

            const text =
                data?.candidates?.[0]?.content?.parts
                    ?.map((part: any) => part?.text || "")
                    .join("") || "";
            const faqs = AIController.normalizeFaqItems(
                AIController.extractJsonPayload(text, "FAQ generation"),
            );
            if (!faqs.length) throw new Error("FAQ generation returned no questions.");
            return faqs;
        }

        if (provider === "azure") {
            const apiKey = String(aiDetails?.llm_azure_key || "").trim();
            const endpoint = AIController.getAzureOpenAiBaseEndpoint(aiDetails?.llm_azure_endpoint);
            const deployment = AIController.normalizeAzureDeployment(aiDetails?.chat_model);
            const apiVersion = String(aiDetails?.llm_azure_api_version || "").trim();

            if (!apiKey || !endpoint || !deployment || !apiVersion) {
                throw new Error("Azure OpenAI FAQ generation is not configured.");
            }

            const { data } = await axios.post(
                `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
                {
                    messages: [
                        { role: "system", content: "Return valid JSON only." },
                        { role: "user", content: prompt },
                    ],
                    temperature: 0.2,
                    max_tokens: 4000,
                },
                {
                    headers: {
                        "api-key": apiKey,
                        "content-type": "application/json",
                    },
                    timeout: 45000,
                },
            );

            const faqs = AIController.normalizeFaqItems(
                AIController.extractJsonPayload(
                    data?.choices?.[0]?.message?.content || "",
                    "FAQ generation",
                ),
            );
            if (!faqs.length) throw new Error("FAQ generation returned no questions.");
            return faqs;
        }

        throw new Error("Selected LLM provider is not configured for FAQ generation.");
    }

    private static async generateKnowledgeReviewWithSelectedLlm(
        aiDetails: any,
        sourceText: string,
    ): Promise<{
        summary: string;
        documents: Array<{ title: string; summary: string; source: string }>;
        faqs: Array<{ question: string; answer: string; source: string }>;
    }> {
        const provider = AIController.normalizeAiProvider(aiDetails?.llm_provider, "");
        const prompt = AIController.buildKnowledgeReviewPrompt(sourceText);

        if (provider === "google") {
            const apiKey = String(aiDetails?.llm_gemini_key || "").trim();
            const model = AIController.normalizeGeminiChatModel(aiDetails?.chat_model);

            if (!apiKey || !model) {
                throw new Error("Gemini knowledge review generation is not configured.");
            }

            const { data } = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    systemInstruction: {
                        parts: [{ text: "Return valid JSON only." }],
                    },
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.2,
                        maxOutputTokens: 5000,
                        responseMimeType: "application/json",
                    },
                },
                {
                    headers: { "content-type": "application/json" },
                    timeout: 45000,
                },
            );

            const text =
                data?.candidates?.[0]?.content?.parts
                    ?.map((part: any) => part?.text || "")
                    .join("") || "";
            const payload = AIController.extractJsonPayload(text, "Knowledge review generation");
            const summary = AIController.normalizeSummaryItems(payload);
            if (!summary.documents.length) {
                throw new Error("Knowledge review generation returned no documents.");
            }
            return {
                ...summary,
                faqs: AIController.normalizeFaqItems(payload),
            };
        }

        if (provider === "azure") {
            const apiKey = String(aiDetails?.llm_azure_key || "").trim();
            const endpoint = AIController.getAzureOpenAiBaseEndpoint(aiDetails?.llm_azure_endpoint);
            const deployment = AIController.normalizeAzureDeployment(aiDetails?.chat_model);
            const apiVersion = String(aiDetails?.llm_azure_api_version || "").trim();

            if (!apiKey || !endpoint || !deployment || !apiVersion) {
                throw new Error("Azure OpenAI knowledge review generation is not configured.");
            }

            const { data } = await axios.post(
                `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
                {
                    messages: [
                        { role: "system", content: "Return valid JSON only." },
                        { role: "user", content: prompt },
                    ],
                    temperature: 0.2,
                    max_tokens: 5000,
                },
                {
                    headers: {
                        "api-key": apiKey,
                        "content-type": "application/json",
                    },
                    timeout: 45000,
                },
            );

            const payload = AIController.extractJsonPayload(
                data?.choices?.[0]?.message?.content || "",
                "Knowledge review generation",
            );
            const summary = AIController.normalizeSummaryItems(payload);
            if (!summary.documents.length) {
                throw new Error("Knowledge review generation returned no documents.");
            }
            return {
                ...summary,
                faqs: AIController.normalizeFaqItems(payload),
            };
        }

        throw new Error("Selected LLM provider is not configured for knowledge review generation.");
    }

    private static normalizeKnowledgeReviewSources(body: any): Array<{
        source_type: "crawl_url" | "url" | "text" | "pdf";
        source_value: string;
        source_hash: string;
    }> {
        const sources: Array<{
            source_type: "crawl_url" | "url" | "text" | "pdf";
            source_value: string;
            source_hash: string;
        }> = [];
        const seen = new Set<string>();
        const addSource = (
            sourceType: "crawl_url" | "url" | "text" | "pdf",
            value: string,
            hashType: "url" | "text" | "pdf",
        ) => {
            const normalizedValue =
                hashType === "url"
                    ? AIController.normalizeKnowledgeUrl(value)
                    : String(value || "").trim();
            if (!normalizedValue) return;

            const sourceHash = createHash("sha256")
                .update(`${hashType}:${normalizedValue}`)
                .digest("hex");
            if (seen.has(sourceHash)) return;

            seen.add(sourceHash);
            sources.push({
                source_type: sourceType,
                source_value: normalizedValue,
                source_hash: sourceHash,
            });
        };

        (Array.isArray(body?.crawl_url) ? body.crawl_url : []).forEach((item: any) =>
            addSource("crawl_url", String(item || ""), "url"),
        );
        (Array.isArray(body?.url) ? body.url : []).forEach((item: any) =>
            addSource("url", String(item || ""), "url"),
        );
        (Array.isArray(body?.text) ? body.text : []).forEach((item: any) =>
            addSource("text", String(item || ""), "text"),
        );
        (Array.isArray(body?.pdf) ? body.pdf : []).forEach((item: any) =>
            addSource("pdf", String(item || ""), "pdf"),
        );

        return sources;
    }

    private static getKnowledgeReviewScopedSourceHash(reviewSessionId: string, sourceHash: string) {
        return createHash("sha256")
            .update(`${reviewSessionId}:${sourceHash}`)
            .digest("hex");
    }

    private static getKnowledgeReviewSelectionHash(
        sources: Array<{ source_hash: string }>,
        reviewSessionId: string,
    ): string {
        return createHash("sha256")
            .update(
                [
                    reviewSessionId,
                    ...sources.map((source) => source.source_hash).sort(),
                ].join("|"),
            )
            .digest("hex");
    }

    private static queueKnowledgeReviewJob(jobUuid: string, userData: IAuth) {
        if (!jobUuid || AIController.knowledgeReviewJobsInProgress.has(jobUuid)) return;

        setImmediate(() => {
            AIController.processKnowledgeReviewJob(jobUuid, userData).catch((error) => {
                console.error("Knowledge review job failed:", error);
            });
        });
    }

    private static async getKnowledgeReviewJobPayload(job: any) {
        const refreshedJob = await AiKnowledgeReviewJob.findOne({ uuid: job.uuid });
        if (refreshedJob) job = refreshedJob;

        const jobSources = Array.isArray(job.sources) ? job.sources : [];
        const sourceHashes = jobSources
            .map((source: any) => String(source?.source_hash || "").trim())
            .filter(Boolean);
        const sourceRows = sourceHashes.length
            ? await AiKnowledgeReviewSource.find({
                  company_uuid: job.company_uuid,
                  source_hash: { $in: sourceHashes },
              })
            : [];
        const sourceByHash = new Map(
            sourceRows.map((source: any) => [String(source.source_hash), source]),
        );
        const sources = jobSources
            .map((source: any) => sourceByHash.get(String(source?.source_hash || "")))
            .filter(Boolean)
            .map((source: any) => AIController.serializeKnowledgeReviewSource(source));
        const documents = sources.flatMap((source: any) => source.documents);
        const faqs = sources.flatMap((source: any) => source.faqs);
        const failed = sources.filter((source: any) => source.status === "failed").length;
        const completed = sources.filter((source: any) => source.status === "completed").length;
        const processing = sources.filter(
            (source: any) => source.status === "queued" || source.status === "processing",
        ).length;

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
    }

    private static serializeKnowledgeReviewSource(source: any) {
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

    private static async buildKnowledgeReviewSourceText(source: any): Promise<string> {
        const sourceType = String(source.source_type || "");
        const sourceValue = String(source.source_value || "").trim();

        if (sourceType === "crawl_url" || sourceType === "url") {
            const sourceText = await AIController.fetchKnowledgeUrlText(sourceValue);
            return sourceText ? `Source: ${sourceValue}\n${sourceText}` : "";
        }

        if (sourceType === "pdf") {
            if (/^https?:\/\//i.test(sourceValue)) {
                const { data } = await axios.get(sourceValue, {
                    ...SITE_CRAWL_REQUEST_CONFIG,
                    responseType: "arraybuffer",
                });
                const pdfParse = require("pdf-parse");
                const parsed = await pdfParse(Buffer.from(data));
                const text = String(parsed?.text || "").trim();
                return text ? `Source: PDF content\n${text}` : "";
            }

            return sourceValue ? `Source: PDF content\n${sourceValue}` : "";
        }

        return sourceValue ? `Source: Custom content\n${sourceValue}` : "";
    }

    private static async processKnowledgeReviewSource(source: any, aiDetails: any) {
        if (source.status === "completed") return;

        source.status = "processing";
        source.error = null;
        await source.save();

        try {
            const sourceText = await AIController.buildKnowledgeReviewSourceText(source);
            if (!sourceText) {
                throw new Error("No content was found for this source.");
            }

            const reviewResult = await AIController.generateKnowledgeReviewWithSelectedLlm(
                aiDetails,
                sourceText,
            );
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
            await source.save();
        } catch (error: any) {
            source.status = "failed";
            source.error = AIController.getAiAxiosErrorMessage(error) || error.message;
            await source.save();
        }
    }

    private static async processKnowledgeReviewJob(jobUuid: string, userData: IAuth) {
        if (!jobUuid || AIController.knowledgeReviewJobsInProgress.has(jobUuid)) return;

        AIController.knowledgeReviewJobsInProgress.add(jobUuid);

        try {
            const job = await AiKnowledgeReviewJob.findOne({ uuid: jobUuid });
            if (!job || job.status === "completed") return;

            job.status = "processing";
            job.error = null;
            await job.save();

            const jobSources = Array.isArray(job.sources) ? job.sources : [];
            const sourceHashes = jobSources
                .map((source: any) => String(source?.source_hash || "").trim())
                .filter(Boolean);
            const sources = sourceHashes.length
                ? await AiKnowledgeReviewSource.find({
                      company_uuid: job.company_uuid,
                      source_hash: { $in: sourceHashes },
                  })
                : [];
            const aiDetails = await CommonHelper.getAiDetails(
                userData?.company_uuid,
                userData?.website_uuid,
            );

            for (const sourceHash of sourceHashes) {
                const source = sources.find(
                    (item: any) => String(item.source_hash) === sourceHash,
                );
                if (source) {
                    await AIController.processKnowledgeReviewSource(source, aiDetails);
                }
            }

            const refreshedSources = sourceHashes.length
                ? await AiKnowledgeReviewSource.find({
                      company_uuid: job.company_uuid,
                      source_hash: { $in: sourceHashes },
                  })
                : [];
            const completed = refreshedSources.filter(
                (source: any) => source.status === "completed",
            ).length;
            const failed = refreshedSources.filter((source: any) => source.status === "failed")
                .length;
            const status = completed > 0 ? "completed" : "failed";
            const error =
                status === "failed"
                    ? refreshedSources
                          .map((source: any) => source.error)
                          .filter(Boolean)
                          .join("\n") || "Cannot generate knowledge base review."
                    : failed > 0
                      ? "Some sources could not be generated."
                      : null;

            job.status = status;
            job.error = error;
            await job.save();
        } finally {
            AIController.knowledgeReviewJobsInProgress.delete(jobUuid);
        }
    }

    private static generatedKnowledgeContentHash(value: string): string {
        return createHash("sha256").update(String(value || "")).digest("hex");
    }

    private static generatedKnowledgeItemUuid(value: any, fallback: string): string {
        const normalized = String(value || fallback || "")
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .replace(/_+/g, "_")
            .slice(0, 120);

        return normalized || fallback;
    }

    private static normalizeGeneratedKnowledgeItems(metadata: any): Array<{
        itemUuid: string;
        itemType: "summary" | "faq";
        itemLabel: string;
        sourceUrl: string;
        question: string;
        answer: string;
        content: string;
        contentHash: string;
    }> {
        if (!metadata || metadata.source !== "generated_knowledge") return [];

        const items: Array<{
            itemUuid: string;
            itemType: "summary" | "faq";
            itemLabel: string;
            sourceUrl: string;
            question: string;
            answer: string;
            content: string;
            contentHash: string;
        }> = [];

        (Array.isArray(metadata.documents) ? metadata.documents : []).forEach((document: any, index: number) => {
            const title = String(document?.title || document?.name || `Summary ${index + 1}`).trim();
            const summary = String(document?.copy || document?.summary || document?.description || document?.content || "").trim();
            const sourceUrl = String(document?.source || document?.url || "").trim();
            if (!summary) return;

            const content = [
                "Summary fallback knowledge. Use this when no FAQ answer directly matches.",
                title ? `Title: ${title}` : "",
                `Summary: ${summary}`,
                sourceUrl ? `Source: ${sourceUrl}` : "",
            ].filter(Boolean).join("\n");

            items.push({
                itemUuid: AIController.generatedKnowledgeItemUuid(
                    document?.item_uuid || document?.itemUuid || document?.id || document?.uuid,
                    `summary-${index + 1}`,
                ),
                itemType: "summary",
                itemLabel: title || sourceUrl || `Summary ${index + 1}`,
                sourceUrl,
                question: "",
                answer: summary,
                content,
                contentHash: AIController.generatedKnowledgeContentHash(content),
            });
        });

        (Array.isArray(metadata.faqs) ? metadata.faqs : []).forEach((faq: any, index: number) => {
            const question = String(faq?.question || "").trim();
            const answer = String(faq?.answer || "").trim();
            const sourceUrl = String(faq?.source || faq?.url || "").trim();
            if (!question || !answer) return;

            const content = [
                "FAQ priority knowledge. Use this first when the user question directly matches this FAQ.",
                `Q: ${question}`,
                `A: ${answer}`,
                sourceUrl ? `Source: ${sourceUrl}` : "",
            ].filter(Boolean).join("\n");

            items.push({
                itemUuid: AIController.generatedKnowledgeItemUuid(
                    faq?.item_uuid || faq?.itemUuid || faq?.id || faq?.uuid,
                    `faq-${index + 1}`,
                ),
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

    private static getExistingGeneratedChunkMetadata(chunk: any) {
        const metadata = chunk?.metadata && typeof chunk.metadata === "object" ? chunk.metadata : {};
        const itemUuid = String(metadata?.item_uuid || metadata?.itemUuid || "").trim();
        const contentHash = String(metadata?.content_hash || metadata?.contentHash || "").trim();

        return { itemUuid, contentHash, metadata };
    }

    private static async getKnowledgeChunks(userData: IAuth, knowledgeBaseUuid: string) {
        const uuid = String(knowledgeBaseUuid || "").trim();
        if (!uuid) return [];

        return AiMongoService.knowledgeChunks(userData, {
            knowledge_base_uuids: [uuid],
        });
    }

    private static async buildGeneratedKnowledgeChunks(
        userData: IAuth,
        params: {
            knowledgeBaseUuid: string;
            sourceType: "text" | "url" | "pdf" | "website";
            metadata?: Record<string, unknown>;
            existingChunks?: any[];
        },
    ) {
        const generatedItems = AIController.normalizeGeneratedKnowledgeItems(params.metadata);
        const existingChunks = Array.isArray(params.existingChunks) ? params.existingChunks : [];
        const existingItemUuids = new Set<string>();
        const nextItemUuids = new Set(generatedItems.map((item) => item.itemUuid));
        const chunkPayloads = [];

        for (const chunk of existingChunks) {
            const { itemUuid } = AIController.getExistingGeneratedChunkMetadata(chunk);
            if (itemUuid) existingItemUuids.add(itemUuid);
        }

        for (const itemUuid of existingItemUuids) {
            if (!nextItemUuids.has(itemUuid)) {
                await deleteKnowledgeItemVectors({
                    companyUuid: userData.company_uuid,
                    kbUuid: params.knowledgeBaseUuid,
                    itemUuid,
                });
            }
        }

        const aiDetails = await CommonHelper.getAiDetails(
            userData?.company_uuid,
            userData?.website_uuid,
        );

        for (const [itemIndex, item] of generatedItems.entries()) {
            const reusableChunks = existingChunks
                .filter((chunk) => {
                    const { itemUuid, contentHash } = AIController.getExistingGeneratedChunkMetadata(chunk);
                    return itemUuid === item.itemUuid && contentHash === item.contentHash && chunk?.vector_key;
                })
                .sort((first, second) => Number(first?.chunk_index || 0) - Number(second?.chunk_index || 0));

            if (reusableChunks.length) {
                reusableChunks.forEach((chunk: any, index: number) => {
                    chunkPayloads.push({
                        uuid: String(chunk.uuid || uuidv4()),
                        content: String(chunk.content || ""),
                        token_count: Number(chunk.token_count || Math.ceil(String(chunk.content || "").length / 4)),
                        embedding_status: String(chunk.embedding_status || "indexed"),
                        vector_key: String(chunk.vector_key || ""),
                        metadata: {
                            ...(chunk.metadata || {}),
                            item_index: itemIndex,
                            item_chunk_index: index,
                            item_type: item.itemType,
                            item_uuid: item.itemUuid,
                            item_label: item.itemLabel,
                            source_url: item.sourceUrl,
                            question: item.question,
                            answer: item.answer,
                            content_hash: item.contentHash,
                        },
                    });
                });
                continue;
            }

            await deleteKnowledgeItemVectors({
                companyUuid: userData.company_uuid,
                kbUuid: params.knowledgeBaseUuid,
                itemUuid: item.itemUuid,
            });

            const itemChunks = item.itemType === "faq" ? [item.content] : splitKnowledgeText(item.content);
            for (const [chunkIndex, content] of itemChunks.entries()) {
                const chunkUuid = uuidv4();
                let vector: number[] = [];
                let vectorKey: string | null = null;
                let embeddingStatus: "indexed" | "failed" = "indexed";
                let vectorError: string | null = null;

                try {
                    vector = await embedKnowledgeText(aiDetails, content);
                    vectorKey = await storeKnowledgeVector({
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
                } catch (error: any) {
                    embeddingStatus = "failed";
                    vectorError = error?.message || "Vector indexing failed";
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
    }

    private static async buildKnowledgeChunks(
        userData: IAuth,
        params: {
            knowledgeBaseUuid: string;
            sourceType: "text" | "url" | "pdf" | "website";
            rawText: string;
            sourceUrl?: string | null;
            metadata?: Record<string, unknown>;
            existingChunks?: any[];
        },
    ) {
        const generatedItems = AIController.normalizeGeneratedKnowledgeItems(params.metadata);
        if (generatedItems.length) {
            return AIController.buildGeneratedKnowledgeChunks(userData, params);
        }

        const rawText = String(params.rawText || "").trim();
        const chunks = splitKnowledgeText(rawText);

        if (!chunks.length) {
            throw new Error("No searchable text was extracted from this knowledge base.");
        }

        const aiDetails = await CommonHelper.getAiDetails(
            userData?.company_uuid,
            userData?.website_uuid,
        );
        const chunkPayloads = [];

        for (const [index, content] of chunks.entries()) {
            const chunkUuid = uuidv4();
            let vector: number[] = [];
            let vectorKey: string | null = null;
            let embeddingStatus: "indexed" | "failed" = "indexed";
            let vectorError: string | null = null;

            try {
                vector = await embedKnowledgeText(aiDetails, content);
                vectorKey = await storeKnowledgeVector({
                    companyUuid: userData.company_uuid,
                    kbUuid: params.knowledgeBaseUuid,
                    chunkUuid,
                    sourceType: params.sourceType,
                    sourceUrl: params.sourceUrl || "",
                    content,
                    vector,
                });
            } catch (error: any) {
                embeddingStatus = "failed";
                vectorError = error?.message || "Vector indexing failed";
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
    }

    private static async createProcessingKnowledgeBase(
        userData: IAuth,
        params: {
            uuid: string;
            name: string;
            sourceType: "text" | "url" | "pdf" | "website";
            sourceUrl?: string | null;
            fileName?: string | null;
            metadata?: Record<string, unknown>;
        },
    ) {
        const knowledgeBase = await AiMongoService.createKnowledgeBase(userData, {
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
    }

    private static async updateKnowledgeBaseRecord(
        userData: IAuth,
        params: {
            uuid: string;
            sourceType: "text" | "url" | "pdf" | "website";
            rawText?: string;
            sourceUrl?: string | null;
            metadata?: Record<string, unknown>;
            status: "ready" | "failed";
        },
    ) {
        const rawText = String(params.rawText || "").trim();
        const generatedItems = AIController.normalizeGeneratedKnowledgeItems(params.metadata);
        const existingChunks =
            params.status === "ready" && generatedItems.length
                ? await AIController.getKnowledgeChunks(userData, params.uuid)
                : [];

        if (!generatedItems.length || params.status !== "ready") {
            await deleteKnowledgeVectors({
                companyUuid: userData.company_uuid,
                kbUuid: params.uuid,
            });
        }

        const chunkPayloads =
            params.status === "ready"
                ? await AIController.buildKnowledgeChunks(userData, {
                      knowledgeBaseUuid: params.uuid,
                      sourceType: params.sourceType,
                      sourceUrl: params.sourceUrl,
                      rawText,
                      metadata: params.metadata,
                      existingChunks,
                  })
                : [];

        const knowledgeBase = await AiMongoService.updateKnowledgeBase(userData, {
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
    }

    private static processUrlKnowledgeBaseInBackground(
        userData: IAuth,
        params: {
            knowledgeBaseUuid: string;
            sourceUrl: string;
            urls: string[];
        },
    ) {
        setImmediate(async () => {
            const extractedParts: string[] = [];
            const failedUrls: Array<{ url: string; message: string }> = [];

            try {
                for (const urlValue of params.urls) {
                    try {
                        const normalizedUrl = AIController.normalizeKnowledgeUrl(urlValue);
                        const pageText = await AIController.fetchKnowledgeUrlText(normalizedUrl);
                        if (pageText) {
                            extractedParts.push(`Source: ${normalizedUrl}\n${pageText}`);
                        }
                    } catch (error: any) {
                        failedUrls.push({
                            url: urlValue,
                            message: error?.message || "Could not extract URL",
                        });
                    }
                }

                if (!extractedParts.length) {
                    throw new Error("Could not extract text from the provided URL.");
                }

                await AIController.updateKnowledgeBaseRecord(userData, {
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
            } catch (error: any) {
                const errorMessage = error?.message || "Knowledge base ingestion failed.";
                try {
                    await AIController.updateKnowledgeBaseRecord(userData, {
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
                } catch (updateError: any) {
                    console.error(
                        `Failed to mark knowledge base ${params.knowledgeBaseUuid} as failed: ${updateError?.message || updateError}`,
                    );
                }

                console.error(
                    `Knowledge base ${params.knowledgeBaseUuid} URL ingestion failed: ${errorMessage}`,
                );
            }
        });
    }

    private static async createKnowledgeBaseRecord(
        userData: IAuth,
        params: {
            name: string;
            sourceType: "text" | "url" | "pdf" | "website";
            rawText: string;
            sourceUrl?: string | null;
            fileName?: string | null;
            metadata?: Record<string, unknown>;
        },
    ) {
        const rawText = String(params.rawText || "").trim();
        const knowledgeBaseUuid = uuidv4();
        const chunkPayloads = await AIController.buildKnowledgeChunks(userData, {
            knowledgeBaseUuid,
            sourceType: params.sourceType,
            sourceUrl: params.sourceUrl,
            rawText,
            metadata: params.metadata,
        });

        const knowledgeBase = await AiMongoService.createKnowledgeBase(userData, {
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
    }

    private static normalizeKnowledgeBaseIds(...values: unknown[]): string[] {
        const ids: string[] = [];

        const addValue = (value: unknown) => {
            if (!value) return;

            if (Array.isArray(value)) {
                value.forEach(addValue);
                return;
            }

            if (typeof value === "string") {
                const trimmedValue = value.trim();
                if (!trimmedValue) return;

                try {
                    const parsed = JSON.parse(trimmedValue);
                    if (Array.isArray(parsed)) {
                        parsed.forEach(addValue);
                        return;
                    }
                } catch (error) {
                    // Non-JSON string, treat it as one id.
                }

                ids.push(trimmedValue);
            }
        };

        values.forEach(addValue);
        return Array.from(new Set(ids));
    }

    private static getAgentKnowledgeBaseIds(agent: any): string[] {
        return AIController.normalizeKnowledgeBaseIds(
            agent?.text_uuid,
            agent?.url_uuid,
            agent?.pdf_uuid,
        );
    }

    private static async deleteKnowledgeBaseAndVectors(
        userData: IAuth,
        knowledgeBaseUuid: string,
    ) {
        const uuid = String(knowledgeBaseUuid || "").trim();
        if (!uuid) return;

        await AiMongoService.deleteKnowledgeBase(userData, { uuid });
        await deleteKnowledgeVectors({
            companyUuid: userData.company_uuid,
            kbUuid: uuid,
        });
    }

    private static async deleteAgentKnowledgeBases(userData: IAuth, agent: any) {
        const knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(agent);
        for (const knowledgeBaseUuid of knowledgeBaseUuids) {
            await AIController.deleteKnowledgeBaseAndVectors(
                userData,
                knowledgeBaseUuid,
            );
        }
    }

    private static isLiveKitInternalRequest(req: Request): boolean {
        const expectedKey = String(process.env.PRIVATE_CALL_SECRET || "").trim();
        const providedKey = String(req.headers["x-internal-key"] || "").trim();
        return Boolean(expectedKey && providedKey && expectedKey === providedKey);
    }

    private static emptySentimentCounts(): Record<string, number> {
        return { positive: 0, neutral: 0, negative: 0 };
    }

    private static averageSentimentScores(totals: Record<string, number>, count: number): Record<string, number> {
        if (!count) return AIController.emptySentimentCounts();

        return {
            positive: Number((Number(totals?.positive || 0) / count).toFixed(2)),
            neutral: Number((Number(totals?.neutral || 0) / count).toFixed(2)),
            negative: Number((Number(totals?.negative || 0) / count).toFixed(2)),
        };
    }

    private static sentimentLabelFromCounts(counts: Record<string, number>, total: number): string {
        if (!total) return "";
        if (counts.positive >= counts.neutral && counts.positive >= counts.negative) {
            return "positive";
        }
        if (counts.negative >= counts.positive && counts.negative >= counts.neutral) {
            return "negative";
        }
        return "neutral";
    }

    private static mergeIntentCounts(target: Record<string, number>, source: Record<string, number> = {}) {
        Object.entries(source || {}).forEach(([intent, count]) => {
            const label = String(intent || "").trim();
            const value = Number(count || 0);
            if (label && value) {
                target[label] = (target[label] || 0) + value;
            }
        });
    }

    private static mergeFaqUsageCounts(target: Record<string, number>, source: Record<string, number> = {}) {
        Object.entries(source || {}).forEach(([question, count]) => {
            const label = String(question || "").trim();
            const value = Number(count || 0);
            if (label && value) {
                target[label] = (target[label] || 0) + value;
            }
        });
    }

    private static faqUsageKey(value: any): string {
        return String(value || "").trim().replace(/[.$]/g, "_").slice(0, 240);
    }

    private static mergeLanguageCounts(target: Record<string, number>, source: Record<string, number> = {}) {
        Object.entries(source || {}).forEach(([language, count]) => {
            const label = String(language || "").trim();
            const value = Number(count || 0);
            if (label && value) {
                target[label] = (target[label] || 0) + value;
            }
        });
    }

    private static mergeCountryCounts(target: Record<string, number>, source: Record<string, number> = {}) {
        Object.entries(source || {}).forEach(([country, count]) => {
            const code = String(country || "").trim().toUpperCase();
            const value = Number(count || 0);
            if (code && value) {
                target[code] = (target[code] || 0) + value;
            }
        });
    }

    private static normalizeIpAddress(value: any): string {
        return String(value || "")
            .split(",")[0]
            .trim()
            .replace(/^::ffff:/, "");
    }

    private static countryNameFromCode(countryCode: any): string {
        const code = String(countryCode || "").trim().toUpperCase();
        if (!code || code === "XX") return "";
        try {
            const displayNames = new (Intl as any).DisplayNames(["en"], { type: "region" });
            return String(displayNames.of(code) || code).trim();
        } catch (error) {
            return code;
        }
    }

    private static lookupCountryFromIp(ipAddress: any) {
        const ip = AIController.normalizeIpAddress(ipAddress);
        if (!ip) return { countryCode: "", countryName: "" };
        const result = geoip.lookup(ip);
        const countryCode = String(result?.country || "").trim().toUpperCase();
        return {
            countryCode,
            countryName: AIController.countryNameFromCode(countryCode),
        };
    }

    private static liveKitSessionIntentLabels(session: any): string[] {
        return (Array.isArray(session?.intents) ? session.intents : [])
            .map((item: any) => item?.intent_label)
            .map((label: any) => String(label || "").trim())
            .filter((label: string, index: number, labels: string[]) => Boolean(label) && labels.indexOf(label) === index);
    }

    private static liveKitSessionFaqLabels(session: any): string[] {
        return (Array.isArray(session?.faq_usage) ? session.faq_usage : [])
            .map((item: any) => AIController.faqUsageKey(item?.question))
            .filter((label: string) => Boolean(label));
    }

    private static liveKitSessionLanguageLabel(session: any): string {
        const language = session?.language || {};
        return String(language?.name || language?.code || "").trim();
    }

    private static liveKitSessionCountryCode(session: any): string {
        const code = String(session?.country_code || "").trim().toUpperCase();
        return code === "XX" ? "" : code;
    }

    private static liveKitCsatMetric(session: any): number | null {
        const score = Number(session?.csat?.score);
        if (!Number.isFinite(score) || score < 1 || score > 5) {
            return null;
        }
        return score;
    }

    private static topIntentRows(intentCounts: Record<string, number> = {}, limit = 5) {
        const rows = Object.entries(intentCounts)
            .filter(([intent]) => String(intent || "").trim().toLowerCase() !== "other")
            .map(([intent, count]) => ({
                intent,
                count: Number(count || 0),
            }))
            .filter((item) => item.count > 0);
        const total = rows.reduce((sum, item) => sum + item.count, 0);

        return rows
            .map((item) => ({
                ...item,
                percentage: total ? `${Math.round((item.count / total) * 100)}%` : "0%",
            }))
            .sort((first, second) => second.count - first.count)
            .slice(0, limit);
    }

    private static topFaqRows(faqCounts: Record<string, number> = {}, limit = 5) {
        const rows = Object.entries(faqCounts)
            .map(([question, count]) => ({
                question,
                count: Number(count || 0),
            }))
            .filter((item) => item.question && item.count > 0);
        const total = rows.reduce((sum, item) => sum + item.count, 0);

        return rows
            .map((item) => ({
                ...item,
                percentage: total ? `${Math.round((item.count / total) * 100)}%` : "0%",
            }))
            .sort((first, second) => second.count - first.count)
            .slice(0, limit);
    }

    private static languageBreakdownRows(languageCounts: Record<string, number> = {}) {
        const rows = Object.entries(languageCounts)
            .map(([language, count]) => ({
                language,
                count: Number(count || 0),
            }))
            .filter((item) => item.language && item.count > 0);
        const total = rows.reduce((sum, item) => sum + item.count, 0);

        return rows
            .map((item) => ({
                ...item,
                percentage: total ? `${Math.round((item.count / total) * 100)}%` : "0%",
            }))
            .sort((first, second) => second.count - first.count);
    }

    private static countryBreakdownRows(countryCounts: Record<string, number> = {}) {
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
            .map((item) => ({
                ...item,
                percentage: total ? `${Math.round((item.conversations / total) * 100)}%` : "0%",
            }))
            .sort((first, second) => second.conversations - first.conversations);
    }

    private static liveKitAnalyticsDate(value: any): string {
        return (value instanceof Date ? value : new Date(value)).toISOString().slice(0, 10);
    }

    private static normalizeAnalyticsTimeZone(value: any): string {
        const timeZone = String(value || "").trim();
        if (!timeZone) {
            return "UTC";
        }

        try {
            new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
            return timeZone;
        } catch (error) {
            return "UTC";
        }
    }

    private static async getLiveKitSessionHourMap({
        companyUuid,
        channel,
        startDate,
        endDate,
        agentIds = [],
        agentId = "",
        timeZone = "UTC",
    }: any) {
        const match: any = { company_uuid: companyUuid, channel, status: "ended" };
        if (startDate && endDate) {
            match.started_at = { $gte: startDate, $lte: endDate };
        }
        if (agentId) {
            match.agent_id = agentId;
        } else if (agentIds.length) {
            match.agent_id = { $in: agentIds };
        }

        const rows = await LiveKitAgentSession.aggregate([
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

        return new Map<number, number>(
            rows
                .map((row: any) => [Number(row._id), Number(row.conversations || 0)] as [number, number])
                .filter(([hour, count]) => Number.isFinite(hour) && count > 0),
        );
    }

    private static liveKitDurationSeconds(session: any): number {
        const startedAt = session?.started_at ? new Date(session.started_at).getTime() : 0;
        const endedAt = session?.ended_at ? new Date(session.ended_at).getTime() : 0;
        return startedAt && endedAt
            ? Math.round(Math.max(0, endedAt - startedAt) / 1000)
            : 0;
    }

    private static liveKitDurationLabel(durationSeconds: number): string {
        const seconds = Math.max(0, Math.round(durationSeconds));
        const minutes = Math.floor(seconds / 60);
        return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
    }

    private static liveKitSessionCost(session: any = {}) {
        const channel = String(session?.channel || "").trim() === "chat" ? "chat" : "call";
        const storedTotal = Number(session?.cost_total_usd);
        const storedUnits = Number(session?.cost_units);
        const freeUnits = Math.max(0, Number(session?.cost_free_units || 0));
        const paidUnits = Math.max(0, Number(session?.cost_paid_units || 0));
        const hasBillingBreakdown =
            Object.prototype.hasOwnProperty.call(session, "cost_free_units") ||
            Object.prototype.hasOwnProperty.call(session, "cost_paid_units");

        if (channel === "chat") {
            const rateUsd = Number(session?.cost_unit_rate_usd || 0);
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
            const rateUsd = Number(session?.cost_unit_rate_usd || 0);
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

    private static liveKitBillableCallMinutes(session: any, endedAt: Date): number {
        const startedAt = session?.started_at ? new Date(session.started_at).getTime() : 0;
        const ended = endedAt ? endedAt.getTime() : 0;
        if (!startedAt || !ended || ended <= startedAt) {
            return 0;
        }
        return Math.max(1, Math.ceil((ended - startedAt) / 60000));
    }

    private static async billLiveKitEndedCall({
        sessionId,
        agentId,
        companyUuid,
        endedAt,
    }: {
        sessionId: string;
        agentId: string;
        companyUuid: string;
        endedAt: Date;
    }) {
        const reservedSession = await LiveKitAgentSession.findOneAndUpdate(
            {
                session_id: sessionId,
                agent_id: agentId,
                company_uuid: companyUuid,
                channel: "call",
                call_billing_status: { $nin: ["charging", "charged"] },
            },
            {
                $set: {
                    call_billing_status: "charging",
                    call_billing_error: "",
                },
            },
            { returnDocument: "after" },
        ).lean();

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
            await LiveKitAgentSession.updateOne(
                { session_id: sessionId },
                {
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
                },
            );
            return costMetric;
        }

        try {
            const chargeResult: any = await sequelize.transaction(async (transaction) => {
                const company: any = await Company.findOne({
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
                const plan: any = await Plan.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "ai_call_rate"],
                    transaction,
                });
                const rateUsd = Math.max(0, Number(plan?.ai_call_rate || 0));
                const chargedAmount = Number((paidMinutes * rateUsd).toFixed(4));
                const balance = Number(company.amount || 0);
                const nextBalance = Number((balance - chargedAmount).toFixed(3));

                await company.update(
                    {
                        ai_call_free_minutes: freeMinutes - freeMinutesUsed,
                        amount: nextBalance,
                    },
                    { transaction },
                );

                return {
                    billableMinutes,
                    freeMinutesUsed,
                    paidMinutes,
                    chargedAmount,
                    rateUsd,
                    remainingFreeMinutes: freeMinutes - freeMinutesUsed,
                    remainingBalance: nextBalance,
                };
            });

            const costMetric = {
                totalUsd: chargeResult.chargedAmount,
                rateUsd: chargeResult.rateUsd,
                units: chargeResult.billableMinutes,
                unitType: "minute",
                basis: `${chargeResult.billableMinutes} ${chargeResult.billableMinutes === 1 ? "minute" : "minutes"} @ $${Number(chargeResult.rateUsd || 0).toFixed(3)}/min`,
            };

            await LiveKitAgentSession.updateOne(
                { session_id: sessionId },
                {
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
                },
            );

            return costMetric;
        } catch (error: any) {
            await LiveKitAgentSession.updateOne(
                { session_id: sessionId },
                {
                    $set: {
                        call_billing_status: "failed",
                        call_billing_error: String(error?.message || "Call billing failed").slice(0, 1000),
                    },
                },
            );
            return null;
        }
    }

    private static liveKitResponseTimeMetric(session: any = {}) {
        let totalMs = 0;
        let count = 0;

        for (const usage of session?.usage || []) {
            if (String(usage?.metric_type || "").trim() !== "response_time") continue;
            const responseMs = Number(usage?.duration);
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

    private static liveKitSentimentMetric(session: any) {
        const scores = session?.sentiment_scores || {};
        const positive = Number(scores.positive || 0);
        const neutral = Number(scores.neutral || 0);
        const negative = Number(scores.negative || 0);
        const hasScores = positive || neutral || negative;
        const sentiment = String(session?.sentiment || "").trim().toLowerCase();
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

    private static async aggregateLiveKitEndedSession(sessionId: string, aggregatedAt = new Date()) {
        const session = await LiveKitAgentSession.findOneAndUpdate(
            {
                session_id: sessionId,
                status: "ended",
                $or: [
                    { analytics_aggregated_at: { $exists: false } },
                    { analytics_aggregated_at: null },
                ],
            },
            { $set: { analytics_aggregated_at: aggregatedAt } },
            { returnDocument: "after" },
        ).lean();

        if (!session) {
            return;
        }

        try {
            const companyUuid = String(session.company_uuid || "").trim();
            const agentId = String(session.agent_id || "").trim();
            const channel: "chat" | "call" =
                String(session.channel || "").trim() === "chat" ? "chat" : "call";
            const startedAt = session.started_at ? new Date(session.started_at) : null;

            if (!companyUuid || !agentId || !startedAt) {
                await LiveKitAgentSession.updateOne(
                    { session_id: sessionId },
                    { $set: { analytics_aggregated_at: null } },
                );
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
            const inc: Record<string, number> = {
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
                inc.total_tokens += Number(usage?.total_tokens || 0);
            }

            for (const confidenceItem of session.confidence_scores || []) {
                const confidence = Number(confidenceItem?.confidence);
                if (!Number.isFinite(confidence)) continue;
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

            const sessionUpdate: Record<string, any> = {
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

            await LiveKitAgentSession.updateOne(
                { session_id: sessionId },
                { $set: sessionUpdate },
            );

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
                await LiveKitAgentDailyAnalytics.updateOne(filter, dailyUpdate, { upsert: true });
            } catch (error: any) {
                if (error?.code !== 11000) {
                    throw error;
                }
                await LiveKitAgentDailyAnalytics.updateOne(filter, dailyUpdate);
            }
        } catch (error) {
            await LiveKitAgentSession.updateOne(
                { session_id: sessionId },
                { $set: { analytics_aggregated_at: null } },
            );
            throw error;
        }
    }

    private static async aggregateUnaggregatedLiveKitSessions({
        companyUuid,
        channel,
        startDate,
        endDate,
        agentIds = [],
        agentId = "",
    }: any) {
        const query: any = {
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
        } else if (agentIds.length) {
            query.agent_id = { $in: agentIds };
        }

        const sessions = await LiveKitAgentSession.find(query)
            .select({ session_id: 1 })
            .lean();

        for (const session of sessions as any[]) {
            await AIController.aggregateLiveKitEndedSession(String(session.session_id || "").trim());
        }
    }

    private static async getLiveKitDailyAnalytics({
        companyUuid,
        channel,
        startDate,
        endDate,
        analyticsFrom = "",
        analyticsTo = "",
        agentIds = [],
        agentId = "",
    }: any) {
        const query: any = { company_uuid: companyUuid, channel };
        if (startDate && endDate) {
            query.date = {
                $gte: analyticsFrom || AIController.liveKitAnalyticsDate(startDate),
                $lte: analyticsTo || AIController.liveKitAnalyticsDate(endDate),
            };
        }
        if (agentId) {
            query.agent_id = agentId;
        } else if (agentIds.length) {
            query.agent_id = { $in: agentIds };
        }

        const rows = await LiveKitAgentDailyAnalytics.find(query).lean();
        const agentMap = new Map<string, any>();
        const dailyMap = new Map<string, any>();
        const hourMap = new Map<number, number>();
        const sentimentCounts = AIController.emptySentimentCounts();
        const sentimentScoreTotals = AIController.emptySentimentCounts();
        const intentCounts: Record<string, number> = {};
        const faqUsageCounts: Record<string, number> = {};
        const languageCounts: Record<string, number> = {};
        const countryCounts: Record<string, number> = {};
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

        for (const row of rows as any[]) {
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
            const rowSentimentScoreTotals = {
                ...AIController.emptySentimentCounts(),
                ...(row.sentiment_score_totals || {}),
            };
            const rowCsatCount = Number(row.csat_count || 0);
            const rowCsatScoreTotal = Number(row.csat_score_total || 0);
            const rowConfidenceCount = Number(row.confidence_count || 0);
            const rowConfidenceScoreTotal = Number(row.confidence_score_total || 0);
            const rowResponseTimeTotalMs = Number(row.response_time_total_ms || 0);
            const rowResponseTimeCount = Number(row.response_time_count || 0);
            const rowTotalTokens = Number(row.total_tokens || 0);
            const rowTotalCostUsd = Number(row.total_cost_usd || 0);
            const rowSentimentCounts = {
                ...AIController.emptySentimentCounts(),
                ...(row.sentiment_counts || {}),
            };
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
    }

    private static async getLiveKitAssistantReplyCounts({
        companyUuid,
        channel,
        startDate,
        endDate,
        agentIds = [],
        agentId = "",
    }: any) {
        const match: any = { company_uuid: companyUuid, channel, status: "ended" };
        if (startDate && endDate) {
            match.started_at = { $gte: startDate, $lte: endDate };
        }
        if (agentId) {
            match.agent_id = agentId;
        } else if (agentIds.length) {
            match.agent_id = { $in: agentIds };
        }

        const rows = await LiveKitAgentSession.aggregate([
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

        const agentMap = new Map<string, number>();
        let totalReply = 0;
        for (const row of rows as any[]) {
            const replyCount = Number(row?.total_reply || 0);
            const agentUuid = String(row?._id || "").trim();
            totalReply += replyCount;
            if (agentUuid) {
                agentMap.set(agentUuid, replyCount);
            }
        }

        return { totalReply, agentMap };
    }

    private static normalizeForwardActions(agent: any): Record<string, any> {
        const raw = agent?.forward_call_actions;
        if (!raw) return {};
        if (typeof raw === "object") return raw as Record<string, any>;
        if (typeof raw === "string") {
            try {
                const parsed = JSON.parse(raw);
                return parsed && typeof parsed === "object" ? parsed : {};
            } catch (error) {
                return {};
            }
        }
        return {};
    }

    private static parseMaybeJson(value: any): any {
        if (!value || typeof value !== "string") return value;
        try {
            return JSON.parse(value);
        } catch (error) {
            return value;
        }
    }

    private static normalizeAiProvider(value: any, fallback = "azure"): string {
        const normalized = String(value || "").trim().toLowerCase();
        if (["google", "gemini"].includes(normalized)) return "google";
        if (normalized === "azure" || normalized === "azure speech" || normalized === "azure openai") return "azure";
        if (normalized === "deepgram") return "deepgram";
        return fallback;
    }

    private static isEnabledFlag(value: any): boolean {
        if (typeof value === "boolean") return value;
        if (typeof value === "number") return value !== 0;
        if (typeof value !== "string") return false;
        return ["true", "1", "yes", "y", "on", "enabled"].includes(value.trim().toLowerCase());
    }

    private static normalizeDataFieldKey(value: any): string {
        return String(value || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, "_")
            .replace(/^_+|_+$/g, "");
    }

    private static dataFieldMeta(key: string) {
        const map: Record<string, any> = {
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

    private static normalizeDataCollection(agent: any, forwardActions: Record<string, any>) {
        const direct = typeof agent?.dataCollection === "object" ? agent.dataCollection : {};
        const dataAgent = forwardActions?.data_agent || forwardActions?.dataAgent || {};
        const rawFields =
            direct?.fields ||
            agent?.detailsToCollect ||
            agent?.details_to_collect ||
            dataAgent?.details_to_collect ||
            dataAgent?.detailsToCollect ||
            forwardActions?.dataCollection?.fields ||
            forwardActions?.detailsToCollect ||
            [];
        const dataAgentDetails = AIController.parseMaybeJson(dataAgent?.details_to_collect || dataAgent?.detailsToCollect);
        const explicitMandatoryMap = AIController.parseMaybeJson(dataAgent?.details_mandatory || dataAgent?.detailsMandatory);
        const mandatoryMap =
            explicitMandatoryMap && typeof explicitMandatoryMap === "object" && !Array.isArray(explicitMandatoryMap)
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
            .map((item: any) => {
                const rawKey = typeof item === "object" ? item.key || item.name || item.label : item;
                const key = AIController.normalizeDataFieldKey(rawKey);
                if (!key) return null;
                const meta = AIController.dataFieldMeta(key);
                const configuredMode = mandatoryMap?.[key];
                const configuredModeValue =
                    configuredMode && typeof configuredMode === "object"
                        ? configuredMode.mode || configuredMode.status || configuredMode.value
                        : configuredMode;
                const mode = String(configuredModeValue || item?.mode || item?.status || "").toLowerCase();
                return {
                    key,
                    label: String(item?.label || meta.label || key),
                    type: String(item?.type || meta.type || "text"),
                    required: item?.required !== false && item?.optional !== true && mode !== "optional",
                    question: String(item?.question || item?.description || ""),
                    helpText: String(item?.helpText || item?.help_text || (mode === "optional" ? "Optional" : "")),
                    options: Array.isArray(item?.options) ? item.options : [],
                };
            })
            .filter(Boolean);
        const enabledValue =
            direct?.enabled ??
            dataAgent?.data_collection ??
            dataAgent?.dataCollection ??
            agent?.dataCollectionEnabled ??
            forwardActions?.enableDataCollection ??
            forwardActions?.enable_data_collection;

        return {
            enabled: AIController.isEnabledFlag(enabledValue) && fields.length > 0,
            collectAtStart:
                AIController.isEnabledFlag(enabledValue) &&
                AIController.isEnabledFlag(
                    direct?.collectAtStart ??
                    direct?.collect_at_start ??
                    dataAgent?.collectAtStart ??
                    dataAgent?.collect_at_start ??
                    forwardActions?.dataCollection?.collectAtStart ??
                    forwardActions?.dataCollection?.collect_at_start ??
                    agent?.collectDataAtStart,
                ),
            fields,
        };
    }

    private static normalizeCallSchedule(forwardActions: Record<string, any>) {
        const enabled = Boolean(
            forwardActions?.enableCallbackScheduling ??
            forwardActions?.enable_callback_scheduling,
        );
        const timezone = String(
            forwardActions?.callbackBusinessTimezone ||
            forwardActions?.callback_business_timezone ||
            forwardActions?.timezone ||
            "UTC",
        ).trim() || "UTC";
        const businessHours =
            forwardActions?.callbackBusinessHours ||
            forwardActions?.callback_business_hours ||
            {};
        const rawDays =
            businessHours?.days && typeof businessHours.days === "object"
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
        const days = Object.fromEntries(
            dayKeys.map((dayKey) => {
                const day = rawDays?.[dayKey] || {};
                const start = String(day?.start || "").trim();
                const end = String(day?.end || "").trim();
                const allDay = Boolean(day?.allDay || (start === "00:00" && end === "23:59"));
                return [
                    dayKey,
                    {
                        enabled: Boolean(day?.enabled ?? Boolean(start || end || allDay)),
                        allDay,
                        start,
                        end,
                    },
                ];
            }),
        );
        const hasCustomDays = Object.values(days).some((day: any) => day.enabled);

        return {
            enabled,
            mode: hasCustomDays ? "custom" : "all_day",
            timezone,
            days: hasCustomDays ? days : {},
        };
    }

    private static liveKitApiUrl() {
        const configured =
            process.env.LIVEKIT_API_URL ||
            process.env.LIVEKIT_INTERNAL_WS_URL ||
            process.env.LIVEKIT_URL ||
            process.env.LIVEKIT_PUBLIC_URL ||
            "";
        return String(configured)
            .trim()
            .replace(/^wss:\/\//i, "https://")
            .replace(/^ws:\/\//i, "http://");
    }

    private static normalizeRuntimeLanguage(language: any, voice: string): string {
        const raw = String(language || "").trim();
        if (/^[a-z]{2}-[A-Z]{2}$/i.test(raw)) return raw;
        if (/^[a-z]{2}$/i.test(raw)) {
            const aliases: Record<string, string> = {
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
        const labelAliases: Record<string, string> = {
            english: "en-US",
            hindi: "hi-IN",
            spanish: "es-ES",
            french: "fr-FR",
            german: "de-DE",
            portuguese: "pt-BR",
            japanese: "ja-JP",
            chinese: "zh-CN",
        };
        if (labelAliases[normalized]) return labelAliases[normalized];

        const voiceLocale = String(voice || "").match(/^[a-z]{2}-[A-Z]{2}/i)?.[0];
        return voiceLocale || "en-US";
    }

    private static normalizeRuntimeLanguageMode(value: any): "fixed" | "multilingual" {
        return String(value || "").trim().toLowerCase() === "multilingual"
            ? "multilingual"
            : "fixed";
    }

    private static normalizeRuntimeAllowedLanguages(value: any): string[] {
        const rawList = Array.isArray(value) ? value : [];
        return Array.from(
            new Set(
                rawList
                    .map((language) => AIController.normalizeRuntimeLanguage(language, ""))
                    .filter((language) => ["en-US", "hi-IN", "es-ES"].includes(language)),
            ),
        );
    }

    private static buildRuntimeLanguageConfig(requestData: any, forwardActions: any, voice: string) {
        const builderVoice = forwardActions?.receptionist_builder?.voice || {};
        const languageMode = AIController.normalizeRuntimeLanguageMode(
            requestData?.languageMode ||
            forwardActions?.languageMode ||
            builderVoice?.languageMode,
        );
        const allowedLanguages = AIController.normalizeRuntimeAllowedLanguages(
            requestData?.allowedLanguages ||
            forwardActions?.allowedLanguages ||
            builderVoice?.allowedLanguages,
        );
        const language = languageMode === "multilingual"
            ? "en-US"
            : AIController.normalizeRuntimeLanguage(
                requestData?.language ||
                forwardActions?.language ||
                builderVoice?.language,
                voice,
            );

        return {
            language,
            languageMode,
            allowedLanguages: languageMode === "multilingual"
                ? (allowedLanguages.length ? allowedLanguages : ["en-US", "hi-IN", "es-ES"])
                : [language],
        };
    }

    private static buildLiveKitProfile(agent: any, company: any, providerConfig: any) {
        const forwardActions = AIController.normalizeForwardActions(agent);
        const agentId = String(agent?.agent_uuid || agent?.uuid || "").trim();
        const llmProvider = AIController.normalizeAiProvider(providerConfig?.llm_provider, "azure");
        const sttProvider = AIController.normalizeAiProvider(providerConfig?.stt_provider, "azure");
        const ttsProvider = AIController.normalizeAiProvider(providerConfig?.tts_provider, "azure");
        const chatModel = String(providerConfig?.chat_model || "").trim();
        const embeddingModel = String(providerConfig?.embedding_model || "").trim();
        const llmEndpoint = String(providerConfig?.llm_azure_endpoint || "").trim();
        const llmApiVersion = String(providerConfig?.llm_azure_api_version || "").trim();
        const sttKey = String(providerConfig?.stt_azure_key || "").trim();
        const ttsKey = String(providerConfig?.tts_azure_key || "").trim();
        const sttGoogleCredentials = String(providerConfig?.stt_google_credentials || "").trim();
        const ttsGoogleCredentials = String(providerConfig?.tts_google_credentials || "").trim();
        const speechKey = sttKey || ttsKey;
        const speechRegion = String(
            providerConfig?.stt_azure_region ||
            providerConfig?.tts_azure_region ||
            "",
        ).trim();
        const agentVoice = String(agent?.agentVoice || "").trim();
        const agentVoiceGender = String(agent?.agentVoiceGender || "").trim().toLowerCase();
        const configuredTtsVoice = String(providerConfig?.tts_model || "").trim();
        const isAzureNeuralVoice = (voice: string) =>
            /^[a-z]{2}-[A-Z]{2}-.+Neural$/i.test(voice);
        const azureVoice = isAzureNeuralVoice(agentVoice)
            ? agentVoice
            : isAzureNeuralVoice(configuredTtsVoice)
              ? configuredTtsVoice
              : "en-US-JennyNeural";
        const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(
            agent,
            forwardActions,
            azureVoice,
        );
        const { language, languageMode, allowedLanguages } = runtimeLanguageConfig;
        const knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(agent);
        const dataCollection = AIController.normalizeDataCollection(agent, forwardActions);
        const callSchedule = AIController.normalizeCallSchedule(forwardActions);
        const businessHoursForward = forwardActions?.call_handling?.business_hours || {};
        const humanTransferDestination = String(
            businessHoursForward?.value?.value ||
            businessHoursForward?.value ||
            "",
        ).trim();
        const humanTransferType = String(
            businessHoursForward?.type?.value ||
            businessHoursForward?.type ||
            "",
        ).trim();
        const humanTransferEnabled = AIController.isEnabledFlag(
            forwardActions?.enableHumanHandoff ??
            forwardActions?.enable_human_handoff ??
            false,
        );
        const firstMessage = String(agent?.firstMessage || "").trim();
        const configuredSttModel = String(providerConfig?.stt_model || "").trim();
        const sttModel = sttProvider === "google" && configuredSttModel === "google-stt"
            ? "latest_long"
            : configuredSttModel || (sttProvider === "google" ? "latest_long" : "azure-speech");

        return {
            _id: agentId,
            agentId,
            agent_id: agentId,
            companyUuid: company?.uuid,
            company_uuid: company?.uuid,
            agentType: agent?.agentType || "default",
            agent_type: agent?.agentType || "default",
            name: agent?.agentName || "",
            agentName: agent?.agentName || "",
            instructions: agent?.systemPrompt || "",
            systemPrompt: agent?.systemPrompt || "",
            additionalSystemPrompt: agent?.additionalSystemPrompt || "",
            firstMessage,
            useMessageExactly: Boolean(agent?.useMessageExactly),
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
            text_uuid: agent?.text_uuid,
            url_uuid: agent?.url_uuid,
            pdf_uuid: agent?.pdf_uuid,
            site_uuid: agent?.site_uuid,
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
                reasoningEffort: String(agent?.reasoningEffort || "low"),
                temperature: Number(agent?.temperature || 0.7),
            },
            stt: {
                provider: sttProvider,
                model: sttModel,
                language,
                languages: allowedLanguages,
            },
            tts: {
                provider: ttsProvider,
                model: String(providerConfig?.tts_model || (ttsProvider === "google" ? "standard" : "neural")).trim(),
                voice: azureVoice,
                voiceGender: agentVoiceGender,
                language,
                speed: Number(agent?.voiceSpeed || 1),
            },
            dataCollection,
            consent: {
                enabled:
                    dataCollection.enabled &&
                    AIController.isEnabledFlag(
                        forwardActions?.consentRequired ??
                        forwardActions?.consent_required ??
                        dataCollection.enabled,
                    ),
                endCallOnRefusal: Boolean(
                    forwardActions?.endCallOnConsentRefusal ??
                    forwardActions?.end_call_on_consent_refusal,
                ),
            },
            callSchedule,
            enableDataCollection: Boolean(
                forwardActions?.enableDataCollection ??
                forwardActions?.enable_data_collection,
            ),
            detailsToCollect:
                forwardActions?.detailsToCollect ||
                forwardActions?.details_to_collect ||
                [],
            consentRequired: Boolean(
                forwardActions?.consentRequired ??
                forwardActions?.consent_required,
            ),
            dataPostUrl: forwardActions?.dataPostUrl || forwardActions?.data_post_url || "",
            enableCallbackScheduling: Boolean(
                forwardActions?.enableCallbackScheduling ??
                forwardActions?.enable_callback_scheduling,
            ),
            humanTransfer: {
                enabled: humanTransferEnabled && Boolean(humanTransferDestination),
                destinationType: humanTransferType,
                destination: humanTransferDestination,
                label: String(businessHoursForward?.label || businessHoursForward?.value?.label || "").trim(),
                warmTransfer: true,
                notes: "",
            },
            enableAppointmentScheduling: Boolean(
                forwardActions?.enableAppointmentScheduling ??
                forwardActions?.enable_appointment_scheduling,
            ),
            callbackBusinessHours:
                forwardActions?.callbackBusinessHours ||
                forwardActions?.callback_business_hours ||
                {},
            callbackBusinessTimezone:
                forwardActions?.callbackBusinessTimezone ||
                forwardActions?.callback_business_timezone ||
                forwardActions?.timezone ||
                "",
            sipOutboundTrunkId:
                forwardActions?.sipOutboundTrunkId ||
                forwardActions?.sip_outbound_trunk_id ||
                "",
            forward_call_actions: forwardActions,
            runtime: {
                google: {
                    apiKey: String(providerConfig?.llm_gemini_key || "").trim(),
                    sttCredentials: sttGoogleCredentials,
                    ttsCredentials: ttsGoogleCredentials,
                },
                azure: {
                    apiKey: String(providerConfig?.llm_azure_key || "").trim(),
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

    private static async resolveLiveKitAgentRuntime(requestData: any) {
        const agentId = String(
            requestData?.agentId ||
            requestData?.agent_id ||
            requestData?.agent_uuid ||
            "",
        ).trim();
        const widgetKey = String(
            requestData?.widgetKey ||
            requestData?.widget_key ||
            "",
        ).trim();
        const requestedCompanyUuid = String(requestData?.company_uuid || "").trim();
        const requestDomain = AIController.normalizeRuntimeDomain(
            requestData?.parentOrigin ||
            requestData?.parent_origin ||
            requestData?.domain,
        );

        if (!agentId && !widgetKey) {
            return { status: 422, error: "agentId or widgetKey is required" };
        }

        let company: any = null;
        let agentPayload: any = null;

        if (requestedCompanyUuid) {
            company = await Company.findOne({
                where: { uuid: requestedCompanyUuid },
                attributes: ["uuid", "db_name", "website_uuid"],
                raw: true,
            });
            agentPayload = agentId
                ? { uuid: agentId }
                : { widgetKey, domain: requestDomain };
        } else {
            const registry = await AiWidgetRegistry.findOne(
                widgetKey
                    ? { widget_key: widgetKey, status: "active" }
                    : { agent_uuid: agentId, status: "active" },
            ).lean();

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

        if (!company?.db_name || !company?.uuid) {
            return { status: 404, error: "Agent not found" };
        }

        try {
            const agent = await AiMongoService.findAgentAnyChannel(
                { company_uuid: company.uuid },
                agentPayload,
            );

            if (!agent) {
                return { status: 404, error: "Agent not found" };
            }

            if (widgetKey) {
                const domainAllowed = await AiMongoService.isDomainAllowed(
                    { company_uuid: company.uuid },
                    agent.agent_uuid,
                    requestDomain,
                );
                if (!domainAllowed) {
                    return { status: 404, error: "Agent not found" };
                }
            }

            const agentStatus = String(agent?.status || "").trim().toLowerCase();
            if (agentStatus && agentStatus !== "active" && agentStatus !== "live") {
                return { status: 404, error: "Agent not found" };
            }

            const providerConfig = await CommonHelper.getAiDetails(
                company.uuid,
                company.website_uuid,
            );

            return { status: 200, agent, company, providerConfig };
        } catch (error: any) {
            return {
                status: error?.statusCode || 500,
                error: error?.message || "Could not load runtime agent config",
            };
        }
    }

    public async livekitAgentProfile(req: Request, response: Response) {
        if (!AIController.isLiveKitInternalRequest(req)) {
            return response.status(422).json({
                success: false,
                error: { message: "Unauthorized Access" },
            });
        }

        const resolved = await AIController.resolveLiveKitAgentRuntime(req.body || {});
        if (resolved.status !== 200) {
            return response.status(resolved.status).json({
                success: false,
                error: { message: resolved.error },
            });
        }

        return response.status(200).json({
            profile: AIController.buildLiveKitProfile(
                resolved.agent,
                resolved.company,
                resolved.providerConfig,
            ),
            accountKeys: AIController.buildLiveKitAccountKeys(resolved.providerConfig),
            source: "mcm-api",
        });
    }

    public async livekitScheduleCallProfile(req: Request, response: Response) {
        if (!AIController.isLiveKitInternalRequest(req)) {
            return response.status(422).json({
                success: false,
                error: { message: "Unauthorized Access" },
            });
        }

        const requestData = req.body || {};
        const companyUuid = String(
            requestData?.company_uuid ||
            requestData?.companyUuid ||
            "",
        ).trim();
        const ivrUuid = String(
            requestData?.ivr_uuid ||
            requestData?.ivrUuid ||
            "",
        ).trim();

        if (!companyUuid || !ivrUuid) {
            return response.status(422).json({
                success: false,
                error: { message: "company_uuid and ivr_uuid are required" },
            });
        }

        const company: any = await Company.findOne({
            where: { uuid: companyUuid },
            attributes: ["uuid", "db_name", "website_uuid"],
            raw: true,
        });

        if (!company?.db_name || !company?.uuid) {
            return response.status(404).json({
                success: false,
                error: { message: "Company not found" },
            });
        }

        const userData: any = await User.findOne({
            where: { company_uuid: companyUuid, role: "ADMIN" },
            attributes: ["uuid", "company_uuid", "role", "extension", "caller_id"],
            raw: true,
        });

        if (!userData?.uuid) {
            return response.status(404).json({
                success: false,
                error: { message: "Company admin not found" },
            });
        }

        const providerConfig = await CommonHelper.getAiDetails(
            company.uuid,
            company.website_uuid,
        );

        if (!providerConfig) {
            return response.status(422).json({
                success: false,
                error: { message: "AI profile is not configured" },
            });
        }

        const tenantResponse = await TenantApiService.callTenantApi(
            company.db_name,
            `ivr/info/${ivrUuid}`,
            "POST",
            {},
            userData as IAuth,
        );

        const ivrRow =
            tenantResponse?.data?.data?.result?.response ||
            tenantResponse?.data?.result?.response ||
            null;
        const settings = AIController.parseObjectJson(ivrRow?.settings);
        const operationalHours = settings?.operational_hours;
        const timezone = String(
            operationalHours?.regional?.timezone?.value ||
            "",
        ).trim();

        if (!operationalHours || !timezone) {
            return response.status(422).json({
                success: false,
                error: { message: "IVR business hours are not configured" },
            });
        }

        const callbackBusinessHours = AIController.buildCallbackBusinessHours(
            operationalHours,
        );
        const callSchedule = AIController.normalizeCallSchedule({
            enableCallbackScheduling: true,
            callbackBusinessHours,
            callbackBusinessTimezone: timezone,
        });
        const llmProvider = AIController.normalizeAiProvider(providerConfig?.llm_provider, "azure");
        const sttProvider = AIController.normalizeAiProvider(providerConfig?.stt_provider, "azure");
        const ttsProvider = AIController.normalizeAiProvider(providerConfig?.tts_provider, "azure");
        const configuredTtsVoice = String(providerConfig?.tts_model || "").trim();
        const azureVoice = /^[a-z]{2}-[A-Z]{2}-.+Neural$/i.test(configuredTtsVoice)
            ? configuredTtsVoice
            : "en-US-JennyNeural";
        const language = AIController.normalizeRuntimeLanguage(ivrRow?.language, azureVoice);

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
                model: String(providerConfig?.chat_model || "").trim(),
                agentModel: String(providerConfig?.chat_model || "").trim(),
                llm: {
                    provider: llmProvider,
                    model: String(providerConfig?.chat_model || "").trim(),
                    reasoningEffort: "low",
                    temperature: 0.3,
                },
                stt: {
                    provider: sttProvider,
                    model: String(providerConfig?.stt_model || "").trim(),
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
    }

    public async livekitAgentKnowledge(req: Request, response: Response) {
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

        const companies = await Company.findAll({
            where: requestedCompanyUuid ? { uuid: requestedCompanyUuid } : {},
            attributes: ["uuid", "db_name", "website_uuid"],
            raw: true,
        });

        for (const company of companies as any[]) {
            if (!company?.uuid || !company?.db_name) continue;

            let knowledgeBaseUuids = AIController.normalizeKnowledgeBaseIds(
                requestData.knowledge_base_uuids,
                requestData.kb_uuids,
                requestData.kb_ids,
                requestData.ingestionIds,
            );

            if (!knowledgeBaseUuids.length && agentId) {
                try {
                    knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(
                        await AiMongoService.findAgentAnyChannel(
                            { company_uuid: company.uuid },
                            { uuid: agentId },
                        ),
                    );
                } catch (error: any) {
                    if (requestedCompanyUuid) throw error;
                }
            }

            if (!knowledgeBaseUuids.length) {
                continue;
            }

            const aiDetails = await CommonHelper.getAiDetails(
                company.uuid,
                company.website_uuid,
            );
            const queryVector = await embedKnowledgeText(
                aiDetails,
                query,
                "RETRIEVAL_QUERY",
            );
            const chunks = await searchKnowledgeVectors({
                companyUuid: company.uuid,
                knowledgeBaseUuids,
                queryVector,
                limit: Number(requestData.limit || 5),
            });
            const knowledgeContext = chunks
                .map((chunk: any) => String(chunk?.text || chunk?.content || "").trim())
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
    }

    public async livekitSessionEvent(req: Request, response: Response) {
        if (!AIController.isLiveKitInternalRequest(req)) {
            return response.status(422).json({
                success: false,
                error: { message: "Unauthorized Access" },
            });
        }

        const requestData = req.body || {};
        const sessionId = String(
            requestData.sessionId ||
            requestData.session_id ||
            requestData.room ||
            "",
        ).trim();

        if (!sessionId) {
            return response.status(422).json({
                success: false,
                error: { message: "sessionId is required" },
            });
        }

        const existingSession = await LiveKitAgentSession.findOne({
            session_id: sessionId,
        });
        const agentId = String(
            requestData.agentId ||
            requestData.agent_id ||
            existingSession?.agent_id ||
            "",
        ).trim();
        const companyUuid = String(
            requestData.company_uuid ||
            requestData.companyUuid ||
            existingSession?.company_uuid ||
            "",
        ).trim();
        const agentName = String(
            requestData.agentName ||
            requestData.agent_name ||
            existingSession?.agent_name ||
            "",
        ).trim();
        const ipAddress = AIController.normalizeIpAddress(
            requestData.ip_address ||
            requestData.ipAddress ||
            existingSession?.ip_address ||
            "",
        );
        const providedCountryCode = String(
            requestData.country_code ||
            requestData.countryCode ||
            "",
        ).trim().toUpperCase();
        const providedCountryName = String(
            requestData.country_name ||
            requestData.countryName ||
            "",
        ).trim();
        const ipCountry = providedCountryCode ? { countryCode: "", countryName: "" } : AIController.lookupCountryFromIp(ipAddress);
        const countryCode = providedCountryCode || ipCountry.countryCode || String(existingSession?.country_code || "").trim().toUpperCase();
        const countryName = providedCountryName ||
            AIController.countryNameFromCode(countryCode) ||
            ipCountry.countryName ||
            String(existingSession?.country_name || "").trim();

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
        const update: any = {
            $setOnInsert: {
                session_id: sessionId,
                started_at: eventAt,
            },
            $set: {
                room: String(requestData.room || existingSession?.room || "").trim(),
                agent_id: agentId,
                ...(agentName ? { agent_name: agentName } : {}),
                company_uuid: companyUuid,
                channel: String(requestData.channel || "call").trim() === "chat" ? "chat" : "call",
                ...(ipAddress ? { ip_address: ipAddress } : {}),
                ...(countryCode ? { country_code: countryCode } : {}),
                ...(countryName ? { country_name: countryName } : {}),
                last_event_at: eventAt,
            },
        };
        if (callUuid) {
            update.$set.call_uuid = callUuid;
        }
        if (callerId) {
            update.$set.caller_id = callerId;
        }
        const sentimentEnabled = requestData.sentimentEnabled ?? requestData.sentiment_enabled;
        if (sentimentEnabled !== undefined) {
            update.$set.sentiment_enabled = ![false, "false", 0, "0"].includes(sentimentEnabled);
        }

        const dataCollection = requestData.dataCollection || requestData.data_collection;
        if (dataCollection && typeof dataCollection === "object" && !Array.isArray(dataCollection)) {
            const fields = (Array.isArray(dataCollection.fields) ? dataCollection.fields : [])
                .map((field: any) => ({
                    key: String(field?.key || "").trim(),
                    label: String(field?.label || field?.key || "").trim(),
                    type: String(field?.type || "text").trim(),
                    required: field?.required !== false,
                    question: String(field?.question || "").trim(),
                    options: Array.isArray(field?.options) ? field.options : [],
                    helpText: String(field?.helpText || field?.help_text || "").trim(),
                }))
                .filter((field: any) => field.key && field.label);
            const enabled = AIController.isEnabledFlag(dataCollection.enabled) && fields.length > 0;
            const missingFields = enabled
                ? fields
                    .filter((field: any) => field.required)
                    .map((field: any) => field.key)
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
            if (!existingSession?.insight_analyzed_at) {
                let insightProvider = "selected_llm";
                try {
                    const aiDetails = await CommonHelper.getAiDetails(companyUuid);
                    const llmProvider = String(aiDetails?.llm_provider || "azure").trim().toLowerCase();
                    insightProvider = ["google", "gemini"].includes(llmProvider) ? "google" : "azure_openai";
                    const result = await analyzeLiveKitSessionInsights(existingSession?.messages || [], {
                        provider: llmProvider,
                        apiKey: String(aiDetails?.llm_azure_key || "").trim(),
                        endpoint: String(aiDetails?.llm_azure_endpoint || "").trim(),
                        deployment: String(aiDetails?.chat_model || "").trim(),
                        apiVersion: String(aiDetails?.llm_azure_api_version || "").trim(),
                        googleApiKey: String(aiDetails?.llm_gemini_key || "").trim(),
                        googleModel: String(aiDetails?.chat_model || "").trim(),
                    });
                    if (existingSession?.sentiment_enabled !== false) {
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
                        update.$push = {
                            ...(update.$push || {}),
                            usage: {
                                metric_type: "session_insights",
                                label: insightProvider,
                                prompt_tokens: Number(insightUsage.prompt_tokens || 0),
                                completion_tokens: Number(insightUsage.completion_tokens || 0),
                                total_tokens: totalTokens,
                                duration: 0,
                                audio_duration: 0,
                                at: eventAt,
                            },
                        };
                    }
                } catch (error: any) {
                    const result = defaultLiveKitSessionInsights();
                    if (existingSession?.sentiment_enabled !== false) {
                        update.$set.sentiment = result.sentiment;
                        update.$set.sentiment_scores = result.sentiment_scores;
                        update.$set.sentiment_provider = insightProvider;
                        update.$set.sentiment_analyzed_at = eventAt;
                        update.$set.sentiment_error = String(error?.message || "Session insight analysis failed.").slice(0, 1000);
                    }
                    update.$set.summary = result.summary;
                    update.$set.language = result.language;
                    update.$set.csat = result.csat;
                    update.$set.intents = result.intents;
                    update.$set.intent_provider = insightProvider;
                    update.$set.intent_analyzed_at = eventAt;
                    update.$set.intent_error = String(error?.message || "Session insight analysis failed.").slice(0, 1000);
                    update.$set.insight_provider = insightProvider;
                    update.$set.insight_analyzed_at = eventAt;
                    update.$set.insight_error = String(error?.message || "Session insight analysis failed.").slice(0, 1000);
                }
            }
        } else {
            update.$set.status = existingSession?.status || "active";
        }

        if (eventType === "message") {
            const text = String(requestData.text || "").trim();
            const role = String(requestData.role || "").trim();
            const senderName = String(
                requestData.senderName ||
                requestData.sender_name ||
                requestData.displayName ||
                requestData.display_name ||
                "",
            ).trim();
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
            update.$push = {
                ...(update.$push || {}),
                usage: {
                    metric_type: String(requestData.metricType || requestData.metric_type || "").trim(),
                    label: String(requestData.label || "").trim(),
                    prompt_tokens: Number(requestData.promptTokens || requestData.prompt_tokens || 0),
                    completion_tokens: Number(requestData.completionTokens || requestData.completion_tokens || 0),
                    total_tokens: Number(requestData.totalTokens || requestData.total_tokens || 0),
                    duration: Number(requestData.duration || 0),
                    audio_duration: Number(requestData.audioDuration || requestData.audio_duration || 0),
                    at: eventAt,
                },
            };
        }

        if (eventType === "confidence") {
            const confidence = Number(requestData.confidence);
            const rawVectorScore = requestData.vectorScore ?? requestData.vector_score;
            const vectorScore = rawVectorScore !== undefined &&
                rawVectorScore !== null &&
                String(rawVectorScore).trim() !== ""
                ? Number(rawVectorScore)
                : null;
            if (Number.isFinite(confidence)) {
                update.$push = {
                    ...(update.$push || {}),
                    confidence_scores: {
                        confidence: Math.max(0, Math.min(100, confidence)),
                        vector_score: vectorScore !== null && Number.isFinite(vectorScore) ? vectorScore : null,
                        source: String(requestData.source || "").trim(),
                        at: eventAt,
                    },
                };
            }
        }

        if (eventType === "faq_usage") {
            const question = AIController.faqUsageKey(requestData.question || requestData.faq_question);
            const rawScore = requestData.score ?? requestData.vectorScore ?? requestData.vector_score;
            const score = rawScore !== undefined &&
                rawScore !== null &&
                String(rawScore).trim() !== ""
                ? Number(rawScore)
                : null;
            if (question) {
                update.$push = {
                    ...(update.$push || {}),
                    faq_usage: {
                        question,
                        answer: String(requestData.answer || requestData.faq_answer || "").trim().slice(0, 2000),
                        kb_uuid: String(requestData.kb_uuid || requestData.knowledgeBaseUuid || "").trim(),
                        chunk_uuid: String(requestData.chunk_uuid || requestData.chunkUuid || "").trim(),
                        source_url: String(requestData.source_url || requestData.sourceUrl || "").trim(),
                        score: score !== null && Number.isFinite(score) ? score : null,
                        at: eventAt,
                    },
                };
            }
        }

        if (eventType === "session_end" || eventType === "call_end") {
            const existingSessionData = existingSession?.toObject
                ? existingSession.toObject()
                : existingSession || {};
            let costMetric: any = null;
            if (update.$set.channel === "call") {
                costMetric = await AIController.billLiveKitEndedCall({
                    sessionId,
                    agentId,
                    companyUuid,
                    endedAt: eventAt,
                });
                if (!costMetric && Number((existingSessionData as any).cost_units || 0) > 0) {
                    costMetric = AIController.liveKitSessionCost({
                        ...existingSessionData,
                        channel: update.$set.channel,
                        ended_at: eventAt,
                    });
                }
            } else {
                costMetric = AIController.liveKitSessionCost({
                    ...existingSessionData,
                    channel: update.$set.channel,
                    ended_at: eventAt,
                });
            }
            if (costMetric) {
                update.$set.cost_total_usd = costMetric.totalUsd;
                update.$set.cost_unit_rate_usd = costMetric.rateUsd;
                update.$set.cost_unit_type = costMetric.unitType;
                update.$set.cost_units = costMetric.units;
            }
        }

        if (eventType === "data_collection") {
            const currentDataCollection = update.$set.data_collection || existingSession?.data_collection || {};
            const fields = Array.isArray(currentDataCollection.fields)
                ? currentDataCollection.fields
                : [];
            const bulkValues = requestData.values || requestData.collectedData || requestData.collected_data;
            if (bulkValues && typeof bulkValues === "object" && !Array.isArray(bulkValues)) {
                const collectedData = { ...(existingSession?.collected_data || {}) };
                Object.entries(bulkValues).forEach(([rawKey, rawValue]: any) => {
                    const fieldKey = String(rawKey || "").trim().replace(/[.$]/g, "_");
                    const value = String(rawValue || "").trim();
                    if (!fieldKey || !value) return;
                    const field = fields.find((item: any) => item.key === fieldKey);
                    collectedData[fieldKey] = {
                        key: fieldKey,
                        label: String(field?.label || fieldKey).trim(),
                        type: String(field?.type || "").trim(),
                        required: field?.required !== false,
                        value,
                        confidence: 1,
                        notes: String(requestData.notes || "Submitted from call data collection.").trim(),
                        updatedAt: eventAt.toISOString(),
                    };
                });

                if (requestData.consentAccepted !== undefined || requestData.consent_accepted !== undefined) {
                    const consentAccepted = ![false, "false", 0, "0"].includes(
                        requestData.consentAccepted ?? requestData.consent_accepted,
                    );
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
                    .filter((item: any) => item.required !== false && !collectedData[item.key]?.value)
                    .map((item: any) => item.key);
                const hasCollectedData = Object.values(collectedData).some((item: any) =>
                    item?.key !== "consent_to_save_data" && Boolean(String(item?.value || "").trim()),
                );

                update.$set.collected_data = collectedData;
                update.$set.data_collection_status = fields.length
                    ? missingFields.length
                        ? hasCollectedData
                            ? "partial"
                            : "not_started"
                        : "complete"
                    : "complete";
                update.$set.missing_data_fields = missingFields;
            } else {
                const fieldKey = String(
                    requestData.fieldKey ||
                    requestData.field_key ||
                    requestData.key ||
                    "",
                )
                    .trim()
                    .replace(/[.$]/g, "_");
                const value = String(requestData.value || "").trim();
                if (fieldKey && value) {
                    const field = fields.find((item: any) => item.key === fieldKey);
                    const collectedValue = {
                        key: fieldKey,
                        label: String(requestData.label || field?.label || fieldKey).trim(),
                        type: String(requestData.fieldType || requestData.field_type || field?.type || "").trim(),
                        required: requestData.required !== undefined
                            ? ![false, "false", 0, "0"].includes(requestData.required)
                            : field?.required !== false,
                        value,
                        confidence: Number(requestData.confidence || 1),
                        notes: String(requestData.notes || "").trim(),
                        updatedAt: eventAt.toISOString(),
                    };
                    const collectedData = {
                        ...(existingSession?.collected_data || {}),
                        [fieldKey]: collectedValue,
                    };
                    const missingFields = fields
                        .filter((item: any) => item.required !== false && !collectedData[item.key]?.value)
                        .map((item: any) => item.key);
                    const hasCollectedData = Object.values(collectedData).some((item: any) =>
                        Boolean(String(item?.value || "").trim()),
                    );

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
                : existingSession?.sentiment || null;
            update.$set.sentiment_scores =
                requestData.sentiment_scores && typeof requestData.sentiment_scores === "object"
                    ? requestData.sentiment_scores
                    : existingSession?.sentiment_scores || null;
            update.$set.sentiment_provider = String(requestData.sentimentProvider || requestData.sentiment_provider || "").trim();
            update.$set.sentiment_analyzed_at = eventAt;
            update.$set.sentiment_error = String(requestData.sentimentError || requestData.sentiment_error || "").trim();
        }

        await LiveKitAgentSession.findOneAndUpdate(
            { session_id: sessionId },
            update,
            { upsert: true, returnDocument: "after" },
        );

        if (eventType === "session_end" || eventType === "call_end") {
            await AIController.aggregateLiveKitEndedSession(sessionId, eventAt);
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
    }

    public async livekitEndCall(req: Request, response: Response) {
        if (!AIController.isLiveKitInternalRequest(req)) {
            return response.status(422).json({
                success: false,
                error: { message: "Unauthorized Access" },
            });
        }

        const room = String(req.params?.room || "").trim();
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
            const roomClient = new RoomServiceClient(apiUrl, apiKey, apiSecret);
            await roomClient.deleteRoom(room);
            return response.status(200).json({
                success: true,
                ended: true,
                room,
            });
        } catch (error: any) {
            const message = String(error?.message || "Could not end call");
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
    }

    public async kbSearch(req: IRequest, response: Response) {
        try {
            const requestData = req.body || {};
            const query = String(requestData.query || "").trim();
            const agentId = String(
                requestData.agentId ||
                requestData.agent_id ||
                requestData.agent_uuid ||
                "",
            ).trim();
            const requestedCompanyUuid = String(requestData.company_uuid || "").trim();

            if (!query) {
                return response.status(422).json({
                    success: false,
                    error: { message: "query is required" },
                });
            }

            const companies = await Company.findAll({
                where: requestedCompanyUuid ? { uuid: requestedCompanyUuid } : {},
                attributes: ["uuid", "db_name", "website_uuid"],
                raw: true,
            });

            for (const company of companies as any[]) {
                if (!company?.uuid || !company?.db_name) continue;

                let knowledgeBaseUuids = AIController.normalizeKnowledgeBaseIds(
                    requestData.knowledge_base_uuids,
                    requestData.kb_uuids,
                    requestData.kb_ids,
                    requestData.ingestionIds,
                );

                if (!knowledgeBaseUuids.length && agentId) {
                    try {
                        knowledgeBaseUuids = AIController.getAgentKnowledgeBaseIds(
                            await AiMongoService.findAgentAnyChannel(
                                { company_uuid: company.uuid },
                                { uuid: agentId },
                            ),
                        );
                    } catch (error: any) {
                        if (requestedCompanyUuid) throw error;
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

                const aiDetails = await CommonHelper.getAiDetails(
                    company.uuid,
                    company.website_uuid,
                );
                const queryVector = await embedKnowledgeText(
                    aiDetails,
                    query,
                    "RETRIEVAL_QUERY",
                );
                const chunks = await searchKnowledgeVectors({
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
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message || "Knowledge search failed",
                    },
                }),
            );
        }
    }

    public async livekitChargeChatReply(req: Request, response: Response) {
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

        const reservedSession = await LiveKitAgentSession.findOneAndUpdate(
            {
                session_id: sessionId,
                agent_id: agentId,
                company_uuid: companyUuid,
                channel: "chat",
                charged_reply_ids: { $ne: replyId },
            },
            { $addToSet: { charged_reply_ids: replyId } },
            { returnDocument: "after" },
        ).lean();

        if (!reservedSession) {
            const alreadyCharged = await LiveKitAgentSession.exists({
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

        const chargeResult: any = await sequelize.transaction(async (transaction) => {
            const company: any = await Company.findOne({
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
                await company.update(
                    { ai_message_free_reply: freeReplies - 1 },
                    { transaction },
                );
                return {
                    allowed: true,
                    freeReplyUsed: true,
                    chargedAmount: 0,
                    rateUsd: 0,
                    remainingFreeReplies: freeReplies - 1,
                    remainingBalance: Number(company.amount || 0),
                };
            }

            const plan: any = await Plan.findOne({
                where: { uuid: company.plan_uuid },
                attributes: ["uuid", "ai_message_rate"],
                transaction,
            });
            const rateUsd = Math.max(0, Number(plan?.ai_message_rate || 0));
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
            await company.update(
                { amount: nextBalance },
                { transaction },
            );

            return {
                allowed: true,
                freeReplyUsed: false,
                chargedAmount: Number(rateUsd.toFixed(4)),
                rateUsd,
                remainingFreeReplies: 0,
                remainingBalance: nextBalance,
            };
        });

        if (!chargeResult.allowed) {
            await LiveKitAgentSession.updateOne(
                { session_id: sessionId },
                { $pull: { charged_reply_ids: replyId } },
            );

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

        await LiveKitAgentSession.updateOne(
            { session_id: sessionId },
            {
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
            },
        );

        return response.status(200).json({
            success: true,
            data: {
                message: "Chat reply charge recorded",
                result: chargeResult,
            },
        });
    }

    public async livekitCheckCallBilling(req: Request, response: Response) {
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

        const checkResult: any = await sequelize.transaction(async (transaction) => {
            const company: any = await Company.findOne({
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
            const plan: any = await Plan.findOne({
                where: { uuid: company.plan_uuid },
                attributes: ["uuid", "ai_call_rate"],
                transaction,
            });
            const rateUsd = Math.max(0, Number(plan?.ai_call_rate || 0));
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
        });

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
    }

    public async runtimeAgentConfig(req: IRequest, response: Response) {
        const resolved = await AIController.resolveLiveKitAgentRuntime(req.body ?? {});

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
    }

    public async aiScheduleCallback(req:any, response:any){
        try {
            const requestData = req.body ?? {};
            const ivrUuid = String(requestData?.ivr_uuid || requestData?.ivrUuid || "").trim();
            const agentId = String(requestData?.agentId || requestData?.agent_id || ivrUuid || "").trim();
            let companyUuid = String(
                requestData?.company_uuid || requestData?.companyUuid || "",
            ).trim();

            if (!companyUuid && agentId) {
                const registry = await AiWidgetRegistry.findOne({
                    agent_uuid: agentId,
                    status: "active",
                }).lean();
                companyUuid = String(registry?.company_uuid || "").trim();
            }

            if (!companyUuid) {
                return response.status(422).json({
                    success: false,
                    message: "company_uuid is required",
                });
            }

            const name = requestData?.type === 'callback' ? 'Callback scheduled from AI' : 'Appointment scheduled from AI';
            const source = requestData?.type === 'callback' ? 'CALLBACK' : 'APPOINTMENT';

            const userData: any = await User.findOne({
                where: { company_uuid: companyUuid, role: "ADMIN" },
                include: [
                    {
                        model: Company,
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

            if(requestData?.type === 'callback'){
                const agentData = await AiMongoService.findAgentAnyChannel(
                    { company_uuid: companyUuid },
                    { uuid: agentId },
                );
                const managerId = agentData?.forward_call_actions?.manager?.id;
                const members:any = [];
                let managerData: any = userData;

                if(managerId){
                    const managerResult = await User.findOne({where: { uuid: managerId },
                    include: [
                        {
                            model: Company,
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
                    },});

                    if(managerResult){
                        managerData = managerResult;
                    }
                }

                let eventTicketPayload: any = {
                    name: name,
                    startTime: requestData?.datetime,
                    timezone: requestData?.timezone,
                    category: 'TASK',
                    reminderMode: [
                        "EMAIL",
                        "NOTIFICATION"
                    ],
                    description: requestData?.description,
                    reminder: true,
                    mode: 'AI',
                    members: members,
                    details:{
                        contactName:requestData?.name,
                        contactPhone:requestData?.phone,
                        agentId,
                        sessionId: requestData?.sessionId,
                        ivrUuid,
                    },
                    source: source,
                }

                const calendarController = new CalendarController();
                req.auth = managerData as IAuth;
                req.body = eventTicketPayload;

                return await calendarController.saveCalendarEventTask(
                    req as IRequest,
                    response as Response,
                );
            }else{
                const contactController = new ContactController();
                const authUserData = typeof userData?.toJSON === "function" ? userData.toJSON() : userData;
                const authCompanyData = authUserData?.company ?? {};
                const dbName = authCompanyData?.db_name || authUserData?.db_name;
                const domain = dbName ? dbName.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".") : "";

                req.auth = {
                    ...authUserData,
                    ...authCompanyData,
                    company_uuid: authUserData?.company_uuid || companyUuid,
                    db_name: dbName,
                    domain: authUserData?.domain || domain,
                } as IAuth;

                const groupListResponse = await ContactApiService.callContactApi(
                    "contact/group/list",
                    "POST",
                    {
                        displayType: "dropdown",
                        generatedBy: "SYSTEM",
                        type: "CONTACT"
                    },
                    req.auth,
                );

                const groups =
                    groupListResponse?.data?.data?.result?.rows ??
                    groupListResponse?.data?.data?.result ??
                    groupListResponse?.data?.data?.rows ??
                    groupListResponse?.data?.data ??
                    [];
                const aiGroup = Array.isArray(groups)
                    ? groups.find((group: any) => String(group?.slug ?? "").toLowerCase() === "ai")
                    : null;

                const contactPayload = {
                    "name": {
                        "first": requestData?.first_name || 'Unknown',
                        "last": requestData?.last_name || 'Unknown'
                    },
                    "contact": {
                        "email": requestData?.email,
                        "phone": requestData?.phone,
                    },
                    "profile": {
                        "gender": "",
                        "dob": requestData?.dob,
                        "title": "",
                        "company": "",
                        "webpage": "",
                        "contactPic": ""
                    },
                    "address": {
                        "street": requestData?.address,
                        "city": "",
                        "state": "",
                        "zipcode": ""
                    },
                    "social": {
                        "twitter": "",
                        "facebook": "",
                        "linkedin": ""
                    },
                    ...(aiGroup?._id ? { "belongsTo": aiGroup._id } : {}),
                    "type": "CONTACT"
                }

                req.body = contactPayload;

                return await contactController.upsert(
                    req as IRequest,
                    response as Response,
                );
            }
        } catch (error) {
            console.error("AIController ~ aiScheduleCallback ~ error:", error);
            if (response?.headersSent) {
                return;
            }
            return response.status(500).json({
                success: false,
                message: "Failed to schedule callback",
            });
        }
    }

    public async aiTransferCall(req:any, response:any){
        const requestData = req.body ?? {};

        void SocketApiService.callSocketApi(
            "transfer-call", 
            "POST", 
            requestData,
        ).catch((error: any) => {
            console.error("AIController ~ aiTransferCall ~ error:", error);
        });
        
        return response.status(200).json({
            success: true,
            message: "Request processed successfully.",
        });
    }

    /**AI Receptionists */
    public async aiReceptionistCreate(req: IRequest, response: Response) {
        try {
            const userData = req.auth as IAuth;

            const {
                agentName,
                agentType,
                systemPrompt,
                agentVoice,
                agentVoiceGender,
                forward_call_actions,
                firstMessage,
                site_uuid,
                text_uuid,
                url_uuid,
                pdf_uuid,
            } = req.body;

            const widgetHeaderColor = "#171717";
            const widgetBubbleBackground = "#E9E9E9";
            const widgetBubbleTextColor = "#171717";
            const widgetIconColor = "#171717";
            const widgetSendButtonColor = "#171717";
            const widgetLoaderColor = "#171717";
            const additionalSystemPrompt = ``;

            req.body.additionalSystemPrompt = additionalSystemPrompt;

            const callbackBusinessHours = AIController.buildCallbackBusinessHours(
                forward_call_actions?.condition?.operational_hours,
            );
            const timezone =
                forward_call_actions.condition.operational_hours?.regional
                    ?.timezone?.value;
            const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
            const rawDetailsToCollect =
                forward_call_actions.data_agent.details_to_collect;
            const detailsToCollect = Array.isArray(rawDetailsToCollect)
                ? rawDetailsToCollect
                : Object.keys(rawDetailsToCollect);
            const enableDataCollection =
                AIController.isEnabledFlag(
                    forward_call_actions?.data_agent?.data_collection ??
                    forward_call_actions?.data_agent?.dataCollection ??
                    forward_call_actions?.enableDataCollection ??
                    forward_call_actions?.enable_data_collection,
                ) && detailsToCollect.length > 0;
            const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(
                req.body,
                forward_call_actions,
                agentVoice,
            );
            const activeForwardCallActions = {
                ...forward_call_actions,
                languageMode: runtimeLanguageConfig.languageMode,
                allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                receptionist_builder: {
                    ...(forward_call_actions?.receptionist_builder || {}),
                    draft: false,
                    voice: {
                        ...(forward_call_actions?.receptionist_builder?.voice || {}),
                        language: runtimeLanguageConfig.language,
                        languageMode: runtimeLanguageConfig.languageMode,
                        allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                    },
                },
            };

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
                temperature: forward_call_actions?.temperature,
                detailsToCollect,
                agentAudioRecording:
                    forward_call_actions?.agentAudioRecording ?? "",
                agentTranscript: forward_call_actions?.agentTranscript ?? "",
                idleReminder: forward_call_actions?.idleReminder ?? 15,
                idleReminderRetry: forward_call_actions?.idleReminderRetry ?? 3,
                widgetHeaderColor,
                widgetBubbleBackground,
                widgetBubbleTextColor,
                widgetIconColor,
                widgetSendButtonColor,
                widgetLoaderColor,
                additionalSystemPrompt: additionalSystemPrompt,
                useMessageExactly: true,
                maxSessionDuration:
                    forward_call_actions?.maxSessionDuration || 5,
                enableKnowledgeBase: true,
                enableHumanHandoff: forward_call_actions?.enableHumanHandoff ?? true,
                enableCallbackScheduling: forward_call_actions?.enableCallbackScheduling ?? true,
                enableAppointmentScheduling: false,
                enableDataCollection: enableDataCollection,
                dataPostUrl: dataPostUrl,
                callbackBusinessHours,
                timezone: timezone,
                callbackBusinessTimezone: timezone,
            };

            try {
                const agentId = String(req.body?.agentId || req.body?.agent_uuid || uuidv4());
                const tenantPayload = {
                    ...req.body,
                    agent_uuid: agentId,
                    status: "active",
                    language: runtimeLanguageConfig.language,
                    languageMode: runtimeLanguageConfig.languageMode,
                    allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                    useMessageExactly: false,
                    forward_call_actions: activeForwardCallActions,
                };
                delete (tenantPayload as any).token;

                const savedAgent = await AiMongoService.createOrUpdateAgent(
                    userData,
                    "call",
                    tenantPayload,
                );
                await AIController.saveWidgetRegistry(
                    userData,
                    savedAgent,
                    "voice",
                );

                return response.status(200).json({ agentId });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
        }
    }

    public async aiReceptionistDraftCreate(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            const agentId = String(req.body?.agentId || req.body?.agent_uuid || uuidv4());
            const forwardCallActions = req.body?.forward_call_actions || {};
            const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(
                req.body,
                forwardCallActions,
                req.body?.agentVoice,
            );
            const tenantPayload = {
                ...req.body,
                agent_uuid: agentId,
                status: "inactive",
                language: runtimeLanguageConfig.language,
                languageMode: runtimeLanguageConfig.languageMode,
                allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                useMessageExactly: false,
                forward_call_actions: {
                    ...forwardCallActions,
                    languageMode: runtimeLanguageConfig.languageMode,
                    allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                    receptionist_builder: {
                        ...(forwardCallActions?.receptionist_builder || {}),
                        draft: true,
                        draft_saved_at: new Date().toISOString(),
                        voice: {
                            ...(forwardCallActions?.receptionist_builder?.voice || {}),
                            language: runtimeLanguageConfig.language,
                            languageMode: runtimeLanguageConfig.languageMode,
                            allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                        },
                    },
                },
            };
            delete (tenantPayload as any).token;

            const savedAgent = await AiMongoService.createOrUpdateAgent(
                userData,
                "call",
                tenantPayload,
            );

            return response.status(200).json({
                agentId,
                data: savedAgent,
            });
        } catch (error: any) {
            return response.status(error?.statusCode || 500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error?.message}`,
                    },
                }),
            );
        }
    }

    public async aiAgentType(req: IRequest, response: Response) {
        try {
            const { type } = req.body as Record<string, string | undefined>;

            const data = await AiAgentType.findAll({
                where: {active: true},
                attributes: [
                    "label",
                    "value",
                    "welcome_greeting",
                    [ literal(type === "voice" ? "voicePrompt" : "chatPrompt"), "systemPrompt"],
                ],
            });
            
            return response.status(200).json(data);
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
        }
    }

    public async aiReceptionistList(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            const result = await AiMongoService.listAgents(userData, "call", req.body);
            const responseData = {
                success: true,
                data: {
                    message: "Agent List",
                    result,
                },
            };
            const rows = responseData?.data?.result?.rows || [];

            for (const row of rows) {
                const did_uuids = row.did_uuid;
                const finalDids = [];
                if (did_uuids && did_uuids.length) {
                    for (let did_uuid of did_uuids) {
                        const did_number = await DIDNumber.findOne({
                            where: { uuid: did_uuid },
                            attributes: ["uuid", "did_number"],
                        });
                        finalDids.push(did_number);
                    }
                }
                row.did_uuid = finalDids;
            }

            responseData.data.result.rows = await AIController.attachAi360WidgetKeys(
                userData,
                rows,
            );
            
            return response.status(200).json(responseData);
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiReceptionistMetrics(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const companyUuid = String(userData?.company_uuid || "").trim();
        const agentIds = Array.isArray(req.body?.agentIds)
            ? req.body.agentIds.map((id: any) => String(id || "").trim()).filter(Boolean)
            : [];
        const dateFilters = req.body?.date_filters || {};
        const from = req.body?.startDate || dateFilters.from;
        const to = req.body?.endDate || dateFilters.to;
        const startDate = from
            ? new Date(`${from}T00:00:00.000Z`)
            : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const endDate = to ? new Date(`${to}T23:59:59.999Z`) : new Date();

        await AIController.aggregateUnaggregatedLiveKitSessions({
            companyUuid,
            channel: "call",
            startDate,
            endDate,
            agentIds,
        });
        const liveKitAnalytics = await AIController.getLiveKitDailyAnalytics({
            companyUuid,
            channel: "call",
            startDate,
            endDate,
            agentIds,
        });

        const rows = Array.from(liveKitAnalytics.agentMap.values()).map((stats: any) => {
            const callsHandled = stats.session_calls || 0;
            const handoffs = stats.handoffs || 0;
            const sentimentCalls = stats.sentiment_calls || 0;
            const sentimentCounts = stats.sentiment_counts || AIController.emptySentimentCounts();
            const sentimentScores = AIController.averageSentimentScores(
                stats.sentiment_score_totals || AIController.emptySentimentCounts(),
                sentimentCalls,
            );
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
            sentiment_scores: AIController.averageSentimentScores(
                liveKitAnalytics.sentimentScoreTotals,
                totalSentimentCalls,
            ),
            sentiment_label: AIController.sentimentLabelFromCounts(
                liveKitAnalytics.sentimentCounts,
                totalSentimentCalls,
            ),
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
    }

    public async aiReceptionistAnalytics(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const { agentId, startDate, endDate } = req.body;
        const selectedAgentId = String(req.body?.agent_uuid || agentId || "").trim();
        const viewerTimeZone = AIController.normalizeAnalyticsTimeZone(req.body?.timezone);

        const responseData: Record<string, any> = {};
        const analyticsData = responseData;
        const companyUuid = String(userData?.company_uuid || "").trim();
        const sentimentStart = new Date(`${startDate}T00:00:00.000Z`);
        const sentimentEnd = new Date(`${endDate}T23:59:59.999Z`);
        await AIController.aggregateUnaggregatedLiveKitSessions({
            companyUuid,
            channel: "call",
            startDate: sentimentStart,
            endDate: sentimentEnd,
            agentId: selectedAgentId,
        });
        const [liveKitAnalytics, viewerHourMap] = await Promise.all([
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

        const sentimentCounts: Record<string, number> = liveKitAnalytics.sentimentCounts;
        const agentSentimentMap = new Map<string, any>();
        const dailySentimentMap = new Map<string, any>();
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
            if (!item.sentiment_calls) continue;
            agentSentimentMap.set(item.agent_uuid, {
                agent_uuid: item.agent_uuid,
                agent_name: item.agent_name,
                sentiment_calls: item.sentiment_calls,
                sentiment_score_total: item.sentiment_score_total,
                sentiment_counts: item.sentiment_counts,
            });
        }

        for (const item of sessionDailyMap.values()) {
            if (!item.sentiment_calls) continue;
            dailySentimentMap.set(item.date, {
                date: item.date,
                sentiment_calls: item.sentiment_calls,
                sentiment_score_total: item.sentiment_score_total,
                sentiment_counts: item.sentiment_counts,
            });
        }

        const agentSentiments = Array.from(agentSentimentMap.values()).map((item: any) => ({
            agent_uuid: item.agent_uuid,
            agent_name: item.agent_name,
            sentiment_calls: item.sentiment_calls,
            avg_sentiment: item.sentiment_calls
                ? Number((item.sentiment_score_total / item.sentiment_calls).toFixed(2))
                : 0,
            sentiment_counts: item.sentiment_counts,
        }));
        const agentSentimentById = new Map(agentSentiments.map((item: any) => [item.agent_uuid, item]));
        const baseAgentBreakdown = Array.isArray(analyticsData.agent_breakdown)
            ? analyticsData.agent_breakdown
            : Array.isArray(analyticsData.per_receptionist_breakdown)
              ? analyticsData.per_receptionist_breakdown
              : [];
        const filteredBaseAgentBreakdown = selectedAgentId
            ? baseAgentBreakdown.filter((item: any) =>
                String(item.agent_uuid || item.id || "").trim() === selectedAgentId,
            )
            : baseAgentBreakdown;
        const agentBreakdown = filteredBaseAgentBreakdown.map((item: any) => {
            const itemAgentId = String(item.agent_uuid || item.id || "").trim();
            const sentiment = agentSentimentById.get(itemAgentId);
            const sessionStats = sessionAgentMap.get(itemAgentId);
            const totalCalls = sessionStats ? Number(sessionStats.session_calls || 0) : 0;
            const handoffs = sessionStats ? Number(sessionStats.handoffs || 0) : 0;
            const sessionCsatCount = Number(sessionStats?.csat_count || 0);
            return {
                ...item,
                ...(sessionStats || {}),
                ...(sentiment || {}),
                total_calls: totalCalls,
                calls_handled: totalCalls,
                handoffs,
                resolution_rate: totalCalls
                    ? Number((((totalCalls - handoffs) / totalCalls) * 100).toFixed(2))
                    : 0,
                average_call_duration: sessionStats?.duration_count
                    ? Math.round(sessionStats.total_duration_seconds / sessionStats.duration_count)
                    : 0,
                avg_confidence: sessionStats?.confidence_count
                    ? Number((sessionStats.confidence_score_total / sessionStats.confidence_count).toFixed(2))
                    : null,
                csat_count: sessionCsatCount,
                csat: sessionCsatCount
                    ? Number((Number(sessionStats?.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                    : null,
                avg_csat: sessionCsatCount
                    ? Number((Number(sessionStats?.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                    : null,
            };
        });
        const existingAgentIds = new Set(
            agentBreakdown.map((item: any) => String(item.agent_uuid || item.id || "").trim()).filter(Boolean),
        );
        for (const item of agentSentiments) {
            if (!existingAgentIds.has(item.agent_uuid)) {
                const sessionStats = sessionAgentMap.get(item.agent_uuid);
                const totalCalls = Number(sessionStats?.session_calls || 0);
                const handoffs = Number(sessionStats?.handoffs || 0);
                const sessionCsatCount = Number(sessionStats?.csat_count || 0);
                agentBreakdown.push(sessionStats ? {
                    ...sessionStats,
                    ...item,
                    total_calls: totalCalls,
                    calls_handled: totalCalls,
                    handoffs,
                    resolution_rate: totalCalls
                        ? Number((((totalCalls - handoffs) / totalCalls) * 100).toFixed(2))
                        : 0,
                    average_call_duration: sessionStats.duration_count
                        ? Math.round(sessionStats.total_duration_seconds / sessionStats.duration_count)
                        : 0,
                    avg_confidence: sessionStats.confidence_count
                        ? Number((sessionStats.confidence_score_total / sessionStats.confidence_count).toFixed(2))
                        : null,
                    csat_count: sessionCsatCount,
                    csat: sessionCsatCount
                        ? Number((Number(sessionStats.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                        : null,
                    avg_csat: sessionCsatCount
                        ? Number((Number(sessionStats.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                        : null,
                } : item);
                existingAgentIds.add(item.agent_uuid);
            }
        }
        for (const item of sessionAgentMap.values()) {
            if (!existingAgentIds.has(item.agent_uuid)) {
                const totalCalls = Number(item.session_calls || 0);
                const handoffs = Number(item.handoffs || 0);
                const sessionCsatCount = Number(item.csat_count || 0);
                agentBreakdown.push({
                    ...item,
                    total_calls: totalCalls,
                    calls_handled: totalCalls,
                    resolution_rate: totalCalls
                        ? Number((((totalCalls - handoffs) / totalCalls) * 100).toFixed(2))
                        : 0,
                    average_call_duration: item.duration_count
                        ? Math.round(item.total_duration_seconds / item.duration_count)
                        : 0,
                    avg_confidence: item.confidence_count
                        ? Number((item.confidence_score_total / item.confidence_count).toFixed(2))
                        : null,
                    csat_count: sessionCsatCount,
                    csat: sessionCsatCount
                        ? Number((Number(item.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                        : null,
                    avg_csat: sessionCsatCount
                        ? Number((Number(item.csat_score_total || 0) / sessionCsatCount).toFixed(2))
                        : null,
                });
                existingAgentIds.add(item.agent_uuid);
            }
        }

        const sessionCalls = liveKitAnalytics.totalSessions;
        const dailyBreakdown: any[] = [];
        for (const item of sessionDailyMap.values()) {
            if (!dailyBreakdown.some((day: any) => String(day.date || "").slice(0, 10) === item.date)) {
                dailyBreakdown.push({
                    date: item.date,
                    calls_handled: item.session_calls,
                    ...item,
                });
            }
        }
        dailyBreakdown.sort((left: any, right: any) => String(left.date).localeCompare(String(right.date)));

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
        analyticsData.conversation_topics = analyticsData.top_user_intents.map((item: any) => ({
            name: item.intent,
            count: item.count,
            percentage: item.percentage,
        }));
        analyticsData.sentiment_trend = Array.from(dailySentimentMap.values())
            .sort((left: any, right: any) => String(left.date).localeCompare(String(right.date)))
            .map((item: any) => ({
                date: item.date,
                score: item.sentiment_calls
                    ? Number((item.sentiment_score_total / item.sentiment_calls).toFixed(2))
                    : 0,
                count: item.sentiment_calls,
                sentiment_counts: item.sentiment_counts,
            }));

        return response.status(200).json(responseData);
    }

    public async aiReceptionistUpdate(req: IRequest, response: Response) {
        try {
            const userData = req.auth as IAuth;

            const {
                agentName,
                agentType,
                systemPrompt,
                firstMessage,
                agentVoice,
                agentVoiceGender,
                forward_call_actions,
                agentId,
            } = req.body;

            const additionalSystemPrompt = ``;

            req.body.systemPrompt = systemPrompt;
            req.body.additionalSystemPrompt = additionalSystemPrompt;

            const callbackBusinessHours = AIController.buildCallbackBusinessHours(
                forward_call_actions?.condition?.operational_hours,
            );
            const timezone =
                forward_call_actions.condition.operational_hours?.regional
                    ?.timezone?.value;
            const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
            const rawDetailsToCollect =
                forward_call_actions.data_agent.details_to_collect;
            const detailsToCollect = Array.isArray(rawDetailsToCollect)
                ? rawDetailsToCollect
                : Object.keys(rawDetailsToCollect);
            const enableDataCollection =
                AIController.isEnabledFlag(
                    forward_call_actions?.data_agent?.data_collection ??
                    forward_call_actions?.data_agent?.dataCollection ??
                    forward_call_actions?.enableDataCollection ??
                    forward_call_actions?.enable_data_collection,
                ) && detailsToCollect.length > 0;
            const runtimeLanguageConfig = AIController.buildRuntimeLanguageConfig(
                req.body,
                forward_call_actions,
                agentVoice,
            );
            const shouldPublishDraft = String(req.body?.status || "").toLowerCase() === "active";
            const updateForwardCallActions = {
                ...forward_call_actions,
                languageMode: runtimeLanguageConfig.languageMode,
                allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                receptionist_builder: {
                    ...(forward_call_actions?.receptionist_builder || {}),
                    ...(shouldPublishDraft ? { draft: false } : {}),
                    voice: {
                        ...(forward_call_actions?.receptionist_builder?.voice || {}),
                        language: runtimeLanguageConfig.language,
                        languageMode: runtimeLanguageConfig.languageMode,
                        allowedLanguages: runtimeLanguageConfig.allowedLanguages,
                    },
                },
            };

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
                temperature: forward_call_actions?.temperature,
                detailsToCollect,
                agentAudioRecording: forward_call_actions?.agentAudioRecording,
                agentTranscript: forward_call_actions?.agentTranscript,
                idleReminder: forward_call_actions?.idleReminder || 15,
                idleReminderRetry: forward_call_actions?.idleReminderRetry || 3,
                maxSessionDuration:
                    forward_call_actions?.maxSessionDuration || 5,
                enableKnowledgeBase: true,
                enableHumanHandoff: forward_call_actions?.enableHumanHandoff ?? true,
                enableCallbackScheduling: forward_call_actions?.enableCallbackScheduling ?? true,
                enableAppointmentScheduling: false,
                enableDataCollection: enableDataCollection,
                dataPostUrl: dataPostUrl,
                callbackBusinessHours,
                timezone: timezone,
                callbackBusinessTimezone: timezone,
            };

            try {
                const savedAgent = await AiMongoService.createOrUpdateAgent(
                    userData,
                    "call",
                    {
                        agent_uuid: agentUpdatePayload?.agentId,
                        ...req.body,
                        forward_call_actions: updateForwardCallActions,
                        useMessageExactly: false,
                    },
                );
                await AIController.saveWidgetRegistry(
                    userData,
                    savedAgent,
                    "voice",
                );

                return response.status(200).json({
                    success: true,
                    data: {
                        message: savedAgent,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiReceptionistDelete(req: IRequest, response: Response) {
        const { agentId } = req.body;
        const userData = req.auth as IAuth;
        try {
            try {
                const agent = await AiMongoService.findAgent(userData, "call", { uuid: agentId });

                if (!agent) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }),
                    );
                }

                const linkedAgentId =
                    agent?.agent_uuid || agentId;

                await AIController.deleteAgentKnowledgeBases(
                    userData,
                    agent,
                );

                await AIController.clearReceptionistDidMappings(
                    userData?.company_uuid,
                    linkedAgentId,
                );

                await AiMongoService.deleteAgent(userData, "call", agentId);
                await AIController.deleteWidgetRegistry(
                    agent,
                );

                return sendSuccess(response, API_RESPONSE.SUCCESS, null, 200);
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async addDidToReceptionist(req: IRequest, response: Response) {
        const { agentId, did_uuid, forward_call_actions } = req.body;
        const userData = req.auth as IAuth;
        try {
            try {
                const agent = await AiMongoService.findAgent(userData, "call", { uuid: agentId });

                if (!agent) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }),
                    );
                }

                // const forward_call_actions = agent?.data?.data?.result?.forward_call_actions
                forward_call_actions.call_handling.business_hours = {
                    // "ai_forward_to": {
                    //   "type": "HANGUP",
                    //   "value": "HANGUP",
                    //   "label": "Hangup",
                    //   "name": "Hangup"
                    // },
                    label: agent?.agentName,
                    name: agent?.agentName,
                    type: "AI",
                    value: agent?.agent_uuid,
                };

                await DIDNumber.update(
                    {
                        forward_call_actions:
                            JSON.stringify(forward_call_actions),
                        site_uuid: forward_call_actions?.did_info?.site,
                    },
                    {
                        where: { uuid: did_uuid }, // Condition to match the record
                    },
                );
                const savedAgent = await AiMongoService.setAgentDid(
                    userData,
                    agentId,
                    did_uuid,
                );

                return response.status(200).json({
                    success: true,
                    data: {
                        message: savedAgent,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async removeDidToReceptionist(req: IRequest, response: Response) {
        const { agentId, did_uuid } = req.body;
        const userData = req.auth as IAuth;
        try {
            try {
                const agent = await AiMongoService.findAgent(userData, "call", { uuid: agentId });

                if (!agent) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }),
                    );
                }

                const findDid = await DIDNumber.findOne({
                    where: {
                        uuid: did_uuid,
                    },
                });

                if (!findDid) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }),
                    );
                }

                const forward_call_actions: any = JSON.parse(
                    findDid?.forward_call_actions!,
                );
                forward_call_actions.call_handling.business_hours = {
                    label: null,
                    name: null,
                    type: null,
                    value: null,
                };

                findDid.forward_call_actions =
                    JSON.stringify(forward_call_actions);
                await findDid.save();
                const savedAgent = await AiMongoService.removeAgentDid(
                    userData,
                    agentId,
                    did_uuid,
                );

                return response.status(200).json({
                    success: true,
                    data: {
                        message: savedAgent,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    private static clearForwardingActionFields(action: any): boolean {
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

    private static async clearReceptionistDidMappings(
        companyUuid: string,
        agentId: string,
    ): Promise<void> {
        if (!companyUuid || !agentId) {
            return;
        }

        const didNumbers = await DIDNumber.findAll({
            where: {
                company_uuid: companyUuid,
                [Op.and]: [
                    sequelize.where(
                        sequelize.literal(
                            `JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value'))`,
                        ),
                        agentId,
                    ),
                ],
            },
        });

        for (const didNumber of didNumbers) {
            const rawForwardCallActions = didNumber.forward_call_actions;

            if (
                !rawForwardCallActions ||
                typeof rawForwardCallActions !== "string" ||
                !isValidJson(rawForwardCallActions)
            ) {
                continue;
            }

            const forwardCallActions = JSON.parse(rawForwardCallActions);
            const businessHours =
                forwardCallActions?.call_handling?.business_hours;

            if (businessHours?.value !== agentId) {
                continue;
            }

            const businessHoursUpdated =
                AIController.clearForwardingActionFields(businessHours);

            if (!businessHoursUpdated) {
                continue;
            }

            didNumber.forward_call_actions = JSON.stringify(forwardCallActions);
            await didNumber.save();
        }
    }
    /**AI Receptionists */

    /**AI Chat Agents */
    public async getSiteCrawl(req: IRequest, response: Response) {
        const siteUrl =
            `${req.body?.site_url || req.body?.siteUrl || req.body?.url || ""}`.trim();

        if (!siteUrl) {
            return sendError(response, "site_url is required");
        }

        try {
            const urls = await AIController.getSiteUrls(siteUrl);
            return response
                .status(200)
                .json(AIController.sortCrawledUrls(urls));
        } catch (error: any) {
            return sendError(response, error.message || "AI error");
        }
    }

    private static async getSiteUrls(siteUrl: string): Promise<string[]> {
        const normalizedSiteUrl = AIController.normalizeSiteUrl(siteUrl);
        const sitemapCandidates =
            await AIController.resolveSitemapCandidates(normalizedSiteUrl);
        let notFoundDetected = false;

        for (const sitemapUrl of sitemapCandidates) {
            try {
                const urls = await AIController.parseSitemap(
                    sitemapUrl,
                    new Set(),
                );
                if (urls.length > 0) {
                    return Array.from(new Set(urls));
                }
            } catch (error: any) {
                if (
                    axios.isAxiosError(error) &&
                    [401, 403, 404].includes(Number(error.response?.status))
                ) {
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
    }

    private static sortCrawledUrls(urls: string[]): string[] {
        const collator = new Intl.Collator(undefined, {
            sensitivity: "base",
            numeric: true,
        });

        const normalizePath = (pathname: string): string => {
            if (!pathname || pathname === "/") {
                return "/";
            }

            const trimmedPath =
                pathname.endsWith("/") && pathname.length > 1
                    ? pathname.slice(0, -1)
                    : pathname;

            const lowerPath = trimmedPath.toLowerCase();
            if (
                lowerPath === "/index" ||
                lowerPath === "/index.html" ||
                lowerPath === "/home"
            ) {
                return "/";
            }

            return lowerPath;
        };

        const parseSortableUrl = (rawUrl: string) => {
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
            } catch (error) {
                return null;
            }
        };

        return Array.from(new Set(urls.filter(Boolean)))
            .map((url) => ({ raw: url, parsed: parseSortableUrl(url) }))
            .sort((a, b) => {
                if (a.parsed && b.parsed) {
                    const originCompare = collator.compare(
                        a.parsed.origin,
                        b.parsed.origin,
                    );
                    if (originCompare !== 0) {
                        return originCompare;
                    }

                    if (a.parsed.isRoot !== b.parsed.isRoot) {
                        return a.parsed.isRoot ? -1 : 1;
                    }

                    const sharedDepth = Math.min(
                        a.parsed.segments.length,
                        b.parsed.segments.length,
                    );

                    for (let index = 0; index < sharedDepth; index += 1) {
                        const segmentCompare = collator.compare(
                            a.parsed.segments[index],
                            b.parsed.segments[index],
                        );
                        if (segmentCompare !== 0) {
                            return segmentCompare;
                        }
                    }

                    if (a.parsed.segments.length !== b.parsed.segments.length) {
                        return (
                            a.parsed.segments.length - b.parsed.segments.length
                        );
                    }

                    const pathCompare = collator.compare(
                        a.parsed.path,
                        b.parsed.path,
                    );
                    if (pathCompare !== 0) {
                        return pathCompare;
                    }

                    const searchCompare = collator.compare(
                        a.parsed.search,
                        b.parsed.search,
                    );
                    if (searchCompare !== 0) {
                        return searchCompare;
                    }

                    const hashCompare = collator.compare(
                        a.parsed.hash,
                        b.parsed.hash,
                    );
                    if (hashCompare !== 0) {
                        return hashCompare;
                    }
                } else if (a.parsed || b.parsed) {
                    return a.parsed ? -1 : 1;
                }

                return collator.compare(
                    a.raw.toLowerCase(),
                    b.raw.toLowerCase(),
                );
            })
            .map(({ raw }) => raw);
    }

    private static normalizeSiteUrl(siteUrl: string): URL {
        const trimmedUrl = siteUrl.trim();
        const urlWithProtocol = /^https?:\/\//i.test(trimmedUrl)
            ? trimmedUrl
            : `https://${trimmedUrl}`;

        try {
            return new URL(urlWithProtocol);
        } catch (error) {
            throw new Error("Invalid site_url provided");
        }
    }

    private static async resolveSitemapCandidates(
        siteUrl: URL,
    ): Promise<string[]> {
        const candidates: string[] = [];

        const addUniqueCandidate = (url: string) => {
            if (!candidates.includes(url)) {
                candidates.push(url);
            }
        };

        const pathname = siteUrl.pathname || "/";
        const pathnameEndsWithXml = pathname.toLowerCase().endsWith(".xml");

        if (pathnameEndsWithXml) {
            addUniqueCandidate(siteUrl.toString());
        } else {
            const cleanPath = pathname.endsWith("/")
                ? pathname.slice(0, -1)
                : pathname;
            if (cleanPath && cleanPath !== "/") {
                addUniqueCandidate(
                    new URL(
                        `${cleanPath}/sitemap.xml`,
                        siteUrl.origin,
                    ).toString(),
                );
            }
        }

        addUniqueCandidate(new URL("/sitemap.xml", siteUrl.origin).toString());

        const robotsSitemaps = await AIController.getSitemapUrlsFromRobots(
            siteUrl.origin,
        );
        for (const robotsSitemap of robotsSitemaps) {
            addUniqueCandidate(robotsSitemap);
        }

        return candidates;
    }

    private static async getSitemapUrlsFromRobots(
        origin: string,
    ): Promise<string[]> {
        const robotsUrl = new URL("/robots.txt", origin).toString();

        try {
            const { data } = await axios.get(robotsUrl, SITE_CRAWL_REQUEST_CONFIG);
            if (typeof data !== "string") {
                return [];
            }

            const lines = data.split(/\r?\n/);
            const sitemapUrls: string[] = [];

            for (const line of lines) {
                const match = line.match(/^\s*sitemap:\s*(\S+)\s*$/i);
                if (!match || !match[1]) {
                    continue;
                }

                try {
                    sitemapUrls.push(new URL(match[1], origin).toString());
                } catch (error) {
                    continue;
                }
            }

            return sitemapUrls;
        } catch (error: any) {
            if (
                axios.isAxiosError(error) &&
                [401, 403, 404].includes(Number(error.response?.status))
            ) {
                return [];
            }
            throw error;
        }
    }

    private static async parseSitemap(
        url: string,
        visitedSitemaps: Set<string>,
    ): Promise<string[]> {
        const normalizedUrl = url.trim();
        if (!normalizedUrl || visitedSitemaps.has(normalizedUrl)) {
            return [];
        }

        visitedSitemaps.add(normalizedUrl);
        const { data } = await axios.get(
            normalizedUrl,
            SITE_CRAWL_REQUEST_CONFIG,
        );

        const parser = new xml2js.Parser();
        let result: any = null;
        try {
            result = await parser.parseStringPromise(data);
        } catch (error) {
            return [];
        }

        if (result.urlset) {
            const urls = Array.isArray((result.urlset as UrlSet).url)
                ? (result.urlset as UrlSet).url
                : [];

            return urls
                .map((u) => u?.loc?.[0])
                .filter((sitemapUrl) => Boolean(sitemapUrl));
        }

        if (result.sitemapindex) {
            const sitemaps = Array.isArray((result.sitemapindex as SitemapIndex).sitemap)
                ? (result.sitemapindex as SitemapIndex).sitemap
                : [];

            let all: string[] = [];

            for (const sm of sitemaps) {
                if (!sm?.loc?.[0]) {
                    continue;
                }

                const childSitemapUrl = new URL(
                    sm.loc[0],
                    normalizedUrl,
                ).toString();
                const childUrls = await AIController.parseSitemap(
                    childSitemapUrl,
                    visitedSitemaps,
                );
                all = all.concat(childUrls);
            }

            return all;
        }

        return [];
    }

    public async aiChatAgentCreate(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        const {
            agentName,
            agentType,
            firstMessage,
            systemPrompt,
            language,
            agentVoice,
            widgetHeaderColor,
            widgetBubbleBackground,
            widgetBubbleTextColor,
            widgetIconColor,
            widgetSendButtonColor,
            widgetLoaderColor,
            text_uuid,
            url_uuid,
            pdf_uuid,
            forward_call_actions,
        } = req.body;

        const origin = req.headers.origin;
        const referer = req.headers.referer;
        let domain: string | null = null;

        if (origin) {
            domain = new URL(origin).hostname;
        } else if (referer) {
            domain = new URL(referer).hostname;
        }

        req.body.domain = domain;

        try {
            const additionalSystemPrompt = ``;

            req.body.additionalSystemPrompt = additionalSystemPrompt;

            const callbackBusinessHours = AIController.buildCallbackBusinessHours(
                forward_call_actions?.condition?.operational_hours,
            );
            const timezone =
                forward_call_actions.condition.operational_hours?.regional
                    ?.timezone?.value;
            const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
            const rawDetailsToCollect =
                forward_call_actions.data_agent.details_to_collect;
            const detailsToCollect = Array.isArray(rawDetailsToCollect)
                ? rawDetailsToCollect
                : Object.keys(rawDetailsToCollect);
            const enableDataCollection =
                AIController.isEnabledFlag(
                    forward_call_actions?.data_agent?.data_collection ??
                    forward_call_actions?.data_agent?.dataCollection ??
                    forward_call_actions?.enableDataCollection ??
                    forward_call_actions?.enable_data_collection,
                ) && detailsToCollect.length > 0;
            const activeForwardCallActions = {
                ...forward_call_actions,
                chatbot_builder: {
                    ...(forward_call_actions?.chatbot_builder || {}),
                    draft: false,
                },
            };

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
                temperature: forward_call_actions?.temperature,
                detailsToCollect,
                agentAudioRecording:
                    forward_call_actions?.agentAudioRecording ?? "",
                agentTranscript: forward_call_actions?.agentTranscript ?? "",
                idleReminder: forward_call_actions?.idleReminder ?? 15,
                idleReminderRetry: forward_call_actions?.idleReminderRetry ?? 3,
                widgetHeaderColor,
                widgetBubbleBackground,
                widgetBubbleTextColor,
                widgetIconColor,
                widgetSendButtonColor,
                widgetLoaderColor,
                useMessageExactly: true,
                maxSessionDuration:
                    forward_call_actions?.maxSessionDuration ?? 5,
                enableKnowledgeBase: true,
                enableHumanHandoff: forward_call_actions?.enableHumanHandoff ?? true,
                enableCallbackScheduling: forward_call_actions?.enableCallbackScheduling ?? true,
                enableAppointmentScheduling: false,
                enableDataCollection: enableDataCollection,
                dataPostUrl: dataPostUrl,
                callbackBusinessHours,
                timezone: timezone,
                callbackBusinessTimezone: timezone,
            };

            try {
                const agentId = String(req.body?.agentId || req.body?.agent_uuid || uuidv4());
                const tenantPayload = {
                    ...req.body,
                    agent_uuid: agentId,
                    integration_uuid: req.body?.integration_uuid || "",
                    status: "active",
                    useMessageExactly: false,
                    forward_call_actions: activeForwardCallActions,
                };
                delete (tenantPayload as any).token;

                const savedAgent = await AiMongoService.createOrUpdateAgent(
                    userData,
                    "chat",
                    tenantPayload,
                );
                await AIController.saveWidgetRegistry(
                    userData,
                    savedAgent,
                    "chat",
                );

                return response.status(200).json({ agentId });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
            //return super.sendError(response, error.message || "AI error");
        }
    }

    public async extractKnowledgeReviewPdfText(req: IRequest, response: Response) {
        const files = (req.files || []) as Express.Multer.File[];

        try {
            if (!files.length) {
                throw new Error("At least one PDF file is required.");
            }

            const pdfParse = require("pdf-parse");
            const pdf: string[] = [];

            for (const file of files.slice(0, 10)) {
                const parsed = await pdfParse(file.buffer);
                const text = String(parsed?.text || "").trim();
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
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
        }
    }

    public async aiChatAgentDraftCreate(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            const agentId = String(req.body?.agentId || req.body?.agent_uuid || uuidv4());
            const forwardCallActions = req.body?.forward_call_actions || {};
            const tenantPayload = {
                ...req.body,
                agent_uuid: agentId,
                status: "inactive",
                useMessageExactly: false,
                forward_call_actions: {
                    ...forwardCallActions,
                    chatbot_builder: {
                        ...(forwardCallActions?.chatbot_builder || {}),
                        draft: true,
                        draft_saved_at: new Date().toISOString(),
                    },
                },
            };
            delete (tenantPayload as any).token;

            const savedAgent = await AiMongoService.createOrUpdateAgent(
                userData,
                "chat",
                tenantPayload,
            );

            return response.status(200).json({
                agentId,
                data: savedAgent,
            });
        } catch (error: any) {
            return response.status(error?.statusCode || 500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error?.message}`,
                    },
                }),
            );
        }
    }

    public async aiChatAgentList(req: IRequest, response: Response) {
        // const {
        //     length = "25",
        //     page = "1",
        //     search = null,
        //     sort_col = "id",
        //     sort_dir = "DESC",
        //     type,
        // } = req.body as Record<string, string | undefined>;

        // const limit = parseInt(length, 25) || 25;
        const userData = req.auth as IAuth;

        try {
            const result = await AiMongoService.listAgents(userData, "chat", req.body);
            const responseData = {
                success: true,
                data: {
                    message: "Agent List",
                    result,
                },
            };
            const rows = responseData?.data?.result?.rows || [];

            responseData.data.result.rows = await AIController.attachAi360WidgetKeys(
                userData,
                rows,
            );

            return response.status(200).json(responseData);
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async agentBillingList(req: IRequest, response: Response) {
        try {
            const userData = req.auth as IAuth;

            const result = await AiMongoService.listAgents(userData, "all", req.body);

            const responseData = {
                success: true,
                data: {
                    message: "Agent List",
                    result,
                },
            };

            const resultData = responseData.data.result as any;
            const rows = resultData?.rows || [];

            const agentIds = rows
                .map((row: any) => String(row?.agent_uuid || "").trim())
                .filter(Boolean);

            const agentUsageRows = agentIds.length
                ? await LiveKitAgentSession.aggregate([
                      {
                          $match: {
                              company_uuid: userData?.company_uuid,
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
            const agentUsageMap = new Map(
                agentUsageRows.map((item: any) => [String(item?._id || ""), item]),
            );

            resultData.rows = rows.map((row: any) => {
                const usage = agentUsageMap.get(String(row?.agent_uuid || "")) as any;

                return {
                    agent_uuid: row?.agent_uuid,
                    agentName: row?.agentName,
                    agentType: row?.agentType,
                    channel: row?.channel,
                    cost_total_usd: Number(Number(usage?.cost_total_usd || 0).toFixed(4)),
                    used_minutes: row?.channel === "call" ? Number(usage?.used_minutes || 0) : 0,
                    used_messages: row?.channel === "chat" ? Number(usage?.used_messages || 0) : 0,
                };
            });

            return response.status(200).json(responseData);
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiChatAgentMetrics(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const companyUuid = String(userData?.company_uuid || "").trim();
        const agentIds = Array.isArray(req.body?.agentIds)
            ? req.body.agentIds.map((id: any) => String(id || "").trim()).filter(Boolean)
            : [];
        const dateFilters = req.body?.date_filters || {};
        const from = req.body?.startDate || dateFilters.from;
        const to = req.body?.endDate || dateFilters.to;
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

        await AIController.aggregateUnaggregatedLiveKitSessions({
            companyUuid,
            channel: "chat",
            startDate,
            endDate,
            agentIds,
        });
        const liveKitAnalytics = await AIController.getLiveKitDailyAnalytics({
            companyUuid,
            channel: "chat",
            startDate,
            endDate,
            agentIds,
            analyticsFrom,
            analyticsTo,
        });

        const rows = Array.from(liveKitAnalytics.agentMap.values()).map((stats: any) => {
            const conversations = stats.conversations || 0;
            const handoffs = stats.handoffs || 0;
            const sentimentCalls = stats.sentiment_calls || 0;
            const sentimentCounts = stats.sentiment_counts || AIController.emptySentimentCounts();
            const sentimentScores = AIController.averageSentimentScores(
                stats.sentiment_score_totals || AIController.emptySentimentCounts(),
                sentimentCalls,
            );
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
            sentiment_scores: AIController.averageSentimentScores(
                liveKitAnalytics.sentimentScoreTotals,
                totalSentimentCalls,
            ),
            sentiment_label: AIController.sentimentLabelFromCounts(
                liveKitAnalytics.sentimentCounts,
                totalSentimentCalls,
            ),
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
    }

    public async aiChatAgentAnalytics(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const { agentId, startDate, endDate } = req.body;
        const selectedAgentId = String(req.body?.agent_uuid || agentId || "").trim();
        const viewerTimeZone = AIController.normalizeAnalyticsTimeZone(req.body?.timezone);
        const companyUuid = String(userData?.company_uuid || "").trim();
        const analyticsStart = new Date(`${startDate}T00:00:00.000Z`);
        const analyticsEnd = new Date(`${endDate}T23:59:59.999Z`);

        await AIController.aggregateUnaggregatedLiveKitSessions({
            companyUuid,
            channel: "chat",
            startDate: analyticsStart,
            endDate: analyticsEnd,
            agentId: selectedAgentId,
        });
        const [liveKitAnalytics, assistantReplyCounts, viewerHourMap] = await Promise.all([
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
        
        const dailyMap = new Map<string, any>();
        const hourlyMap = new Map<number, number>();
        const agentMap = liveKitAnalytics.agentMap;
        const sentimentCounts: Record<string, number> = liveKitAnalytics.sentimentCounts;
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

        for (
            let cursor = new Date(analyticsStart);
            cursor <= analyticsEnd;
            cursor.setUTCDate(cursor.getUTCDate() + 1)
        ) {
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
        const agentBreakdown = Array.from(agentMap.values()).map((item: any) => {
            const sentimentLabel = item.sentiment_calls
                ? item.sentiment_counts.positive >= item.sentiment_counts.neutral &&
                  item.sentiment_counts.positive >= item.sentiment_counts.negative
                    ? "positive"
                    : item.sentiment_counts.negative >= item.sentiment_counts.positive &&
                        item.sentiment_counts.negative >= item.sentiment_counts.neutral
                      ? "negative"
                      : "neutral"
                : "";
            return {
                ...item,
                resolution_rate: item.conversations
                    ? Number((((item.conversations - item.handoffs) / item.conversations) * 100).toFixed(2))
                    : 0,
                avg_sentiment: item.sentiment_calls
                    ? Number((item.sentiment_score_total / item.sentiment_calls).toFixed(2))
                    : 0,
                sentiment_label: sentimentLabel,
                scheduled_callbacks: item.scheduled_callbacks || 0,
                top_faqs: AIController.topFaqRows(item.faq_usage_counts || {}),
                csat_count: item.csat_count,
                csat: item.csat_count
                    ? Number((item.csat_score_total / item.csat_count).toFixed(2))
                    : null,
                avg_csat: item.csat_count
                    ? Number((item.csat_score_total / item.csat_count).toFixed(2))
                    : null,
                language_counts: item.language_counts || {},
                language_breakdown: AIController.languageBreakdownRows(item.language_counts || {}),
                country_counts: item.country_counts || {},
                country_breakdown: AIController.countryBreakdownRows(item.country_counts || {}),
                avg_confidence: item.confidence_count
                    ? Number((item.confidence_score_total / item.confidence_count).toFixed(2))
                    : null,
                average_response_time: item.response_time_count
                    ? Math.round(item.response_time_total_ms / item.response_time_count)
                    : null,
            };
        });
        const dailyBreakdown = Array.from(dailyMap.values()).sort((first, second) =>
            first.date.localeCompare(second.date),
        );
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
        const performanceRows = agentBreakdown.map((item: any) => ({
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
        const funnelPercentage = (value: number) =>
            conversationsHandled ? Math.round((value / conversationsHandled) * 100) : 0;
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
            resolution_breakdown: dailyBreakdown.map((day: any) => ({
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
                agent_breakdown: agentBreakdown.map((item: any) => ({
                    agent_uuid: item.agent_uuid,
                    agent_name: item.agent_name,
                    total_spend: Number(Number(item.total_cost_usd || 0).toFixed(4)),
                    tokens_used: item.tokens_used,
                    total_reply: assistantReplyCounts.agentMap.get(item.agent_uuid) || 0,
                })),
            },
        });
    }

    public async aiChatAgentUpdate(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const {
            agentName,
            agentType,
            firstMessage,
            systemPrompt,
            language,
            agentVoice,
            widgetHeaderColor,
            widgetBubbleBackground,
            widgetBubbleTextColor,
            widgetIconColor,
            widgetSendButtonColor,
            widgetLoaderColor,
            agentId,
            allowedDomain,
            forward_call_actions,
        } = req.body;

        const origin = req.headers.origin;
        const referer = req.headers.referer;
        let domain: string | null = null;

        if (origin) {
            domain = new URL(origin).hostname;
        } else if (referer) {
            domain = new URL(referer).hostname;
        }

        req.body.domain = domain;

        try {
            const additionalSystemPrompt = ``;

            req.body.additionalSystemPrompt = additionalSystemPrompt;

            const callbackBusinessHours = AIController.buildCallbackBusinessHours(
                forward_call_actions?.condition?.operational_hours,
            );
            const timezone =
                forward_call_actions.condition.operational_hours?.regional
                    ?.timezone?.value;
            const dataPostUrl = `${process.env.MAIN_API_URL}/api/ai/schedule/callback`;
            const rawDetailsToCollect =
                forward_call_actions.data_agent.details_to_collect;
            const detailsToCollect = Array.isArray(rawDetailsToCollect)
                ? rawDetailsToCollect
                : Object.keys(rawDetailsToCollect);
            const enableDataCollection =
                AIController.isEnabledFlag(
                    forward_call_actions?.data_agent?.data_collection ??
                    forward_call_actions?.data_agent?.dataCollection ??
                    forward_call_actions?.enableDataCollection ??
                    forward_call_actions?.enable_data_collection,
                ) && detailsToCollect.length > 0;
            const shouldPublishDraft = String(req.body?.status || "").toLowerCase() === "active";
            const updateForwardCallActions = shouldPublishDraft
                ? {
                    ...forward_call_actions,
                    chatbot_builder: {
                        ...(forward_call_actions?.chatbot_builder || {}),
                        draft: false,
                    },
                }
                : forward_call_actions;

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
                temperature: forward_call_actions?.temperature,
                detailsToCollect,
                agentAudioRecording:
                    forward_call_actions?.agentAudioRecording ?? "",
                agentTranscript: forward_call_actions?.agentTranscript ?? "",
                idleReminder: forward_call_actions?.idleReminder ?? 15,
                idleReminderRetry: forward_call_actions?.idleReminderRetry ?? 3,
                domain: domain,
                widgetHeaderColor,
                widgetBubbleBackground,
                widgetBubbleTextColor,
                widgetIconColor,
                widgetSendButtonColor,
                widgetLoaderColor,
                useMessageExactly: true,
                maxSessionDuration: forward_call_actions?.maxSessionDuration ?? 5,
                enableKnowledgeBase: true,
                enableHumanHandoff: forward_call_actions?.enableHumanHandoff ?? true,
                enableCallbackScheduling: forward_call_actions?.enableCallbackScheduling ?? true,
                enableAppointmentScheduling: false,
                enableDataCollection: enableDataCollection,
                dataPostUrl: dataPostUrl,
                callbackBusinessHours,
                timezone: timezone,
                callbackBusinessTimezone: timezone,
            };

            try {
                const tenantPayload = {
                    agent_uuid: agentUpdatePayload?.agentId,
                    agentName,
                    agentType,
                    company: req.body?.company,
                    role: req.body?.role,
                    description: req.body?.description,
                    status: req.body?.status,
                    firstMessage,
                    systemPrompt,
                    additionalSystemPrompt,
                    language,
                    agentVoice,
                    useMessageExactly: false,
                    text_uuid: req.body?.text_uuid,
                    url_uuid: req.body?.url_uuid,
                    pdf_uuid: req.body?.pdf_uuid,
                    site_uuid: req.body?.site_uuid,
                    did_uuid: req.body?.did_uuid,
                    forward_call_actions: updateForwardCallActions,
                    widgetHeaderColor,
                    widgetBubbleBackground,
                    widgetBubbleTextColor,
                    widgetIconColor,
                    widgetSendButtonColor,
                    widgetLoaderColor,
                    allowedDomain,
                };
                if (req.body?.integration_uuid !== undefined) {
                    (tenantPayload as any).integration_uuid = req.body.integration_uuid;
                }

                const savedAgent = await AiMongoService.createOrUpdateAgent(
                    userData,
                    "chat",
                    tenantPayload,
                );
                await AIController.saveWidgetRegistry(
                    userData,
                    savedAgent,
                    "chat",
                );

                return response.status(200).json({
                    success: true,
                    data: {
                        message: savedAgent,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiChatAgentDelete(req: IRequest, response: Response) {
        const { agentId } = req.body;
        const userData = req.auth as IAuth;
        try {
            try {
                const agent = await AiMongoService.findAgent(userData, "chat", { uuid: agentId });

                if (!agent) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }),
                    );
                }
                await AIController.deleteAgentKnowledgeBases(
                    userData,
                    agent,
                );

                await AiMongoService.deleteAgent(userData, "chat", agentId);
                await AIController.deleteWidgetRegistry(
                    agent,
                );

                return sendSuccess(response, API_RESPONSE.SUCCESS, null, 200);
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }
    /**AI Chat Agents */

    /**Legacy Chat Agents */
    public async createAgent(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            try {
                const agentId = String(req.body?.agentId || req.body?.agent_uuid || uuidv4());
                const tenantPayload = {
                    agent_uuid: agentId,
                    ...req.body,
                    useMessageExactly: false,
                };
                delete (tenantPayload as any).token;

                await AiMongoService.createOrUpdateAgent(
                    userData,
                    "call",
                    tenantPayload,
                );

                return response.status(200).json({ agentId });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }),
            );
            //return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiAgentList(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        try {
            const result = await AiMongoService.listAgents(userData, "call", req.body);
            const responseData = {
                success: true,
                data: {
                    message: "Agent List",
                    result,
                },
            };
            const rows = responseData?.data?.result?.rows || [];

            for (const row of rows) {
                const did_uuids = row.did_uuid;
                const finalDids = [];
                if (did_uuids && did_uuids.length) {
                    for (let did_uuid of did_uuids) {
                        const did_number = await DIDNumber.findOne({
                            where: { uuid: did_uuid },
                            attributes: ["uuid", "did_number"],
                        });
                        finalDids.push(did_number);
                    }
                }
                row.did_uuid = finalDids;
            }

            responseData.data.result.rows = await AIController.attachAi360WidgetKeys(
                userData,
                rows,
            );
            return response.status(200).json(responseData);
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiAgentUpdate(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            try {
                const tenantPayload = {
                    agent_uuid: req.body?.agentId || req.body?.agent_uuid,
                    ...req.body,
                    useMessageExactly: false,
                };
                delete (tenantPayload as any).token;

                const savedAgent = await AiMongoService.createOrUpdateAgent(
                    userData,
                    "call",
                    tenantPayload,
                );

                return response.status(200).json({
                    success: true,
                    data: {
                        message: savedAgent,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiAgentDelete(req: IRequest, response: Response) {
        const { agentId } = req.body;
        const userData = req.auth as IAuth;
        try {
            try {
                const agent = await AiMongoService.findAgentAnyChannel(userData, { uuid: agentId });

                if (!agent) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `Ai agent not found`,
                            },
                        }),
                    );
                }

                await AIController.deleteAgentKnowledgeBases(
                    userData,
                    agent,
                );

                await AiMongoService.deleteAgent(
                    userData,
                    agent?.channel === "chat" ? "chat" : "call",
                    agentId,
                );

                return sendSuccess(response, API_RESPONSE.SUCCESS, null, 200);
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiAgentStatus(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        const agentType = String(req.body?.agentType || req.body?.agent_type || "").toLowerCase();
        const savedAgent = await AiMongoService.updateStatus(
            userData,
            agentType === "chat" ? "chat" : "call",
            req.body,
        );
        await AIController.updateWidgetRegistryStatus(userData, req.body);

        return response.status(200).json({
            success: true,
            data: {
                message: savedAgent,
            },
        });
    }

    /**Legacy Chat Agents */

    public async aiAgentListtest(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;

        try {
            const result = await AiMongoService.listAgents(userData, "call", req.body);

            return response.status(200).json({
                success: true,
                data: {
                    message: "Agent List",
                    result,
                },
            });
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiAgentKnowledgeBaseList(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        try {
            const result = await AiMongoService.knowledgeBaseList(userData, req.body);

            return response.status(200).json({
                success: true,
                data: {
                    message: "Knowledge base list",
                    result,
                },
            });
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiAgentKnowledgeBaseDelete(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        try {
            const knowledgeBaseUuid = String(
                req.body?.uuid ||
                req.body?.ingestionId ||
                req.body?.knowledge_base_uuid ||
                "",
            ).trim();

            const result = await AiMongoService.deleteKnowledgeBase(userData, {
                ...req.body,
                uuid: knowledgeBaseUuid,
            });
            await deleteKnowledgeVectors({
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
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiIntegrationList(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        try {
            try {
                const result = await AiMongoService.integrationList(userData, req.body);
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Integration list",
                        result,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }

    public async aiIntegrationAdd(req: any, response: Response) {
        const userData = req.auth as IAuth;
        try {
            const result = await AiMongoService.addIntegration(userData, req.body);
            return response.status(200).json({
                success: true,
                data: {
                    message: "Integration added",
                    result,
                },
            });
        } catch (error: any) {
            if (error instanceof AIApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }

    public async aiIntegrationDelete(req: IRequest, response: Response) {
        const userData = req.auth as IAuth;
        try {
            try {
                const result = await AiMongoService.deleteIntegration(userData, req.body);
                return response.status(200).json({
                    success: true,
                    data: {
                        message: "Integration deleted",
                        result,
                    },
                });
            } catch (error: any) {
                if (error instanceof AIApiError) {
                    return response.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                } else {
                    return response.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }
        } catch (error: any) {
            return super.sendError(response, error.message || "AI error");
        }
    }
    
    public async aiSessionList(req: IRequest, response: Response) {
        const requestData = req.body || {};
        const agentId = String(requestData.agentId || requestData.agent_id || "").trim();
        const channel = String(requestData.channel || "").trim();
        const callUuid = String(requestData.callUuid || requestData.call_uuid || "").trim();
        const companyUuid = String(req.auth?.company_uuid || "").trim();
        const page = Math.max(1, Number(requestData.page || 1));
        const limit = Math.max(1, Math.min(200, Number(requestData.limit || 25)));
        const query: any = {
            company_uuid: companyUuid,
            ...(agentId ? { agent_id: agentId } : {}),
            ...(channel === "call" || channel === "chat" ? { channel } : {}),
            ...(callUuid ? { call_uuid: callUuid } : {}),
        };
        const [sessions, total] = await Promise.all([
            LiveKitAgentSession.find(query)
                .sort({ updated_at: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            LiveKitAgentSession.countDocuments(query),
        ]);

        const rows = sessions.map((session: any) => {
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
                ? AIController.liveKitSessionCost({
                    ...session,
                    ended_at: session.ended_at || session.last_event_at || null,
                })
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
                totalUserMessages: messages.filter((message: any) => message.role === "user").length,
                totalBotMessages: messages.filter((message: any) => message.role === "assistant").length,
                totalTokens: usage.reduce(
                    (total: number, item: any) => total + Number(item.total_tokens || 0),
                    0,
                ),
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
                costDeductionLabel: costMetric?.billing?.deductionLabel || "",
                costUnitRateUSD: costMetric ? costMetric.rateUsd : null,
                costUnitType: costMetric ? costMetric.unitType : "",
                costUnits: costMetric ? costMetric.units : null,
                averageResponseTimeMs: session.average_response_time_ms ?? null,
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
    }

    public async aiSessionMessages(req: IRequest, response: Response) {
        const requestData = req.body || {};
        const sessionId = String(requestData.sessionId || requestData.session_id || "").trim();
        const companyUuid = String(req.auth?.company_uuid || "").trim();

        const session = await LiveKitAgentSession.findOne({
            session_id: sessionId,
            company_uuid: companyUuid,
        }).lean();

        if (!session) {
            return response.status(404).json({
                success: false,
                error: { message: "Session not found" },
            });
        }

        const collectedData: any = session.collected_data || {};
        const userName = String(
            collectedData?.name?.value ||
            collectedData?.full_name?.value ||
            [collectedData?.first_name?.value, collectedData?.last_name?.value].filter(Boolean).join(" ") ||
            "",
        ).trim();

        const responseTimeByItemId = new Map<string, number>();
        for (const usage of session.usage || []) {
            if (String(usage?.metric_type || "").trim() !== "response_time") continue;
            const itemId = String(usage?.label || "").trim();
            const responseMs = Number(usage?.duration);
            if (itemId && Number.isFinite(responseMs) && responseMs >= 0) {
                responseTimeByItemId.set(itemId, Math.round(responseMs));
            }
        }

        const messages = (session.messages || [])
            .slice()
            .sort((first: any, second: any) => {
                const firstAt = new Date(first.at).getTime();
                const secondAt = new Date(second.at).getTime();
                if (firstAt !== secondAt) return firstAt - secondAt;
                const firstOrder = Number(first.order_ns || 0);
                const secondOrder = Number(second.order_ns || 0);
                return firstOrder - secondOrder;
            })
            .map((message: any) => {
                const role = String(message.role || "").trim();
                const itemId = String(message.item_id || "").trim();
                const responseTimeMs =
                    role === "assistant" && itemId && responseTimeByItemId.has(itemId)
                        ? responseTimeByItemId.get(itemId) ?? null
                        : null;

                return {
                    role: message.role,
                    displayName: String(message.sender_name || "").trim() || (
                        role === "user"
                            ? userName
                                ? `${userName} (You)`
                                : "User"
                            : "Agent"
                    ),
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
    }
    
    public async aiAttachMultiIngestion(req: IRequest, response: Response) {
        return response.status(410).send(
            new ResponseModel({
                success: false,
                error: {
                    message: "Legacy AI token ingestion attach flow has been removed.",
                },
            }),
        );
    }
    public async aiAttachIngestion(req: IRequest, response: Response) {
        return response.status(410).send(
            new ResponseModel({
                success: false,
                error: {
                    message: "Legacy AI token ingestion attach flow has been removed.",
                },
            }),
        );
    }
    public async aiAgentAttachedList(req: IRequest, response: Response) {
        const { length = "25", page = "1" } = req.body as Record<
            string,
            string | undefined
        >;

        const limit = parseInt(length, 25) || 25;

        return sendSuccess(
            response,
            API_RESPONSE.SUCCESS,
            await paginate(
                req,
                {
                    count: 0,
                    rows: [],
                },
                { limit, page: parseInt(page) },
            ),
            200,
        );
    }

    public async aiVoiceList(req: IRequest, response: Response) {
        const voices = await AzureTtsVoice.findAll({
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
                    literal(
                        "CASE WHEN JSON_SEARCH(voice_tag_model_series, 'one', '%Multilingual%') IS NOT NULL THEN true ELSE false END",
                    ),
                    "multilingual",
                ],
            ],
            order: [
                ["locale", "ASC"],
                ["display_name", "ASC"],
            ],
            raw: true,
        });

        const voiceList = voices.map((voice: any) => ({
            ...voice,
            multilingual: Boolean(voice?.multilingual),
        }));

        return response.status(200).json({
            success: true,
            data: {
                message: API_RESPONSE.SUCCESS,
                result: voiceList,
            },
        });
    }

    public async aiVoicePreview(req: IRequest, response: Response) {
        const short_name = String(req.body?.short_name ?? "").trim();
        const userData = req.auth as IAuth;
        const aiDetails = await CommonHelper.getAiDetails(
            userData?.company_uuid,
            userData?.website_uuid,
        );

        const voiceDetails = await AzureTtsVoice.findOne({
            where: {
                short_name,
                enabled: true,
            },
            attributes: ["short_name", "locale"],
            raw: true,
        });

        if (!voiceDetails) {
            const error: any = new Error("Voice not found or disabled");
            error.statusCode = 422;
            throw error;
        }

        const locale = String(voiceDetails.locale);
        const previewTextByLocale: Record<string, string> = {
            "en-US": "Hello, this is a preview of the voice. Please listen to this voice sample before selecting your preferred voice.",
            "hi-IN": "नमस्ते, यह आवाज़ का पूर्वावलोकन है। कृपया अपनी पसंदीदा आवाज़ चुनने से पहले यह नमूना सुनें।",
            "es-ES": "Hola, esta es una vista previa de la voz. Escucha esta muestra antes de elegir tu voz preferida.",
        };
        const text = previewTextByLocale[locale] ?? previewTextByLocale["en-US"];

        const audioBuffer = await synthesizeAzureTtsSpeech({
            text,
            shortName: String(voiceDetails.short_name),
            locale: String(voiceDetails.locale),
            speechKey: aiDetails?.tts_azure_key,
            speechRegion: aiDetails?.tts_azure_region,
        });

        return response.status(200).json({
            success: true,
            data: {
                message: "Success.",
                result: audioBuffer.toString("base64"),
            },
        });
    }
}
