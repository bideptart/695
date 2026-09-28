import { Request, Response } from "express";
import BaseController from "../BaseController";
import AiAgentType from "@/models/AiAgentType";
import { IRequestBody } from "@/interfaces/IRequestBody";
import { col, fn, Op, where as sequelizeWhere } from "sequelize";
import { paginate } from "@/utils/paginate";
import AzureTtsVoice from "@/models/AzureTtsVoice";
import { synthesizeAzureTtsSpeech } from "@/helpers/azureTtsHelper";

export default class AiController extends BaseController {
    constructor() {
        super();
        this.getActiveAgents = this.getActiveAgents.bind(this);
        this.getAiUsages = this.getAiUsages.bind(this);
        this.updateWelcomeGreeting = this.updateWelcomeGreeting.bind(this);
        this.updateVoicePrompt = this.updateVoicePrompt.bind(this);
        this.updateChatPrompt = this.updateChatPrompt.bind(this);
        this.aiVoiceList = this.aiVoiceList.bind(this);
        this.aiVoicePreview = this.aiVoicePreview.bind(this);
        this.aiVoiceEnabled = this.aiVoiceEnabled.bind(this);
    }

    private buildFilterWhere(
        filter: IRequestBody["filter"] = [],
        model: any,
        allowedFilterKeys: Set<string>,
    ): Record<string | symbol, any> {
        const where: Record<string | symbol, any> = {};

        if (!Array.isArray(filter) || !filter.length) {
            return where;
        }

        filter.forEach(({ key, value }) => {
            const filterKey = String(key ?? "").trim();

            if (!allowedFilterKeys.has(filterKey)) {
                return;
            }

            const attribute = (model.rawAttributes as Record<string, any>)[filterKey];

            if (!attribute) {
                return;
            }

            const attributeType = String(
                attribute?.type?.key ??
                attribute?.type?.constructor?.key ??
                attribute?.type?.toSql?.() ??
                "",
            ).toUpperCase();
            const filterValue = String(value ?? "").trim();

            if (!filterValue) {
                return;
            }

            if (attributeType === "BOOLEAN") {
                const normalizedValue = filterValue.toLowerCase();

                if (["1", "true", "yes"].includes(normalizedValue)) {
                    where[filterKey] = true;
                } else if (["0", "false", "no"].includes(normalizedValue)) {
                    where[filterKey] = false;
                }

                return;
            }

            if (attributeType === "JSON") {
                where[Op.and] = [
                    ...(where[Op.and] ?? []),
                    sequelizeWhere(
                        fn(
                            "JSON_SEARCH",
                            col(filterKey),
                            "one",
                            `%${filterValue}%`,
                        ),
                        { [Op.ne]: null },
                    ),
                ];
                return;
            }

            if (["STRING", "TEXT", "UUID", "ENUM"].includes(attributeType)) {
                where[filterKey] = {
                    [Op.like]: `%${filterValue}%`,
                };
                return;
            }

            where[filterKey] = {
                [Op.eq]: value,
            };
        });

        return where;
    }

    public async getActiveAgents(req: Request, res: Response): Promise<any> {
        try {
            const {
                page = 1,
                limit = 10,
                filter = [],
                search = null,
            } = req.body as IRequestBody;

            const where: Record<string | symbol, any> = {
                active: true,
            };

            const allowedFilterKeys = new Set([
                "uuid",
                "label",
            ]);

            if (Array.isArray(filter) && filter.length) {
                filter.forEach(({ key, value }) => {
                    if (!allowedFilterKeys.has(key)) {
                        return;
                    }

                    where[key] = {
                        [Op.like]: `%${value}%`,
                    };
                });
            }

            if (search) {
                where[Op.or] = [
                    {
                        label: {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    {
                        welcome_greeting: {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    {
                        voicePrompt: {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    {
                        chatPrompt: {
                            [Op.like]: `%${search}%`,
                        },
                    },
                ];
            }

            const agents = await AiAgentType.findAll({
                where,
                attributes: [
                    "uuid",
                    "label",
                    "value",
                    "welcome_greeting",
                    "voicePrompt",
                    "chatPrompt",
                    "updated_at",
                ],
                order: [["id", "ASC"]],
                raw: true,
            });

            const mergedAgents = agents.map((agent: Record<string, any>) => {
                const { value, ...agentData } = agent;

                return {
                    ...agentData,
                    agentType: value,
                    calls: 0,
                    minutes: 0,
                };
            });

            const offset = (page - 1) * limit;
            const paginatedAgents = mergedAgents.slice(offset, offset + limit);

            return this.sendSuccess(
                res,
                "Success",
                await paginate(req, {
                    count: mergedAgents.length,
                    rows: paginatedAgents,
                }, { limit, page }),
            );
        } catch (err: any) {
            console.error("Get Active Agents Error:", err);
            return this.sendError(res, err.message ?? "Failed to fetch active agents.", null, 500);
        }
    }

    public async getAiUsages(_req: Request, res: Response): Promise<any> {
        try {
            return this.sendSuccess(res, "Success", []);
        } catch (err: any) {
            console.error("Get AI Usages Error:", err);
            return this.sendError(res, err.message ?? "Failed to fetch AI usages.", null, 500);
        }
    }

    public async updateWelcomeGreeting(req: Request, res: Response): Promise<any> {
        const { uuid, welcome_greeting } = req.body as {
            uuid: string;
            welcome_greeting: string | null;
        };

        const agent = await AiAgentType.findOne({
            where: { uuid },
        });

        if (!agent) {
            return this.sendError(res, "AI agent not found.");
        }

        await agent.update({
            welcome_greeting,
        });

        return this.sendSuccess(res, "Welcome greeting updated successfully.");
    }

    public async updateVoicePrompt(req: Request, res: Response): Promise<any> {
        const { uuid, voicePrompt } = req.body as {
            uuid: string;
            voicePrompt: string | null;
        };

        const agent = await AiAgentType.findOne({
            where: { uuid },
        });

        if (!agent) {
            return this.sendError(res, "AI agent not found.");
        }

        await agent.update({
            voicePrompt,
        });

        return this.sendSuccess(res, "Voice prompt updated successfully.");
    }

    public async updateChatPrompt(req: Request, res: Response): Promise<any> {
        const { uuid, chatPrompt } = req.body as {
            uuid: string;
            chatPrompt: string | null;
        };

        const agent = await AiAgentType.findOne({
            where: { uuid },
        });

        if (!agent) {
            return this.sendError(res, "AI agent not found.");
        }

        await agent.update({
            chatPrompt,
        });

        return this.sendSuccess(res, "Chat prompt updated successfully.");
    }

    public async aiVoiceList(req: Request, res: Response) {
        const {
            page = 1,
            limit = 10,
            filter = [],
            search = null,
        } = req.body as IRequestBody;

        const allowedFilterKeys = new Set([
            "display_name",
            "local_name",
            "short_name",
            "gender",
            "locale",
            "voice_type",
            "voice_tag_model_series",
            "enabled",
        ]);

        const where = this.buildFilterWhere(filter, AzureTtsVoice, allowedFilterKeys);

        if (search) {
            where[Op.or] = [
                { display_name: { [Op.like]: `%${search}%` } },
                { local_name: { [Op.like]: `%${search}%` } },
                { short_name: { [Op.like]: `%${search}%` } },
                { gender: { [Op.like]: `%${search}%` } },
                { locale: { [Op.like]: `%${search}%` } },
                { voice_type: { [Op.like]: `%${search}%` } },
            ];
        }

        const voices = await AzureTtsVoice.findAndCountAll({
            where,
            attributes: [
                "uuid",
                "display_name",
                "local_name",
                "short_name",
                "gender",
                "locale",
                "voice_type",
                "voice_tag_model_series",
                "enabled",
            ],
            order: [
                ["locale", "ASC"],
                ["display_name", "ASC"],
            ],
            limit,
            offset: (page - 1) * limit,
            raw: true,
            benchmark: true
        });

        return this.sendSuccess(
            res,
            "Success",
            await paginate(req, voices, { limit, page }),
        );
    }

    public async aiVoicePreview(req: Request, res: Response) {
        const short_name = String(req.body?.short_name ?? "").trim();

        const voiceDetails = await AzureTtsVoice.findOne({
            where: { short_name },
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
            locale,
        });

        return this.sendSuccess(
            res,
            "Success",
            audioBuffer.toString("base64"),
        );
    }

    public async aiVoiceEnabled(req: Request, res: Response) {
        const { uuid, enabled } = req.body as {
            uuid: string;
            enabled: boolean;
        };

        const voice = await AzureTtsVoice.findOne({
            where: { uuid },
        });

        if (!voice) {
            return this.sendError(res, "Voice not found.");
        }

        await voice.update({ enabled });

        return this.sendSuccess(
            res,
            "Voice enabled status updated successfully.",
        );
    }
}
