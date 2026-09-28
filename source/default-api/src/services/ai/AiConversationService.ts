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

import { IAiDetails } from "@/models/Admin/Organisation";

import {
    buildTranscript,
    loadAiConfig,
    runPrompt,
    stripCodeFence,
    TranscriptMessage,
} from "./AiProvider";

/* A summary is allowed to read more history than a rewrite or a suggestion,
   and is correspondingly given longer to answer. */
const MAX_MESSAGES = 300;
const MAX_TRANSCRIPT_CHARS = 16000;
const MAX_QUESTION_CHARS = 400;
const REQUEST_TIMEOUT_MS = 25000;

export interface SummarizeConversationInput {
    companyUuid?: string | null;
    websiteUuid?: string | null;
    messages?: TranscriptMessage[];
}

export interface AskConversationInput extends SummarizeConversationInput {
    question?: string;
}

/* Returns { text }, or throws an Error safe to show a customer. */
export const summarizeConversation = async ({
    companyUuid,
    websiteUuid,
    messages,
}: SummarizeConversationInput): Promise<{ text: string }> => {
    const { transcript, messageCount } = buildTranscript(
        messages,
        MAX_MESSAGES,
        MAX_TRANSCRIPT_CHARS,
    );
    if (!messageCount) throw new Error("There is nothing in this conversation to summarize yet.");

    const ai: IAiDetails | null = await loadAiConfig(companyUuid, websiteUuid);
    if (!ai) throw new Error("AI summary is not set up for this account.");

    const prompt = [
        "Summarize the conversation below in a short list of plain-English bullet points.",
        "Cover the main topics, any decisions made, and anything someone still needs to do.",
        "Only use what is actually in the conversation - do not invent names, dates or facts.",
        'Reply with ONLY the bullet points, one per line starting with "- ". No heading, no preamble.',
        "",
        "Conversation:",
        transcript,
    ].join("\n");

    const text = await runPrompt(
        ai,
        prompt,
        stripCodeFence,
        (parsed) => Boolean(parsed),
        { timeoutMs: REQUEST_TIMEOUT_MS },
    );

    if (!text) throw new Error("The summary could not be generated just now. Please try again.");
    return { text };
};

/* Returns { text }, or throws an Error safe to show a customer. */
export const answerConversationQuestion = async ({
    companyUuid,
    websiteUuid,
    messages,
    question,
}: AskConversationInput): Promise<{ text: string }> => {
    const { transcript, messageCount } = buildTranscript(
        messages,
        MAX_MESSAGES,
        MAX_TRANSCRIPT_CHARS,
    );
    if (!messageCount) throw new Error("There is nothing in this conversation to answer from yet.");

    const cleanQuestion = String(question || "").trim().slice(0, MAX_QUESTION_CHARS);
    if (!cleanQuestion) throw new Error("Type a question first.");

    const ai: IAiDetails | null = await loadAiConfig(companyUuid, websiteUuid);
    if (!ai) throw new Error("AI summary is not set up for this account.");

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

    const text = await runPrompt(
        ai,
        prompt,
        stripCodeFence,
        (parsed) => Boolean(parsed),
        { timeoutMs: REQUEST_TIMEOUT_MS },
    );

    if (!text) throw new Error("The answer could not be generated just now. Please try again.");
    return { text };
};
