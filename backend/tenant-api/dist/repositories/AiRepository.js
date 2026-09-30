"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const HttpException_1 = require("../exceptions/HttpException");
const sequelize_1 = require("sequelize");
const AiReceptionistModel_1 = require("../models/AiReceptionistModel");
const AiKnowledgeBaseModel_1 = require("../models/AiKnowledgeBaseModel");
const AiKnowledgeChunkModel_1 = require("../models/AiKnowledgeChunkModel");
const AiChatAgentModel_1 = require("../models/AiChatAgentModel");
const AiAgentIntegrationModel_1 = require("../models/AiAgentIntegrationModel");
const CallHistoryModel_1 = require("../models/CallHistoryModel");
class AiRepository {
    static normalizeDidUuidArray(value) {
        if (Array.isArray(value)) {
            return value.filter((did) => typeof did === "string" && did.trim().length > 0);
        }
        if (typeof value === "string") {
            const trimmedValue = value.trim();
            if (!trimmedValue)
                return [];
            try {
                const parsedValue = JSON.parse(trimmedValue);
                if (Array.isArray(parsedValue)) {
                    return parsedValue.filter((did) => typeof did === "string" && did.trim().length > 0);
                }
            }
            catch (_error) {
                // Non-JSON string, treat as a single DID value.
            }
            return [trimmedValue];
        }
        return [];
    }
}
exports.AiRepository = AiRepository;
_a = AiRepository;
AiRepository.normalizeIntegrationDomain = (domain) => {
    const rawDomain = String(domain || "").trim().toLowerCase();
    if (!rawDomain)
        return "";
    try {
        const url = new URL(rawDomain.includes("://") ? rawDomain : `https://${rawDomain}`);
        return String(url.hostname || "").replace(/\.$/, "");
    }
    catch (_b) {
        return "";
    }
};
AiRepository.applyListFilters = (where, filters = []) => {
    filters.forEach((filter) => {
        if (!(filter === null || filter === void 0 ? void 0 : filter.key) ||
            filter.value === undefined ||
            filter.value === null ||
            filter.value === "") {
            return;
        }
        where[filter.key] = Array.isArray(filter.value)
            ? { [sequelize_1.Op.in]: filter.value }
            : filter.value;
    });
};
AiRepository.applyDateFilters = (where, dateFilters, field = "created_at") => {
    const formatDate = (date, boundary) => {
        if (date instanceof Date) {
            const isoDate = date.toISOString().split("T")[0];
            return `${isoDate} ${boundary === "start" ? "00:00:00" : "23:59:59"}`;
        }
        return date.length === 10
            ? `${date} ${boundary === "start" ? "00:00:00" : "23:59:59"}`
            : date;
    };
    if ((dateFilters === null || dateFilters === void 0 ? void 0 : dateFilters.from) && (dateFilters === null || dateFilters === void 0 ? void 0 : dateFilters.to)) {
        where[field] = {
            [sequelize_1.Op.between]: [
                formatDate(dateFilters.from, "start"),
                formatDate(dateFilters.to, "end"),
            ],
        };
    }
    else if (dateFilters === null || dateFilters === void 0 ? void 0 : dateFilters.from) {
        where[field] = { [sequelize_1.Op.gte]: formatDate(dateFilters.from, "start") };
    }
    else if (dateFilters === null || dateFilters === void 0 ? void 0 : dateFilters.to) {
        where[field] = { [sequelize_1.Op.lte]: formatDate(dateFilters.to, "end") };
    }
};
AiRepository.createKnowledgeBase = async (tenantDbName, tenantCompanyUuid, request) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    const AiKnowledgeBase = (0, AiKnowledgeBaseModel_1.initAiKnowledgeBaseModel)(sequelizeInstance);
    const AiKnowledgeChunk = (0, AiKnowledgeChunkModel_1.initAiKnowledgeChunkModel)(sequelizeInstance);
    try {
        const knowledgeBase = await AiKnowledgeBase.create({
            company_uuid: tenantCompanyUuid,
            uuid: request.uuid || undefined,
            name: request.name,
            source_type: request.source_type,
            source_url: request.source_url || null,
            file_name: request.file_name || null,
            raw_text: request.raw_text || null,
            metadata: (request.metadata || null),
            status: request.status || "ready",
        }, { transaction });
        const chunks = (request.chunks || [])
            .map((chunk, index) => ({
            company_uuid: tenantCompanyUuid,
            uuid: chunk.uuid || undefined,
            knowledge_base_uuid: knowledgeBase.uuid,
            chunk_index: index,
            content: chunk.content,
            metadata: (chunk.metadata || null),
            token_count: chunk.token_count || null,
            embedding_status: chunk.embedding_status || "pending",
            vector_key: chunk.vector_key || null,
        }))
            .filter((chunk) => chunk.content.trim().length > 0);
        if (chunks.length) {
            await AiKnowledgeChunk.bulkCreate(chunks, { transaction });
        }
        await transaction.commit();
        return Object.assign(Object.assign({}, knowledgeBase.toJSON()), { chunk_count: chunks.length });
    }
    catch (error) {
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
AiRepository.updateKnowledgeBase = async (tenantDbName, tenantCompanyUuid, request) => {
    const knowledgeBaseUuid = String(request.uuid || request.ingestionId || request.knowledge_base_uuid || "").trim();
    if (!knowledgeBaseUuid) {
        throw new HttpException_1.HttpException(422, "Knowledge base id is required");
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    const AiKnowledgeBase = (0, AiKnowledgeBaseModel_1.initAiKnowledgeBaseModel)(sequelizeInstance);
    const AiKnowledgeChunk = (0, AiKnowledgeChunkModel_1.initAiKnowledgeChunkModel)(sequelizeInstance);
    try {
        const knowledgeBase = await AiKnowledgeBase.findOne({
            where: {
                company_uuid: tenantCompanyUuid,
                uuid: knowledgeBaseUuid,
            },
            transaction,
        });
        if (!knowledgeBase) {
            throw new HttpException_1.HttpException(404, "Knowledge base not found");
        }
        const updateValues = {};
        if (request.raw_text !== undefined) {
            updateValues.raw_text = request.raw_text || null;
        }
        if (request.metadata !== undefined) {
            updateValues.metadata = (request.metadata || null);
        }
        if (request.status) {
            updateValues.status = request.status;
        }
        if (Object.keys(updateValues).length) {
            await knowledgeBase.update(updateValues, { transaction });
        }
        if (Array.isArray(request.chunks)) {
            await AiKnowledgeChunk.destroy({
                where: {
                    company_uuid: tenantCompanyUuid,
                    knowledge_base_uuid: knowledgeBaseUuid,
                },
                force: true,
                transaction,
            });
            const chunks = request.chunks
                .map((chunk, index) => ({
                company_uuid: tenantCompanyUuid,
                uuid: chunk.uuid || undefined,
                knowledge_base_uuid: knowledgeBaseUuid,
                chunk_index: index,
                content: chunk.content,
                metadata: (chunk.metadata || null),
                token_count: chunk.token_count || null,
                embedding_status: chunk.embedding_status || "pending",
                vector_key: chunk.vector_key || null,
            }))
                .filter((chunk) => chunk.content.trim().length > 0);
            if (chunks.length) {
                await AiKnowledgeChunk.bulkCreate(chunks, { transaction });
            }
        }
        await transaction.commit();
        const chunkCount = Array.isArray(request.chunks)
            ? request.chunks.filter((chunk) => String(chunk.content || "").trim()).length
            : await AiKnowledgeChunk.count({
                where: {
                    company_uuid: tenantCompanyUuid,
                    knowledge_base_uuid: knowledgeBaseUuid,
                },
            });
        return Object.assign(Object.assign(Object.assign({}, knowledgeBase.toJSON()), updateValues), { chunk_count: chunkCount });
    }
    catch (error) {
        await transaction.rollback();
        throw error;
    }
};
AiRepository.knowledgeBaseList = async (tenantDbName, tenantCompanyUuid, request) => {
    const page = Number(request.page || 1);
    const limit = Number(request.limit || 25);
    const where = { company_uuid: tenantCompanyUuid };
    if (request.search) {
        where.name = { [sequelize_1.Op.like]: `%${request.search}%` };
    }
    if (request.source_type) {
        where.source_type = request.source_type;
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const AiKnowledgeBase = (0, AiKnowledgeBaseModel_1.initAiKnowledgeBaseModel)(sequelizeInstance);
    const { count, rows } = await AiKnowledgeBase.findAndCountAll({
        attributes: [
            "uuid",
            "name",
            "source_type",
            "source_url",
            "file_name",
            "metadata",
            "status",
            "created_at",
            "updated_at",
        ],
        where,
        limit,
        offset: (page - 1) * limit,
        order: [["updated_at", "DESC"]],
    });
    return {
        limit,
        currentPage: page,
        totalItems: count,
        totalPages: Math.ceil(count / limit),
        rows,
    };
};
AiRepository.knowledgeChunks = async (tenantDbName, tenantCompanyUuid, request) => {
    const knowledgeBaseUuids = (request.knowledge_base_uuids || [])
        .map((uuid) => String(uuid || "").trim())
        .filter(Boolean);
    if (!knowledgeBaseUuids.length) {
        return [];
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const AiKnowledgeChunk = (0, AiKnowledgeChunkModel_1.initAiKnowledgeChunkModel)(sequelizeInstance);
    return AiKnowledgeChunk.findAll({
        attributes: [
            "uuid",
            "knowledge_base_uuid",
            "chunk_index",
            "content",
            "metadata",
            "embedding_status",
            "vector_key",
        ],
        where: {
            company_uuid: tenantCompanyUuid,
            knowledge_base_uuid: { [sequelize_1.Op.in]: knowledgeBaseUuids },
        },
        order: [
            ["knowledge_base_uuid", "ASC"],
            ["chunk_index", "ASC"],
        ],
    });
};
AiRepository.deleteKnowledgeBase = async (tenantDbName, tenantCompanyUuid, request) => {
    const knowledgeBaseUuid = String(request.uuid || request.ingestionId || request.knowledge_base_uuid || "").trim();
    if (!knowledgeBaseUuid) {
        throw new HttpException_1.HttpException(422, "Knowledge base id is required");
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    const AiKnowledgeBase = (0, AiKnowledgeBaseModel_1.initAiKnowledgeBaseModel)(sequelizeInstance);
    const AiKnowledgeChunk = (0, AiKnowledgeChunkModel_1.initAiKnowledgeChunkModel)(sequelizeInstance);
    try {
        const deletedCount = await AiKnowledgeBase.destroy({
            where: {
                company_uuid: tenantCompanyUuid,
                uuid: knowledgeBaseUuid,
            },
            transaction,
        });
        if (!deletedCount) {
            throw new HttpException_1.HttpException(404, "Knowledge base not found");
        }
        await AiKnowledgeChunk.destroy({
            where: {
                company_uuid: tenantCompanyUuid,
                knowledge_base_uuid: knowledgeBaseUuid,
            },
            transaction,
        });
        await transaction.commit();
        return { uuid: knowledgeBaseUuid };
    }
    catch (error) {
        await transaction.rollback();
        throw error;
    }
};
/* * AI Receptionist */
AiRepository.createAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    try {
        const payload = {
            company_uuid: tenantCompanyUuid,
            agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
            widgetKey: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetKey,
            agentName: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agentName,
            company: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.company,
            role: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.role,
            description: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.description,
            agentType: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agentType,
            systemPrompt: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.systemPrompt,
            firstMessage: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.firstMessage,
            additionalSystemPrompt: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.additionalSystemPrompt,
            useMessageExactly: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.useMessageExactly,
            language: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.language,
            agentVoice: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agentVoice,
            text_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.text_uuid,
            url_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.url_uuid,
            pdf_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.pdf_uuid,
            site_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.site_uuid,
            forward_call_actions: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.forward_call_actions,
        };
        const aiAgent = await AiAgent.create(payload, { transaction });
        // Commit the transaction
        await transaction.commit();
        return aiAgent;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        console.error("Error creating Greeting: ", error);
        return null;
    }
};
AiRepository.updateAiAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    try {
        const checkAiAgentExist = await AiAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                company_uuid: tenantCompanyUuid,
            },
        });
        if (!checkAiAgentExist)
            throw new HttpException_1.HttpException(422, `Ai Agent does not exist`);
        await AiAgent.update(aiAgentData, {
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
            },
        });
        // Commit the transaction
        await transaction.commit();
        return await AiAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
            },
        });
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
AiRepository.updateDIDToAiAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    try {
        const checkAiAgentExist = await AiAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                company_uuid: tenantCompanyUuid,
            },
        });
        if (!checkAiAgentExist)
            throw new HttpException_1.HttpException(422, `Ai Agent does not exist`);
        const incomingDidUuid = aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.did_uuid;
        const didUuidArray = _a.normalizeDidUuidArray(checkAiAgentExist === null || checkAiAgentExist === void 0 ? void 0 : checkAiAgentExist.did_uuid);
        if (incomingDidUuid && !didUuidArray.includes(incomingDidUuid)) {
            didUuidArray.push(incomingDidUuid);
            await AiAgent.update({ did_uuid: didUuidArray }, {
                where: {
                    agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                },
            });
        }
        // Commit the transaction
        await transaction.commit();
        return true;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
AiRepository.removeDIDToAiAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    try {
        const checkAiAgentExist = await AiAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                company_uuid: tenantCompanyUuid,
            },
        });
        if (!checkAiAgentExist)
            throw new HttpException_1.HttpException(422, `Ai Agent does not exist`);
        const incomingDidUuid = aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.did_uuid;
        const didUuidArray = _a.normalizeDidUuidArray(checkAiAgentExist === null || checkAiAgentExist === void 0 ? void 0 : checkAiAgentExist.did_uuid);
        if (incomingDidUuid) {
            const updatedDidUuidArray = didUuidArray.filter((did) => did != incomingDidUuid);
            await AiAgent.update({
                did_uuid: (updatedDidUuidArray.length
                    ? updatedDidUuidArray
                    : null),
            }, {
                where: {
                    agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                },
            });
        }
        // Commit the transaction
        await transaction.commit();
        return true;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
AiRepository.agentList = async (tenantDbName, tenantCompanyUuid, agentData) => {
    var _b, _c, _d, _e;
    const page = agentData.page || 1;
    const limit = agentData.limit || 25;
    const sortBy = (_c = (_b = agentData === null || agentData === void 0 ? void 0 : agentData.sort) === null || _b === void 0 ? void 0 : _b.key) !== null && _c !== void 0 ? _c : "updated_at";
    const sortOrder = ((_d = agentData === null || agentData === void 0 ? void 0 : agentData.sort) === null || _d === void 0 ? void 0 : _d.desc) === "ASC" ? "ASC" : "DESC";
    const search = (_e = agentData === null || agentData === void 0 ? void 0 : agentData.search) !== null && _e !== void 0 ? _e : null;
    const where = { company_uuid: tenantCompanyUuid };
    if (search) {
        where.agentName = { [sequelize_1.Op.like]: `%${search}%` };
    }
    const statusCountWhere = Object.assign({}, where);
    _a.applyListFilters(where, (agentData === null || agentData === void 0 ? void 0 : agentData.filters) || (agentData === null || agentData === void 0 ? void 0 : agentData.filter) || []);
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    const agentAttributes = [
        "uuid",
        "agentName",
        "agentType",
        "company",
        "role",
        "description",
        "status",
        "systemPrompt",
        "language",
        "agentVoice",
        "text_uuid",
        "url_uuid",
        "pdf_uuid",
        "did_uuid",
        "site_uuid",
        "agent_uuid",
        "widgetKey",
        "forward_call_actions",
        "useMessageExactly",
        "firstMessage",
        "company_uuid",
        "created_at",
        "updated_at",
        [
            (0, sequelize_1.literal)(`(
            SELECT COUNT(*)
            FROM call_history AS callHistory
            WHERE callHistory.forward_type = 'AI'
              AND callHistory.forward_value = \`AiAgent\`.\`agent_uuid\`
              AND callHistory.is_deleted = 'N'
              AND callHistory.start_stamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          )`),
            "calls_handled",
        ],
        [
            (0, sequelize_1.literal)(`(
            SELECT COALESCE(ROUND(AVG(callHistory.billsec)), 0)
            FROM call_history AS callHistory
            WHERE callHistory.forward_type = 'AI'
              AND callHistory.forward_value = \`AiAgent\`.\`agent_uuid\`
              AND callHistory.is_deleted = 'N'
              AND callHistory.start_stamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          )`),
            "average_call_duration",
        ],
    ];
    const agentListPromise = AiAgent.findAndCountAll({
        distinct: true,
        attributes: ["uuid"],
        where,
        limit,
        offset: (page - 1) * limit,
        order: [[sortBy, sortOrder]],
        benchmark: true,
        raw: true,
    }).then(async ({ count, rows }) => {
        const pageUuids = rows
            .map((row) => row.uuid)
            .filter((uuid) => Boolean(uuid));
        if (!pageUuids.length) {
            return { count, rows: [] };
        }
        const rowOrder = new Map(pageUuids.map((uuid, index) => [uuid, index]));
        const pageRows = await AiAgent.findAll({
            attributes: agentAttributes,
            where: Object.assign(Object.assign({}, where), { uuid: { [sequelize_1.Op.in]: pageUuids } }),
            benchmark: true,
        });
        pageRows.sort((first, second) => {
            var _b, _c;
            const firstIndex = (_b = rowOrder.get(first.getDataValue("uuid"))) !== null && _b !== void 0 ? _b : 0;
            const secondIndex = (_c = rowOrder.get(second.getDataValue("uuid"))) !== null && _c !== void 0 ? _c : 0;
            return firstIndex - secondIndex;
        });
        return { count, rows: pageRows };
    });
    const agentUuidsPromise = AiAgent.findAll({
        attributes: ["agent_uuid"],
        where,
        raw: true,
    }).then((agents) => agents
        .map((agent) => agent.agent_uuid)
        .filter((agentUuid) => Boolean(agentUuid)));
    const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
    const overallCallMetricsPromise = agentUuidsPromise.then((agentUuids) => {
        if (!agentUuids.length) {
            return { calls_handled: 0, average_call_duration: 0 };
        }
        return CallsHistory.findOne({
            attributes: [
                [(0, sequelize_1.literal)("COUNT(*)"), "calls_handled"],
                [
                    (0, sequelize_1.literal)("COALESCE(ROUND(AVG(billsec)), 0)"),
                    "average_call_duration",
                ],
            ],
            where: {
                forward_type: "AI",
                forward_value: { [sequelize_1.Op.in]: agentUuids },
                is_deleted: "N",
                start_stamp: {
                    [sequelize_1.Op.gte]: (0, sequelize_1.literal)("DATE_SUB(NOW(), INTERVAL 7 DAY)"),
                },
            },
            raw: true,
        });
    });
    const agentStatusCountsPromise = AiAgent.findOne({
        attributes: [
            [(0, sequelize_1.literal)("COUNT(*)"), "all"],
            [
                (0, sequelize_1.literal)("SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END)"),
                "active",
            ],
            [
                (0, sequelize_1.literal)("SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END)"),
                "inactive",
            ],
        ],
        where: statusCountWhere,
        raw: true,
    }).then((statusCounts) => ({
        all: Number((statusCounts === null || statusCounts === void 0 ? void 0 : statusCounts.all) || 0),
        active: Number((statusCounts === null || statusCounts === void 0 ? void 0 : statusCounts.active) || 0),
        inactive: Number((statusCounts === null || statusCounts === void 0 ? void 0 : statusCounts.inactive) || 0),
    }));
    const [{ count, rows }, overallCallMetrics, agentStatusCounts] = await Promise.all([
        agentListPromise,
        overallCallMetricsPromise,
        agentStatusCountsPromise,
    ]);
    const totalPages = Math.ceil(count / limit);
    return {
        limit,
        currentPage: page,
        totalItems: count,
        counts: agentStatusCounts,
        totalPages,
        rows,
        calls_handled: Number((overallCallMetrics === null || overallCallMetrics === void 0 ? void 0 : overallCallMetrics.calls_handled) || 0),
        average_call_duration: Number((overallCallMetrics === null || overallCallMetrics === void 0 ? void 0 : overallCallMetrics.average_call_duration) || 0),
    };
};
AiRepository.agentAnalytics = async (tenantDbName, tenantCompanyUuid, agentData) => {
    var _b;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const requestedAgentUuid = ((_b = agentData === null || agentData === void 0 ? void 0 : agentData.agent_uuid) === null || _b === void 0 ? void 0 : _b.trim()) || null;
        const agentFilter = requestedAgentUuid
            ? "AND agent.agent_uuid = :requestedAgentUuid"
            : "";
        const rows = await sequelizeInstance.query(`
          SELECT
            agent.agent_uuid,
            agent.agentName AS agent_name,
            DATE(callHistory.start_stamp) AS call_date,
            HOUR(callHistory.start_stamp) AS call_hour,
            COUNT(callHistory.id) AS total_calls,
            SUM(
              CASE WHEN callHistory.direction = 'Inbound' THEN 1 ELSE 0 END
            ) AS inbound_calls,
            COALESCE(SUM(callHistory.billsec), 0) AS total_duration,
            COUNT(callHistory.billsec) AS duration_count
          FROM ai_receptionists AS agent
          LEFT JOIN call_history AS callHistory
            ON callHistory.forward_type = 'AI'
            AND callHistory.forward_value = agent.agent_uuid
            AND callHistory.is_deleted = 'N'
            AND callHistory.start_stamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          WHERE agent.company_uuid = :tenantCompanyUuid
            AND agent.deleted_at IS NULL
            AND agent.agent_uuid IS NOT NULL
            AND agent.agent_uuid != ''
            ${agentFilter}
          GROUP BY
            agent.agent_uuid,
            agent.agentName,
            DATE(callHistory.start_stamp),
            HOUR(callHistory.start_stamp)
        `, {
            replacements: {
                tenantCompanyUuid,
                requestedAgentUuid,
            },
            type: sequelize_1.QueryTypes.SELECT,
        });
        const dailyDistribution = new Map();
        const hourlyDistribution = new Map();
        const receptionistDistribution = new Map();
        let callsHandled = 0;
        let totalDuration = 0;
        let durationCount = 0;
        rows.forEach((row) => {
            const totalCalls = Number(row.total_calls || 0);
            const inboundCalls = Number(row.inbound_calls || 0);
            callsHandled += totalCalls;
            totalDuration += Number(row.total_duration || 0);
            durationCount += Number(row.duration_count || 0);
            const receptionist = receptionistDistribution.get(row.agent_uuid) || {
                agent_uuid: row.agent_uuid,
                agent_name: row.agent_name,
                total_calls: 0,
            };
            receptionist.total_calls += totalCalls;
            receptionistDistribution.set(row.agent_uuid, receptionist);
            if (!inboundCalls ||
                row.call_date === null ||
                row.call_hour === null) {
                return;
            }
            const hour = Number(row.call_hour);
            const day = dailyDistribution.get(row.call_date) || {
                date: row.call_date,
                calls_handled: 0,
                hourly_breakdown: [],
            };
            const existingHour = day.hourly_breakdown.find((item) => item.hour === hour);
            day.calls_handled += inboundCalls;
            if (existingHour) {
                existingHour.calls_handled += inboundCalls;
            }
            else {
                day.hourly_breakdown.push({
                    hour,
                    calls_handled: inboundCalls,
                });
            }
            dailyDistribution.set(row.call_date, day);
            hourlyDistribution.set(hour, (hourlyDistribution.get(hour) || 0) + inboundCalls);
        });
        return {
            calls_handled: callsHandled,
            average_call_duration: durationCount
                ? Math.round(totalDuration / durationCount)
                : 0,
            daily_inbound_call_distribution: Array.from(dailyDistribution.values())
                .map((day) => (Object.assign(Object.assign({}, day), { hourly_breakdown: day.hourly_breakdown.sort((first, second) => first.hour - second.hour) })))
                .sort((first, second) => first.date.localeCompare(second.date)),
            hour_of_day_distribution: Array.from(hourlyDistribution, ([hour, calls_handled]) => ({ hour, calls_handled })).sort((first, second) => first.hour - second.hour),
            per_receptionist_breakdown: Array.from(receptionistDistribution.values()).sort((first, second) => (first.agent_name || "").localeCompare(second.agent_name || "")),
        };
    }
    catch (error) {
        throw new HttpException_1.HttpException((error === null || error === void 0 ? void 0 : error.status) || 422, error === null || error === void 0 ? void 0 : error.message);
    }
};
AiRepository.getAgentById = async (tenantDbName, tenantCompanyUuid, agentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    const AiAgentIntegration = (0, AiAgentIntegrationModel_1.initAiAgentIntegrationModel)(sequelizeInstance);
    const where = Object.assign({ company_uuid: tenantCompanyUuid }, ((agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key)
        ? { widgetKey: (agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key) }
        : { agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid }));
    const [aiAgent, aiChatAgent] = await Promise.all([
        AiAgent.findOne({
            attributes: [
                "uuid",
                "agentName",
                "agentType",
                "status",
                "systemPrompt",
                "firstMessage",
                "language",
                "agentVoice",
                "text_uuid",
                "url_uuid",
                "pdf_uuid",
                "did_uuid",
                "site_uuid",
                "agent_uuid",
                "widgetKey",
                "forward_call_actions",
                "company_uuid",
                "created_at",
                "additionalSystemPrompt",
                "useMessageExactly",
            ],
            where,
        }),
        AiChatAgent.findOne({
            attributes: [
                "uuid",
                "agentName",
                "agentType",
                "status",
                "systemPrompt",
                "firstMessage",
                "language",
                "agentVoice",
                "text_uuid",
                "url_uuid",
                "pdf_uuid",
                "did_uuid",
                "site_uuid",
                "agent_uuid",
                "integration_uuid",
                "widgetKey",
                "forward_call_actions",
                "company_uuid",
                "created_at",
                "additionalSystemPrompt",
                "useMessageExactly",
                "widgetHeaderColor",
                "widgetBubbleBackground",
                "widgetBubbleTextColor",
                "widgetIconColor",
                "widgetSendButtonColor",
                "widgetLoaderColor",
            ],
            where,
        }),
    ]);
    const agent = aiAgent || aiChatAgent;
    const domain = _a.normalizeIntegrationDomain(agentData === null || agentData === void 0 ? void 0 : agentData.domain);
    const isWidgetLookup = Boolean((agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key));
    if (agent && domain && isWidgetLookup) {
        const integrations = await AiAgentIntegration.findAll({
            attributes: ["uuid", "domain"],
            where: {
                company_uuid: tenantCompanyUuid,
                agent_uuid: agent.agent_uuid,
                status: "active",
            },
        });
        const matchedIntegration = integrations.find((integration) => {
            return _a.normalizeIntegrationDomain(integration === null || integration === void 0 ? void 0 : integration.domain) === domain;
        });
        if (!matchedIntegration)
            return null;
        const runtimeAgent = agent;
        if (!runtimeAgent.integration_uuid && matchedIntegration.uuid) {
            runtimeAgent.setDataValue("integration_uuid", matchedIntegration.uuid);
        }
    }
    return agent || null;
};
AiRepository.agentById = async (tenantDbName, tenantCompanyUuid, agentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    const aiAgent = await AiAgent.findOne({
        attributes: [
            "uuid",
            "agentName",
            "agentType",
            "status",
            "systemPrompt",
            "firstMessage",
            "language",
            "agentVoice",
            "text_uuid",
            "url_uuid",
            "pdf_uuid",
            "did_uuid",
            "site_uuid",
            "agent_uuid",
            "integration_uuid",
            "widgetKey",
            "forward_call_actions",
            "company_uuid",
            "created_at",
            "additionalSystemPrompt",
            "useMessageExactly",
        ],
        where: Object.assign({ company_uuid: tenantCompanyUuid }, ((agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key)
            ? { widgetKey: (agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key) }
            : { agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid })),
    });
    return aiAgent || null;
};
AiRepository.deleteAiAgent = async (tenantDbName, tenantCompanyUuid, agentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
    const AiAgentIntegration = (0, AiAgentIntegrationModel_1.initAiAgentIntegrationModel)(sequelizeInstance);
    try {
        const deleteAgent = await AiAgent.destroy({
            where: {
                agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid,
                company_uuid: tenantCompanyUuid,
            },
            transaction,
        });
        if (deleteAgent > 0) {
            await AiAgentIntegration.destroy({
                where: {
                    agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid,
                    company_uuid: tenantCompanyUuid,
                },
                transaction,
            });
            await transaction.commit();
            return deleteAgent;
        }
        else {
            throw new HttpException_1.HttpException(422, `No record found with the given UUID`);
        }
    }
    catch (error) {
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
/* * AI Receptionist */
/* * AI Chat Agent */
AiRepository.createChatAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    try {
        const payload = {
            company_uuid: tenantCompanyUuid,
            agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
            integration_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.integration_uuid,
            widgetKey: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetKey,
            agentName: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agentName,
            company: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.company,
            role: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.role,
            description: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.description,
            agentType: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agentType,
            systemPrompt: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.systemPrompt,
            firstMessage: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.firstMessage,
            additionalSystemPrompt: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.additionalSystemPrompt,
            useMessageExactly: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.useMessageExactly,
            language: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.language,
            agentVoice: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agentVoice,
            text_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.text_uuid,
            url_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.url_uuid,
            pdf_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.pdf_uuid,
            site_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.site_uuid,
            did_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.did_uuid,
            forward_call_actions: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.forward_call_actions,
            widgetHeaderColor: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetHeaderColor,
            widgetBubbleBackground: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetBubbleBackground,
            widgetBubbleTextColor: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetBubbleTextColor,
            widgetIconColor: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetIconColor,
            widgetSendButtonColor: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetSendButtonColor,
            widgetLoaderColor: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.widgetLoaderColor,
        };
        const aiAgent = await AiChatAgent.create(payload, { transaction });
        // Commit the transaction
        await transaction.commit();
        return aiAgent;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        console.error("Error creating Greeting: ", error);
        return null;
    }
};
AiRepository.updateAiChatAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    try {
        const checkAiAgentExist = await AiChatAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                company_uuid: tenantCompanyUuid,
            },
        });
        if (!checkAiAgentExist)
            throw new HttpException_1.HttpException(422, `Ai Agent does not exist`);
        await AiChatAgent.update(aiAgentData, {
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
            },
        });
        // Commit the transaction
        await transaction.commit();
        return await AiChatAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
            },
        });
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
AiRepository.updateDIDToAiChatAgent = async (tenantDbName, tenantCompanyUuid, aiAgentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    try {
        const checkAiAgentExist = await AiChatAgent.findOne({
            where: {
                agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                company_uuid: tenantCompanyUuid,
            },
        });
        if (!checkAiAgentExist)
            throw new HttpException_1.HttpException(422, `Ai Agent does not exist`);
        const incomingDidUuid = aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.did_uuid;
        const didUuidArray = _a.normalizeDidUuidArray(checkAiAgentExist === null || checkAiAgentExist === void 0 ? void 0 : checkAiAgentExist.did_uuid);
        if (incomingDidUuid && !didUuidArray.includes(incomingDidUuid)) {
            didUuidArray.push(incomingDidUuid);
            await AiChatAgent.update({ did_uuid: JSON.stringify(didUuidArray) }, {
                where: {
                    agent_uuid: aiAgentData === null || aiAgentData === void 0 ? void 0 : aiAgentData.agent_uuid,
                },
            });
        }
        // Commit the transaction
        await transaction.commit();
        return true;
    }
    catch (error) {
        // Rollback the transaction in case of any errors
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, error.message);
    }
};
AiRepository.chatAgentList = async (tenantDbName, tenantCompanyUuid, agentData) => {
    var _b, _c, _d, _e;
    const page = agentData.page || 1;
    const limit = agentData.limit || 25;
    const sortBy = (_c = (_b = agentData.sort) === null || _b === void 0 ? void 0 : _b.key) !== null && _c !== void 0 ? _c : "updated_at";
    const sortOrder = ((_d = agentData.sort) === null || _d === void 0 ? void 0 : _d.desc) === 'ASC' ? "ASC" : "DESC";
    const search = (_e = agentData === null || agentData === void 0 ? void 0 : agentData.search) !== null && _e !== void 0 ? _e : null;
    const where = { company_uuid: tenantCompanyUuid };
    if (search) {
        where.agentName = { [sequelize_1.Op.like]: `%${search}%` };
    }
    // AiRepository.applyDateFilters(
    //   where,
    //   agentData?.date_filters || agentData?.filter_date,
    // );
    const statusCountWhere = Object.assign({}, where);
    _a.applyListFilters(where, (agentData === null || agentData === void 0 ? void 0 : agentData.filters) || (agentData === null || agentData === void 0 ? void 0 : agentData.filter) || []);
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    const chatAgentListPromise = AiChatAgent.findAndCountAll({
        distinct: true,
        attributes: [
            "uuid",
            "agentName",
            "agentType",
            "company",
            "role",
            "description",
            "status",
            "systemPrompt",
            "language",
            "agentVoice",
            "text_uuid",
            "url_uuid",
            "pdf_uuid",
            "did_uuid",
            "site_uuid",
            "agent_uuid",
            "integration_uuid",
            "widgetKey",
            "forward_call_actions",
            "useMessageExactly",
            "firstMessage",
            "company_uuid",
            "additionalSystemPrompt",
            "widgetHeaderColor",
            "widgetBubbleBackground",
            "widgetBubbleTextColor",
            "widgetIconColor",
            "widgetSendButtonColor",
            "widgetLoaderColor",
            "created_at",
            "updated_at",
        ],
        where,
        limit,
        offset: (page - 1) * limit,
        order: [[sortBy, sortOrder]],
        benchmark: true,
    });
    const chatAgentStatusCountsPromise = AiChatAgent.findOne({
        attributes: [
            [(0, sequelize_1.literal)("COUNT(*)"), "all"],
            [
                (0, sequelize_1.literal)("SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END)"),
                "active",
            ],
            [
                (0, sequelize_1.literal)("SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END)"),
                "inactive",
            ],
        ],
        where: statusCountWhere,
        raw: true,
    }).then((statusCounts) => ({
        all: Number((statusCounts === null || statusCounts === void 0 ? void 0 : statusCounts.all) || 0),
        active: Number((statusCounts === null || statusCounts === void 0 ? void 0 : statusCounts.active) || 0),
        inactive: Number((statusCounts === null || statusCounts === void 0 ? void 0 : statusCounts.inactive) || 0),
    }));
    const [{ count, rows }, chatAgentStatusCounts] = await Promise.all([
        chatAgentListPromise,
        chatAgentStatusCountsPromise,
    ]);
    const totalPages = Math.ceil(count / limit);
    return {
        limit,
        currentPage: page,
        totalItems: count,
        counts: chatAgentStatusCounts,
        totalPages,
        rows,
    };
};
AiRepository.chatAgentById = async (tenantDbName, tenantCompanyUuid, agentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    const aiChatAgent = await AiChatAgent.findOne({
        attributes: [
            "uuid",
            "agentName",
            "agentType",
            "status",
            "systemPrompt",
            "language",
            "agentVoice",
            "text_uuid",
            "url_uuid",
            "pdf_uuid",
            "did_uuid",
            "site_uuid",
            "agent_uuid",
            "widgetKey",
            "forward_call_actions",
            "company_uuid",
            "created_at",
            "additionalSystemPrompt",
            "useMessageExactly",
            "firstMessage",
            "widgetHeaderColor",
            "widgetBubbleBackground",
            "widgetBubbleTextColor",
            "widgetIconColor",
            "widgetSendButtonColor",
            "widgetLoaderColor",
        ],
        where: Object.assign({ company_uuid: tenantCompanyUuid }, ((agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key)
            ? { widgetKey: (agentData === null || agentData === void 0 ? void 0 : agentData.widgetKey) || (agentData === null || agentData === void 0 ? void 0 : agentData.widget_key) }
            : { agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid })),
    });
    return aiChatAgent || null;
};
AiRepository.deleteAiChatAgent = async (tenantDbName, tenantCompanyUuid, agentData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    const AiAgentIntegration = (0, AiAgentIntegrationModel_1.initAiAgentIntegrationModel)(sequelizeInstance);
    try {
        const deleteAgent = await AiChatAgent.destroy({
            where: {
                agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid,
                company_uuid: tenantCompanyUuid,
            },
            transaction,
        });
        if (deleteAgent > 0) {
            await AiAgentIntegration.destroy({
                where: {
                    agent_uuid: agentData === null || agentData === void 0 ? void 0 : agentData.uuid,
                    company_uuid: tenantCompanyUuid,
                },
                transaction,
            });
            await transaction.commit();
            return deleteAgent;
        }
        else {
            throw new HttpException_1.HttpException(422, `No record found with the given UUID`);
        }
    }
    catch (error) {
        await transaction.rollback();
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
/* * AI Chat Agent */
AiRepository.agentIntegrationList = async (tenantDbName, tenantCompanyUuid, request) => {
    const page = Number((request === null || request === void 0 ? void 0 : request.page) || 1);
    const limit = Number((request === null || request === void 0 ? void 0 : request.limit) || 25);
    const search = String((request === null || request === void 0 ? void 0 : request.search) || "").trim();
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const AiAgentIntegration = (0, AiAgentIntegrationModel_1.initAiAgentIntegrationModel)(sequelizeInstance);
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    const where = {
        company_uuid: tenantCompanyUuid,
    };
    if (search) {
        where.domain = { [sequelize_1.Op.like]: `%${search}%` };
    }
    const { count, rows } = await AiAgentIntegration.findAndCountAll({
        distinct: true,
        where,
        limit,
        offset: (page - 1) * limit,
        order: [["created_at", "DESC"]],
    });
    const agentIds = Array.from(new Set(rows.map((row) => row.agent_uuid).filter(Boolean)));
    const agents = agentIds.length
        ? await AiChatAgent.findAll({
            attributes: ["agent_uuid", "agentName", "status", "widgetKey"],
            where: {
                company_uuid: tenantCompanyUuid,
                agent_uuid: { [sequelize_1.Op.in]: agentIds },
            },
        })
        : [];
    const agentByUuid = new Map(agents.map((agent) => [String(agent.agent_uuid), agent]));
    const integrations = rows.map((row) => {
        const plain = row.get({ plain: true });
        const agent = agentByUuid.get(String(plain.agent_uuid));
        return Object.assign(Object.assign({}, plain), { _id: plain.uuid, id: plain.uuid, agentId: plain.agent_uuid, agentName: (agent === null || agent === void 0 ? void 0 : agent.agentName) || "Unknown", agentStatus: (agent === null || agent === void 0 ? void 0 : agent.status) || null, widgetKey: (agent === null || agent === void 0 ? void 0 : agent.widgetKey) || "" });
    });
    return {
        limit,
        currentPage: page,
        totalItems: count,
        totalPages: Math.ceil(count / limit),
        integrations,
    };
};
AiRepository.agentIntegrationAdd = async (tenantDbName, tenantCompanyUuid, request) => {
    const domain = _a.normalizeIntegrationDomain(request === null || request === void 0 ? void 0 : request.domain);
    const agentUuid = String((request === null || request === void 0 ? void 0 : request.agentId) || (request === null || request === void 0 ? void 0 : request.agent_uuid) || "").trim();
    if (!domain) {
        throw new HttpException_1.HttpException(422, "Domain is required");
    }
    if (!agentUuid) {
        throw new HttpException_1.HttpException(422, "Agent is required");
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const AiAgentIntegration = (0, AiAgentIntegrationModel_1.initAiAgentIntegrationModel)(sequelizeInstance);
    const AiChatAgent = (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
    const agent = await AiChatAgent.findOne({
        where: {
            company_uuid: tenantCompanyUuid,
            agent_uuid: agentUuid,
        },
    });
    if (!agent) {
        throw new HttpException_1.HttpException(422, "Ai agent not found");
    }
    const existing = await AiAgentIntegration.findOne({
        where: {
            company_uuid: tenantCompanyUuid,
            agent_uuid: agentUuid,
            domain,
        },
    });
    if (existing) {
        await agent.update({ integration_uuid: existing.uuid });
        return Object.assign(Object.assign({}, existing.get({ plain: true })), { _id: existing.uuid, id: existing.uuid, agentId: existing.agent_uuid, agentName: agent.agentName || "Unknown", widgetKey: agent.widgetKey || "" });
    }
    const integration = await AiAgentIntegration.create({
        company_uuid: tenantCompanyUuid,
        agent_uuid: agentUuid,
        domain,
        type: (request === null || request === void 0 ? void 0 : request.type) || "custom",
        status: "active",
    });
    await agent.update({ integration_uuid: integration.uuid });
    return Object.assign(Object.assign({}, integration.get({ plain: true })), { _id: integration.uuid, id: integration.uuid, agentId: integration.agent_uuid, agentName: agent.agentName || "Unknown", widgetKey: agent.widgetKey || "" });
};
AiRepository.agentIntegrationDelete = async (tenantDbName, tenantCompanyUuid, request) => {
    const domainId = String((request === null || request === void 0 ? void 0 : request.domainId) || (request === null || request === void 0 ? void 0 : request.uuid) || "").trim();
    if (!domainId) {
        throw new HttpException_1.HttpException(422, "Domain id is required");
    }
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const AiAgentIntegration = (0, AiAgentIntegrationModel_1.initAiAgentIntegrationModel)(sequelizeInstance);
    const deleted = await AiAgentIntegration.destroy({
        where: {
            company_uuid: tenantCompanyUuid,
            uuid: domainId,
        },
    });
    if (!deleted) {
        throw new HttpException_1.HttpException(422, "No record found with the given UUID");
    }
    return deleted;
};
AiRepository.getAiAgentData = async (tenantDbName, requestedData) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    try {
        // Initialize the Model with appropriate Sequelize Instance
        const AiAgent = (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance);
        const getAiAgentData = await AiAgent.findAll({
            attributes: [
                "uuid",
                "agent_uuid",
                "did_uuid",
                "agentName",
                "agentType",
                "status",
                "firstMessage",
            ],
            where: {
                agent_uuid: requestedData === null || requestedData === void 0 ? void 0 : requestedData.agent_uuid,
                company_uuid: requestedData === null || requestedData === void 0 ? void 0 : requestedData.company_uuid,
            },
        });
        return getAiAgentData;
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
AiRepository.updateAiAgentStatus = async (tenantDbName, tenantCompanyUuid, requestedData) => {
    var _b, _c, _d;
    try {
        const agentType = (_b = requestedData === null || requestedData === void 0 ? void 0 : requestedData.agentType) === null || _b === void 0 ? void 0 : _b.toLowerCase();
        const agentId = (_c = requestedData === null || requestedData === void 0 ? void 0 : requestedData.agentId) === null || _c === void 0 ? void 0 : _c.trim();
        const status = (_d = requestedData === null || requestedData === void 0 ? void 0 : requestedData.status) === null || _d === void 0 ? void 0 : _d.toLowerCase();
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const AgentModel = agentType === "voice"
            ? (0, AiReceptionistModel_1.initAiAgentModel)(sequelizeInstance)
            : (0, AiChatAgentModel_1.initAiChatAgentModel)(sequelizeInstance);
        const [affectedRows] = await AgentModel.update({ status }, {
            where: {
                agent_uuid: agentId,
                company_uuid: tenantCompanyUuid,
            },
        });
        if (!affectedRows) {
            throw new HttpException_1.HttpException(422, "Ai Agent does not exist");
        }
        return;
    }
    catch (error) {
        throw new HttpException_1.HttpException((error === null || error === void 0 ? void 0 : error.status) || 422, error === null || error === void 0 ? void 0 : error.message);
    }
};
//# sourceMappingURL=AiRepository.js.map