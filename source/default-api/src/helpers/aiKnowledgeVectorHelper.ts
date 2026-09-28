import axios from "axios";
import Redis from "ioredis";
import { IAiDetails } from "@/models/Admin/Organisation";

type VectorSearchResult = {
    chunk_uuid: string;
    kb_uuid: string;
    content: string;
    source_type: string;
    source_url: string;
    item_type?: string;
    item_uuid?: string;
    item_label?: string;
    question?: string;
    answer?: string;
    content_hash?: string;
    score: number;
};

let redisClient: Redis | null = null;
const createdIndexes = new Set<string>();

const getRedisClient = () => {
    const redisHost = String(process.env.REDIS_HOST || "").trim();

    if (!redisHost) {
        throw new Error("REDIS_HOST is required for knowledge base vector storage.");
    }

    if (!redisClient || redisClient.status === "end") {
        redisClient = new Redis({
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

const toVectorBuffer = (vector: number[]) => {
    const floatArray = new Float32Array(vector);
    return Buffer.from(floatArray.buffer, floatArray.byteOffset, floatArray.byteLength);
};

const getVectorIndexName = (dimension: number) => `mcm_ai_kb_vectors_${dimension}`;
const getVectorPrefix = (dimension: number) => `mcm:kb:${dimension}:`;

const escapeTagValue = (value: string) =>
    String(value || "").replace(/([\\{}|,.\s<>"':;!@#$%^&*()[\]\-+=~\/])/g, "\\$1");

const getAzureBaseEndpoint = (endpoint: string) => {
    const trimmed = endpoint.trim().replace(/\/+$/, "");
    const openAiIndex = trimmed.indexOf("/openai/");
    return openAiIndex >= 0 ? trimmed.slice(0, openAiIndex) : trimmed;
};

const normalizeGeminiEmbeddingModel = (model: string) => {
    const trimmed = model.trim();
    if (!trimmed || trimmed.startsWith("text-embedding-")) {
        return "models/gemini-embedding-001";
    }

    return trimmed.startsWith("models/") ? trimmed : `models/${trimmed}`;
};

const getAxiosErrorMessage = (error: any) => {
    const status = error?.response?.status;
    const providerMessage = error?.response?.data?.error?.message || error?.response?.data?.message;
    return [status ? `status ${status}` : "", providerMessage || error?.message || ""]
        .filter(Boolean)
        .join(": ");
};

export const splitKnowledgeText = (
    text: string,
    chunkSize = 1200,
    overlap = 160,
    maxChunks = 300,
): string[] => {
    const normalized = text.replace(/\s+/g, " ").trim();
    if (!normalized) return [];

    const chunks: string[] = [];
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
        if (chunk) chunks.push(chunk);

        if (end >= normalized.length) break;
        if (chunks.length >= maxChunks) break;
        start = Math.max(end - overlap, start + 1);
    }

    return chunks;
};

export const embedKnowledgeText = async (
    aiDetails: IAiDetails | null,
    text: string,
    taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY" = "RETRIEVAL_DOCUMENT",
): Promise<number[]> => {
    const input = text.trim();
    if (!input) {
        throw new Error("Cannot create embedding for empty text.");
    }

    const embeddingModel = String(aiDetails?.embedding_model || "").trim();
    const azureKey = String(aiDetails?.llm_azure_key || "").trim();
    const azureEndpoint = String(aiDetails?.llm_azure_endpoint || "").trim();
    const azureApiVersion = String(aiDetails?.llm_azure_api_version || "2025-04-01-preview").trim();
    const geminiKey = String(aiDetails?.llm_gemini_key || "").trim();
    const provider = String(aiDetails?.llm_provider || "").toLowerCase();
    const isGeminiProvider = provider.includes("google") || provider.includes("gemini");
    const isAzureProvider = provider.includes("azure") || provider.includes("openai");

    if (!isGeminiProvider && azureKey && azureEndpoint && embeddingModel.startsWith("text-embedding")) {
        const baseEndpoint = getAzureBaseEndpoint(azureEndpoint);
        try {
            const { data } = await axios.post(
                `${baseEndpoint}/openai/deployments/${encodeURIComponent(embeddingModel)}/embeddings?api-version=${encodeURIComponent(azureApiVersion)}`,
                { input },
                {
                    headers: {
                        "api-key": azureKey,
                        "content-type": "application/json",
                    },
                    timeout: 30000,
                },
            );

            const vector = data?.data?.[0]?.embedding;
            if (!Array.isArray(vector)) {
                throw new Error("Azure embedding response did not include a vector.");
            }

            return vector.map(Number);
        } catch (error: any) {
            throw new Error(`Azure embedding failed for deployment "${embeddingModel}": ${getAxiosErrorMessage(error)}`);
        }
    }

    if (geminiKey && (isGeminiProvider || !isAzureProvider)) {
        const model = normalizeGeminiEmbeddingModel(embeddingModel);
        try {
            const { data } = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/${model}:embedContent?key=${encodeURIComponent(geminiKey)}`,
                {
                    content: {
                        parts: [{ text: input }],
                    },
                    taskType,
                },
                {
                    headers: {
                        "content-type": "application/json",
                    },
                    timeout: 30000,
                },
            );

            const vector = data?.embedding?.values;
            if (!Array.isArray(vector)) {
                throw new Error("Gemini embedding response did not include a vector.");
            }

            return vector.map(Number);
        } catch (error: any) {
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
};

export const ensureKnowledgeVectorIndex = async (dimension: number) => {
    const indexName = getVectorIndexName(dimension);
    if (createdIndexes.has(indexName)) return;

    const redis = getRedisClient();
    if (redis.status !== "ready") {
        await redis.connect();
    }

    try {
        await redis.call(
            "FT.CREATE",
            indexName,
            "ON",
            "HASH",
            "PREFIX",
            "1",
            getVectorPrefix(dimension),
            "SCHEMA",
            "company_uuid",
            "TAG",
            "kb_uuid",
            "TAG",
            "chunk_uuid",
            "TAG",
            "source_type",
            "TAG",
            "source_url",
            "TEXT",
            "content",
            "TEXT",
            "embedding",
            "VECTOR",
            "FLAT",
            "6",
            "TYPE",
            "FLOAT32",
            "DIM",
            String(dimension),
            "DISTANCE_METRIC",
            "COSINE",
        );
    } catch (error: any) {
        const message = String(error?.message || "");
        if (!message.toLowerCase().includes("index already exists")) {
            throw error;
        }
    }

    createdIndexes.add(indexName);
};

export const buildKnowledgeVectorKey = (
    dimension: number,
    companyUuid: string,
    kbUuid: string,
    chunkUuid: string,
    itemUuid?: string,
) => `${getVectorPrefix(dimension)}${companyUuid}:${kbUuid}:${itemUuid ? `${itemUuid}:` : ""}${chunkUuid}`;

export const storeKnowledgeVector = async (params: {
    companyUuid: string;
    kbUuid: string;
    chunkUuid: string;
    sourceType: string;
    sourceUrl?: string | null;
    itemType?: string;
    itemUuid?: string;
    itemLabel?: string;
    question?: string;
    answer?: string;
    contentHash?: string;
    content: string;
    vector: number[];
}) => {
    await ensureKnowledgeVectorIndex(params.vector.length);

    const redis = getRedisClient();
    const vectorKey = buildKnowledgeVectorKey(
        params.vector.length,
        params.companyUuid,
        params.kbUuid,
        params.chunkUuid,
        params.itemUuid,
    );

    await redis.call(
        "HSET",
        vectorKey,
        "company_uuid",
        params.companyUuid,
        "kb_uuid",
        params.kbUuid,
        "chunk_uuid",
        params.chunkUuid,
        "source_type",
        params.sourceType,
        "source_url",
        params.sourceUrl || "",
        "item_type",
        params.itemType || "",
        "item_uuid",
        params.itemUuid || "",
        "item_label",
        params.itemLabel || "",
        "question",
        params.question || "",
        "answer",
        params.answer || "",
        "content_hash",
        params.contentHash || "",
        "content",
        params.content,
        "embedding",
        toVectorBuffer(params.vector),
    );

    return vectorKey;
};

export const deleteKnowledgeItemVectors = async (params: {
    companyUuid: string;
    kbUuid: string;
    itemUuid: string;
}) => {
    const companyUuid = String(params.companyUuid || "").trim();
    const kbUuid = String(params.kbUuid || "").trim();
    const itemUuid = String(params.itemUuid || "").trim();

    if (!companyUuid || !kbUuid || !itemUuid) {
        return 0;
    }

    const redis = getRedisClient();
    if (redis.status !== "ready") {
        await redis.connect();
    }

    const pattern = `mcm:kb:*:${companyUuid}:${kbUuid}:${itemUuid}:*`;
    let cursor = "0";
    let deletedCount = 0;

    do {
        const result = await redis.scan(cursor, "MATCH", pattern, "COUNT", "500");
        cursor = result[0];
        const keys = result[1];

        if (keys.length) {
            deletedCount += keys.length;
            await redis.unlink(...keys);
        }
    } while (cursor !== "0");

    return deletedCount;
};

export const deleteKnowledgeVectors = async (params: {
    companyUuid: string;
    kbUuid: string;
}) => {
    const companyUuid = String(params.companyUuid || "").trim();
    const kbUuid = String(params.kbUuid || "").trim();

    if (!companyUuid || !kbUuid) {
        return 0;
    }

    const redis = getRedisClient();
    if (redis.status !== "ready") {
        await redis.connect();
    }

    const pattern = `mcm:kb:*:${companyUuid}:${kbUuid}:*`;
    let cursor = "0";
    let deletedCount = 0;

    do {
        const result = await redis.scan(cursor, "MATCH", pattern, "COUNT", "500");
        cursor = result[0];
        const keys = result[1];

        if (keys.length) {
            deletedCount += keys.length;
            await redis.unlink(...keys);
        }
    } while (cursor !== "0");

    return deletedCount;
};

export const searchKnowledgeVectors = async (params: {
    companyUuid: string;
    knowledgeBaseUuids: string[];
    queryVector: number[];
    limit?: number;
}): Promise<VectorSearchResult[]> => {
    const limit = Math.max(1, Math.min(Number(params.limit || 5), 20));
    const dimension = params.queryVector.length;
    await ensureKnowledgeVectorIndex(dimension);

    const redis = getRedisClient();
    const kbFilter = params.knowledgeBaseUuids.length
        ? ` @kb_uuid:{${params.knowledgeBaseUuids.map(escapeTagValue).join("|")}}`
        : "";
    const query = `(@company_uuid:{${escapeTagValue(params.companyUuid)}}${kbFilter})=>[KNN ${limit} @embedding $query_vector AS score]`;
    const rawResult = (await redis.call(
        "FT.SEARCH",
        getVectorIndexName(dimension),
        query,
        "PARAMS",
        "2",
        "query_vector",
        toVectorBuffer(params.queryVector),
        "RETURN",
        "12",
        "chunk_uuid",
        "kb_uuid",
        "content",
        "source_type",
        "source_url",
        "item_type",
        "item_uuid",
        "item_label",
        "question",
        "answer",
        "content_hash",
        "score",
        "SORTBY",
        "score",
        "ASC",
        "DIALECT",
        "2",
    )) as unknown[];

    const results: VectorSearchResult[] = [];

    for (let index = 1; index < rawResult.length; index += 2) {
        const fields = rawResult[index + 1] as unknown[];
        const row: Record<string, string> = {};

        for (let fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 2) {
            const key = String(fields[fieldIndex] || "");
            const value = fields[fieldIndex + 1];
            row[key] = Buffer.isBuffer(value) ? value.toString("utf8") : String(value || "");
        }

        if (!row.chunk_uuid || !row.content) continue;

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
};
