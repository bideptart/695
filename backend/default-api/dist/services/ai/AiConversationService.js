"use strict";
/* Summarize a conversation, and answer questions about it.
 *
 * This is the one class of AI feature in the product that DOES send message
 * content to the model - that is the whole point of "what did I miss in this
 * conversation" - so callers must only ever pass messages the requesting user
 * is already allowed to read.
 *
 * NOTHING IS STORED. The transcript is built from what the browser already
 * has loaded and sends in the request body; nothing is written to a table,
 * and nothing is cached server-side between calls.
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.answerConversationQuestion = exports.summarizeConversation = void 0;
const AiProvider_1 = require("./AiProvider");
/* A summary is allowed to read more history than a rewrite or a suggestion,
   and is correspondingly given longer to answer. */
const MAX_MESSAGES = 300;
const MAX_TRANSCRIPT_CHARS = 16000;
const MAX_QUESTION_CHARS = 400;
const REQUEST_TIMEOUT_MS = 25000;
/* Returns { text }, or throws an Error safe to show a customer. */
const summarizeConversation = (_a) => __awaiter(void 0, [_a], void 0, function* ({ companyUuid, websiteUuid, messages, }) {
    const { transcript, messageCount } = (0, AiProvider_1.buildTranscript)(messages, MAX_MESSAGES, MAX_TRANSCRIPT_CHARS);
    if (!messageCount)
        throw new Error("There is nothing in this conversation to summarize yet.");
    const ai = yield (0, AiProvider_1.loadAiConfig)(companyUuid, websiteUuid);
    if (!ai)
        throw new Error("AI summary is not set up for this account.");
    const prompt = [
        "Summarize the conversation below in a short list of plain-English bullet points.",
        "Cover the main topics, any decisions made, and anything someone still needs to do.",
        "Only use what is actually in the conversation - do not invent names, dates or facts.",
        'Reply with ONLY the bullet points, one per line starting with "- ". No heading, no preamble.',
        "",
        "Conversation:",
        transcript,
    ].join("\n");
    const text = yield (0, AiProvider_1.runPrompt)(ai, prompt, AiProvider_1.stripCodeFence, (parsed) => Boolean(parsed), { timeoutMs: REQUEST_TIMEOUT_MS });
    if (!text)
        throw new Error("The summary could not be generated just now. Please try again.");
    return { text };
});
exports.summarizeConversation = summarizeConversation;
/* Returns { text }, or throws an Error safe to show a customer. */
const answerConversationQuestion = (_a) => __awaiter(void 0, [_a], void 0, function* ({ companyUuid, websiteUuid, messages, question, }) {
    const { transcript, messageCount } = (0, AiProvider_1.buildTranscript)(messages, MAX_MESSAGES, MAX_TRANSCRIPT_CHARS);
    if (!messageCount)
        throw new Error("There is nothing in this conversation to answer from yet.");
    const cleanQuestion = String(question || "").trim().slice(0, MAX_QUESTION_CHARS);
    if (!cleanQuestion)
        throw new Error("Type a question first.");
    const ai = yield (0, AiProvider_1.loadAiConfig)(companyUuid, websiteUuid);
    if (!ai)
        throw new Error("AI summary is not set up for this account.");
    const prompt = [
        "Answer the question using ONLY the conversation below.",
        "If the answer is not in the conversation, say plainly that you could not find that in this conversation - do not guess.",
        "Keep the answer short and to the point.",
        "",
        "Conversation:",
        transcript,
        "",
        `Question: ${cleanQuestion}`,
        "Answer:",
    ].join("\n");
    const text = yield (0, AiProvider_1.runPrompt)(ai, prompt, AiProvider_1.stripCodeFence, (parsed) => Boolean(parsed), { timeoutMs: REQUEST_TIMEOUT_MS });
    if (!text)
        throw new Error("The answer could not be generated just now. Please try again.");
    return { text };
});
exports.answerConversationQuestion = answerConversationQuestion;
