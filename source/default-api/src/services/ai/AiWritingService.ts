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

import { IAiDetails } from "@/models/Admin/Organisation";

import { loadAiConfig, runPrompt, stripCodeFence } from "./AiProvider";

export type RewriteMode = "polish" | "formalize" | "elaborate" | "shorten" | "custom";

/* One instruction per mode. They are deliberately blunt about returning ONLY
   the rewritten text: a chat model asked to "improve this" will happily reply
   "Sure! Here's a better version:" and that preamble would land in the
   customer's message box. */
export const REWRITE_MODES: Record<Exclude<RewriteMode, "custom">, string> = {
    polish:
        "Improve the grammar, spelling and clarity of the message below while keeping its meaning and roughly its length.",
    formalize: "Rewrite the message below in a professional, business-appropriate tone.",
    elaborate:
        "Expand the message below with a little more helpful detail and context. Keep it natural, do not invent facts.",
    shorten: "Shorten the message below while keeping every piece of information that matters.",
};

const MAX_INPUT_CHARS = 4000;
const MAX_INSTRUCTION_CHARS = 300;

export interface RewriteDraftInput {
    companyUuid?: string | null;
    websiteUuid?: string | null;
    text?: string;
    mode?: string;
    instruction?: string;
}

const buildPrompt = (mode: string, text: string, instruction: string): string => {
    const rule =
        mode === "custom"
            ? `Rewrite the message below following this instruction: ${instruction}`
            : REWRITE_MODES[mode as Exclude<RewriteMode, "custom">];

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
const cleanRewrite = (raw: string | null): string => {
    let text = stripCodeFence(raw);
    /* [\s\S] rather than . with the `s` flag: this project's TS target
       predates that flag, and a rewrite can legitimately span lines. */
    if (text.length > 1 && /^["“][\s\S]*["”]$/.test(text)) {
        text = text.replace(/^["“]/, "").replace(/["”]$/, "").trim();
    }
    return text;
};

/* Returns { text }, or throws an Error whose message is safe to show a
   customer. */
export const rewriteDraft = async ({
    companyUuid,
    websiteUuid,
    text,
    mode,
    instruction,
}: RewriteDraftInput): Promise<{ text: string }> => {
    const draft = String(text || "").trim();
    if (!draft) throw new Error("There is nothing to rewrite yet.");
    if (draft.length > MAX_INPUT_CHARS) {
        throw new Error(`That message is too long to rewrite (limit ${MAX_INPUT_CHARS} characters).`);
    }

    const normalizedMode = String(mode || "polish").trim().toLowerCase();
    const isCustom = normalizedMode === "custom";
    if (!isCustom && !REWRITE_MODES[normalizedMode as Exclude<RewriteMode, "custom">]) {
        throw new Error("That rewrite option is not available.");
    }

    const customInstruction = String(instruction || "").trim().slice(0, MAX_INSTRUCTION_CHARS);
    if (isCustom && !customInstruction) {
        throw new Error("Tell it how you want the message rewritten.");
    }

    const ai: IAiDetails | null = await loadAiConfig(companyUuid, websiteUuid);
    if (!ai) throw new Error("AI writing is not set up for this account.");

    const prompt = buildPrompt(normalizedMode, draft, customInstruction);
    const output = await runPrompt(ai, prompt, cleanRewrite, (parsed) => Boolean(parsed));

    if (!output) throw new Error("The rewrite could not be generated just now. Please try again.");
    return { text: output };
};
