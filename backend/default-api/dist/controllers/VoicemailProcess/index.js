"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
exports.voicemailToTextDecision = void 0;
/* Voicemail transcription and voicemail-to-email (5 Sep 2026; switches honoured 10 Sep 2026).
 *
 * POST /api/internal/voicemail-process   (PrivateCallAuth, switch only)
 *   { company_uuid, call_uuid, file_name, audio_base64, mime? }
 *
 * The uploader on the switch (/opt/voicemail-process.py) calls this once a
 * voicemail is stored and linked. This side has what the switch does not: the
 * company's own AI key (CommonHelper.getAiDetails decrypts it), the tenant
 * database, the mailbox owner's address and the mail service. It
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
 *
 * Source port of the dist file that has run on api2 since 5 Sep 2026
 * (backend-patches/voicemail-transcription/VoicemailProcess.js is the same
 * logic in plain JS, with its rule test beside it).
 */
const axios_1 = __importDefault(require("axios"));
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
/* MCM_PERSON_NOTIFY_V1: the mailbox owner's own Notifications choices. */
const personNotify_1 = __importStar(require("../../helpers/personNotify"));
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
    if (raw && typeof raw === "object")
        return raw;
    if (typeof raw === "string" && raw.trim()) {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : {};
        }
        catch (_a) {
            return {};
        }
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
    if (company.override === true)
        return { on: c !== "NO", source: "company rule (locked)" };
    if (p)
        return { on: p === "YES", source: "the person's own switch" };
    return { on: c !== "NO", source: c ? "company rule" : "default (nothing set)" };
};
exports.voicemailToTextDecision = voicemailToTextDecision;
const transcribe = (ai, audioBase64, mime) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    const model = String(ai.chat_model || "gemini-1.5-flash").trim();
    const key = String(ai.llm_gemini_key || "").trim();
    if (!key)
        return { text: "", reason: "no Gemini key on this company" };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
    const prompt = [
        "This is a voicemail left for a business phone line.",
        "Transcribe it word for word in the language spoken.",
        "Reply with ONLY the transcript. If there is no speech, reply with exactly: (no speech)",
    ].join("\n");
    const response = yield axios_1.default.post(url, {
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: audioBase64 } }] }],
    }, { timeout: GEMINI_TIMEOUT_MS });
    const parts = (_d = (_c = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.candidates) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.content) === null || _d === void 0 ? void 0 : _d.parts;
    const text = Array.isArray(parts) ? String(parts.map((p) => (p === null || p === void 0 ? void 0 : p.text) || "").join("")).trim() : "";
    return { text, reason: text ? "" : "empty answer from the model" };
});
const formatDuration = (seconds) => {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
class VoicemailProcessController {
    static process(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const body = req.body || {};
            const companyUuid = String(body.company_uuid || "").trim();
            const callUuid = String(body.call_uuid || "").trim();
            const audioBase64 = String(body.audio_base64 || "");
            const mime = String(body.mime || "audio/wav").trim();
            const fileName = String(body.file_name || "").trim();
            if (!companyUuid || !callUuid || !audioBase64) {
                return res.status(422).json({ success: false, message: "company_uuid, call_uuid and audio_base64 are required." });
            }
            if (audioBase64.length * 0.75 > MAX_AUDIO_BYTES) {
                return res.status(413).json({ success: false, message: "Audio too large to transcribe inline." });
            }
            const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "db_name", "name"] });
            if (!company || !company.db_name || !/^[A-Za-z0-9_]+$/.test(String(company.db_name))) {
                return res.status(404).json({ success: false, message: "Company not found." });
            }
            const dbName = String(company.db_name);
            const result = { call_uuid: callUuid, transcript: "", transcript_document: null, emailed_to: "", sent: "", to_text: null, notes: [] };
            // 1. The call row: who called, when, how long, and whose mailbox.
            let row = null;
            try {
                const [rows] = yield database_1.sequelize.query(`SELECT caller_id_number, display_caller_number, contact_name, start_stamp, recording_duration,
                        destination_number, extension, forward_type, forward_value, forward_name
                   FROM ${dbName}.call_history
                  WHERE xml_cdr_uuid = :callUuid OR b_leg_uuid = :callUuid
                  ORDER BY id DESC LIMIT 1`, { replacements: { callUuid } });
                row = Array.isArray(rows) && rows.length ? rows[0] : null;
            }
            catch (e) {
                result.notes.push(`call row lookup failed: ${e.message}`);
            }
            const caller = String((row === null || row === void 0 ? void 0 : row.display_caller_number) || (row === null || row === void 0 ? void 0 : row.caller_id_number) || "unknown number");
            const callerName = String((row === null || row === void 0 ? void 0 : row.contact_name) || "").trim();
            const mailboxExt = String((["EXTENSION", "VOICEMAIL"].includes(String((row === null || row === void 0 ? void 0 : row.forward_type) || "").toUpperCase()) && (row === null || row === void 0 ? void 0 : row.forward_value)) ||
                (row === null || row === void 0 ? void 0 : row.destination_number) || (row === null || row === void 0 ? void 0 : row.extension) || "").trim(); // the mailbox is the dialled extension; `extension` is the caller's
            // 2. The company rule and the mailbox owner (address + own switch).
            let companySettings = null;
            try {
                const [tpl] = yield database_1.sequelize.query(`SELECT settings FROM ${dbName}.user_template WHERE name = 'Company Default' LIMIT 1`);
                companySettings = Array.isArray(tpl) && tpl.length ? asObject(tpl[0].settings) : null;
            }
            catch (e) {
                result.notes.push(`company rule lookup failed: ${e.message}`);
            }
            let owner = null;
            if (mailboxExt) {
                try {
                    const [users] = yield database_1.sequelize.query(`SELECT uuid, email, phone, first_name, last_name, settings, notification_settings FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`, { replacements: { companyUuid, ext: mailboxExt } });
                    owner = Array.isArray(users) && users.length ? users[0] : null;
                }
                catch (e) {
                    result.notes.push(`mailbox owner lookup failed: ${e.message}`);
                }
            }
            const decision = (0, exports.voicemailToTextDecision)(owner ? owner.settings : null, companySettings);
            result.to_text = decision;
            // 3. Transcribe with the company's own key, when the switch says so.
            if (!decision.on) {
                result.notes.push(`voicemail to text is off for mailbox ${mailboxExt || "unknown"} (${decision.source})`);
            }
            else {
                try {
                    const ai = yield CommonHelper_1.default.getAiDetails(companyUuid);
                    if (!ai) {
                        result.notes.push("no AI settings on this company");
                    }
                    else {
                        const out = yield transcribe(ai, audioBase64, mime);
                        result.transcript = out.text;
                        if (!out.text)
                            result.notes.push(`transcription empty: ${out.reason}`);
                    }
                }
                catch (e) {
                    result.notes.push(`transcription failed: ${((_a = e === null || e === void 0 ? void 0 : e.response) === null || _a === void 0 ? void 0 : _a.status) || ""} ${String(((_d = (_c = (_b = e === null || e === void 0 ? void 0 : e.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.error) === null || _d === void 0 ? void 0 : _d.message) || e.message).slice(0, 200)}`);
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
                            end_time: formatDuration(row === null || row === void 0 ? void 0 : row.recording_duration),
                            text: result.transcript,
                            speaker: "Caller",
                            speakerDetails: { role: "caller", userName: callerName || caller },
                        }],
                };
            }
            // 4. Deliver. MCM_PERSON_NOTIFY_V1: the mailbox OWNER's own My Account >
            //    Notifications choices decide e-mail / in-app / text / mobile (a
            //    person who never saved = e-mail + in-app). The company's "Email a
            //    copy of new voicemail" rule is kept as an EXTRA recipient when it
            //    names an address; when it is off, the person's toggles alone decide.
            try {
                const notifyRule = companySettings ? companySettings.voicemail_notify : null;
                const companyOn = !!(notifyRule && notifyRule.enabled);
                const extraAddress = companyOn && String(notifyRule.send_to || "person") === "address"
                    ? String(notifyRule.address || "").trim() : "";
                const when = (row === null || row === void 0 ? void 0 : row.start_stamp) ? new Date(row.start_stamp).toUTCString() : "just now";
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
                    `<tr><td style="padding:2px 12px 2px 0"><b>Length</b></td><td>${formatDuration(row === null || row === void 0 ? void 0 : row.recording_duration)}</td></tr>`,
                    mailboxExt ? `<tr><td style="padding:2px 12px 2px 0"><b>Mailbox</b></td><td>${escapeHtml(mailboxExt)}</td></tr>` : "",
                    `</table>`,
                    `<p><b>Transcript</b></p>`, transcriptHtml,
                    `<p><a href="${PORTAL_URL}/phone">Listen in the portal</a> (Phone &rsaquo; Voicemails).</p>`,
                    `<p style="color:#5A6572;font-size:13px">${escapeHtml(String(company.name || ""))} &middot; My Country Mobile</p>`,
                    `</div>`,
                ].join("");
                const sentTo = [];
                if (!owner) {
                    result.notes.push(`no mailbox owner for extension ${mailboxExt || "unknown"}`);
                }
                else {
                    let devices = [];
                    try {
                        const [drows] = yield database_1.sequelize.query(`SELECT device_token, device_type FROM devices_securities
                          WHERE user_uuid = :uuid AND device_token IS NOT NULL AND device_token <> '' ORDER BY created_at DESC LIMIT 5`, { replacements: { uuid: owner.uuid } });
                        devices = Array.isArray(drows) ? drows : [];
                    }
                    catch (e) {
                        result.notes.push(`device lookup failed: ${e.message}`);
                    }
                    const choice = personNotify_1.personChoice(owner.notification_settings, "voicemail");
                    const plan = personNotify_1.deliveryPlan(choice, { email: owner.email, extension: mailboxExt, accountPhone: owner.phone, hasDevice: devices.length > 0 });
                    const length = formatDuration(row === null || row === void 0 ? void 0 : row.recording_duration);
                    result.sent = yield personNotify_1.sendPersonNotification({
                        type: "voicemail",
                        plan,
                        to: String(owner.email || "").trim(),
                        companyUuid,
                        email: { subject, html },
                        socket: personNotify_1.socketData({
                            type: "voicemail", domain: personNotify_1.tenantDomain(dbName), extension: mailboxExt,
                            from: caller, name: callerName, did: row === null || row === void 0 ? void 0 : row.destination_number, time: row === null || row === void 0 ? void 0 : row.start_stamp,
                            duration: row === null || row === void 0 ? void 0 : row.recording_duration, vmFile: fileName,
                            userUuid: owner.uuid, companyUuid, callId: callUuid,
                        }),
                        sms: { body: `New voicemail from ${who} for extension ${mailboxExt || "?"} (${length}). Listen: ${PORTAL_URL}/phone` },
                        push: { title: "New voicemail", body: `From ${who} (${length})`, user: { uuid: owner.uuid, devices } },
                    });
                    result.notes.push(`person's choice: ${choice.saved ? "saved" : "default"}`);
                    if (plan.why.length)
                        result.notes.push(...plan.why);
                    if (plan.email && !/FAILED|email leg reported failure/.test(result.sent))
                        sentTo.push(String(owner.email || "").trim());
                }
                if (extraAddress && !sentTo.some((a) => a.toLowerCase() === extraAddress.toLowerCase())) {
                    /* The company's copy goes the same proven way (the website's
                       mail provider), not the plain SMTP call sendMail makes, which
                       Gmail has been refusing. */
                    const copy = yield personNotify_1.sendPersonNotification({
                        type: "voicemail",
                        plan: { email: true, socket: false, sms: false, push: false, phone: "", why: [] },
                        to: extraAddress, companyUuid,
                        email: { subject, html },
                    });
                    if (/FAILED|email leg reported failure/.test(copy)) {
                        result.notes.push(`company copy address not mailed: ${copy}`);
                    }
                    else {
                        sentTo.push(extraAddress);
                        result.notes.push("company copy address mailed");
                    }
                }
                else if (!companyOn) {
                    result.notes.push("company copy is off");
                }
                result.emailed_to = sentTo.join(",");
            }
            catch (e) {
                result.notes.push(`email failed: ${String(((_f = (_e = e === null || e === void 0 ? void 0 : e.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.message) || e.message).slice(0, 200)}`);
            }
            console.log(`voicemail-process ${callUuid}: to_text=${decision.on ? "on" : "off"} (${decision.source}) transcript=${result.transcript ? result.transcript.length + " chars" : "none"} emailed=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(result.emailed_to || "no")} sent=${result.sent || "none"} ${result.notes.join("; ")}`);
            return res.status(200).json({ success: true, data: result });
        });
    }
}
exports.default = VoicemailProcessController;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
