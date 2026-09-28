import { IAuth } from "@/interfaces/IRequest";
import AiAgent, { AiAgentChannel } from "@/models/AiAgent";
import AiAgentIntegration from "@/models/AiAgentIntegration";
import AiKnowledgeBase from "@/models/AiKnowledgeBase";
import AiKnowledgeChunk from "@/models/AiKnowledgeChunk";
import { v4 as uuidv4 } from "uuid";

type AgentListRequest = {
    page?: number | string;
    limit?: number | string;
    length?: number | string;
    search?: string;
    sort?: { key?: string; desc?: string };
    sort_col?: string;
    sort_dir?: string;
    filters?: Array<{ key?: string; value?: unknown }>;
    filter?: Array<{ key?: string; value?: unknown }>;
};

type KnowledgeListRequest = {
    page?: number | string;
    limit?: number | string;
    length?: number | string;
    search?: string;
    sort_col?: string;
    sort_dir?: string;
    source_type?: string;
};

export default class AiMongoService {
    private static normalizeIdArray(value: unknown): string[] {
        if (!value) return [];
        if (Array.isArray(value)) {
            return Array.from(
                new Set(value.map((item) => String(item || "").trim()).filter(Boolean)),
            );
        }
        if (typeof value === "string") {
            const trimmedValue = value.trim();
            if (!trimmedValue) return [];
            try {
                const parsed = JSON.parse(trimmedValue);
                if (Array.isArray(parsed)) {
                    return AiMongoService.normalizeIdArray(parsed);
                }
            } catch (_error) {
                return [trimmedValue];
            }
            return [trimmedValue];
        }
        return [];
    }

    private static normalizeStatus(value: unknown): "active" | "inactive" {
        const status = String(value || "").trim().toLowerCase();
        return status === "inactive" || status === "draft" ? "inactive" : "active";
    }

    private static plainAgent(agent: any) {
        const doc = typeof agent?.toObject === "function" ? agent.toObject() : agent;
        if (!doc) return null;
        return {
            ...doc,
            id: doc.uuid,
            agentId: doc.agent_uuid,
            agent_id: doc.agent_uuid,
            agentMode: doc.channel === "call" ? "voice" : "chat",
            ai360WidgetKey: doc.widgetKey || "",
        };
    }

    private static plainKnowledgeBase(item: any, chunkCount?: number) {
        const doc = typeof item?.toObject === "function" ? item.toObject() : item;
        if (!doc) return null;
        return {
            uuid: doc.uuid,
            name: doc.name,
            source_type: doc.source_type,
            source_url: doc.source_url,
            file_name: doc.file_name,
            raw_text: doc.raw_text,
            metadata: doc.metadata || {},
            status: doc.status,
            created_at: doc.created_at,
            updated_at: doc.updated_at,
            chunk_count: chunkCount,
        };
    }

    private static plainChunk(item: any) {
        const doc = typeof item?.toObject === "function" ? item.toObject() : item;
        if (!doc) return null;
        return {
            uuid: doc.uuid,
            knowledge_base_uuid: doc.knowledge_base_uuid,
            chunk_index: doc.chunk_index,
            content: doc.content,
            metadata: doc.metadata || {},
            token_count: doc.token_count,
            embedding_status: doc.embedding_status,
            vector_key: doc.vector_key,
        };
    }

    private static escapeRegex(value: string) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    private static listSort(request: AgentListRequest): Record<string, 1 | -1> {
        const key = String(request?.sort?.key || request?.sort_col || "updated_at").trim();
        const dir: 1 | -1 =
            String(request?.sort?.desc || request?.sort_dir || "DESC").toUpperCase() === "ASC"
                ? 1
                : -1;
        const allowedKeys = new Set([
            "agentName",
            "status",
            "created_at",
            "updated_at",
            "agentType",
        ]);
        return { [allowedKeys.has(key) ? key : "updated_at"]: dir };
    }

    private static applyAgentFilters(filter: any, request: AgentListRequest) {
        const filters = Array.isArray(request.filters)
            ? request.filters
            : Array.isArray(request.filter)
              ? request.filter
              : [];

        filters.forEach((item) => {
            const key = String(item?.key || "").trim();
            const values = AiMongoService.normalizeIdArray(item?.value);
            if (!key || !values.length) return;

            if (key === "status") {
                filter.status = { $in: values.map((value) => AiMongoService.normalizeStatus(value)) };
            }
        });
    }

    static async createOrUpdateAgent(
        userData: IAuth,
        channel: AiAgentChannel,
        payload: Record<string, any>,
    ) {
        const agentId = String(payload.agent_uuid || payload.agentId || payload.uuid || uuidv4()).trim();
        const requestDomain = String(payload.allowedDomain || payload.domain || "").trim();
        const forwardCallActions =
            payload.forward_call_actions && typeof payload.forward_call_actions === "object"
                ? payload.forward_call_actions
                : {};
        const agentPayload: Record<string, any> = {
            ...payload,
            uuid: agentId,
            company_uuid: userData.company_uuid,
            channel,
            agent_uuid: agentId,
            status: AiMongoService.normalizeStatus(payload.status),
            useMessageExactly: Boolean(payload.useMessageExactly),
            text_uuid: AiMongoService.normalizeIdArray(payload.text_uuid),
            url_uuid: AiMongoService.normalizeIdArray(payload.url_uuid),
            pdf_uuid: AiMongoService.normalizeIdArray(payload.pdf_uuid),
            did_uuid: AiMongoService.normalizeIdArray(payload.did_uuid),
            forward_call_actions: forwardCallActions,
        };

        delete agentPayload.agentId;
        delete agentPayload.token;
        delete agentPayload.domain;

        const savedAgent = await AiAgent.findOneAndUpdate(
            {
                company_uuid: userData.company_uuid,
                channel,
                agent_uuid: agentId,
            },
            { $set: agentPayload },
            { new: true, upsert: true, setDefaultsOnInsert: true },
        );

        if (channel === "chat" && requestDomain) {
            const integration = await AiMongoService.addIntegration(userData, {
                agentId,
                domain: requestDomain,
                type: "custom",
                status: "active",
            });
            savedAgent.integration_uuid = integration.uuid;
        }

        return AiMongoService.plainAgent(savedAgent);
    }

    static async listAgents(
        userData: IAuth,
        channel: AiAgentChannel | "all",
        request: AgentListRequest,
    ) {
        const page = Number(request.page || 1) || 1;
        const limit = Number(request.limit || request.length || 25) || 25;
        const search = String(request.search || "").trim();
        const filter: Record<string, any> = {
            company_uuid: userData.company_uuid,
        };
        if (channel !== "all") {
            filter.channel = channel;
        }
        const statusCountFilter = { ...filter };

        if (search) {
            const regex = new RegExp(AiMongoService.escapeRegex(search), "i");
            filter.$or = [
                { agentName: regex },
                { company: regex },
                { role: regex },
                { description: regex },
            ];
        }

        AiMongoService.applyAgentFilters(filter, request);

        const [rows, totalItems, counts] = await Promise.all([
            AiAgent.find(filter)
                .sort(AiMongoService.listSort(request))
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            AiAgent.countDocuments(filter),
            AiAgent.aggregate([
                { $match: statusCountFilter },
                {
                    $group: {
                        _id: "$status",
                        count: { $sum: 1 },
                    },
                },
            ]),
        ]);

        const countMap = counts.reduce(
            (acc: Record<string, number>, item: any) => {
                acc[item._id] = Number(item.count || 0);
                return acc;
            },
            {},
        );
        const agentIds = Array.from(new Set(rows.map((row) => row.agent_uuid).filter(Boolean)));
        const integrations = agentIds.length
            ? await AiAgentIntegration.find({
                  company_uuid: userData.company_uuid,
                  agent_uuid: { $in: agentIds },
                  status: "active",
              })
                  .sort({ updated_at: -1 })
                  .lean()
            : [];
        const domainByAgent = new Map<string, string>();
        integrations.forEach((integration) => {
            const agentUuid = String(integration.agent_uuid || "");
            if (agentUuid && !domainByAgent.has(agentUuid)) {
                domainByAgent.set(agentUuid, integration.domain || "");
            }
        });

        return {
            limit,
            currentPage: page,
            totalItems,
            counts: {
                all: Object.values(countMap).reduce((sum, value) => sum + value, 0),
                active: countMap.active || 0,
                inactive: countMap.inactive || 0,
            },
            totalPages: Math.ceil(totalItems / limit),
            rows: rows.map((row) =>
                AiMongoService.plainAgent({
                    ...row,
                    allowedDomain: domainByAgent.get(String(row.agent_uuid || "")) || "",
                }),
            ),
        };
    }

    static async findAgent(
        userData: Pick<IAuth, "company_uuid">,
        channel: AiAgentChannel,
        request: Record<string, any>,
    ) {
        const agentId = String(
            request.agentId || request.agent_id || request.agent_uuid || request.uuid || "",
        ).trim();
        const widgetKey = String(request.widgetKey || request.widget_key || "").trim();
        const filter: Record<string, any> = {
            company_uuid: userData.company_uuid,
            channel,
        };

        if (widgetKey) {
            filter.widgetKey = widgetKey;
        } else if (agentId) {
            filter.$or = [{ agent_uuid: agentId }, { uuid: agentId }];
        } else {
            return null;
        }

        const agent = await AiAgent.findOne(filter).lean();
        if (!agent) return AiMongoService.plainAgent(agent);

        const integration = await AiAgentIntegration.findOne({
            company_uuid: userData.company_uuid,
            agent_uuid: agent.agent_uuid,
            status: "active",
        })
            .sort({ updated_at: -1 })
            .lean();
        return AiMongoService.plainAgent({
            ...agent,
            allowedDomain: integration?.domain || "",
        });
    }

    static async findAgentAnyChannel(
        userData: Pick<IAuth, "company_uuid">,
        request: Record<string, any>,
    ) {
        const agentId = String(
            request.agentId || request.agent_id || request.agent_uuid || request.uuid || "",
        ).trim();
        const widgetKey = String(request.widgetKey || request.widget_key || "").trim();
        const filter: Record<string, any> = {
            company_uuid: userData.company_uuid,
        };

        if (widgetKey) {
            filter.widgetKey = widgetKey;
        } else if (agentId) {
            filter.$or = [{ agent_uuid: agentId }, { uuid: agentId }];
        } else {
            return null;
        }

        const agent = await AiAgent.findOne(filter).lean();
        if (!agent) return AiMongoService.plainAgent(agent);

        const integration = await AiAgentIntegration.findOne({
            company_uuid: userData.company_uuid,
            agent_uuid: agent.agent_uuid,
            status: "active",
        })
            .sort({ updated_at: -1 })
            .lean();
        return AiMongoService.plainAgent({
            ...agent,
            allowedDomain: integration?.domain || "",
        });
    }

    static async deleteAgent(
        userData: IAuth,
        channel: AiAgentChannel,
        agentId: string,
    ) {
        const uuid = String(agentId || "").trim();
        if (!uuid) return { deletedCount: 0 };

        const result = await AiAgent.deleteOne({
            company_uuid: userData.company_uuid,
            channel,
            $or: [{ agent_uuid: uuid }, { uuid }],
        });

        await AiAgentIntegration.deleteMany({
            company_uuid: userData.company_uuid,
            agent_uuid: uuid,
        });

        return result;
    }

    static async updateStatus(
        userData: IAuth,
        channel: AiAgentChannel,
        request: Record<string, any>,
    ) {
        const agentId = String(request.agentId || request.agent_uuid || request.uuid || "").trim();
        const status = AiMongoService.normalizeStatus(request.status);
        const agent = await AiAgent.findOneAndUpdate(
            {
                company_uuid: userData.company_uuid,
                channel,
                $or: [{ agent_uuid: agentId }, { uuid: agentId }],
            },
            { $set: { status } },
            { new: true },
        );
        return AiMongoService.plainAgent(agent);
    }

    static async setAgentDid(
        userData: IAuth,
        agentId: string,
        didUuid: string | null,
    ) {
        const agent = await AiAgent.findOne({
            company_uuid: userData.company_uuid,
            channel: "call",
            $or: [{ agent_uuid: agentId }, { uuid: agentId }],
        });
        if (!agent) return null;

        const dids = AiMongoService.normalizeIdArray((agent as any).did_uuid);

        (agent as any).did_uuid = didUuid ? Array.from(new Set([...dids, didUuid])) : dids;
        await agent.save();
        return AiMongoService.plainAgent(agent);
    }

    static async removeAgentDid(
        userData: IAuth,
        agentId: string,
        didUuid: string,
    ) {
        const agent = await AiAgent.findOne({
            company_uuid: userData.company_uuid,
            channel: "call",
            $or: [{ agent_uuid: agentId }, { uuid: agentId }],
        });
        if (!agent) return null;

        const dids = AiMongoService.normalizeIdArray((agent as any).did_uuid);
        (agent as any).did_uuid = dids.filter((item) => item !== didUuid);
        await agent.save();
        return AiMongoService.plainAgent(agent);
    }

    static async createKnowledgeBase(
        userData: IAuth,
        payload: Record<string, any>,
    ) {
        const knowledgeBaseUuid = String(payload.uuid || uuidv4()).trim();
        const knowledgeBase = await AiKnowledgeBase.findOneAndUpdate(
            {
                company_uuid: userData.company_uuid,
                uuid: knowledgeBaseUuid,
            },
            {
                $set: {
                    uuid: knowledgeBaseUuid,
                    company_uuid: userData.company_uuid,
                    name: payload.name,
                    source_type: payload.source_type,
                    source_url: payload.source_url || null,
                    file_name: payload.file_name || null,
                    raw_text: payload.raw_text || null,
                    metadata: payload.metadata || {},
                    status: payload.status || "ready",
                },
            },
            { new: true, upsert: true, setDefaultsOnInsert: true },
        );

        if (Array.isArray(payload.chunks)) {
            await AiKnowledgeChunk.deleteMany({
                company_uuid: userData.company_uuid,
                knowledge_base_uuid: knowledgeBaseUuid,
            });

            const chunks = payload.chunks
                .map((chunk: any, index: number) => ({
                    company_uuid: userData.company_uuid,
                    uuid: chunk.uuid || uuidv4(),
                    knowledge_base_uuid: knowledgeBaseUuid,
                    chunk_index: index,
                    content: String(chunk.content || "").trim(),
                    metadata: chunk.metadata || {},
                    token_count: chunk.token_count || null,
                    embedding_status: chunk.embedding_status || "pending",
                    vector_key: chunk.vector_key || null,
                }))
                .filter((chunk: any) => chunk.content);

            if (chunks.length) {
                await AiKnowledgeChunk.insertMany(chunks);
            }
        }

        const chunkCount = await AiKnowledgeChunk.countDocuments({
            company_uuid: userData.company_uuid,
            knowledge_base_uuid: knowledgeBaseUuid,
        });

        return AiMongoService.plainKnowledgeBase(knowledgeBase, chunkCount);
    }

    static async updateKnowledgeBase(
        userData: IAuth,
        payload: Record<string, any>,
    ) {
        const knowledgeBaseUuid = String(
            payload.uuid || payload.ingestionId || payload.knowledge_base_uuid || "",
        ).trim();
        if (!knowledgeBaseUuid) {
            throw new Error("Knowledge base id is required");
        }

        return AiMongoService.createKnowledgeBase(userData, {
            ...payload,
            uuid: knowledgeBaseUuid,
        });
    }

    static async knowledgeBaseList(userData: IAuth, request: KnowledgeListRequest) {
        const page = Number(request.page || 1) || 1;
        const limit = Number(request.limit || request.length || 25) || 25;
        const filter: Record<string, any> = {
            company_uuid: userData.company_uuid,
        };
        const search = String(request.search || "").trim();

        if (search) {
            filter.name = new RegExp(AiMongoService.escapeRegex(search), "i");
        }
        if (request.source_type) {
            filter.source_type = request.source_type;
        }

        const [rows, totalItems] = await Promise.all([
            AiKnowledgeBase.find(filter)
                .sort({ updated_at: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            AiKnowledgeBase.countDocuments(filter),
        ]);
        const uuids = rows.map((row) => row.uuid);
        const chunkCounts = await AiKnowledgeChunk.aggregate([
            {
                $match: {
                    company_uuid: userData.company_uuid,
                    knowledge_base_uuid: { $in: uuids },
                },
            },
            {
                $group: {
                    _id: "$knowledge_base_uuid",
                    count: { $sum: 1 },
                },
            },
        ]);
        const chunkCountMap = new Map(
            chunkCounts.map((item: any) => [String(item._id), Number(item.count || 0)]),
        );

        return {
            limit,
            currentPage: page,
            totalItems,
            totalPages: Math.ceil(totalItems / limit),
            rows: rows.map((row) =>
                AiMongoService.plainKnowledgeBase(row, chunkCountMap.get(row.uuid) || 0),
            ),
        };
    }

    static async knowledgeChunks(userData: IAuth, request: Record<string, any>) {
        const knowledgeBaseUuids = AiMongoService.normalizeIdArray(
            request.knowledge_base_uuids || request.kb_uuids || request.kb_ids,
        );

        if (!knowledgeBaseUuids.length) return [];

        const rows = await AiKnowledgeChunk.find({
            company_uuid: userData.company_uuid,
            knowledge_base_uuid: { $in: knowledgeBaseUuids },
        })
            .sort({ knowledge_base_uuid: 1, chunk_index: 1 })
            .lean();

        return rows.map((row) => AiMongoService.plainChunk(row));
    }

    static async deleteKnowledgeBase(
        userData: IAuth,
        request: Record<string, any>,
    ) {
        const knowledgeBaseUuid = String(
            request.uuid || request.ingestionId || request.knowledge_base_uuid || "",
        ).trim();
        if (!knowledgeBaseUuid) {
            throw new Error("Knowledge base id is required");
        }

        const deleted = await AiKnowledgeBase.deleteOne({
            company_uuid: userData.company_uuid,
            uuid: knowledgeBaseUuid,
        });
        if (!deleted.deletedCount) {
            throw new Error("Knowledge base not found");
        }

        await AiKnowledgeChunk.deleteMany({
            company_uuid: userData.company_uuid,
            knowledge_base_uuid: knowledgeBaseUuid,
        });

        return { uuid: knowledgeBaseUuid };
    }

    static async integrationList(userData: IAuth, request: Record<string, any>) {
        const agentId = String(request.agentId || request.agent_uuid || "").trim();
        const filter: Record<string, any> = {
            company_uuid: userData.company_uuid,
        };
        if (agentId) {
            filter.agent_uuid = agentId;
        }

        const rows = await AiAgentIntegration.find(filter).sort({ updated_at: -1 }).lean();

        return {
            rows: rows.map((row) => ({
                ...row,
                id: row.uuid,
                agentId: row.agent_uuid,
            })),
        };
    }

    static async addIntegration(userData: IAuth, request: Record<string, any>) {
        const agentId = String(request.agentId || request.agent_uuid || "").trim();
        const domain = String(request.domain || request.url || "").trim();
        if (!agentId || !domain) {
            throw new Error("AgentId and domain are required.");
        }

        const existing =
            (await AiAgentIntegration.findOne({
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
                domain,
            })) ||
            (await AiAgentIntegration.findOne({
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
            }).sort({ updated_at: -1 }));

        const integration =
            existing ||
            new AiAgentIntegration({
                uuid: String(request.uuid || request.integration_uuid || uuidv4()).trim(),
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
            });

        integration.domain = domain;
        integration.type = request.type || integration.type || "custom";
        integration.status = request.status || "active";
        await integration.save();
        await AiAgentIntegration.deleteMany({
            company_uuid: userData.company_uuid,
            agent_uuid: agentId,
            uuid: { $ne: integration.uuid },
        });

        await AiAgent.updateOne(
            {
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
            },
            {
                $set: {
                    integration_uuid: integration.uuid,
                },
            },
        );

        return {
            ...integration.toObject(),
            id: integration.uuid,
            agentId: integration.agent_uuid,
        };
    }

    static async deleteIntegration(userData: IAuth, request: Record<string, any>) {
        const integrationUuid = String(request.uuid || request.integration_uuid || "").trim();
        const agentId = String(request.agentId || request.agent_uuid || "").trim();
        const domain = String(request.domain || "").trim();
        const filter: Record<string, any> = {
            company_uuid: userData.company_uuid,
        };

        if (integrationUuid) {
            filter.uuid = integrationUuid;
        } else {
            if (agentId) filter.agent_uuid = agentId;
            if (domain) filter.domain = domain;
        }

        await AiAgentIntegration.deleteOne(filter);
        return { uuid: integrationUuid };
    }

    static async isDomainAllowed(
        userData: Pick<IAuth, "company_uuid">,
        agentId: string,
        requestDomain: string,
    ) {
        const domain = String(requestDomain || "").trim().toLowerCase();
        if (!domain) return true;

        const integrations = await AiAgentIntegration.find({
            company_uuid: userData.company_uuid,
            agent_uuid: agentId,
            status: "active",
        }).lean();

        return integrations.some((integration) => {
            const allowedDomain = String(integration.domain || "")
                .trim()
                .toLowerCase()
                .replace(/^https?:\/\//, "")
                .replace(/\/.*$/, "")
                .replace(/\.$/, "");
            return domain === allowedDomain || domain.endsWith(`.${allowedDomain}`);
        });
    }
}
