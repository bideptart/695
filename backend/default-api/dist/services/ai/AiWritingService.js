"use strict";
/* Rewrite a message draft before it is sent.
 *
 * Deliberately NOT a chat agent. The existing "AI Assist" in the composer is
 * a conversational assistant that needs an agent configured per company; this
 * is a one-shot transform of text the person has already typed, and it works
 * for everybody with no setup.
 *
 * IT NEVER SENDS ANYTHING. The endpoint returns text. Whether that text
 * replaces the draft, and whether the draft is then sent, is entirely the
 * caller's decision.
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
exports.rewriteDraft = exports.REWRITE_MODES = void 0;
const AiProvider_1 = require("./AiProvider");
/* One instruction per mode. They are deliberately blunt about returning ONLY
   the rewritten text: a chat model asked to "improve this" will happily reply
   "Sure! Here's a better version:" and that preamble would land in the
   customer's message box. */
exports.REWRITE_MODES = {
    polish: "Improve the grammar, spelling and clarity of the message below while keeping its meaning and roughly its length.",
    formalize: "Rewrite the message below in a professional, business-appropriate tone.",
    elaborate: "Expand the message below with a little more helpful detail and context. Keep it natural, do not invent facts.",
    shorten: "Shorten the message below while keeping every piece of information that matters.",
};
const MAX_INPUT_CHARS = 4000;
const MAX_INSTRUCTION_CHARS = 300;
const buildPrompt = (mode, text, instruction) => {
    const rule = mode === "custom"
        ? `Rewrite the message below following this instruction: ${instruction}`
        : exports.REWRITE_MODES[mode];
    return [
        rule,
        "",
        "Reply with ONLY the rewritten message. No preamble, no explanation, no quotation marks around it.",
        "Keep the original language of the message.",
        "If the message is already fine, return it unchanged.",
        "",
        "Message:",
        text,
    ].join("\n");
};
/* A model asked for bare text still returns it wrapped in quotes often
   enough to matter, and those quotes would be pasted into a message. */
const cleanRewrite = (raw) => {
    let text = (0, AiProvider_1.stripCodeFence)(raw);
    /* [\s\S] rather than . with the `s` flag: this project's TS target
       predates that flag, and a rewrite can legitimately span lines. */
    if (text.length > 1 && /^["“][\s\S]*["”]$/.test(text)) {
        text = text.replace(/^["“]/, "").replace(/["”]$/, "").trim();
    }
    return text;
};
/* Returns { text }, or throws an Error whose message is safe to show a
   customer. */
const rewriteDraft = (_a) => __awaiter(void 0, [_a], void 0, function* ({ companyUuid, websiteUuid, text, mode, instruction, }) {
    const draft = String(text || "").trim();
    if (!draft)
        throw new Error("There is nothing to rewrite yet.");
    if (draft.length > MAX_INPUT_CHARS) {
        throw new Error(`That message is too long to rewrite (limit ${MAX_INPUT_CHARS} characters).`);
    }
    const normalizedMode = String(mode || "polish").trim().toLowerCase();
    const isCustom = normalizedMode === "custom";
    if (!isCustom && !exports.REWRITE_MODES[normalizedMode]) {
        throw new Error("That rewrite option is not available.");
    }
    const customInstruction = String(instruction || "").trim().slice(0, MAX_INSTRUCTION_CHARS);
    if (isCustom && !customInstruction) {
        throw new Error("Tell it how you want the message rewritten.");
    }
    const ai = yield (0, AiProvider_1.loadAiConfig)(companyUuid, websiteUuid);
    if (!ai)
        throw new Error("AI writing is not set up for this account.");
    const prompt = buildPrompt(normalizedMode, draft, customInstruction);
    const output = yield (0, AiProvider_1.runPrompt)(ai, prompt, cleanRewrite, (parsed) => Boolean(parsed));
    if (!output)
        throw new Error("The rewrite could not be generated just now. Please try again.");
    return { text: output };
});
exports.rewriteDraft = rewriteDraft;
