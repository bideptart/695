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
const AiAgent_1 = __importDefault(require("../models/AiAgent"));
const AiAgentIntegration_1 = __importDefault(require("../models/AiAgentIntegration"));
const AiKnowledgeBase_1 = __importDefault(require("../models/AiKnowledgeBase"));
const AiKnowledgeChunk_1 = __importDefault(require("../models/AiKnowledgeChunk"));
const uuid_1 = require("uuid");
class AiMongoService {
    static normalizeIdArray(value) {
        if (!value)
            return [];
        if (Array.isArray(value)) {
            return Array.from(new Set(value.map((item) => String(item || "").trim()).filter(Boolean)));
        }
        if (typeof value === "string") {
            const trimmedValue = value.trim();
            if (!trimmedValue)
                return [];
            try {
                const parsed = JSON.parse(trimmedValue);
                if (Array.isArray(parsed)) {
                    return AiMongoService.normalizeIdArray(parsed);
                }
            }
            catch (_error) {
                return [trimmedValue];
            }
            return [trimmedValue];
        }
        return [];
    }
    static normalizeStatus(value) {
        const status = String(value || "").trim().toLowerCase();
        return status === "inactive" || status === "draft" ? "inactive" : "active";
    }
    static plainAgent(agent) {
        const doc = typeof (agent === null || agent === void 0 ? void 0 : agent.toObject) === "function" ? agent.toObject() : agent;
        if (!doc)
            return null;
        return Object.assign(Object.assign({}, doc), { id: doc.uuid, agentId: doc.agent_uuid, agent_id: doc.agent_uuid, agentMode: doc.channel === "call" ? "voice" : "chat", ai360WidgetKey: doc.widgetKey || "" });
    }
    static plainKnowledgeBase(item, chunkCount) {
        const doc = typeof (item === null || item === void 0 ? void 0 : item.toObject) === "function" ? item.toObject() : item;
        if (!doc)
            return null;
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
    static plainChunk(item) {
        const doc = typeof (item === null || item === void 0 ? void 0 : item.toObject) === "function" ? item.toObject() : item;
        if (!doc)
            return null;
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
    static escapeRegex(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    static listSort(request) {
        var _a, _b;
        const key = String(((_a = request === null || request === void 0 ? void 0 : request.sort) === null || _a === void 0 ? void 0 : _a.key) || (request === null || request === void 0 ? void 0 : request.sort_col) || "updated_at").trim();
        const dir = String(((_b = request === null || request === void 0 ? void 0 : request.sort) === null || _b === void 0 ? void 0 : _b.desc) || (request === null || request === void 0 ? void 0 : request.sort_dir) || "DESC").toUpperCase() === "ASC"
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
    static applyAgentFilters(filter, request) {
        const filters = Array.isArray(request.filters)
            ? request.filters
            : Array.isArray(request.filter)
                ? request.filter
                : [];
        filters.forEach((item) => {
            const key = String((item === null || item === void 0 ? void 0 : item.key) || "").trim();
            const values = AiMongoService.normalizeIdArray(item === null || item === void 0 ? void 0 : item.value);
            if (!key || !values.length)
                return;
            if (key === "status") {
                filter.status = { $in: values.map((value) => AiMongoService.normalizeStatus(value)) };
            }
        });
    }
    static createOrUpdateAgent(userData, channel, payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String(payload.agent_uuid || payload.agentId || payload.uuid || (0, uuid_1.v4)()).trim();
            const requestDomain = String(payload.allowedDomain || payload.domain || "").trim();
            const forwardCallActions = payload.forward_call_actions && typeof payload.forward_call_actions === "object"
                ? payload.forward_call_actions
                : {};
            const agentPayload = Object.assign(Object.assign({}, payload), { uuid: agentId, company_uuid: userData.company_uuid, channel, agent_uuid: agentId, status: AiMongoService.normalizeStatus(payload.status), useMessageExactly: Boolean(payload.useMessageExactly), text_uuid: AiMongoService.normalizeIdArray(payload.text_uuid), url_uuid: AiMongoService.normalizeIdArray(payload.url_uuid), pdf_uuid: AiMongoService.normalizeIdArray(payload.pdf_uuid), did_uuid: AiMongoService.normalizeIdArray(payload.did_uuid), forward_call_actions: forwardCallActions });
            delete agentPayload.agentId;
            delete agentPayload.token;
            delete agentPayload.domain;
            const savedAgent = yield AiAgent_1.default.findOneAndUpdate({
                company_uuid: userData.company_uuid,
                channel,
                agent_uuid: agentId,
            }, { $set: agentPayload }, { new: true, upsert: true, setDefaultsOnInsert: true });
            if (channel === "chat" && requestDomain) {
                const integration = yield AiMongoService.addIntegration(userData, {
                    agentId,
                    domain: requestDomain,
                    type: "custom",
                    status: "active",
                });
                savedAgent.integration_uuid = integration.uuid;
            }
            return AiMongoService.plainAgent(savedAgent);
        });
    }
    static listAgents(userData, channel, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const page = Number(request.page || 1) || 1;
            const limit = Number(request.limit || request.length || 25) || 25;
            const search = String(request.search || "").trim();
            const filter = {
                company_uuid: userData.company_uuid,
            };
            if (channel !== "all") {
                filter.channel = channel;
            }
            const statusCountFilter = Object.assign({}, filter);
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
            const [rows, totalItems, counts] = yield Promise.all([
                AiAgent_1.default.find(filter)
                    .sort(AiMongoService.listSort(request))
                    .skip((page - 1) * limit)
                    .limit(limit)
                    .lean(),
                AiAgent_1.default.countDocuments(filter),
                AiAgent_1.default.aggregate([
                    { $match: statusCountFilter },
                    {
                        $group: {
                            _id: "$status",
                            count: { $sum: 1 },
                        },
                    },
                ]),
            ]);
            const countMap = counts.reduce((acc, item) => {
                acc[item._id] = Number(item.count || 0);
                return acc;
            }, {});
            const agentIds = Array.from(new Set(rows.map((row) => row.agent_uuid).filter(Boolean)));
            const integrations = agentIds.length
                ? yield AiAgentIntegration_1.default.find({
                    company_uuid: userData.company_uuid,
                    agent_uuid: { $in: agentIds },
                    status: "active",
                })
                    .sort({ updated_at: -1 })
                    .lean()
                : [];
            const domainByAgent = new Map();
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
                rows: rows.map((row) => AiMongoService.plainAgent(Object.assign(Object.assign({}, row), { allowedDomain: domainByAgent.get(String(row.agent_uuid || "")) || "" }))),
            };
        });
    }
    static findAgent(userData, channel, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String(request.agentId || request.agent_id || request.agent_uuid || request.uuid || "").trim();
            const widgetKey = String(request.widgetKey || request.widget_key || "").trim();
            const filter = {
                company_uuid: userData.company_uuid,
                channel,
            };
            if (widgetKey) {
                filter.widgetKey = widgetKey;
            }
            else if (agentId) {
                filter.$or = [{ agent_uuid: agentId }, { uuid: agentId }];
            }
            else {
                return null;
            }
            const agent = yield AiAgent_1.default.findOne(filter).lean();
            if (!agent)
                return AiMongoService.plainAgent(agent);
            const integration = yield AiAgentIntegration_1.default.findOne({
                company_uuid: userData.company_uuid,
                agent_uuid: agent.agent_uuid,
                status: "active",
            })
                .sort({ updated_at: -1 })
                .lean();
            return AiMongoService.plainAgent(Object.assign(Object.assign({}, agent), { allowedDomain: (integration === null || integration === void 0 ? void 0 : integration.domain) || "" }));
        });
    }
    static findAgentAnyChannel(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String(request.agentId || request.agent_id || request.agent_uuid || request.uuid || "").trim();
            const widgetKey = String(request.widgetKey || request.widget_key || "").trim();
            const filter = {
                company_uuid: userData.company_uuid,
            };
            if (widgetKey) {
                filter.widgetKey = widgetKey;
            }
            else if (agentId) {
                filter.$or = [{ agent_uuid: agentId }, { uuid: agentId }];
            }
            else {
                return null;
            }
            const agent = yield AiAgent_1.default.findOne(filter).lean();
            if (!agent)
                return AiMongoService.plainAgent(agent);
            const integration = yield AiAgentIntegration_1.default.findOne({
                company_uuid: userData.company_uuid,
                agent_uuid: agent.agent_uuid,
                status: "active",
            })
                .sort({ updated_at: -1 })
                .lean();
            return AiMongoService.plainAgent(Object.assign(Object.assign({}, agent), { allowedDomain: (integration === null || integration === void 0 ? void 0 : integration.domain) || "" }));
        });
    }
    static deleteAgent(userData, channel, agentId) {
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = String(agentId || "").trim();
            if (!uuid)
                return { deletedCount: 0 };
            const result = yield AiAgent_1.default.deleteOne({
                company_uuid: userData.company_uuid,
                channel,
                $or: [{ agent_uuid: uuid }, { uuid }],
            });
            yield AiAgentIntegration_1.default.deleteMany({
                company_uuid: userData.company_uuid,
                agent_uuid: uuid,
            });
            return result;
        });
    }
    static updateStatus(userData, channel, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String(request.agentId || request.agent_uuid || request.uuid || "").trim();
            const status = AiMongoService.normalizeStatus(request.status);
            const agent = yield AiAgent_1.default.findOneAndUpdate({
                company_uuid: userData.company_uuid,
                channel,
                $or: [{ agent_uuid: agentId }, { uuid: agentId }],
            }, { $set: { status } }, { new: true });
            return AiMongoService.plainAgent(agent);
        });
    }
    static setAgentDid(userData, agentId, didUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const agent = yield AiAgent_1.default.findOne({
                company_uuid: userData.company_uuid,
                channel: "call",
                $or: [{ agent_uuid: agentId }, { uuid: agentId }],
            });
            if (!agent)
                return null;
            const dids = AiMongoService.normalizeIdArray(agent.did_uuid);
            agent.did_uuid = didUuid ? Array.from(new Set([...dids, didUuid])) : dids;
            yield agent.save();
            return AiMongoService.plainAgent(agent);
        });
    }
    static removeAgentDid(userData, agentId, didUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const agent = yield AiAgent_1.default.findOne({
                company_uuid: userData.company_uuid,
                channel: "call",
                $or: [{ agent_uuid: agentId }, { uuid: agentId }],
            });
            if (!agent)
                return null;
            const dids = AiMongoService.normalizeIdArray(agent.did_uuid);
            agent.did_uuid = dids.filter((item) => item !== didUuid);
            yield agent.save();
            return AiMongoService.plainAgent(agent);
        });
    }
    static createKnowledgeBase(userData, payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const knowledgeBaseUuid = String(payload.uuid || (0, uuid_1.v4)()).trim();
            const knowledgeBase = yield AiKnowledgeBase_1.default.findOneAndUpdate({
                company_uuid: userData.company_uuid,
                uuid: knowledgeBaseUuid,
            }, {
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
            }, { new: true, upsert: true, setDefaultsOnInsert: true });
            if (Array.isArray(payload.chunks)) {
                yield AiKnowledgeChunk_1.default.deleteMany({
                    company_uuid: userData.company_uuid,
                    knowledge_base_uuid: knowledgeBaseUuid,
                });
                const chunks = payload.chunks
                    .map((chunk, index) => ({
                    company_uuid: userData.company_uuid,
                    uuid: chunk.uuid || (0, uuid_1.v4)(),
                    knowledge_base_uuid: knowledgeBaseUuid,
                    chunk_index: index,
                    content: String(chunk.content || "").trim(),
                    metadata: chunk.metadata || {},
                    token_count: chunk.token_count || null,
                    embedding_status: chunk.embedding_status || "pending",
                    vector_key: chunk.vector_key || null,
                }))
                    .filter((chunk) => chunk.content);
                if (chunks.length) {
                    yield AiKnowledgeChunk_1.default.insertMany(chunks);
                }
            }
            const chunkCount = yield AiKnowledgeChunk_1.default.countDocuments({
                company_uuid: userData.company_uuid,
                knowledge_base_uuid: knowledgeBaseUuid,
            });
            return AiMongoService.plainKnowledgeBase(knowledgeBase, chunkCount);
        });
    }
    static updateKnowledgeBase(userData, payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const knowledgeBaseUuid = String(payload.uuid || payload.ingestionId || payload.knowledge_base_uuid || "").trim();
            if (!knowledgeBaseUuid) {
                throw new Error("Knowledge base id is required");
            }
            return AiMongoService.createKnowledgeBase(userData, Object.assign(Object.assign({}, payload), { uuid: knowledgeBaseUuid }));
        });
    }
    static knowledgeBaseList(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const page = Number(request.page || 1) || 1;
            const limit = Number(request.limit || request.length || 25) || 25;
            const filter = {
                company_uuid: userData.company_uuid,
            };
            const search = String(request.search || "").trim();
            if (search) {
                filter.name = new RegExp(AiMongoService.escapeRegex(search), "i");
            }
            if (request.source_type) {
                filter.source_type = request.source_type;
            }
            const [rows, totalItems] = yield Promise.all([
                AiKnowledgeBase_1.default.find(filter)
                    .sort({ updated_at: -1 })
                    .skip((page - 1) * limit)
                    .limit(limit)
                    .lean(),
                AiKnowledgeBase_1.default.countDocuments(filter),
            ]);
            const uuids = rows.map((row) => row.uuid);
            const chunkCounts = yield AiKnowledgeChunk_1.default.aggregate([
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
            const chunkCountMap = new Map(chunkCounts.map((item) => [String(item._id), Number(item.count || 0)]));
            return {
                limit,
                currentPage: page,
                totalItems,
                totalPages: Math.ceil(totalItems / limit),
                rows: rows.map((row) => AiMongoService.plainKnowledgeBase(row, chunkCountMap.get(row.uuid) || 0)),
            };
        });
    }
    static knowledgeChunks(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const knowledgeBaseUuids = AiMongoService.normalizeIdArray(request.knowledge_base_uuids || request.kb_uuids || request.kb_ids);
            if (!knowledgeBaseUuids.length)
                return [];
            const rows = yield AiKnowledgeChunk_1.default.find({
                company_uuid: userData.company_uuid,
                knowledge_base_uuid: { $in: knowledgeBaseUuids },
            })
                .sort({ knowledge_base_uuid: 1, chunk_index: 1 })
                .lean();
            return rows.map((row) => AiMongoService.plainChunk(row));
        });
    }
    static deleteKnowledgeBase(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const knowledgeBaseUuid = String(request.uuid || request.ingestionId || request.knowledge_base_uuid || "").trim();
            if (!knowledgeBaseUuid) {
                throw new Error("Knowledge base id is required");
            }
            const deleted = yield AiKnowledgeBase_1.default.deleteOne({
                company_uuid: userData.company_uuid,
                uuid: knowledgeBaseUuid,
            });
            if (!deleted.deletedCount) {
                throw new Error("Knowledge base not found");
            }
            yield AiKnowledgeChunk_1.default.deleteMany({
                company_uuid: userData.company_uuid,
                knowledge_base_uuid: knowledgeBaseUuid,
            });
            return { uuid: knowledgeBaseUuid };
        });
    }
    static integrationList(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String(request.agentId || request.agent_uuid || "").trim();
            const filter = {
                company_uuid: userData.company_uuid,
            };
            if (agentId) {
                filter.agent_uuid = agentId;
            }
            const rows = yield AiAgentIntegration_1.default.find(filter).sort({ updated_at: -1 }).lean();
            return {
                rows: rows.map((row) => (Object.assign(Object.assign({}, row), { id: row.uuid, agentId: row.agent_uuid }))),
            };
        });
    }
    static addIntegration(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentId = String(request.agentId || request.agent_uuid || "").trim();
            const domain = String(request.domain || request.url || "").trim();
            if (!agentId || !domain) {
                throw new Error("AgentId and domain are required.");
            }
            const existing = (yield AiAgentIntegration_1.default.findOne({
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
                domain,
            })) ||
                (yield AiAgentIntegration_1.default.findOne({
                    company_uuid: userData.company_uuid,
                    agent_uuid: agentId,
                }).sort({ updated_at: -1 }));
            const integration = existing ||
                new AiAgentIntegration_1.default({
                    uuid: String(request.uuid || request.integration_uuid || (0, uuid_1.v4)()).trim(),
                    company_uuid: userData.company_uuid,
                    agent_uuid: agentId,
                });
            integration.domain = domain;
            integration.type = request.type || integration.type || "custom";
            integration.status = request.status || "active";
            yield integration.save();
            yield AiAgentIntegration_1.default.deleteMany({
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
                uuid: { $ne: integration.uuid },
            });
            yield AiAgent_1.default.updateOne({
                company_uuid: userData.company_uuid,
                agent_uuid: agentId,
            }, {
                $set: {
                    integration_uuid: integration.uuid,
                },
            });
            return Object.assign(Object.assign({}, integration.toObject()), { id: integration.uuid, agentId: integration.agent_uuid });
        });
    }
    static deleteIntegration(userData, request) {
        return __awaiter(this, void 0, void 0, function* () {
            const integrationUuid = String(request.uuid || request.integration_uuid || "").trim();
            const agentId = String(request.agentId || request.agent_uuid || "").trim();
            const domain = String(request.domain || "").trim();
            const filter = {
                company_uuid: userData.company_uuid,
            };
            if (integrationUuid) {
                filter.uuid = integrationUuid;
            }
            else {
                if (agentId)
                    filter.agent_uuid = agentId;
                if (domain)
                    filter.domain = domain;
            }
            yield AiAgentIntegration_1.default.deleteOne(filter);
            return { uuid: integrationUuid };
        });
    }
    static isDomainAllowed(userData, agentId, requestDomain) {
        return __awaiter(this, void 0, void 0, function* () {
            const domain = String(requestDomain || "").trim().toLowerCase();
            if (!domain)
                return true;
            const integrations = yield AiAgentIntegration_1.default.find({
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
        });
    }
}
exports.default = AiMongoService;
