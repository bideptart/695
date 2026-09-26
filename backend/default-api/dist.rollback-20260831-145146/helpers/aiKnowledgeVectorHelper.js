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
exports.searchKnowledgeVectors = exports.deleteKnowledgeVectors = exports.deleteKnowledgeItemVectors = exports.storeKnowledgeVector = exports.buildKnowledgeVectorKey = exports.ensureKnowledgeVectorIndex = exports.embedKnowledgeText = exports.splitKnowledgeText = void 0;
const axios_1 = __importDefault(require("axios"));
const ioredis_1 = __importDefault(require("ioredis"));
let redisClient = null;
const createdIndexes = new Set();
const getRedisClient = () => {
    const redisHost = String(process.env.REDIS_HOST || "").trim();
    if (!redisHost) {
        throw new Error("REDIS_HOST is required for knowledge base vector storage.");
    }
    if (!redisClient || redisClient.status === "end") {
        redisClient = new ioredis_1.default({
            host: redisHost,
            port: Number(process.env.REDIS_PORT || 6379),
            password: process.env.REDIS_PASSWORD || undefined,
            lazyConnect: true,
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
        });
        redisClient.on("error", () => undefined);
    }
    return redisClient;
};
const toVectorBuffer = (vector) => {
    const floatArray = new Float32Array(vector);
    return Buffer.from(floatArray.buffer, floatArray.byteOffset, floatArray.byteLength);
};
const getVectorIndexName = (dimension) => `mcm_ai_kb_vectors_${dimension}`;
const getVectorPrefix = (dimension) => `mcm:kb:${dimension}:`;
const escapeTagValue = (value) => String(value || "").replace(/([\\{}|,.\s<>"':;!@#$%^&*()[\]\-+=~\/])/g, "\\$1");
const getAzureBaseEndpoint = (endpoint) => {
    const trimmed = endpoint.trim().replace(/\/+$/, "");
    const openAiIndex = trimmed.indexOf("/openai/");
    return openAiIndex >= 0 ? trimmed.slice(0, openAiIndex) : trimmed;
};
const normalizeGeminiEmbeddingModel = (model) => {
    const trimmed = model.trim();
    if (!trimmed || trimmed.startsWith("text-embedding-")) {
        return "models/gemini-embedding-001";
    }
    return trimmed.startsWith("models/") ? trimmed : `models/${trimmed}`;
};
const getAxiosErrorMessage = (error) => {
    var _a, _b, _c, _d, _e, _f;
    const status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    const providerMessage = ((_d = (_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.error) === null || _d === void 0 ? void 0 : _d.message) || ((_f = (_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.message);
    return [status ? `status ${status}` : "", providerMessage || (error === null || error === void 0 ? void 0 : error.message) || ""]
        .filter(Boolean)
        .join(": ");
};
const splitKnowledgeText = (text, chunkSize = 1200, overlap = 160, maxChunks = 300) => {
    const normalized = text.replace(/\s+/g, " ").trim();
    if (!normalized)
        return [];
    const chunks = [];
    let start = 0;
    while (start < normalized.length) {
        const targetEnd = Math.min(start + chunkSize, normalized.length);
        let end = targetEnd;
        if (targetEnd < normalized.length) {
            const lastPeriod = normalized.lastIndexOf(". ", targetEnd);
            const lastSpace = normalized.lastIndexOf(" ", targetEnd);
            const boundary = Math.max(lastPeriod + 1, lastSpace);
            if (boundary > start + Math.floor(chunkSize * 0.6)) {
                end = boundary;
            }
        }
        const chunk = normalized.slice(start, end).trim();
        if (chunk)
            chunks.push(chunk);
        if (end >= normalized.length)
            break;
        if (chunks.length >= maxChunks)
            break;
        start = Math.max(end - overlap, start + 1);
    }
    return chunks;
};
exports.splitKnowledgeText = splitKnowledgeText;
const embedKnowledgeText = (aiDetails_1, text_1, ...args_1) => __awaiter(void 0, [aiDetails_1, text_1, ...args_1], void 0, function* (aiDetails, text, taskType = "RETRIEVAL_DOCUMENT") {
    var _a, _b, _c;
    const input = text.trim();
    if (!input) {
        throw new Error("Cannot create embedding for empty text.");
    }
    const embeddingModel = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.embedding_model) || "").trim();
    const azureKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_key) || "").trim();
    const azureEndpoint = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_endpoint) || "").trim();
    const azureApiVersion = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_azure_api_version) || "2025-04-01-preview").trim();
    const geminiKey = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_gemini_key) || "").trim();
    const provider = String((aiDetails === null || aiDetails === void 0 ? void 0 : aiDetails.llm_provider) || "").toLowerCase();
    const isGeminiProvider = provider.includes("google") || provider.includes("gemini");
    const isAzureProvider = provider.includes("azure") || provider.includes("openai");
    if (!isGeminiProvider && azureKey && azureEndpoint && embeddingModel.startsWith("text-embedding")) {
        const baseEndpoint = getAzureBaseEndpoint(azureEndpoint);
        try {
            const { data } = yield axios_1.default.post(`${baseEndpoint}/openai/deployments/${encodeURIComponent(embeddingModel)}/embeddings?api-version=${encodeURIComponent(azureApiVersion)}`, { input }, {
                headers: {
                    "api-key": azureKey,
                    "content-type": "application/json",
                },
                timeout: 30000,
            });
            const vector = (_b = (_a = data === null || data === void 0 ? void 0 : data.data) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.embedding;
            if (!Array.isArray(vector)) {
                throw new Error("Azure embedding response did not include a vector.");
            }
            return vector.map(Number);
        }
        catch (error) {
            throw new Error(`Azure embedding failed for deployment "${embeddingModel}": ${getAxiosErrorMessage(error)}`);
        }
    }
    if (geminiKey && (isGeminiProvider || !isAzureProvider)) {
        const model = normalizeGeminiEmbeddingModel(embeddingModel);
        try {
            const { data } = yield axios_1.default.post(`https://generativelanguage.googleapis.com/v1beta/${model}:embedContent?key=${encodeURIComponent(geminiKey)}`, {
                content: {
                    parts: [{ text: input }],
                },
                taskType,
            }, {
                headers: {
                    "content-type": "application/json",
                },
                timeout: 30000,
            });
            const vector = (_c = data === null || data === void 0 ? void 0 : data.embedding) === null || _c === void 0 ? void 0 : _c.values;
            if (!Array.isArray(vector)) {
                throw new Error("Gemini embedding response did not include a vector.");
            }
            return vector.map(Number);
        }
        catch (error) {
            throw new Error(`Gemini embedding failed for model "${model.replace(/^models\//, "")}": ${getAxiosErrorMessage(error)}`);
        }
    }
    if (isGeminiProvider && !geminiKey) {
        throw new Error("Gemini API key is required for knowledge base embedding.");
    }
    if (isAzureProvider && (!azureKey || !azureEndpoint || !embeddingModel.startsWith("text-embedding"))) {
        throw new Error("Azure embedding deployment, endpoint, and API key are required for knowledge base embedding.");
    }
    throw new Error("Embedding provider is not configured.");
});
exports.embedKnowledgeText = embedKnowledgeText;
const ensureKnowledgeVectorIndex = (dimension) => __awaiter(void 0, void 0, void 0, function* () {
    const indexName = getVectorIndexName(dimension);
    if (createdIndexes.has(indexName))
        return;
    const redis = getRedisClient();
    if (redis.status !== "ready") {
        yield redis.connect();
    }
    try {
        yield redis.call("FT.CREATE", indexName, "ON", "HASH", "PREFIX", "1", getVectorPrefix(dimension), "SCHEMA", "company_uuid", "TAG", "kb_uuid", "TAG", "chunk_uuid", "TAG", "source_type", "TAG", "source_url", "TEXT", "content", "TEXT", "embedding", "VECTOR", "FLAT", "6", "TYPE", "FLOAT32", "DIM", String(dimension), "DISTANCE_METRIC", "COSINE");
    }
    catch (error) {
        const message = String((error === null || error === void 0 ? void 0 : error.message) || "");
        if (!message.toLowerCase().includes("index already exists")) {
            throw error;
        }
    }
    createdIndexes.add(indexName);
});
exports.ensureKnowledgeVectorIndex = ensureKnowledgeVectorIndex;
const buildKnowledgeVectorKey = (dimension, companyUuid, kbUuid, chunkUuid, itemUuid) => `${getVectorPrefix(dimension)}${companyUuid}:${kbUuid}:${itemUuid ? `${itemUuid}:` : ""}${chunkUuid}`;
exports.buildKnowledgeVectorKey = buildKnowledgeVectorKey;
const storeKnowledgeVector = (params) => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, exports.ensureKnowledgeVectorIndex)(params.vector.length);
    const redis = getRedisClient();
    const vectorKey = (0, exports.buildKnowledgeVectorKey)(params.vector.length, params.companyUuid, params.kbUuid, params.chunkUuid, params.itemUuid);
    yield redis.call("HSET", vectorKey, "company_uuid", params.companyUuid, "kb_uuid", params.kbUuid, "chunk_uuid", params.chunkUuid, "source_type", params.sourceType, "source_url", params.sourceUrl || "", "item_type", params.itemType || "", "item_uuid", params.itemUuid || "", "item_label", params.itemLabel || "", "question", params.question || "", "answer", params.answer || "", "content_hash", params.contentHash || "", "content", params.content, "embedding", toVectorBuffer(params.vector));
    return vectorKey;
});
exports.storeKnowledgeVector = storeKnowledgeVector;
const deleteKnowledgeItemVectors = (params) => __awaiter(void 0, void 0, void 0, function* () {
    const companyUuid = String(params.companyUuid || "").trim();
    const kbUuid = String(params.kbUuid || "").trim();
    const itemUuid = String(params.itemUuid || "").trim();
    if (!companyUuid || !kbUuid || !itemUuid) {
        return 0;
    }
    const redis = getRedisClient();
    if (redis.status !== "ready") {
        yield redis.connect();
    }
    const pattern = `mcm:kb:*:${companyUuid}:${kbUuid}:${itemUuid}:*`;
    let cursor = "0";
    let deletedCount = 0;
    do {
        const result = yield redis.scan(cursor, "MATCH", pattern, "COUNT", "500");
        cursor = result[0];
        const keys = result[1];
        if (keys.length) {
            deletedCount += keys.length;
            yield redis.unlink(...keys);
        }
    } while (cursor !== "0");
    return deletedCount;
});
exports.deleteKnowledgeItemVectors = deleteKnowledgeItemVectors;
const deleteKnowledgeVectors = (params) => __awaiter(void 0, void 0, void 0, function* () {
    const companyUuid = String(params.companyUuid || "").trim();
    const kbUuid = String(params.kbUuid || "").trim();
    if (!companyUuid || !kbUuid) {
        return 0;
    }
    const redis = getRedisClient();
    if (redis.status !== "ready") {
        yield redis.connect();
    }
    const pattern = `mcm:kb:*:${companyUuid}:${kbUuid}:*`;
    let cursor = "0";
    let deletedCount = 0;
    do {
        const result = yield redis.scan(cursor, "MATCH", pattern, "COUNT", "500");
        cursor = result[0];
        const keys = result[1];
        if (keys.length) {
            deletedCount += keys.length;
            yield redis.unlink(...keys);
        }
    } while (cursor !== "0");
    return deletedCount;
});
exports.deleteKnowledgeVectors = deleteKnowledgeVectors;
const searchKnowledgeVectors = (params) => __awaiter(void 0, void 0, void 0, function* () {
    const limit = Math.max(1, Math.min(Number(params.limit || 5), 20));
    const dimension = params.queryVector.length;
    yield (0, exports.ensureKnowledgeVectorIndex)(dimension);
    const redis = getRedisClient();
    const kbFilter = params.knowledgeBaseUuids.length
        ? ` @kb_uuid:{${params.knowledgeBaseUuids.map(escapeTagValue).join("|")}}`
        : "";
    const query = `(@company_uuid:{${escapeTagValue(params.companyUuid)}}${kbFilter})=>[KNN ${limit} @embedding $query_vector AS score]`;
    const rawResult = (yield redis.call("FT.SEARCH", getVectorIndexName(dimension), query, "PARAMS", "2", "query_vector", toVectorBuffer(params.queryVector), "RETURN", "12", "chunk_uuid", "kb_uuid", "content", "source_type", "source_url", "item_type", "item_uuid", "item_label", "question", "answer", "content_hash", "score", "SORTBY", "score", "ASC", "DIALECT", "2"));
    const results = [];
    for (let index = 1; index < rawResult.length; index += 2) {
        const fields = rawResult[index + 1];
        const row = {};
        for (let fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 2) {
            const key = String(fields[fieldIndex] || "");
            const value = fields[fieldIndex + 1];
            row[key] = Buffer.isBuffer(value) ? value.toString("utf8") : String(value || "");
        }
        if (!row.chunk_uuid || !row.content)
            continue;
        results.push({
            chunk_uuid: row.chunk_uuid,
            kb_uuid: row.kb_uuid,
            content: row.content,
            source_type: row.source_type,
            source_url: row.source_url,
            item_type: row.item_type,
            item_uuid: row.item_uuid,
            item_label: row.item_label,
            question: row.question,
            answer: row.answer,
            content_hash: row.content_hash,
            score: Number(row.score || 0),
        });
    }
    return results;
});
exports.searchKnowledgeVectors = searchKnowledgeVectors;
