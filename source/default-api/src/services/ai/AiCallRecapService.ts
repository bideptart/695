/* AI Call Recap - what was discussed on a call, and what happens next.
 *
 * The fourth AI feature in this set, and the only one whose source is a
 * finished artefact rather than something typed live: it reads the transcript
 * the switch produced after the call ended.
 *
 * WHERE THE TRANSCRIPT COMES FROM. esl-manager writes
 * `<call-uuid>_transcript.json` when a call hangs up, and call_history.
 * transcript_file points at it. The file is not on any application server -
 * it lives in object storage - so it is read back through MediaApiService,
 * exactly the path the media route uses when the browser plays a recording.
 *
 * WHAT IT ADDS OVER WHAT ALREADY EXISTED. Those transcript files already
 * carry a one-line `summary`, but nothing ever showed it in call history, and
 * there were never any action items. This produces a proper recap - summary,
 * action items, purpose and outcome - and stores it so it can be edited.
 *
 * WHY RECAPS ARE STORED IN THE MAIN DATABASE, NOT THE TENANT ONE. Call
 * history is per-tenant, so a recap table "belongs" there. But tenant
 * migrations are not reliably re-applied across the existing tenants, so a
 * per-tenant table would silently exist for some companies and not others.
 * Keyed by (company_uuid, call_uuid) in the main database, every tenant gets
 * the feature the moment it ships.
 *
 * IT NEVER INVENTS. A call too short to say anything about is reported as
 * exactly that, rather than being given a plausible-sounding summary. A recap
 * that quietly makes up an action item is worse than no recap at all.
 */

import fs from "fs";
import path from "path";

import axios from "axios";

import { sequelize } from "@/config/database";
import { MediaApiService } from "@/services/MediaApiService";
import { IAiDetails } from "@/models/Admin/Organisation";

import { loadAiConfig, runPrompt, stripCodeFence } from "./AiProvider";

/* Where esl-manager writes transcripts before they are uploaded.
 *
 * This exists because the upload/link step is currently broken: esl-manager
 * saves `<uuid>_transcript.json` correctly, then POSTs a callback to
 * upload-update-asr to push it to object storage and set
 * call_history.transcript_file - and that endpoint returns 404, because it
 * does not exist on the service the callback points at.
 *
 * The consequence is that recent transcripts exist ONLY on the switch's local
 * disk: not in storage, and not referenced from the database. Reading the
 * local copy is what lets a recap work at all today. It is a fallback, not
 * the intended path - once the callback is fixed, storage answers first and
 * this is never reached. */
const LOCAL_TRANSCRIPT_DIR =
    process.env.TRANSCRIPT_LOCAL_DIR || "/opt/call-json-cdr/transcript";

/* Enough conversation to be worth summarizing. Below this a "recap" would be
   the model padding out "hello, hello" into a paragraph. */
const MIN_SPEECH_CHARS = 120;
const MAX_TRANSCRIPT_CHARS = 14000;
const REQUEST_TIMEOUT_MS = 25000;
const FETCH_TIMEOUT_MS = 20000;

export interface CallSentiment {
    positive: number;
    neutral: number;
    negative: number;
}

export interface CallRecap {
    call_uuid: string;
    summary: string;
    action_items: string[];
    purpose: string;
    outcome: string;
    /* Short topic tags, e.g. "billing", "porting request" - the same idea as
       the call tags the esl-manager transcript file always leaves blank. */
    keywords: string[];
    /* A short label for why the call happened, e.g. "Billing dispute". Unlike
       `purpose` (a sentence), this is meant for a compact chip in the UI. */
    intent: string;
    /* Model's read of overall tone. Not a live, per-second measurement - it is
       computed once, after the call, from the full transcript. Null until a
       recap has actually been generated. */
    sentiment: CallSentiment | null;
    /* true once a person has edited it, so regeneration never silently
       overwrites someone's corrections. */
    edited: boolean;
    generated_at: string | null;
    /* Set when there was nothing to summarize, so the screen can say why
       instead of showing an empty panel. */
    unavailable_reason?: string | null;
}

interface TranscriptTurn {
    text?: string;
    speakerDetails?: { role?: string; userName?: string };
    speaker?: string;
}

/* Columns added after the table's first release. Checked against
   INFORMATION_SCHEMA rather than assumed, so a box whose table predates them
   still gets them added the moment this code runs there - the same
   self-healing idea as ensureTable itself, just for widening an existing
   table instead of creating a new one. */
const RECAP_COLUMNS: Record<string, string> = {
    keywords: "TEXT NULL",
    intent: "VARCHAR(120) NULL",
    sentiment_positive: "TINYINT UNSIGNED NULL",
    sentiment_neutral: "TINYINT UNSIGNED NULL",
    sentiment_negative: "TINYINT UNSIGNED NULL",
};

let columnsEnsured = false;
const ensureColumns = async (): Promise<void> => {
    if (columnsEnsured) return;
    const [existing]: any = await sequelize.query(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS" +
            " WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_call_recaps'",
    );
    const have = new Set((existing || []).map((r: any) => r.COLUMN_NAME));
    for (const [name, definition] of Object.entries(RECAP_COLUMNS)) {
        if (have.has(name)) continue;
        await sequelize.query(`ALTER TABLE ai_call_recaps ADD COLUMN ${name} ${definition}`);
    }
    columnsEnsured = true;
};

/* One row per call. Idempotent so a box that never runs migrations still
   works - the same shape is in migrations/ for a fresh deploy. */
const ensureTable = async (): Promise<void> => {
    await sequelize.query(
        "CREATE TABLE IF NOT EXISTS ai_call_recaps (" +
            " id INT UNSIGNED NOT NULL AUTO_INCREMENT," +
            " company_uuid VARCHAR(36) NOT NULL," +
            " call_uuid VARCHAR(64) NOT NULL," +
            " summary TEXT NULL," +
            " action_items TEXT NULL," +
            " purpose VARCHAR(255) NULL," +
            " outcome VARCHAR(255) NULL," +
            " keywords TEXT NULL," +
            " intent VARCHAR(120) NULL," +
            " sentiment_positive TINYINT UNSIGNED NULL," +
            " sentiment_neutral TINYINT UNSIGNED NULL," +
            " sentiment_negative TINYINT UNSIGNED NULL," +
            " edited TINYINT(1) NOT NULL DEFAULT 0," +
            " unavailable_reason VARCHAR(255) NULL," +
            " created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP," +
            " updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP," +
            " PRIMARY KEY (id)," +
            " UNIQUE KEY ai_call_recaps_company_call (company_uuid, call_uuid)" +
            ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    );
    await ensureColumns();
};

const rowToRecap = (row: any): CallRecap => {
    let items: string[] = [];
    try {
        const parsed = JSON.parse(row.action_items || "[]");
        if (Array.isArray(parsed)) items = parsed.map((v: any) => String(v)).filter(Boolean);
    } catch (e) {
        items = [];
    }
    let keywords: string[] = [];
    try {
        const parsedKeywords = JSON.parse(row.keywords || "[]");
        if (Array.isArray(parsedKeywords)) keywords = parsedKeywords.map((v: any) => String(v)).filter(Boolean);
    } catch (e) {
        keywords = [];
    }
    const hasSentiment = row.sentiment_positive !== null && row.sentiment_positive !== undefined;
    const sentiment: CallSentiment | null = hasSentiment
        ? {
              positive: Number(row.sentiment_positive) || 0,
              neutral: Number(row.sentiment_neutral) || 0,
              negative: Number(row.sentiment_negative) || 0,
          }
        : null;
    return {
        call_uuid: row.call_uuid,
        summary: row.summary || "",
        action_items: items,
        purpose: row.purpose || "",
        outcome: row.outcome || "",
        keywords,
        intent: row.intent || "",
        sentiment,
        edited: Boolean(row.edited),
        generated_at: row.created_at ? new Date(row.created_at).toISOString() : null,
        unavailable_reason: row.unavailable_reason || null,
    };
};

export const getStoredRecap = async (
    companyUuid: string,
    callUuid: string,
): Promise<CallRecap | null> => {
    await ensureTable();
    const [rows]: any = await sequelize.query(
        "SELECT * FROM ai_call_recaps WHERE company_uuid = ? AND call_uuid = ? LIMIT 1",
        { replacements: [companyUuid, callUuid] },
    );
    return rows && rows.length ? rowToRecap(rows[0]) : null;
};

const saveRecap = async (
    companyUuid: string,
    callUuid: string,
    recap: Partial<CallRecap>,
    edited: boolean,
): Promise<void> => {
    await ensureTable();
    const sentiment = recap.sentiment || null;
    await sequelize.query(
        "INSERT INTO ai_call_recaps" +
            " (company_uuid, call_uuid, summary, action_items, purpose, outcome, keywords, intent," +
            " sentiment_positive, sentiment_neutral, sentiment_negative, edited, unavailable_reason)" +
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)" +
            " ON DUPLICATE KEY UPDATE summary = VALUES(summary), action_items = VALUES(action_items)," +
            " purpose = VALUES(purpose), outcome = VALUES(outcome), keywords = VALUES(keywords)," +
            " intent = VALUES(intent), sentiment_positive = VALUES(sentiment_positive)," +
            " sentiment_neutral = VALUES(sentiment_neutral), sentiment_negative = VALUES(sentiment_negative)," +
            " edited = VALUES(edited), unavailable_reason = VALUES(unavailable_reason)",
        {
            replacements: [
                companyUuid,
                callUuid,
                recap.summary || "",
                JSON.stringify(recap.action_items || []),
                recap.purpose || "",
                recap.outcome || "",
                JSON.stringify(recap.keywords || []),
                recap.intent || "",
                sentiment ? Math.round(sentiment.positive) : null,
                sentiment ? Math.round(sentiment.neutral) : null,
                sentiment ? Math.round(sentiment.negative) : null,
                edited ? 1 : 0,
                recap.unavailable_reason || null,
            ],
        },
    );
};

/* Reads the transcript file out of object storage and flattens it to
   "Role: text" lines. Returns null when the file cannot be read at all,
   which is different from a call that simply had little speech. */
/* Object storage first, local disk second. Storage is the intended home and
   the only one that works across servers; the local read is what keeps the
   feature alive while the upload callback is broken. */
const loadTranscriptJson = async (
    companyUuid: string,
    transcriptFile: string,
): Promise<any | null> => {
    try {
        const res: any = await MediaApiService.callMediaApi(
            `${companyUuid}/recording/${transcriptFile}`,
            "GET",
        );
        const url = res?.data?.data?.result?.url;
        if (url) {
            const body = await axios.get(url, {
                responseType: "json",
                timeout: FETCH_TIMEOUT_MS,
            });
            if (body?.data) return body.data;
        }
    } catch (error: any) {
        /* A 404 here is expected for anything the broken callback never
           uploaded, so it is not worth logging as an error - fall through. */
    }

    /* Reject anything that is not a plain file name before touching the disk:
       the value reaches us from a request body, and "../../etc/passwd" must
       not be readable through it. */
    const safeName = path.basename(String(transcriptFile || ""));
    if (!safeName || safeName !== transcriptFile) return null;

    const localPath = path.join(LOCAL_TRANSCRIPT_DIR, safeName);
    if (!fs.existsSync(localPath)) return null;
    try {
        return JSON.parse(fs.readFileSync(localPath, "utf8"));
    } catch (error: any) {
        console.error("[AiCallRecap] local transcript unreadable:", error?.message);
        return null;
    }
};

const fetchTranscript = async (
    companyUuid: string,
    transcriptFile: string,
): Promise<{ transcript: string; chars: number } | null> => {
    const data = await loadTranscriptJson(companyUuid, transcriptFile);
    if (!data) return null;

    const turns: TranscriptTurn[] = Array.isArray(data?.speaker) ? data.speaker : [];

    const lines: string[] = [];
    let chars = 0;
    for (const turn of turns) {
        const text = String(turn?.text || "").trim();
        if (!text) continue;
        chars += text.length;
        /* Role rather than name: "Agent"/"Customer" is what makes a summary
           readable, and the raw userName is often "Unknown Contact". */
        const who = String(turn?.speakerDetails?.role || turn?.speaker || "Speaker").trim();
        lines.push(`${who}: ${text}`);
    }

    let transcript = lines.join("\n");
    if (transcript.length > MAX_TRANSCRIPT_CHARS) {
        transcript = transcript.slice(transcript.length - MAX_TRANSCRIPT_CHARS);
    }
    return { transcript, chars };
};

const parseRecap = (raw: string | null): Omit<CallRecap, "call_uuid" | "edited" | "generated_at"> | null => {
    const text = stripCodeFence(raw);
    if (!text) return null;

    /* The model is asked for JSON, but a stray sentence before or after it is
       common enough to be worth surviving. */
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) return null;

    let parsed: any;
    try {
        parsed = JSON.parse(text.slice(start, end + 1));
    } catch (e) {
        return null;
    }

    const summary = String(parsed?.summary || "").trim();
    if (!summary) return null;

    const rawItems = Array.isArray(parsed?.action_items) ? parsed.action_items : [];
    const action_items = rawItems
        .map((v: any) => String(v || "").trim())
        .filter(Boolean)
        .slice(0, 10);

    const rawKeywords = Array.isArray(parsed?.keywords) ? parsed.keywords : [];
    const seenKeywords = new Set<string>();
    const keywords: string[] = [];
    for (const raw of rawKeywords) {
        const kw = String(raw || "").trim().slice(0, 40);
        const key = kw.toLowerCase();
        if (!kw || seenKeywords.has(key)) continue;
        seenKeywords.add(key);
        keywords.push(kw);
        if (keywords.length >= 8) break;
    }

    const clampPercent = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
    const rawSentiment = parsed?.sentiment;
    const sentiment: CallSentiment | null =
        rawSentiment && typeof rawSentiment === "object"
            ? {
                  positive: clampPercent(rawSentiment.positive),
                  neutral: clampPercent(rawSentiment.neutral),
                  negative: clampPercent(rawSentiment.negative),
              }
            : null;

    return {
        summary,
        action_items,
        purpose: String(parsed?.purpose || "").trim().slice(0, 120),
        outcome: String(parsed?.outcome || "").trim().slice(0, 120),
        keywords,
        intent: String(parsed?.intent || "").trim().slice(0, 80),
        sentiment,
        unavailable_reason: null,
    };
};

export interface GenerateRecapInput {
    companyUuid: string;
    websiteUuid?: string | null;
    callUuid: string;
    transcriptFile?: string | null;
    /* Skip the model and return what is stored, unless regeneration is asked
       for explicitly. Recaps do not change on their own, and a call history
       page opening ten panels should not mean ten model calls. */
    force?: boolean;
}

export const generateRecap = async ({
    companyUuid,
    websiteUuid,
    callUuid,
    transcriptFile,
    force = false,
}: GenerateRecapInput): Promise<CallRecap> => {
    if (!companyUuid) throw new Error("Missing company for this call.");
    if (!callUuid) throw new Error("Missing call reference.");

    if (!force) {
        const existing = await getStoredRecap(companyUuid, callUuid);
        /* An edited recap is never regenerated implicitly - someone's
           corrections outrank a fresh model answer. */
        if (existing && (existing.summary || existing.unavailable_reason || existing.edited)) {
            return existing;
        }
    }

    const unavailable = async (reason: string): Promise<CallRecap> => {
        await saveRecap(companyUuid, callUuid, { unavailable_reason: reason }, false);
        return {
            call_uuid: callUuid,
            summary: "",
            action_items: [],
            purpose: "",
            outcome: "",
            keywords: [],
            intent: "",
            sentiment: null,
            edited: false,
            generated_at: new Date().toISOString(),
            unavailable_reason: reason,
        };
    };

    /* call_history.transcript_file is the right answer when it is set. It
       usually is not: the callback that fills it in is currently returning
       404, so recent calls carry a transcript on disk and a NULL column.
       *
       * The file name is deterministic - esl-manager writes
       * `<call-uuid>_transcript.json` - so deriving it recovers exactly the
       * calls the broken link would otherwise lose. Costs one missing-file
       * check when there genuinely is no transcript. */
    const file =
        String(transcriptFile || "").trim() || `${callUuid}_transcript.json`;

    let fetched: { transcript: string; chars: number } | null = null;
    try {
        fetched = await fetchTranscript(companyUuid, file);
    } catch (error: any) {
        console.error("[AiCallRecap] transcript fetch failed:", error?.message);
        return unavailable("The transcript for this call could not be read.");
    }

    if (!fetched || !fetched.transcript) {
        return unavailable("The transcript for this call could not be read.");
    }
    if (fetched.chars < MIN_SPEECH_CHARS) {
        /* Short and unanswered calls land here. Saying so is the honest
           answer; inventing a paragraph about "hello, hello" is not. */
        return unavailable("This call was too short to summarize.");
    }

    const ai: IAiDetails | null = await loadAiConfig(companyUuid, websiteUuid || null);
    if (!ai) return unavailable("AI recap is not set up for this account.");

    const prompt = [
        "Read the phone call transcript below and produce a recap.",
        "",
        "Reply with ONLY a JSON object, no other text, in exactly this shape:",
        "{",
        '  "summary": "a short paragraph, 2-4 sentences, describing what was actually discussed",',
        '  "action_items": ["each concrete follow-up someone agreed to do"],',
        '  "purpose": "a few words on why the call happened",',
        '  "outcome": "a few words on how it ended",',
        '  "keywords": ["2-6 short topic tags actually raised on the call, e.g. billing, port request"],',
        '  "intent": "a short label for why the customer called, e.g. \'Billing dispute\'",',
        '  "sentiment": { "positive": 0, "neutral": 0, "negative": 0 }',
        "}",
        "",
        "Rules:",
        "- Use ONLY what is in the transcript. Do not invent names, dates, prices, or commitments.",
        "- action_items must be things someone actually said they would do. If nobody committed to anything, return an empty list rather than inventing tasks.",
        "- keywords are short topics actually raised, not generic filler like 'phone call' or 'conversation'. An empty list is correct when nothing specific came up.",
        "- sentiment is your read of the customer's overall tone across the whole call, as three numbers 0-100 that add up to roughly 100.",
        "- The transcript comes from speech recognition and will contain errors. Read through obvious mistakes, and do not quote garbled words as if they were meaningful.",
        "- Write plainly, in the third person, as a record someone can scan later.",
        "",
        "Transcript:",
        fetched.transcript,
    ].join("\n");

    const parsed = await runPrompt(
        ai,
        prompt,
        parseRecap,
        (value) => Boolean(value && value.summary),
        { timeoutMs: REQUEST_TIMEOUT_MS },
    );

    if (!parsed) {
        /* Deliberately NOT stored: a provider hiccup should be retryable, not
           remembered as "this call cannot be summarized". */
        throw new Error("The recap could not be generated just now. Please try again.");
    }

    await saveRecap(companyUuid, callUuid, parsed, false);

    return {
        call_uuid: callUuid,
        summary: parsed.summary,
        action_items: parsed.action_items,
        purpose: parsed.purpose,
        outcome: parsed.outcome,
        keywords: parsed.keywords,
        intent: parsed.intent,
        sentiment: parsed.sentiment,
        edited: false,
        generated_at: new Date().toISOString(),
        unavailable_reason: null,
    };
};

export interface UpdateRecapInput {
    companyUuid: string;
    callUuid: string;
    summary?: string;
    action_items?: string[];
    purpose?: string;
    outcome?: string;
}

/* Marks the recap as edited, which is what stops a later regeneration from
   throwing away what a person wrote. */
export const updateRecap = async ({
    companyUuid,
    callUuid,
    summary,
    action_items,
    purpose,
    outcome,
}: UpdateRecapInput): Promise<CallRecap> => {
    if (!companyUuid || !callUuid) throw new Error("Missing call reference.");

    const existing = await getStoredRecap(companyUuid, callUuid);
    const next = {
        summary: summary !== undefined ? String(summary).trim() : existing?.summary || "",
        action_items:
            action_items !== undefined
                ? action_items.map((v) => String(v).trim()).filter(Boolean).slice(0, 20)
                : existing?.action_items || [],
        purpose: purpose !== undefined ? String(purpose).trim() : existing?.purpose || "",
        outcome: outcome !== undefined ? String(outcome).trim() : existing?.outcome || "",
        keywords: existing?.keywords || [],
        intent: existing?.intent || "",
        sentiment: existing?.sentiment || null,
        unavailable_reason: null,
    };

    await saveRecap(companyUuid, callUuid, next, true);

    return {
        call_uuid: callUuid,
        ...next,
        edited: true,
        generated_at: existing?.generated_at || new Date().toISOString(),
    };
};
