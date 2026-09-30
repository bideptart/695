"use strict";
/* Shared LLM plumbing for the in-product AI writing features.
 *
 * WHERE THE MODEL COMES FROM. Nothing new is provisioned. Every brand already
 * carries an LLM in `website_settings.ai_details`, and
 * `CommonHelper.getAiDetails()` hands it back with the keys decrypted. For My
 * Country Mobile that is Google `gemini-3.5-flash-lite`, with an Azure
 * deployment configured as a second option.
 *
 * WHY THESE FEATURES LIVE IN default-api AND NOT THE AI SERVICE.
 * ai.mycountrymobile.com is a black box - there is no source for it anywhere
 * on this platform - so it cannot be extended. default-api is the only
 * service that can already read and decrypt these keys.
 *
 * The three callers (AiWritingService, AiConversationService,
 * AiReplySuggestionsService) differ only in the prompt they build and how
 * they parse the answer, so provider selection, transport and output cleanup
 * are shared here rather than triplicated.
 */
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
exports.buildTranscript = exports.runPrompt = exports.stripCodeFence = exports.loadAiConfig = exports.AI_REQUEST_TIMEOUT_MS = void 0;
const axios_1 = __importDefault(require("axios"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
/* Long enough for any realistic composer interaction, short enough that one
   accidental paste of a document cannot run up a bill or stall a request. */
exports.AI_REQUEST_TIMEOUT_MS = 20000;
const callGemini = (ai_1, prompt_1, ...args_1) => __awaiter(void 0, [ai_1, prompt_1, ...args_1], void 0, function* (ai, prompt, options = {}) {
    var _a, _b, _c, _d, _e;
    const model = String(ai.chat_model || "gemini-1.5-flash").trim();
    const key = String(ai.llm_gemini_key || "").trim();
    if (!key)
        return null;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const response = yield axios_1.default.post(url, { contents: [{ parts: [{ text: prompt }] }] }, { timeout: (_a = options.timeoutMs) !== null && _a !== void 0 ? _a : exports.AI_REQUEST_TIMEOUT_MS });
    const parts = (_e = (_d = (_c = (_b = response === null || response === void 0 ? void 0 : response.data) === null || _b === void 0 ? void 0 : _b.candidates) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.content) === null || _e === void 0 ? void 0 : _e.parts;
    return Array.isArray(parts)
        ? String(parts.map((part) => (part === null || part === void 0 ? void 0 : part.text) || "").join("")).trim()
        : null;
});
const callAzure = (ai_1, prompt_1, ...args_1) => __awaiter(void 0, [ai_1, prompt_1, ...args_1], void 0, function* (ai, prompt, options = {}) {
    var _a, _b, _c, _d, _e;
    const endpoint = String(ai.llm_azure_endpoint || "").trim().replace(/\/+$/, "");
    const key = String(ai.llm_azure_key || "").trim();
    const model = String(ai.chat_model || "").trim();
    const apiVersion = String(ai.llm_azure_api_version || "2024-02-01").trim();
    if (!endpoint || !key || !model)
        return null;
    const url = `${endpoint}/openai/deployments/${model}/chat/completions?api-version=${apiVersion}`;
    const response = yield axios_1.default.post(url, { messages: [{ role: "user", content: prompt }] }, {
        headers: { "api-key": key },
        timeout: (_a = options.timeoutMs) !== null && _a !== void 0 ? _a : exports.AI_REQUEST_TIMEOUT_MS,
    });
    const content = (_e = (_d = (_c = (_b = response === null || response === void 0 ? void 0 : response.data) === null || _b === void 0 ? void 0 : _b.choices) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.message) === null || _e === void 0 ? void 0 : _e.content;
    return content ? String(content).trim() : null;
});
/* Loads the brand's AI configuration. Company first, website as the fallback:
   the config actually hangs off website_settings and a company row reaches it
   through website_uuid, so passing both means a lookup still succeeds if the
   company association is missing for any reason. */
const loadAiConfig = (companyUuid, websiteUuid) => __awaiter(void 0, void 0, void 0, function* () {
    return CommonHelper_1.default.getAiDetails(companyUuid || null, websiteUuid || null);
});
exports.loadAiConfig = loadAiConfig;
/* Models sometimes wrap the answer in a code fence despite being asked not
   to. Stripping that here rather than in the browser keeps every caller
   honest - a rewrite that arrived wrapped in ``` would otherwise be pasted
   into a customer's message verbatim. */
const stripCodeFence = (raw) => {
    const text = String(raw || "").trim();
    if (!text)
        return "";
    const fence = text.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/);
    return fence ? fence[1].trim() : text;
};
exports.stripCodeFence = stripCodeFence;
/* Runs a prompt against the brand's configured provider, falling back to the
   other one. `llm_provider` picks the first choice so a brand on Azure is not
   silently served by Google.
   *
   * `accept` lets a caller reject an answer that parsed to nothing useful and
   * have the fallback provider tried instead - the reply-suggestions feature
   * uses it to enforce its "at least five options" floor. */
const runPrompt = (ai_1, prompt_1, parse_1, accept_1, ...args_1) => __awaiter(void 0, [ai_1, prompt_1, parse_1, accept_1, ...args_1], void 0, function* (ai, prompt, parse, accept, options = {}) {
    var _a;
    const preferAzure = String(ai.llm_provider || "").trim().toLowerCase() === "azure";
    const attempts = preferAzure ? [callAzure, callGemini] : [callGemini, callAzure];
    let lastError = null;
    for (const attempt of attempts) {
        try {
            const parsed = parse(yield attempt(ai, prompt, options));
            if (accept(parsed))
                return parsed;
        }
        catch (error) {
            lastError = error;
        }
    }
    if (lastError) {
        console.error("[Ai] every provider failed:", ((_a = lastError === null || lastError === void 0 ? void 0 : lastError.response) === null || _a === void 0 ? void 0 : _a.status) || (lastError === null || lastError === void 0 ? void 0 : lastError.message));
    }
    return null;
});
exports.runPrompt = runPrompt;
const buildTranscript = (messages, maxMessages, maxChars) => {
    const list = Array.isArray(messages) ? messages.slice(-maxMessages) : [];
    const lines = list
        .map((item) => {
        const sender = String((item === null || item === void 0 ? void 0 : item.sender) || "Someone").trim().slice(0, 80);
        const text = String((item === null || item === void 0 ? void 0 : item.text) || "").trim();
        return text ? `${sender}: ${text}` : null;
    })
        .filter((line) => Boolean(line));
    let transcript = lines.join("\n");
    if (transcript.length > maxChars) {
        transcript = transcript.slice(transcript.length - maxChars);
    }
    return { transcript, messageCount: lines.length };
};
exports.buildTranscript = buildTranscript;
