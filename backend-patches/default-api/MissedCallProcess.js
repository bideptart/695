"use strict";
/* MCM_PERSON_NOTIFY_V1 - missed-call alerts.
 *
 * POST /api/internal/missed-call   (PrivateCallAuth, switch/ingest only)
 *   { company_uuid, call_uuid, extension, from, from_name?, did?, time?, hangup_cause? }
 *
 * The CDR ingester on the switch (/opt/cdr-ingest.py) posts here once it has
 * written a call_history row that says: an INBOUND call, routed to ONE PERSON's
 * extension (X-ForwardType EXTENSION / PERSON_DEVICE), that nobody answered
 * (is_missed = 1, not a hidden ring-group child leg). Queue, department, menu
 * and campaign legs never get here - a queue keeps its own abandoned-call
 * reports, and a department ring is a group event, not a person's.
 *
 * This side reads the person's My Account > Notifications choices for
 * "Missed calls" (helpers/personNotify) and delivers: e-mail, in-app, a text to
 * the number on the page, a mobile push when a device is registered.
 *
 * ONE ALERT PER CALL. The ingester only posts on the transition INTO "inbound
 * missed to a person" (a solo insert, or a merge that first establishes it),
 * so a call's two CDR legs cannot both post. This side adds a second guard: a
 * call uuid seen in the last six hours by this process is refused with 200
 * {duplicate:true}. default-api runs two pm2 instances, so the guard here is
 * belt-and-braces, not the rule - the rule is the ingester's transition test.
 *
 * Nothing here can fail the call row: it was written before this ran.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.dedupe = exports.DEDUPE_WINDOW_MS = void 0;
const database_1 = require("../../config/database");
const Company_1 = require("../../models/Company");
const notify = require("../../helpers/personNotify");

const PORTAL_URL = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\/+$/, "");
const DEDUPE_WINDOW_MS = 6 * 60 * 60 * 1000;
exports.DEDUPE_WINDOW_MS = DEDUPE_WINDOW_MS;
const DEDUPE_MAX = 5000;

/* A small in-memory "seen" set with a window. `now` is injectable for tests. */
const makeDedupe = (windowMs, maxSize) => {
    const seen = new Map();
    return {
        /* true when this uuid is new (and is now remembered); false when it was
           already seen inside the window. */
        first(uuid, now) {
            const t = typeof now === "number" ? now : Date.now();
            const key = String(uuid || "").trim();
            if (!key) return false;
            for (const [k, ts] of seen) {
                if (t - ts > windowMs) seen.delete(k); else break;
            }
            if (seen.has(key) && t - seen.get(key) <= windowMs) return false;
            seen.delete(key);
            seen.set(key, t);
            if (seen.size > maxSize) seen.delete(seen.keys().next().value);
            return true;
        },
        size() { return seen.size; },
    };
};
exports.dedupe = makeDedupe;
const seenCalls = makeDedupe(DEDUPE_WINDOW_MS, DEDUPE_MAX);

const CompanyModel = Company_1.default || Company_1;

class MissedCallProcessController {
    static async process(req, res) {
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
            const company = await CompanyModel.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "db_name", "name"] });
            if (!company || !company.db_name) {
                result.notes.push("company not found");
                console.log(`missed-call ${callUuid}: ext=${extension} from=${from || "unknown"} skipped: company ${companyUuid} not found`);
                return res.status(200).json({ success: true, data: result });
            }
            const [users] = await database_1.sequelize.query(
                `SELECT uuid, email, phone, first_name, last_name, notification_settings
                   FROM users WHERE company_uuid = :companyUuid AND extension = :ext AND deleted_at IS NULL LIMIT 1`,
                { replacements: { companyUuid, ext: extension } });
            const person = Array.isArray(users) && users.length ? users[0] : null;
            if (!person) {
                result.notes.push(`no person on extension ${extension}`);
                console.log(`missed-call ${callUuid}: ext=${extension} from=${from || "unknown"} skipped: no person on that extension`);
                return res.status(200).json({ success: true, data: result });
            }
            let devices = [];
            try {
                const [rows] = await database_1.sequelize.query(
                    `SELECT device_token, device_type FROM devices_securities
                      WHERE user_uuid = :uuid AND device_token IS NOT NULL AND device_token <> '' ORDER BY created_at DESC LIMIT 5`,
                    { replacements: { uuid: person.uuid } });
                devices = Array.isArray(rows) ? rows : [];
            } catch (e) { result.notes.push(`device lookup failed: ${e.message}`); }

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
            result.sent = await notify.sendPersonNotification({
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
            if (plan.why.length) result.notes.push(...plan.why);
        } catch (e) {
            result.notes.push(`failed: ${String(e && e.message || e).slice(0, 200)}`);
        }
        console.log(`missed-call ${callUuid}: ext=${extension} from=${from || "unknown"} ${result.sent || "nothing sent"}${result.notes.length ? " (" + result.notes.join("; ") + ")" : ""}`);
        return res.status(200).json({ success: true, data: result });
    }
}
exports.default = MissedCallProcessController;
