"use strict";
/* Voicemail transcription and voicemail-to-email (5 Sep 2026; switches honoured 10 Sep 2026).
 *
 * POST /api/internal/voicemail-process   (PrivateCallAuth, switch only)
 *   { company_uuid, call_uuid, file_name, audio_base64, mime? }
 *
 * The uploader on the switch calls this once a voicemail is stored and linked.
 * This side has what the switch does not: the company's own AI key
 * (CommonHelper.getAiDetails decrypts it), the tenant database, the mailbox
 * owner's address and the mail service. It
 *   1. decides whether this mailbox gets voicemail-to-text (see
 *      voicemailToTextDecision: the company rule when locked, else the
 *      person's own switch, else the company's, else on),
 *   2. transcribes the audio with the company's Gemini key when it is on,
 *   3. mails the mailbox owner (or the company's chosen address) when
 *      Company > Ringing & voicemail has "Email a copy of new voicemail" on,
 *   4. returns the transcript and a ready-made transcript document in the
 *      shape the portal's transcript viewer reads, so the uploader can store
 *      it next to the recording as <call_uuid>_transcript.json.
 * Nothing here can fail the voicemail: it was saved before this ran.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.voicemailToTextDecision = void 0;
const axios_1 = __importDefault(require("axios"));
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
/* notification-api: /api/v1/send-email goes through SendGrid, whose key is
   rejected ("Unauthorized"); the Gmail SMTP path sits behind the generic
   /api/v1/notification/send route with service_type SMTP. */
const MAIL_URL = `http://127.0.0.1:${process.env.NOTIFICATION_PORT || 3002}/api/v1/notification/send`;
const sendMail = (to, subject, html) => axios_1.default.post(MAIL_URL, {
    notification_payload: {
        type: "voicemail",
        email_notification: { service_type: "SMTP", data: { to, subject, body: html } },
    },
    notification_settings: { voicemail: { email: true, socket: false, sms: false, push: false } },
}, { timeout: 30000 });

const PORTAL_URL = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\/+$/, "");
const GEMINI_TIMEOUT_MS = 60000;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // Gemini inline limit is ~20 MB of request

const escapeHtml = (value) => String(value || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* A settings column arrives as a JSON string or an object depending on the
   driver path; anything else reads as "nothing set". */
const asObject = (raw) => {
    if (raw && typeof raw === "object") return raw;
    if (typeof raw === "string" && raw.trim()) {
        try { const parsed = JSON.parse(raw); return parsed && typeof parsed === "object" ? parsed : {}; } catch { return {}; }
    }
    return {};
};

/* Whether a mailbox gets its messages written out as text.
 *
 * Both screens store the same key: the person's voicemail dialog writes
 * users.settings.voicemail_pin.voicemail_to_text and Company > Ringing &
 * voicemail writes the "Company Default" template's settings.voicemail_pin
 * .voicemail_to_text, as the strings 'YES' / 'NO'. The company block also has
 * `override`, which every other company rule reads as "locked: the company
 * value applies to everyone" (tenant-api companyRuleFlags, website
 * company-policy.ts). So:
 *   locked          -> the company's value
 *   person has said -> the person's value
 *   otherwise       -> the company's value
 * and a company that has never said anything means ON: transcription has been
 * included with every message since 5 Sep, and the reference includes it too.
 */
const voicemailToTextDecision = (personSettings, companySettings) => {
    const block = (settings) => {
        const v = asObject(settings).voicemail_pin;
        return v && typeof v === "object" ? v : {};
    };
    const norm = (v) => (v === "YES" || v === true) ? "YES" : (v === "NO" || v === false) ? "NO" : "";
    const company = block(companySettings);
    const person = block(personSettings);
    const c = norm(company.voicemail_to_text);
    const p = norm(person.voicemail_to_text);
    if (company.override === true) return { on: c !== "NO", source: "company rule (locked)" };
    if (p) return { on: p === "YES", source: "the person's own switch" };
    return { on: c !== "NO", source: c ? "company rule" : "default (nothing set)" };
};
exports.voicemailToTextDecision = voicemailToTextDecision;

const transcribe = async (ai, audioBase64, mime) => {
    const model = String(ai.chat_model || "gemini-1.5-flash").trim();
    const key = String(ai.llm_gemini_key || "").trim();
    if (!key) return { text: "", reason: "no Gemini key on this company" };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const prompt = [
        "This is a voicemail left for a business phone line.",
        "Transcribe it word for word in the language spoken.",
        "Reply with ONLY the transcript. If there is no speech, reply with exactly: (no speech)",
    ].join("\n");
    const response = await axios_1.default.post(url, {
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: audioBase64 } }] }],
    }, { timeout: GEMINI_TIMEOUT_MS });
    const parts = response?.data?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts) ? String(parts.map((p) => p?.text || "").join("")).trim() : "";
    return { text, reason: text ? "" : "empty answer from the model" };
};

const formatDuration = (seconds) => {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

class VoicemailProcessController {
    static async process(req, res) {
        const body = req.body || {};
        const companyUuid = String(body.company_uuid || "").trim();
        const callUuid = String(body.call_uuid || "").trim();
        const fileName = String(body.file_name || "").trim();
        const audioBase64 = String(body.audio_base64 || "");
        const mime = String(body.mime || "audio/wav").trim();
        if (!companyUuid || !callUuid || !audioBase64) {
            return res.status(422).json({ success: false, message: "company_uuid, call_uuid and audio_base64 are required." });
        }
        if (audioBase64.length * 0.75 > MAX_AUDIO_BYTES) {
            return res.status(413).json({ success: false, message: "Audio too large to transcribe inline." });
        }
        const company = await Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "db_name", "name"] });
        if (!company || !company.db_name || !/^[A-Za-z0-9_]+$/.test(String(company.db_name))) {
            return res.status(404).json({ success: false, message: "Company not found." });
        }
        const dbName = String(company.db_name);
        const result = { call_uuid: callUuid, transcript: "", transcript_document: null, emailed_to: "", to_text: null, notes: [] };

        // 1. The call row: who called, when, how long, and whose mailbox.
        let row = null;
        try {
            const [rows] = await database_1.sequelize.query(
                `SELECT caller_id_number, display_caller_number, contact_name, start_stamp, recording_duration,
                        destination_number, extension, forward_type, forward_value, forward_name
                   FROM ${dbName}.call_history
                  WHERE xml_cdr_uuid = :callUuid OR b_leg_uuid = :callUuid
                  ORDER BY id DESC LIMIT 1`, { replacements: { callUuid } });
            row = Array.isArray(rows) && rows.length ? rows[0] : null;
        } catch (e) { result.notes.push(`call row lookup failed: ${e.message}`); }
        const caller = String(row?.display_caller_number || row?.caller_id_number || "unknown number");
        const callerName = String(row?.contact_name || "").trim();
        const mailboxExt = String(
            (["EXTENSION", "VOICEMAIL"].includes(String(row?.forward_type || "").toUpperCase()) && row?.forward_value) ||
            row?.destination_number || row?.extension || "").trim(); // the mailbox is the dialled extension; `extension` is the caller's

        // 2. The company rule and the mailbox owner (address + own switch).
        let companySettings = null;
        try {
            const [tpl] = await database_1.sequelize.query(
                `SELECT settings FROM ${dbName}.user_template WHERE name = 'Company Default' LIMIT 1`);
            companySettings = Array.isArray(tpl) && tpl.length ? asObject(tpl[0].settings) : null;
        } catch (e) { result.notes.push(`company rule lookup failed: ${e.message}`); }
        let owner = null;
        if (mailboxExt) {
            try {
                const [users] = await database_1.sequelize.query(
                    `SELECT email, settings FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`,
                    { replacements: { companyUuid, ext: mailboxExt } });
                owner = Array.isArray(users) && users.length ? users[0] : null;
            } catch (e) { result.notes.push(`mailbox owner lookup failed: ${e.message}`); }
        }
        const decision = voicemailToTextDecision(owner ? owner.settings : null, companySettings);
        result.to_text = decision;

        // 3. Transcribe with the company's own key, when the switch says so.
        if (!decision.on) {
            result.notes.push(`voicemail to text is off for mailbox ${mailboxExt || "unknown"} (${decision.source})`);
        } else {
            try {
                const ai = await CommonHelper_1.default.getAiDetails(companyUuid);
                if (!ai) {
                    result.notes.push("no AI settings on this company");
                } else {
                    const out = await transcribe(ai, audioBase64, mime);
                    result.transcript = out.text;
                    if (!out.text) result.notes.push(`transcription empty: ${out.reason}`);
                }
            } catch (e) {
                result.notes.push(`transcription failed: ${e?.response?.status || ""} ${String(e?.response?.data?.error?.message || e.message).slice(0, 200)}`);
            }
        }
        if (result.transcript) {
            result.transcript_document = {
                type: "voicemail",
                source: "gemini",
                call_uuid: callUuid,
                speaker: [{
                    id: 1,
                    start_time: "00:00:00",
                    end_time: formatDuration(row?.recording_duration),
                    text: result.transcript,
                    speaker: "Caller",
                    speakerDetails: { role: "caller", userName: callerName || caller },
                }],
            };
        }

        // 4. Email, if the company asked for it.
        try {
            const notify = companySettings ? companySettings.voicemail_notify : null;
            if (!notify || !notify.enabled) {
                result.notes.push("voicemail email is off for this company");
            } else {
                let address = "";
                if (String(notify.send_to || "person") === "address") {
                    address = String(notify.address || "").trim();
                } else if (owner) {
                    address = String(owner.email || "").trim();
                }
                if (!address) {
                    result.notes.push(`no address to mail (mailbox ${mailboxExt || "unknown"})`);
                } else {
                    const when = row?.start_stamp ? new Date(row.start_stamp).toUTCString() : "just now";
                    const who = callerName ? `${callerName} (${caller})` : caller;
                    const subject = `New voicemail from ${who}${mailboxExt ? ` for extension ${mailboxExt}` : ""}`;
                    const transcriptHtml = result.transcript
                        ? `<p style="white-space:pre-wrap;border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0">${escapeHtml(result.transcript)}</p>`
                        : decision.on
                            ? `<p><i>No transcript was produced for this message.</i></p>`
                            : `<p><i>Voicemail to text is switched off for this mailbox.</i></p>`;
                    const html = [
                        `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
                        `<p>You have a new voicemail.</p>`,
                        `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${escapeHtml(who)}</td></tr>`,
                        `<tr><td style="padding:2px 12px 2px 0"><b>Received</b></td><td>${escapeHtml(when)}</td></tr>`,
                        `<tr><td style="padding:2px 12px 2px 0"><b>Length</b></td><td>${formatDuration(row?.recording_duration)}</td></tr>`,
                        mailboxExt ? `<tr><td style="padding:2px 12px 2px 0"><b>Mailbox</b></td><td>${escapeHtml(mailboxExt)}</td></tr>` : "",
                        `</table>`,
                        `<p><b>Transcript</b></p>`, transcriptHtml,
                        `<p><a href="${PORTAL_URL}/phone">Listen in the portal</a> (Phone &rsaquo; Voicemails).</p>`,
                        `<p style="color:#5A6572;font-size:13px">${escapeHtml(String(company.name || ""))} &middot; My Country Mobile</p>`,
                        `</div>`,
                    ].join("");
                    await sendMail(address, subject, html);
                    result.emailed_to = address;
                }
            }
        } catch (e) { result.notes.push(`email failed: ${String(e?.response?.data?.message || e.message).slice(0, 200)}`); }

        console.log(`voicemail-process ${callUuid}: to_text=${decision.on ? "on" : "off"} (${decision.source}) transcript=${result.transcript ? result.transcript.length + " chars" : "none"} emailed=${result.emailed_to || "no"} ${result.notes.join("; ")}`);
        return res.status(200).json({ success: true, data: result });
    }
}
exports.default = VoicemailProcessController;
