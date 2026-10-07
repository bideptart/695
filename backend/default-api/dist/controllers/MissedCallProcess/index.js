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
exports.dedupe = exports.DEDUPE_WINDOW_MS = void 0;
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const notify = __importStar(require("../../helpers/personNotify"));
const PORTAL_URL = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\/+$/, "");
exports.DEDUPE_WINDOW_MS = 6 * 60 * 60 * 1000;
const DEDUPE_MAX = 5000;
/** A small in-memory "seen" set with a window. `now` is injectable for tests. */
const dedupe = (windowMs, maxSize) => {
    const seen = new Map();
    return {
        /** true when this uuid is new (and is now remembered); false inside the window. */
        first(uuid, now) {
            const t = typeof now === "number" ? now : Date.now();
            const key = String(uuid || "").trim();
            if (!key)
                return false;
            for (const [k, ts] of seen) {
                if (t - ts > windowMs)
                    seen.delete(k);
                else
                    break;
            }
            if (seen.has(key) && t - seen.get(key) <= windowMs)
                return false;
            seen.delete(key);
            seen.set(key, t);
            if (seen.size > maxSize)
                seen.delete(seen.keys().next().value);
            return true;
        },
        size() { return seen.size; },
    };
};
exports.dedupe = dedupe;
const seenCalls = (0, exports.dedupe)(exports.DEDUPE_WINDOW_MS, DEDUPE_MAX);
class MissedCallProcessController {
    static process(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const body = req.body || {};
            const companyUuid = String(body.company_uuid || "").trim();
            const callUuid = String(body.call_uuid || "").trim();
            const extension = String(body.extension || "").trim();
            const from = String(body.from || "").trim();
            const fromName = String(body.from_name || "").trim();
            const did = String(body.did || "").trim();
            const when = body.time ? new Date(body.time) : new Date();
            const whenIso = isNaN(when.getTime()) ? new Date().toISOString() : when.toISOString();
            if (!companyUuid || !callUuid || !extension) {
                return res.status(422).json({ success: false, message: "company_uuid, call_uuid and extension are required." });
            }
            if (!seenCalls.first(callUuid)) {
                console.log(`missed-call ${callUuid}: duplicate, already alerted`);
                return res.status(200).json({ success: true, data: { call_uuid: callUuid, duplicate: true } });
            }
            const result = { call_uuid: callUuid, extension, sent: "", notes: [] };
            try {
                const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "db_name", "name"] });
                if (!company || !company.db_name) {
                    result.notes.push("company not found");
                    console.log(`missed-call ${callUuid}: ext=${extension} from=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from || "unknown")} skipped: company ${companyUuid} not found`);
                    return res.status(200).json({ success: true, data: result });
                }
                const [users] = yield database_1.sequelize.query(`SELECT uuid, email, phone, first_name, last_name, notification_settings
                   FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`, { replacements: { companyUuid, ext: extension } });
                const person = Array.isArray(users) && users.length ? users[0] : null;
                if (!person) {
                    result.notes.push(`no person on extension ${extension}`);
                    console.log(`missed-call ${callUuid}: ext=${extension} from=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from || "unknown")} skipped: no person on that extension`);
                    return res.status(200).json({ success: true, data: result });
                }
                let devices = [];
                try {
                    const [rows] = yield database_1.sequelize.query(`SELECT device_token, device_type FROM devices_securities
                      WHERE user_uuid = :uuid AND device_token IS NOT NULL AND device_token <> '' ORDER BY created_at DESC LIMIT 5`, { replacements: { uuid: person.uuid } });
                    devices = Array.isArray(rows) ? rows : [];
                }
                catch (e) {
                    result.notes.push(`device lookup failed: ${e.message}`);
                }
                const choice = notify.personChoice(person.notification_settings, "missed");
                const plan = notify.deliveryPlan(choice, { email: person.email, extension, accountPhone: person.phone, hasDevice: devices.length > 0 });
                const who = fromName ? `${fromName} (${from || "unknown number"})` : (from || "an unknown number");
                const name = `${person.first_name || ""} ${person.last_name || ""}`.trim() || "there";
                const whenText = new Date(whenIso).toUTCString();
                const html = [
                    `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
                    `<p>Hi ${notify.escapeHtml(name)}, you missed a call.</p>`,
                    `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${notify.escapeHtml(who)}</td></tr>`,
                    `<tr><td style="padding:2px 12px 2px 0"><b>When</b></td><td>${notify.escapeHtml(whenText)}</td></tr>`,
                    did ? `<tr><td style="padding:2px 12px 2px 0"><b>Number called</b></td><td>${notify.escapeHtml(did)}</td></tr>` : "",
                    `<tr><td style="padding:2px 12px 2px 0"><b>Extension</b></td><td>${notify.escapeHtml(extension)}</td></tr></table>`,
                    `<p><a href="${PORTAL_URL}/phone">Call back from the portal</a> (Phone &rsaquo; Recents).</p>`,
                    `<p style="color:#5A6572;font-size:13px">${notify.escapeHtml(String(company.name || ""))} &middot; My Country Mobile</p>`,
                    `</div>`,
                ].join("");
                result.sent = yield notify.sendPersonNotification({
                    type: "missed",
                    plan,
                    to: String(person.email || "").trim(),
                    companyUuid,
                    email: { subject: `Missed call from ${who}`, html },
                    socket: notify.socketData({
                        type: "missedcall", domain: notify.tenantDomain(company.db_name), extension,
                        from: from || "unknown", name: fromName, did, time: whenIso,
                        userUuid: person.uuid, companyUuid, callId: callUuid,
                    }),
                    sms: { body: `Missed call from ${who} on ${did || "your line"} at ${whenText}. - ${String(company.name || "My Country Mobile")}` },
                    push: { title: "Missed call", body: `From ${who}`, user: { uuid: person.uuid, devices } },
                });
                if (plan.why.length)
                    result.notes.push(...plan.why);
            }
            catch (e) {
                result.notes.push(`failed: ${String((e === null || e === void 0 ? void 0 : e.message) || e).slice(0, 200)}`);
            }
            console.log(`missed-call ${callUuid}: ext=${extension} from=${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(from || "unknown")} ${result.sent || "nothing sent"}${result.notes.length ? " (" + result.notes.join("; ") + ")" : ""}`);
            return res.status(200).json({ success: true, data: result });
        });
    }
}
exports.default = MissedCallProcessController;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
