"use strict";
/* Call transcription and call monitoring (9 Sep 2026).
 *
 * POST /api/internal/call-transcribe   (PrivateCallAuth, the switch's uploader)
 *   { company_uuid, call_uuid, file_name, audio_base64, mime? }
 *   -> { transcript_document | null, monitoring: bool, skipped?: reason }
 *
 * POST /api/internal/call-monitor      (PrivateCallAuth, the switch's uploader)
 *   { company_uuid, call_uuid, transcript_file }
 *   -> { recap summary, sentiment }   and writes call_history.sentiment
 *
 * Company > Phone rules, office policy and the person decide whether either
 * runs. The shared SettingsHierarchyService supplies company -> office -> user
 * precedence and locks whenever that office has a versioned row. Calls without
 * an office row keep the previous company/person behavior exactly.
 *
 * The transcript document is the shape the portal's transcript viewer reads
 * ({ speaker: [{ text, speaker, speakerDetails, start_time, end_time }] }),
 * the same shape voicemail transcription produces. The recap comes from the
 * existing AiCallRecapService, which stores it in ai_call_recaps where the
 * viewer already looks. Nothing here can fail the recording: it is stored and
 * linked before this runs.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const axios_1 = __importDefault(require("axios"));
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const AiCallRecapService_1 = require("../../services/ai/AiCallRecapService");
const SettingsHierarchyService_1 = __importDefault(require("../../services/SettingsHierarchyService"));

const GEMINI_TIMEOUT_MS = 120000;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

const asObject = (v) => {
    if (!v) return {};
    if (typeof v === "string") { try { return JSON.parse(v) || {}; } catch { return {}; } }
    return typeof v === "object" && !Array.isArray(v) ? v : {};
};

/* apply/locked as tenant-api reads them; a bare boolean or {enabled} has no flags. */
const ruleFlags = (node) => {
    const n = asObject(node);
    if (typeof n.apply === "boolean" || typeof n.locked === "boolean") return { apply: !!n.apply, locked: !!n.locked };
    return { apply: !!n.override, locked: !!n.override };
};
const enabledOf = (node) => {
    if (typeof node === "boolean") return node;
    if (typeof node === "string") return ["yes", "true", "1", "on"].includes(node.toLowerCase());
    const n = asObject(node);
    return typeof n.enabled === "boolean" ? n.enabled : null;
};

/* The company's section, from company_settings or the old Company Default row. */
const companySection = async (dbName, section) => {
    try {
        const [rows] = await database_1.sequelize.query(
            `SELECT settings FROM ${dbName}.company_settings WHERE section = :section LIMIT 1`, { replacements: { section } });
        if (Array.isArray(rows) && rows.length) return asObject(rows[0].settings);
    } catch (e) { /* table not there yet: fall through */ }
    try {
        const [tpl] = await database_1.sequelize.query(
            `SELECT settings FROM ${dbName}.user_template WHERE name = 'Company Default' LIMIT 1`);
        const settings = Array.isArray(tpl) && tpl.length ? asObject(tpl[0].settings) : {};
        return settings[section] === undefined ? null : settings[section];
    } catch (e) { return null; }
};

/* Company rule + the person's own -> is this feature on for this call. */
const effectiveToggle = (companyNode, personNode) => {
    const company = companyNode == null ? null : enabledOf(companyNode);
    const person = personNode == null ? null : enabledOf(personNode);
    const { apply, locked } = ruleFlags(companyNode);
    if (apply && locked) return !!company;
    if (apply) return person !== null ? person : !!company;
    return person !== null ? person : !!company;
};

/* The person on the call: the caller of an outbound call, the answering
   extension of an inbound one. Null when nobody at the company was on it. */
const personOnCall = async (companyUuid, row) => {
    const direction = String(row?.direction || "").toLowerCase();
    let ext = "";
    if (direction === "outbound") ext = String(row?.extension || "").trim();
    else if (["EXTENSION", "VOICEMAIL"].includes(String(row?.forward_type || "").toUpperCase())) ext = String(row?.forward_value || "").trim();
    else ext = String(row?.extension || row?.destination_number || "").trim();
    if (!ext) return null;
    try {
        const [users] = await database_1.sequelize.query(
            `SELECT uuid, first_name, last_name, role, site_uuid, settings FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`,
            { replacements: { companyUuid, ext } });
        if (!Array.isArray(users) || !users.length) return null;
        const u = users[0];
        return { uuid: u.uuid, name: `${u.first_name || ""} ${u.last_name || ""}`.trim(), role: u.role, site_uuid: u.site_uuid,
            settings: asObject(u.settings), extension: ext };
    } catch (e) { return null; }
};

/* Use the shared company -> office -> user resolver only for sections that
   actually have an office row. That preserves the exact legacy behavior for
   every existing customer while making a newly saved office rule authoritative. */
const centralToggle = (hierarchy, section) => {
    const version = Number(hierarchy?.office_policy_versions?.[section] || 0);
    if (!version) return null;
    const field = hierarchy?.fields?.[section];
    if (!field) return null;
    const value = enabledOf(field.value);
    return value === null ? null : { value: !!value, source: field.source || "none", locked_by: field.locked_by || null, version };
};
exports.centralToggle = centralToggle;
exports.effectiveToggle = effectiveToggle;

const readPolicy = async (dbName, companyUuid, row) => {
    const [transcription, monitoring] = await Promise.all([
        companySection(dbName, "transcription"), companySection(dbName, "ai_call_monitoring")]);
    const person = await personOnCall(companyUuid, row);
    const ps = person ? person.settings : {};
    const legacyTranscribe = effectiveToggle(transcription, ps.transcription);
    const legacyMonitor = effectiveToggle(monitoring, ps.ai_call_monitoring);
    let hierarchy = null;
    if (person) {
        try {
            hierarchy = await SettingsHierarchyService_1.default.resolveForUser({
                uuid: person.uuid,
                company_uuid: companyUuid,
                db_name: dbName,
                role: String(person.role || "USER"),
            }, person.uuid);
        } catch (e) {
            console.error(`call-media-policy: central hierarchy failed for ${person.uuid}; using legacy policy. ${e.message}`);
        }
    }
    const centralTranscription = centralToggle(hierarchy, "transcription");
    const centralMonitoring = centralToggle(hierarchy, "ai_call_monitoring");
    const transcribe = centralTranscription ? centralTranscription.value : legacyTranscribe;
    const monitor = transcribe && (centralMonitoring ? centralMonitoring.value : legacyMonitor);
    return {
        transcribe,
        monitor,
        person,
        sources: {
            transcription: centralTranscription || { value: legacyTranscribe, source: "legacy", locked_by: null, version: 0 },
            ai_call_monitoring: centralMonitoring || { value: legacyMonitor, source: "legacy", locked_by: null, version: 0 },
        },
    };
};

const callRow = async (dbName, callUuid) => {
    const [rows] = await database_1.sequelize.query(
        `SELECT xml_cdr_uuid, direction, extension, destination_number, caller_id_number, display_caller_number, contact_name,
                forward_type, forward_value, billsec, recording_duration, start_stamp
           FROM ${dbName}.call_history WHERE xml_cdr_uuid = :callUuid OR b_leg_uuid = :callUuid ORDER BY id DESC LIMIT 1`,
        { replacements: { callUuid } });
    return Array.isArray(rows) && rows.length ? rows[0] : null;
};

const formatDuration = (seconds) => {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/* Ask the model for the words AND who said them, as JSON turns. */
const transcribe = async (ai, audioBase64, mime, agentLabel) => {
    const model = String(ai.chat_model || "gemini-1.5-flash").trim();
    const key = String(ai.llm_gemini_key || "").trim();
    if (!key) return { turns: [], reason: "no Gemini key on this company" };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const prompt = [
        "This is a recording of a business phone call between a staff member (the agent) and a customer.",
        "Transcribe it word for word in the language spoken, split into speaker turns.",
        "Reply with ONLY a JSON array, no other text, each item exactly:",
        '{"speaker":"Agent"|"Customer","start":"mm:ss","end":"mm:ss","text":"..."}',
        `The agent is ${agentLabel || "the staff member"}. If there is no speech, reply with exactly: []`,
    ].join("\n");
    const response = await axios_1.default.post(url, {
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: audioBase64 } }] }],
        generationConfig: { response_mime_type: "application/json" },
    }, { timeout: GEMINI_TIMEOUT_MS });
    const parts = response?.data?.candidates?.[0]?.content?.parts;
    let text = Array.isArray(parts) ? String(parts.map((p) => p?.text || "").join("")).trim() : "";
    text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    let turns = [];
    try { const parsed = JSON.parse(text); turns = Array.isArray(parsed) ? parsed : []; } catch { turns = []; }
    turns = turns.filter((t) => t && typeof t.text === "string" && t.text.trim()).map((t) => ({
        speaker: /agent|staff/i.test(String(t.speaker || "")) ? "Agent" : "Customer",
        start: String(t.start || ""), end: String(t.end || ""), text: String(t.text).trim(),
    }));
    return { turns, reason: turns.length ? "" : "no speech found" };
};

const toClock = (mmss) => {
    const m = /^(\d+):(\d{1,2})$/.exec(String(mmss || "").trim());
    if (!m) return "";
    return formatDuration(Number(m[1]) * 60 + Number(m[2]));
};

class CallTranscribeController {
    static async transcribe(req, res) {
        const body = req.body || {};
        const companyUuid = String(body.company_uuid || "").trim();
        const callUuid = String(body.call_uuid || "").trim();
        const audioBase64 = String(body.audio_base64 || "");
        const mime = String(body.mime || "audio/wav").trim();
        if (!companyUuid || !callUuid || !audioBase64) {
            return res.status(422).json({ success: false, message: "company_uuid, call_uuid and audio_base64 are required." });
        }
        const company = await Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "db_name", "name"] });
        if (!company || !company.db_name || !/^[A-Za-z0-9_]+$/.test(String(company.db_name))) {
            return res.status(404).json({ success: false, message: "Company not found." });
        }
        const dbName = String(company.db_name);
        const result = { call_uuid: callUuid, transcript_document: null, monitoring: false, notes: [] };
        const row = await callRow(dbName, callUuid).catch((e) => { result.notes.push(`call row lookup failed: ${e.message}`); return null; });
        const policy = await readPolicy(dbName, companyUuid, row);
        result.monitoring = policy.monitor;
        if (!policy.transcribe) {
            result.skipped = "transcription is off for this company, office and person";
            return res.status(200).json({ success: true, data: result });
        }
        if (audioBase64.length * 0.75 > MAX_AUDIO_BYTES) {
            result.skipped = "recording too long to transcribe inline";
            return res.status(200).json({ success: true, data: result });
        }
        try {
            const ai = await CommonHelper_1.default.getAiDetails(companyUuid);
            if (!ai) { result.notes.push("no AI settings on this company"); }
            else {
                const out = await transcribe(ai, audioBase64, mime, policy.person ? policy.person.name : "");
                if (!out.turns.length) result.notes.push(`transcription empty: ${out.reason}`);
                else {
                    const customer = String(row?.contact_name || row?.display_caller_number || row?.caller_id_number || "Customer").trim();
                    const words = { Agent: 0, Customer: 0 };
                    result.transcript_document = {
                        type: "call", source: "gemini", call_uuid: callUuid,
                        speaker: out.turns.map((t, i) => {
                            const isAgent = t.speaker === "Agent";
                            const name = isAgent ? (policy.person ? policy.person.name : "Agent") : customer;
                            words[t.speaker] += t.text.split(/\s+/).filter(Boolean).length;
                            return { id: i + 1, start_time: toClock(t.start), end_time: toClock(t.end), text: t.text, speaker: name,
                                     speakerDetails: { role: isAgent ? "agent" : "customer", userName: name } };
                        }),
                        speaker_word: [
                            { name: policy.person ? policy.person.name : "Agent", wordCount: words.Agent },
                            { name: customer, wordCount: words.Customer },
                        ],
                    };
                }
            }
        } catch (e) {
            result.notes.push(`transcription failed: ${e?.response?.status || ""} ${String(e?.response?.data?.error?.message || e.message).slice(0, 200)}`);
        }
        console.log(`call-transcribe ${callUuid}: turns=${result.transcript_document ? result.transcript_document.speaker.length : 0} monitoring=${result.monitoring} ${result.notes.join("; ")}`);
        return res.status(200).json({ success: true, data: result });
    }

    /* After the transcript is stored and linked: the recap, and the call's sentiment. */
    static async monitor(req, res) {
        const body = req.body || {};
        const companyUuid = String(body.company_uuid || "").trim();
        const callUuid = String(body.call_uuid || "").trim();
        const transcriptFile = String(body.transcript_file || "").trim();
        if (!companyUuid || !callUuid) {
            return res.status(422).json({ success: false, message: "company_uuid and call_uuid are required." });
        }
        if (transcriptFile && (/[\\/]/.test(transcriptFile) || transcriptFile.includes(".."))) {
            return res.status(422).json({ success: false, message: "transcript_file must be a file name." });
        }
        const company = await Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "db_name", "website_uuid"] });
        if (!company || !company.db_name || !/^[A-Za-z0-9_]+$/.test(String(company.db_name))) {
            return res.status(404).json({ success: false, message: "Company not found." });
        }
        const dbName = String(company.db_name);
        const result = { call_uuid: callUuid, summary: "", sentiment: null, notes: [] };
        const row = await callRow(dbName, callUuid).catch((e) => { result.notes.push(`call row lookup failed: ${e.message}`); return null; });
        const policy = await readPolicy(dbName, companyUuid, row);
        if (!policy.monitor) {
            result.skipped = "AI call monitoring is off for this company, office and person";
            return res.status(200).json({ success: true, data: result });
        }
        try {
            const recap = await AiCallRecapService_1.generateRecap({
                companyUuid, websiteUuid: company.website_uuid || null, callUuid, transcriptFile: transcriptFile || null, force: false });
            result.summary = recap.summary || "";
            result.sentiment = recap.sentiment || null;
            if (recap.unavailable_reason) result.notes.push(recap.unavailable_reason);
            if (recap.sentiment) {
                const s = recap.sentiment;
                const label = s.negative >= s.positive && s.negative >= s.neutral ? "negative"
                    : s.positive >= s.neutral ? "positive" : "neutral";
                const score = label === "negative" ? -Math.round(s.negative) : label === "positive" ? Math.round(s.positive) : 0;
                await database_1.sequelize.query(
                    `UPDATE ${dbName}.call_history SET sentiment = :label, sentiment_score = :score WHERE xml_cdr_uuid = :callUuid OR b_leg_uuid = :callUuid`,
                    { replacements: { label, score, callUuid } });
                result.label = label;
            }
        } catch (e) {
            result.notes.push(`monitoring failed: ${String(e?.message || e).slice(0, 200)}`);
        }
        console.log(`call-monitor ${callUuid}: ${result.label || "no sentiment"} ${result.notes.join("; ")}`);
        return res.status(200).json({ success: true, data: result });
    }
}
exports.default = CallTranscribeController;
