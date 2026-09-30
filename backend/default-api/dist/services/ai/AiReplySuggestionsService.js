"use strict";
/* Suggest replies to the conversation someone is looking at.
 *
 * Sits alongside AiWritingService (rewrites a draft you already typed) and
 * AiConversationService (summarizes / answers questions about history). This
 * one reads history and produces NEW text - the thing you might say next.
 *
 * Like the summary feature, this necessarily sends message content to the
 * brand's configured model; there is no way to suggest a contextual reply
 * without reading the conversation. Nothing is stored: the transcript arrives
 * in the request body and is discarded when the response is sent.
 *
 * IT NEVER SENDS ANYTHING. It returns candidate strings. Whether one is put
 * in the composer, edited first, or ignored, is entirely the caller's choice.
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
exports.suggestReplies = void 0;
const AiProvider_1 = require("./AiProvider");
/* Only the tail of a conversation actually shapes what you would say next, so
   a smaller window than the summary feature uses keeps this fast enough to
   run every time the composer opens. */
const MAX_MESSAGES = 40;
const MAX_TRANSCRIPT_CHARS = 6000;
/* The product promises "at least 5 options every time". Asking for a couple
   extra gives the de-duplicate/discard step something to work with, so a
   model that repeats itself does not drop us under the floor. */
const WANTED_SUGGESTIONS = 5;
/* Asks for more than the five promised so the near-duplicate filter below has
   something to spend. Raised from 7 after real use showed a whole set collapse
   into variations of one sentence: with only two spare, filtering twins could
   not reach five distinct options. */
const ASK_FOR = 10;
/* Ten is what the model is asked for, to give the twin filter room to work.
   Showing all ten would turn a quick glance into a scroll, so the panel gets
   the best of them. */
const MAX_RETURNED = 7;
const MAX_SUGGESTION_CHARS = 240;
const MAX_DRAFT_CHARS = 500;
/* Models are asked for one suggestion per line, but reliably decorate them
   anyway - numbering, bullets, surrounding quotes, an occasional "Here are
   some replies:" header. All of that would land in someone's message box
   verbatim, so it is stripped here rather than in the browser. */
const parseSuggestions = (raw) => {
    const text = String(raw || "").trim();
    if (!text)
        return [];
    const withoutFence = text.replace(/^```[a-zA-Z]*\n?/, "").replace(/\n?```$/, "");
    const seen = new Set();
    const out = [];
    for (const line of withoutFence.split(/\r?\n/)) {
        let candidate = line.trim();
        if (!candidate)
            continue;
        /* Drop a leading "1.", "1)", "-", "*", or "•" */
        candidate = candidate.replace(/^\s*(?:\d+\s*[.)\]]|[-*•])\s*/, "").trim();
        /* Drop wrapping quotes */
        if (candidate.length > 1) {
            candidate = candidate.replace(/^["“]/, "").replace(/["”]$/, "").trim();
        }
        if (!candidate)
            continue;
        /* A trailing colon is the signature of a header line like
           "Here are 5 replies:" rather than an actual reply. */
        if (candidate.endsWith(":"))
            continue;
        if (candidate.length > MAX_SUGGESTION_CHARS) {
            candidate = candidate.slice(0, MAX_SUGGESTION_CHARS).trim();
        }
        const key = candidate.toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        out.push(candidate);
    }
    return out;
};
/* Returns { suggestions }, or throws an Error safe to show a customer. */
const suggestReplies = (_a) => __awaiter(void 0, [_a], void 0, function* ({ companyUuid, websiteUuid, messages, draft, }) {
    const { transcript, messageCount } = (0, AiProvider_1.buildTranscript)(messages, MAX_MESSAGES, MAX_TRANSCRIPT_CHARS);
    const startedText = String(draft || "").trim().slice(0, MAX_DRAFT_CHARS);
    /* A conversation with no history is still workable when something has
       been typed: the job is then finishing that sentence, not answering
       anybody. Only the openers mode genuinely needs a previous message. */
    if (!messageCount && !startedText) {
        throw new Error("There is nothing in this conversation to reply to yet.");
    }
    const ai = yield (0, AiProvider_1.loadAiConfig)(companyUuid, websiteUuid);
    if (!ai)
        throw new Error("AI reply suggestions are not set up for this account.");
    /* Two genuinely different jobs. With nothing typed, propose replies that
       vary by intent. With something typed, every option must BEGIN with what
       the person already wrote - anything else silently discards their words
       when they click it. */
    const prompt = startedText
        ? [
            `The person is part-way through typing a reply. Give ${ASK_FOR} different ways to finish it.`,
            "",
            "Rules:",
            `- Every option MUST start with exactly this text, then continue it: ${startedText}`,
            "- Do not contradict or rewrite what they already typed. Keep going from where they stopped.",
            "",
            /* The failure this guards against, seen in the wild: every option
               came back as a trivial variation of the same sentence ("...a
               demo of how this works", "...a demo for the test", "...a demo
               on the chat"). They technically differed, yet offered the
               person a single choice dressed up seven ways. Naming the bad
               pattern explicitly, and demanding a different PURPOSE per
               option, is what actually separates them. */
            "- Each option must serve a DIFFERENT PURPOSE, not just swap the last few words.",
            "  Across the set, cover different directions such as: answering the last",
            "  message directly, asking a clarifying question, proposing a specific time",
            "  or next step, adding a condition or caveat, and politely pushing back.",
            "- Do NOT return near-identical sentences that differ only in their final",
            "  words. Two options that could be swapped without changing the meaning are",
            "  a failure - replace one of them.",
            "",
            "- Read the conversation and respond to what was ACTUALLY just said. An",
            "  ending that ignores the last message is useless, however grammatical.",
            "- Keep each one short and natural, the way someone actually types in a chat.",
            "- Match the tone and language of the conversation.",
            "- Only use what is in the conversation. Do not invent names, dates, prices or commitments.",
            "",
            "Reply with ONLY the finished messages, one per line. No numbering, no bullets, no quotes, no heading.",
            "",
            /* With no history this is the opening message of a brand new
               chat - saying so beats sending an empty "Conversation:" block
               the model would try to read meaning into. */
            ...(messageCount
                ? ["Conversation:", transcript, ""]
                : ["This is the first message of a new conversation.", ""]),
            `They have typed so far: ${startedText}`,
        ].join("\n")
        : [
            `Suggest ${ASK_FOR} different replies that "You" could send next in the conversation below.`,
            "",
            "Rules:",
            "- Write each reply as if You are sending it. Do not describe it, write the actual message.",
            "- Make them genuinely different from each other: vary the intent (agreeing, asking a question, declining politely, offering a next step), not just the wording.",
            "- Keep each one short and natural, the way someone actually types in a chat.",
            "- Match the tone and language of the conversation.",
            "- Only use what is in the conversation. Do not invent names, dates, prices or commitments.",
            "- If a reply would need a detail you do not have, keep it general rather than guessing.",
            "",
            "Reply with ONLY the messages, one per line. No numbering, no bullets, no quotes, no heading.",
            "",
            "Conversation:",
            transcript,
        ].join("\n");
    /* The "must start with what they typed" rule is enforced here rather than
       trusted: a model that drops the prefix would produce options that
       silently delete the person's own words the moment one is clicked.
       Repairing beats discarding - an otherwise good ending is still useful
       once the prefix is put back in front of it. */
    const enforcePrefix = (parsed) => {
        if (!startedText)
            return parsed;
        const seen = new Set();
        const out = [];
        for (const candidate of parsed) {
            const kept = candidate.toLowerCase().startsWith(startedText.toLowerCase())
                ? candidate
                : `${startedText}${startedText.endsWith(" ") ? "" : " "}${candidate}`;
            const key = kept.toLowerCase();
            if (seen.has(key))
                continue;
            /* An "option" identical to what they already typed adds nothing. */
            if (key === startedText.toLowerCase())
                continue;
            seen.add(key);
            out.push(kept);
        }
        return out;
    };
    /* Exact de-duplication is not enough. The observed failure was seven
       options that were all distinct strings yet said the same thing - only
       their last few words differed. Since every option shares the typed
       prefix by construction, the only part carrying meaning is the tail, so
       that is what gets compared.
       *
       * Overlap is measured on content words: two tails sharing most of them,
       * or one contained in the other, are the same suggestion wearing a
       * different hat. Deliberately a floor, not a ceiling - it discards
       * obvious twins without second-guessing genuinely different endings. */
    const STOP = new Set([
        "a", "an", "the", "and", "or", "but", "if", "to", "of", "for", "on", "in",
        "at", "is", "it", "this", "that", "you", "i", "we", "me", "my", "your",
        "can", "will", "would", "could", "please", "just", "so", "with", "be",
    ]);
    const contentWords = (text) => new Set(text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 1 && !STOP.has(w)));
    const dropNearDuplicates = (list) => {
        if (!startedText)
            return list;
        const prefixLen = startedText.length;
        const kept = [];
        const keptTails = [];
        for (const item of list) {
            const tail = item.slice(prefixLen).trim();
            const words = contentWords(tail);
            /* A tail with nothing distinctive left cannot be judged; keep it
               rather than risk dropping below the five-option floor. */
            if (!words.size) {
                kept.push(item);
                keptTails.push(words);
                continue;
            }
            const isTwin = keptTails.some((prev) => {
                if (!prev.size)
                    return false;
                let shared = 0;
                words.forEach((w) => {
                    if (prev.has(w))
                        shared += 1;
                });
                const smaller = Math.min(words.size, prev.size);
                return shared / smaller >= 0.7;
            });
            if (isTwin)
                continue;
            kept.push(item);
            keptTails.push(words);
        }
        /* Never let de-duplication starve the panel. Showing five somewhat
           similar options beats showing three, and beats failing outright -
           so anything cut is put back, in order, only if the floor is not
           met without it. Diversity is preferred, not enforced at the cost
           of the feature working. */
        if (kept.length < WANTED_SUGGESTIONS) {
            for (const item of list) {
                if (kept.length >= WANTED_SUGGESTIONS)
                    break;
                if (!kept.includes(item))
                    kept.push(item);
            }
        }
        return kept;
    };
    /* Below the promised floor is treated as a failure worth falling through
       to the other provider for - a UI that promises five options and shows
       two reads as broken. */
    const suggestions = yield (0, AiProvider_1.runPrompt)(ai, prompt, (raw) => dropNearDuplicates(enforcePrefix(parseSuggestions(raw))), (parsed) => parsed.length >= WANTED_SUGGESTIONS);
    if (!suggestions) {
        throw new Error("Reply suggestions could not be generated just now. Please try again.");
    }
    return { suggestions: suggestions.slice(0, MAX_RETURNED) };
});
exports.suggestReplies = suggestReplies;
