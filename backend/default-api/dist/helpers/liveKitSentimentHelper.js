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
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyzeLiveKitSessionInsights = exports.defaultLiveKitSessionInsights = void 0;
const DEFAULT_SENTIMENT = {
    sentiment: "neutral",
    sentiment_scores: {
        positive: 0,
        neutral: 100,
        negative: 0,
    },
};
const DEFAULT_LANGUAGE = {
    name: "",
    code: "",
    confidence: 0,
    is_mixed: false,
    languages: [],
};
const DEFAULT_CSAT = {
    score: null,
    label: "",
    reason: "",
};
const INTENT_LABELS = [
    "Pricing",
    "Refund",
    "Technical support",
    "Product information",
    "Sales inquiry",
    "Human handoff",
    "Callback request",
    "Billing",
    "Availability or hours",
    "Other",
];
const cleanText = (value = "", max = 20000) => String(value || "").trim().slice(0, max);
const normalizeEndpoint = (value = "") => String(value || "").trim().replace(/\/+$/, "");
const normalizeDeployment = (value = "") => {
    const raw = String(value || "").trim();
    if (!raw)
        return "";
    if (raw.startsWith("azure/"))
        return raw.slice("azure/".length);
    return raw.split("?")[0].split("#")[0].split("/").filter(Boolean).pop() || raw;
};
const normalizeGoogleModel = (value = "") => {
    const raw = String(value || "").trim() || "gemini-2.5-flash";
    if (raw.startsWith("google/"))
        return raw.slice("google/".length);
    return raw.split("?")[0].split("#")[0].split("/").filter(Boolean).pop() || raw;
};
const normalizeProvider = (value = "") => {
    const provider = String(value || "").trim().toLowerCase();
    return provider === "google" || provider === "gemini" ? "google" : "azure";
};
const clampScore = (value) => {
    const number = Math.round(Number(value || 0));
    if (!Number.isFinite(number))
        return 0;
    return Math.min(Math.max(number, 0), 100);
};
const normalizeScores = (value = {}) => {
    const positive = clampScore(value.positive);
    const neutral = clampScore(value.neutral);
    const negative = clampScore(value.negative);
    const total = positive + neutral + negative || 1;
    const scores = {
        positive: Math.round((positive / total) * 100),
        neutral: Math.round((neutral / total) * 100),
        negative: Math.round((negative / total) * 100),
    };
    scores.neutral += 100 - scores.positive - scores.neutral - scores.negative;
    return scores;
};
const normalizeSentiment = (value = "") => {
    const sentiment = String(value || "").trim().toLowerCase();
    return ["positive", "neutral", "negative"].includes(sentiment) ? sentiment : "";
};
const sentimentFromScores = (scores) => { var _a; return (_a = Object.entries(scores).sort((left, right) => right[1] - left[1])[0]) === null || _a === void 0 ? void 0 : _a[0]; };
const normalizeIntentLabel = (value = "") => {
    const label = String(value || "").trim().toLowerCase();
    return INTENT_LABELS.find((item) => item.toLowerCase() === label) || "Other";
};
const extractJson = (value = "") => {
    const text = String(value || "")
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "");
    try {
        return JSON.parse(text);
    }
    catch (_a) {
        const firstObject = text.indexOf("{");
        const firstArray = text.indexOf("[");
        const starts = [firstObject, firstArray].filter((index) => index >= 0);
        const start = starts.length ? Math.min(...starts) : -1;
        const end = start === firstArray ? text.lastIndexOf("]") : text.lastIndexOf("}");
        if (start >= 0 && end > start) {
            return JSON.parse(text.slice(start, end + 1));
        }
        throw new Error("LLM response was not valid JSON.");
    }
};
const jsonOrText = (response) => __awaiter(void 0, void 0, void 0, function* () {
    const text = yield response.text().catch(() => "");
    try {
        return JSON.parse(text);
    }
    catch (_a) {
        return text;
    }
});
const responseDetail = (response) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const payload = yield jsonOrText(response);
    return typeof payload === "string"
        ? payload.slice(0, 300)
        : ((_a = payload === null || payload === void 0 ? void 0 : payload.error) === null || _a === void 0 ? void 0 : _a.message) || (payload === null || payload === void 0 ? void 0 : payload.error) || (payload === null || payload === void 0 ? void 0 : payload.message) || "";
});
const sessionTranscriptForInsights = (messages = []) => cleanText((Array.isArray(messages) ? messages : [])
    .filter((message) => (message === null || message === void 0 ? void 0 : message.role) && (message === null || message === void 0 ? void 0 : message.text))
    .map((message) => {
    const role = String(message.role || "").trim();
    const senderName = String(message.sender_name || "").trim();
    const speaker = senderName ? `${role} (${senderName})` : role;
    return `${speaker}: ${cleanText(message.text, 3000)}`;
})
    .join("\n"), 20000);
const buildInsightPrompt = () => `Return JSON only.
Analyze this chat session and return exactly this shape:
{
  "sentiment": "positive|neutral|negative",
  "sentiment_scores": {
    "positive": 0,
    "neutral": 0,
    "negative": 0
  },
  "summary": "Short 1-3 sentence session summary.",
  "language": {
    "name": "Primary user language name",
    "code": "ISO 639-1 code",
    "confidence": 0,
    "is_mixed": false,
    "languages": [
      { "name": "Language name", "code": "ISO 639-1 code", "message_count": 0 }
    ]
  },
  "csat": {
    "score": 1,
    "label": "very dissatisfied|dissatisfied|neutral|satisfied|very satisfied",
    "reason": "Short reason for AI-estimated CSAT."
  },
  "intents": [
    {
      "intent_label": "Pricing",
      "intent_summary": "Under 18 words."
    }
  ]
}

Rules:
- sentiment_scores must total 100.
- csat.score must be a number from 1.0 to 5.0.
- CSAT is AI-estimated from the conversation, not a real user survey score.
- Detect language from user messages only.
- Summary should use both user and assistant messages.
- Intents should be based on user messages only.
- intent_label must be exactly one of: ${INTENT_LABELS.join(", ")}.
- Include one intent per distinct user intent.
- Do not create intents for greetings, confirmations, denials, or filler replies when clearer intents exist.`;
const normalizeUsage = (value = {}) => ({
    prompt_tokens: Math.max(0, Math.round(Number(value.prompt_tokens || value.promptTokenCount || 0) || 0)),
    completion_tokens: Math.max(0, Math.round(Number(value.completion_tokens || value.candidatesTokenCount || 0) || 0)),
    total_tokens: Math.max(0, Math.round(Number(value.total_tokens || value.totalTokenCount || 0) || 0)),
});
const normalizeIntentItems = (payload = {}) => {
    const source = Array.isArray(payload)
        ? payload
        : Array.isArray(payload === null || payload === void 0 ? void 0 : payload.intents)
            ? payload.intents
            : [];
    const seen = new Set();
    return source
        .map((item) => ({
        intent_label: normalizeIntentLabel((item === null || item === void 0 ? void 0 : item.intent_label) || (item === null || item === void 0 ? void 0 : item.intent) || (item === null || item === void 0 ? void 0 : item.label) || item),
        intent_summary: cleanText((item === null || item === void 0 ? void 0 : item.intent_summary) || (item === null || item === void 0 ? void 0 : item.summary) || "", 180),
    }))
        .filter((item) => {
        if (!item.intent_label || seen.has(item.intent_label))
            return false;
        seen.add(item.intent_label);
        return true;
    });
};
const normalizeLanguage = (payload = {}) => ({
    name: cleanText((payload === null || payload === void 0 ? void 0 : payload.name) || "", 80),
    code: cleanText((payload === null || payload === void 0 ? void 0 : payload.code) || "", 12).toLowerCase(),
    confidence: Math.max(0, Math.min(1, Number((payload === null || payload === void 0 ? void 0 : payload.confidence) || 0) || 0)),
    is_mixed: Boolean(payload === null || payload === void 0 ? void 0 : payload.is_mixed),
    languages: (Array.isArray(payload === null || payload === void 0 ? void 0 : payload.languages) ? payload.languages : [])
        .map((item) => ({
        name: cleanText((item === null || item === void 0 ? void 0 : item.name) || "", 80),
        code: cleanText((item === null || item === void 0 ? void 0 : item.code) || "", 12).toLowerCase(),
        message_count: Math.max(0, Math.round(Number((item === null || item === void 0 ? void 0 : item.message_count) || 0) || 0)),
    }))
        .filter((item) => item.name || item.code),
});
const normalizeCsat = (payload = {}) => {
    const rawScore = Number(payload === null || payload === void 0 ? void 0 : payload.score);
    const score = Number.isFinite(rawScore)
        ? Math.max(1, Math.min(5, Number(rawScore.toFixed(1))))
        : null;
    return {
        score,
        label: cleanText((payload === null || payload === void 0 ? void 0 : payload.label) || "", 40).toLowerCase(),
        reason: cleanText((payload === null || payload === void 0 ? void 0 : payload.reason) || "", 300),
    };
};
const normalizeInsightResult = (payload = {}, usage) => {
    const sentiment_scores = normalizeScores(payload.sentiment_scores || payload.scores || {});
    return {
        sentiment: (normalizeSentiment(payload.sentiment) || sentimentFromScores(sentiment_scores)),
        sentiment_scores,
        summary: cleanText(payload.summary || "", 1000),
        language: normalizeLanguage(payload.language || {}),
        csat: normalizeCsat(payload.csat || {}),
        intents: normalizeIntentItems(payload),
        usage,
    };
};
const defaultLiveKitSessionInsights = () => (Object.assign(Object.assign({}, DEFAULT_SENTIMENT), { summary: "", language: DEFAULT_LANGUAGE, csat: DEFAULT_CSAT, intents: [], usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
    } }));
exports.defaultLiveKitSessionInsights = defaultLiveKitSessionInsights;
const analyzeLiveKitSessionInsights = (...args_1) => __awaiter(void 0, [...args_1], void 0, function* (messages = [], config = {}) {
    var _a, _b, _c, _d, _e, _f, _g;
    const transcriptText = sessionTranscriptForInsights(messages);
    if (!transcriptText)
        return (0, exports.defaultLiveKitSessionInsights)();
    const provider = normalizeProvider(config.provider);
    if (provider === "google") {
        const apiKey = String(config.googleApiKey || config.apiKey || "").trim();
        const model = normalizeGoogleModel(config.googleModel || config.model);
        if (!apiKey) {
            throw new Error("Gemini session insights are not configured.");
        }
        const response = yield fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [
                        {
                            text: buildInsightPrompt(),
                        },
                    ],
                },
                contents: [{ role: "user", parts: [{ text: transcriptText }] }],
                generationConfig: {
                    temperature: 0,
                    maxOutputTokens: 1600,
                    responseMimeType: "application/json",
                },
            }),
            signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) {
            const detail = yield responseDetail(response.clone());
            throw new Error(`Gemini session insights failed${detail ? `: ${detail}` : "."}`);
        }
        const payload = yield response.json();
        const text = ((_d = (_c = (_b = (_a = payload === null || payload === void 0 ? void 0 : payload.candidates) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.content) === null || _c === void 0 ? void 0 : _c.parts) === null || _d === void 0 ? void 0 : _d.map((part) => part.text || "").join("")) || "";
        return normalizeInsightResult(extractJson(text), normalizeUsage((payload === null || payload === void 0 ? void 0 : payload.usageMetadata) || {}));
    }
    const apiKey = String(config.apiKey || "").trim();
    const endpoint = normalizeEndpoint(config.endpoint || "");
    const deployment = normalizeDeployment(config.deployment || config.model || "");
    const apiVersion = String(config.apiVersion || "2025-04-01-preview").trim();
    if (!apiKey || !endpoint || !deployment) {
        throw new Error("Azure OpenAI session insights are not configured.");
    }
    const response = yield fetch(`${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`, {
        method: "POST",
        headers: {
            "api-key": apiKey,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            messages: [
                { role: "system", content: buildInsightPrompt() },
                { role: "user", content: transcriptText },
            ],
            temperature: 0,
            max_completion_tokens: 1600,
        }),
        signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
        const detail = yield responseDetail(response.clone());
        throw new Error(`Azure OpenAI session insights failed${detail ? `: ${detail}` : "."}`);
    }
    const payload = yield response.json();
    return normalizeInsightResult(extractJson(((_g = (_f = (_e = payload === null || payload === void 0 ? void 0 : payload.choices) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.message) === null || _g === void 0 ? void 0 : _g.content) || ""), normalizeUsage((payload === null || payload === void 0 ? void 0 : payload.usage) || {}));
});
exports.analyzeLiveKitSessionInsights = analyzeLiveKitSessionInsights;
