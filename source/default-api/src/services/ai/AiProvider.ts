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

import axios from "axios";

import CommonHelper from "@/helpers/CommonHelper";
import { IAiDetails } from "@/models/Admin/Organisation";

/* Long enough for any realistic composer interaction, short enough that one
   accidental paste of a document cannot run up a bill or stall a request. */
export const AI_REQUEST_TIMEOUT_MS = 20000;

export interface AiCallOptions {
    /* Summaries read more history than a rewrite does, so the caller sets its
       own ceiling rather than sharing one. */
    timeoutMs?: number;
}

const callGemini = async (
    ai: IAiDetails,
    prompt: string,
    options: AiCallOptions = {},
): Promise<string | null> => {
    const model = String(ai.chat_model || "gemini-1.5-flash").trim();
    const key = String(ai.llm_gemini_key || "").trim();
    if (!key) return null;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const response = await axios.post(
        url,
        { contents: [{ parts: [{ text: prompt }] }] },
        { timeout: options.timeoutMs ?? AI_REQUEST_TIMEOUT_MS },
    );

    const parts = response?.data?.candidates?.[0]?.content?.parts;
    return Array.isArray(parts)
        ? String(parts.map((part: any) => part?.text || "").join("")).trim()
        : null;
};

const callAzure = async (
    ai: IAiDetails,
    prompt: string,
    options: AiCallOptions = {},
): Promise<string | null> => {
    const endpoint = String(ai.llm_azure_endpoint || "").trim().replace(/\/+$/, "");
    const key = String(ai.llm_azure_key || "").trim();
    const model = String(ai.chat_model || "").trim();
    const apiVersion = String(ai.llm_azure_api_version || "2024-02-01").trim();
    if (!endpoint || !key || !model) return null;

    const url = `${endpoint}/openai/deployments/${model}/chat/completions?api-version=${apiVersion}`;
    const response = await axios.post(
        url,
        { messages: [{ role: "user", content: prompt }] },
        {
            headers: { "api-key": key },
            timeout: options.timeoutMs ?? AI_REQUEST_TIMEOUT_MS,
        },
    );

    const content = response?.data?.choices?.[0]?.message?.content;
    return content ? String(content).trim() : null;
};

/* Loads the brand's AI configuration. Company first, website as the fallback:
   the config actually hangs off website_settings and a company row reaches it
   through website_uuid, so passing both means a lookup still succeeds if the
   company association is missing for any reason. */
export const loadAiConfig = async (
    companyUuid?: string | null,
    websiteUuid?: string | null,
): Promise<IAiDetails | null> => {
    return CommonHelper.getAiDetails(companyUuid || null, websiteUuid || null);
};

/* Models sometimes wrap the answer in a code fence despite being asked not
   to. Stripping that here rather than in the browser keeps every caller
   honest - a rewrite that arrived wrapped in ``` would otherwise be pasted
   into a customer's message verbatim. */
export const stripCodeFence = (raw: string | null | undefined): string => {
    const text = String(raw || "").trim();
    if (!text) return "";
    const fence = text.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/);
    return fence ? fence[1].trim() : text;
};

/* Runs a prompt against the brand's configured provider, falling back to the
   other one. `llm_provider` picks the first choice so a brand on Azure is not
   silently served by Google.
   *
   * `accept` lets a caller reject an answer that parsed to nothing useful and
   * have the fallback provider tried instead - the reply-suggestions feature
   * uses it to enforce its "at least five options" floor. */
export const runPrompt = async <T>(
    ai: IAiDetails,
    prompt: string,
    parse: (raw: string | null) => T,
    accept: (parsed: T) => boolean,
    options: AiCallOptions = {},
): Promise<T | null> => {
    const preferAzure = String(ai.llm_provider || "").trim().toLowerCase() === "azure";
    const attempts = preferAzure ? [callAzure, callGemini] : [callGemini, callAzure];

    let lastError: any = null;
    for (const attempt of attempts) {
        try {
            const parsed = parse(await attempt(ai, prompt, options));
            if (accept(parsed)) return parsed;
        } catch (error) {
            lastError = error;
        }
    }

    if (lastError) {
        console.error(
            "[Ai] every provider failed:",
            lastError?.response?.status || lastError?.message,
        );
    }
    return null;
};

/* Flattens a conversation into "Sender: text" lines.
 *
 * Truncation keeps the MOST RECENT messages - what is going on in a
 * conversation is almost always about its tail, not the first message in a
 * thread that might be months old. */
export interface TranscriptMessage {
    sender?: string;
    text?: string;
}

export const buildTranscript = (
    messages: TranscriptMessage[] | undefined,
    maxMessages: number,
    maxChars: number,
): { transcript: string; messageCount: number } => {
    const list = Array.isArray(messages) ? messages.slice(-maxMessages) : [];
    const lines = list
        .map((item) => {
            const sender = String(item?.sender || "Someone").trim().slice(0, 80);
            const text = String(item?.text || "").trim();
            return text ? `${sender}: ${text}` : null;
        })
        .filter((line): line is string => Boolean(line));

    let transcript = lines.join("\n");
    if (transcript.length > maxChars) {
        transcript = transcript.slice(transcript.length - maxChars);
    }
    return { transcript, messageCount: lines.length };
};
