"use strict";
/* number-purchase-otp-104-131 - super-admin "Buy numbers" on Number Stock, approved by an emailed code.
 *
 * Flow:  POST /request  {quantity, country, region?, did_type}  -> a request + a 6-digit code emailed to
 *                                                                  APPROVER_EMAIL (fixed here, never taken
 *                                                                  from the client)
 *        POST /verify   {request_id, otp}                       -> verified, then handed to the purchase
 *                                                                  step (helpers/NumberPurchaseExecutor.js)
 *        POST /resend   {request_id}   POST /cancel {request_id}   GET /list
 *
 * Rules (all enforced here, not in the page):
 *   - super-admins only (admins.role = 'SA'); the route is also behind AdminMiddleware (valid login token)
 *   - the code is bound to one request and its exact parameters, single use, 10-minute life
 *   - stored only as HMAC-SHA256(JWT_SECRET, request uuid + code); compared in constant time
 *   - 5 wrong codes lock the request; resend after 60 s, at most 3 sends; at most 6 code emails per
 *     admin per hour; a new request supersedes the admin's older unverified ones
 *   - the sign-in "master OTP" is never consulted
 *   - if the code email cannot be sent, the request is cancelled - nothing proceeds without it
 *   - verify is an atomic UPDATE ... WHERE status = 'awaiting_otp', so two submits cannot both pass
 *   - every step is kept in admin_number_purchases (no code, only its hash while it is live)
 *   - a wrong code answers 422, never 401: the portal reads any 401 as an expired login and signs out */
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
exports.NumberPurchaseController = exports.rules = exports.APPROVER_EMAIL = void 0;
const crypto = require("crypto");
const joi = require("joi");
const axios = require("axios");

const APPROVER_EMAIL = "admin@ucaas.co.in";
exports.APPROVER_EMAIL = APPROVER_EMAIL;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 3;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_EMAILS_PER_HOUR = 6;
const QTY = { min: 1, max: 50, default: 5 };

/* ---------- pure rules (unit-tested, no database) ---------- */
const rules = {
    newCode() {
        return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    },
    hash(requestUuid, code, secret) {
        return crypto.createHmac("sha256", String(secret || "")).update(`${requestUuid}:${code}`).digest("hex");
    },
    codeMatches(stored, requestUuid, code, secret) {
        if (!stored || !/^\d{6}$/.test(String(code || ""))) return false;
        const a = Buffer.from(String(stored), "hex");
        const b = Buffer.from(rules.hash(requestUuid, String(code), secret), "hex");
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
    mask(email) {
        const [user, domain] = String(email).split("@");
        if (!domain) return "***";
        return `${user.slice(0, 1)}${"*".repeat(Math.max(1, user.length - 2))}${user.length > 1 ? user.slice(-1) : ""}@${domain}`;
    },
    /** Why a code cannot be checked right now, or null. */
    /* Times come from the database clock (expires_in_s, since_sent_s), never parsed here. */
    verifyProblem(row) {
        if (!row) return [404, "Request not found."];
        if (row.status === "locked") return [423, "Too many wrong codes. Start a new request."];
        if (row.status !== "awaiting_otp") return [409, `This request is ${String(row.status).replace(/_/g, " ")}.`];
        if (row.expires_in_s === null || row.expires_in_s === undefined || Number(row.expires_in_s) <= 0) return [410, "The code has expired. Send a new one."];
        return null;
    },
    resendProblem(row) {
        if (!row) return [404, "Request not found."];
        if (row.status !== "awaiting_otp") return [409, `This request is ${String(row.status).replace(/_/g, " ")}.`];
        if (Number(row.otp_sends) >= MAX_SENDS) return [429, "Code already sent 3 times. Start a new request."];
        const wait = RESEND_AFTER_MS / 1000 - Number(row.since_sent_s || 0);
        if (wait > 0) return [429, `Wait ${Math.ceil(wait)} s before sending again.`];
        return null;
    },
    isSuperAdmin(auth) {
        return String((auth && auth.role) || "") === "SA";
    },
    CODE_TTL_MS, MAX_ATTEMPTS, MAX_SENDS, RESEND_AFTER_MS, MAX_EMAILS_PER_HOUR, QTY,
};
exports.rules = rules;

/* ---------- storage ---------- */
const db = () => require("../../models/Company").default.sequelize;
let tableReady = false;
const ensureTable = () => __awaiter(void 0, void 0, void 0, function* () {
    if (tableReady) return;
    yield db().query(`create table if not exists admin_number_purchases (
        id bigint unsigned not null auto_increment primary key,
        uuid varchar(36) not null unique,
        org_id varchar(36) null,
        admin_uuid varchar(36) not null,
        admin_email varchar(255) null,
        quantity int not null,
        country varchar(8) not null,
        region varchar(100) null,
        did_type varchar(16) not null,
        status varchar(24) not null,
        otp_hash char(64) null,
        otp_expires_at datetime null,
        otp_attempts int not null default 0,
        otp_sends int not null default 0,
        last_sent_at datetime null,
        approver_email varchar(255) not null,
        verified_at datetime null,
        result json null,
        error varchar(500) null,
        created_at datetime not null default current_timestamp,
        updated_at datetime not null default current_timestamp on update current_timestamp,
        key idx_anp_admin (admin_uuid, created_at),
        key idx_anp_status (status)
    )`);
    tableReady = true;
});
const CLOCK = "timestampdiff(second, utc_timestamp(), otp_expires_at) as expires_in_s, timestampdiff(second, last_sent_at, utc_timestamp()) as since_sent_s";
const PUBLIC = "uuid, quantity, country, region, did_type, status, approver_email, admin_email, otp_attempts, otp_sends, verified_at, result, error, created_at, updated_at, expires_in_s, since_sent_s";
const load = (uuid) => __awaiter(void 0, void 0, void 0, function* () {
    const [rows] = yield db().query(`select id, otp_hash, admin_uuid, uuid, quantity, country, region, did_type, status, approver_email, admin_email, otp_attempts, otp_sends, verified_at, result, error, created_at, updated_at, ${CLOCK} from admin_number_purchases where uuid = ? limit 1`, { replacements: [uuid] });
    return rows[0] || null;
});
/* rows changed by a raw UPDATE, whichever shape the driver hands back */
const affected = (r) => Number((r && r[1] && r[1].affectedRows) || (r && r[0] && r[0].affectedRows) || 0);
const secret = () => {
    const s = process.env.JWT_SECRET;
    if (!s || String(s).length < 16) throw new Error("Server signing key missing.");
    return s;
};
const publicRow = (r) => {
    if (!r) return null;
    const out = {};
    PUBLIC.split(",").map((k) => k.trim()).forEach((k) => { out[k] = r[k]; });
    if (typeof out.result === "string") { try { out.result = JSON.parse(out.result); } catch (e) { } }
    out.expires_in_s = out.status === "awaiting_otp" ? Math.max(0, Number(out.expires_in_s || 0)) : 0;
    out.resend_in_s = out.status === "awaiting_otp" && Number(out.otp_sends) < MAX_SENDS ? Math.max(0, Math.ceil(RESEND_AFTER_MS / 1000 - Number(out.since_sent_s || 0))) : null;
    delete out.since_sent_s;
    out.approver_email = rules.mask(out.approver_email);
    return out;
};

/* ---------- the code email: the same channel and organisation mail settings the sign-in code uses ---------- */
const escapeHtml = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PLACE = { US: "United States", CA: "Canada" };
const describe = (r) => `${r.quantity} ${r.did_type === "tollfree" ? "toll-free" : "local"} number${Number(r.quantity) === 1 ? "" : "s"} · ${r.region ? `${r.region}, ` : ""}${PLACE[r.country] || r.country}`;
const sendCode = (req, row, code) => __awaiter(void 0, void 0, void 0, function* () {
    const orgId = req.auth && req.auth.org_id;
    if (!orgId) throw new Error("Organisation header missing.");
    const Organisation = require("../../models/Admin/Organisation").default;
    const CommonHelper = require("../../helpers/CommonHelper").default;
    const org = yield Organisation.findOne({ where: { uuid: orgId }, attributes: ["email_provider", "sendgrid_api_key", "username", "password", "sender_email", "no_reply_email"], raw: true });
    if (!org) throw new Error("Organisation not found.");
    const provider = org.email_provider === "SMTP" ? "SMTP" : "SENDGRID";
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#101828;line-height:1.5">
<p style="margin:0 0 12px">Approve this number purchase on the super-admin portal.</p>
<p style="margin:0 0 4px;font-size:12px;color:#667085">Code</p>
<p style="margin:0 0 16px;font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>
<table style="font-size:13px;border-collapse:collapse">
<tr><td style="padding:2px 12px 2px 0;color:#667085">Buying</td><td>${escapeHtml(describe(row))}</td></tr>
<tr><td style="padding:2px 12px 2px 0;color:#667085">Requested by</td><td>${escapeHtml(row.admin_email || "super-admin")}</td></tr>
<tr><td style="padding:2px 12px 2px 0;color:#667085">Request</td><td>${escapeHtml(String(row.uuid).slice(0, 8))}</td></tr>
<tr><td style="padding:2px 12px 2px 0;color:#667085">Expires</td><td>in 10 minutes</td></tr>
</table>
<p style="margin:16px 0 0;font-size:12px;color:#667085">Not you? Do not share this code. Change the super-admin password.</p>
</div>`;
    const payload = {
        notification_payload: {
            type: "super_admin_purchase_otp",
            email_notification: {
                service_type: provider,
                data: {
                    to: APPROVER_EMAIL,
                    subject: `Code ${code} - approve buying ${row.quantity} number${Number(row.quantity) === 1 ? "" : "s"}`,
                    body: html,
                    template_folder: "UCAAS",
                    smtp_details: { username: org.username || null, password: org.password ? yield CommonHelper.decrypt(org.password) : null, sender_email: org.sender_email || null, no_reply_email: org.no_reply_email || null },
                    sendgrid_details: { sendgrid_api_key: org.sendgrid_api_key ? yield CommonHelper.decrypt(org.sendgrid_api_key) : null, sender_email: org.sender_email || null, no_reply_email: org.no_reply_email || null },
                },
            },
        },
        notification_settings: { super_admin_purchase_otp: { email: true, socket: false, sms: false, push: false } },
    };
    const res = yield axios.post(`http://127.0.0.1:${process.env.NOTIFICATION_PORT || 3002}/api/v1/notification/send`, payload, { timeout: 30000 });
    /* notification-api answers 200 even when the channel failed; the email entry carries the provider status. */
    const body = res && res.data;
    const list = (body && body.data && body.data.result) || (body && body.result) || [];
    const email = Array.isArray(list) ? list.find((x) => x && x.channel === "email") : null;
    const status = String((email && email.result && email.result.status) || "");
    if (!/^2\d\d$/.test(status)) throw new Error(`Email not accepted by the mail provider${status ? ` (${status})` : ""}.`);
});

/* code emails this admin was sent in the last hour, across all requests */
const overHourlyCap = (adminUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const [[recent]] = yield db().query("select coalesce(sum(otp_sends), 0) n from admin_number_purchases where admin_uuid = ? and last_sent_at > (utc_timestamp() - interval 1 hour)", { replacements: [adminUuid] });
    return Number(recent.n) >= MAX_EMAILS_PER_HOUR;
});
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const ok = (res, message, data) => res.status(200).json({ success: true, message, data });

class NumberPurchaseController {
    /* router-level guard: super-admins only */
    static superAdminOnly(req, res, next) {
        if (!rules.isSuperAdmin(req.auth)) return fail(res, 403, "Only a super-admin can buy numbers.");
        return next();
    }
    request(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({
                quantity: joi.number().integer().min(QTY.min).max(QTY.max).default(QTY.default),
                country: joi.string().valid("US", "CA").default("US"),
                region: joi.string().trim().max(100).allow("", null),
                did_type: joi.string().valid("local", "tollfree").default("local"),
            }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensureTable();
            const a = req.auth || {};
            if (yield overHourlyCap(a.uuid)) return fail(res, 429, "Too many codes this hour. Try again later.");
            /* one open request per admin: older unverified ones stop working */
            yield db().query("update admin_number_purchases set status = 'superseded', otp_hash = null where admin_uuid = ? and status = 'awaiting_otp'", { replacements: [a.uuid] });
            const uuid = crypto.randomUUID();
            const code = rules.newCode();
            const row = { uuid, quantity: value.quantity, country: value.country, region: value.region || null, did_type: value.did_type, admin_email: a.email || null };
            yield db().query(`insert into admin_number_purchases (uuid, org_id, admin_uuid, admin_email, quantity, country, region, did_type, status, otp_hash, otp_expires_at, otp_sends, last_sent_at, approver_email)
                values (?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_otp', ?, utc_timestamp() + interval ? second, 1, utc_timestamp(), ?)`, {
                replacements: [uuid, a.org_id || null, a.uuid, a.email || null, row.quantity, row.country, row.region, row.did_type, rules.hash(uuid, code, secret()), CODE_TTL_MS / 1000, APPROVER_EMAIL],
            });
            try {
                yield sendCode(req, row, code);
            }
            catch (e) {
                yield db().query("update admin_number_purchases set status = 'cancelled', otp_hash = null, error = ? where uuid = ?", { replacements: [String((e && e.message) || "send failed").slice(0, 500), uuid] });
                console.error("numberPurchase: code email failed:", e && e.message);
                return fail(res, 502, "The code email could not be sent, so nothing was requested. Try again.");
            }
            return ok(res, `Code sent to ${rules.mask(APPROVER_EMAIL)}.`, publicRow(yield load(uuid)));
        });
    }
    resend(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required() }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensureTable();
            const row = yield load(value.request_id);
            if (row && row.admin_uuid !== (req.auth || {}).uuid) return fail(res, 404, "Request not found.");
            const problem = rules.resendProblem(row);
            if (problem) return fail(res, problem[0], problem[1]);
            if (yield overHourlyCap(row.admin_uuid)) return fail(res, 429, "Too many codes this hour. Try again later.");
            const code = rules.newCode();
            const upd = yield db().query("update admin_number_purchases set otp_hash = ?, otp_expires_at = utc_timestamp() + interval ? second, otp_sends = otp_sends + 1, otp_attempts = 0, last_sent_at = utc_timestamp() where uuid = ? and status = 'awaiting_otp' and otp_sends < ? and timestampdiff(second, last_sent_at, utc_timestamp()) >= ?", {
                replacements: [rules.hash(row.uuid, code, secret()), CODE_TTL_MS / 1000, row.uuid, MAX_SENDS, RESEND_AFTER_MS / 1000],
            });
            if (!affected(upd)) return fail(res, 409, "This request changed. Refresh and try again.");
            try {
                yield sendCode(req, row, code);
            }
            catch (e) {
                console.error("numberPurchase: resend failed:", e && e.message);
                return fail(res, 502, "The code email could not be sent. Try again in a minute.");
            }
            return ok(res, `New code sent to ${rules.mask(APPROVER_EMAIL)}. Earlier codes no longer work.`, publicRow(yield load(row.uuid)));
        });
    }
    verify(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required(), otp: joi.string().trim().pattern(/^\d{6}$/).required().messages({ "string.pattern.base": "Enter the 6-digit code." }) }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensureTable();
            const row = yield load(value.request_id);
            if (row && row.admin_uuid !== (req.auth || {}).uuid) return fail(res, 404, "Request not found.");
            const problem = rules.verifyProblem(row);
            if (problem) {
                if (problem[0] === 410) yield db().query("update admin_number_purchases set status = 'expired', otp_hash = null where uuid = ? and status = 'awaiting_otp'", { replacements: [row.uuid] });
                return fail(res, problem[0], problem[1]);
            }
            if (!rules.codeMatches(row.otp_hash, row.uuid, value.otp, secret())) {
                const attempts = Number(row.otp_attempts) + 1;
                const locked = attempts >= MAX_ATTEMPTS;
                yield db().query(`update admin_number_purchases set otp_attempts = otp_attempts + 1${locked ? ", status = 'locked', otp_hash = null" : ""} where uuid = ? and status = 'awaiting_otp'`, { replacements: [row.uuid] });
                return fail(res, locked ? 423 : 422, locked ? "Too many wrong codes. This request is locked; start a new one." : `Wrong code. ${MAX_ATTEMPTS - attempts} ${MAX_ATTEMPTS - attempts === 1 ? "try" : "tries"} left.`);
            }
            /* single use: only one caller can move it out of awaiting_otp */
            const won = yield db().query("update admin_number_purchases set status = 'verified', otp_hash = null, verified_at = utc_timestamp() where uuid = ? and status = 'awaiting_otp' and otp_hash = ? and otp_expires_at > utc_timestamp()", { replacements: [row.uuid, row.otp_hash] });
            if (!affected(won)) return fail(res, 409, "This code was already used or has expired.");
            let outcome;
            try {
                outcome = yield require("../../helpers/NumberPurchaseExecutor").execute(Object.assign({}, publicRow(row), { uuid: row.uuid, org_id: (req.auth || {}).org_id }));
            }
            catch (e) {
                outcome = { status: "failed", error: String((e && e.message) || "Purchase step failed.").slice(0, 500) };
            }
            const status = ["queued", "completed", "failed"].includes(outcome && outcome.status) ? outcome.status : "failed";
            yield db().query("update admin_number_purchases set status = ?, result = ?, error = ? where uuid = ?", {
                replacements: [status, JSON.stringify((outcome && outcome.result) || null), (outcome && outcome.error) || null, row.uuid],
            });
            const msg = status === "queued" ? "Verified. The request is queued for purchase." : status === "completed" ? "Verified. Numbers bought." : "Verified, but the purchase failed.";
            return ok(res, msg, publicRow(yield load(row.uuid)));
        });
    }
    cancel(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required() }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensureTable();
            const upd = yield db().query("update admin_number_purchases set status = 'cancelled', otp_hash = null where uuid = ? and admin_uuid = ? and status = 'awaiting_otp'", { replacements: [value.request_id, (req.auth || {}).uuid] });
            if (!affected(upd)) return fail(res, 409, "Nothing to cancel.");
            return ok(res, "Request cancelled.", publicRow(yield load(value.request_id)));
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield ensureTable();
            const [rows] = yield db().query(`select uuid, quantity, country, region, did_type, status, approver_email, admin_email, otp_attempts, otp_sends, verified_at, result, error, created_at, updated_at, ${CLOCK} from admin_number_purchases order by id desc limit 20`);
            return ok(res, "Purchases", rows.map(publicRow));
        });
    }
}
exports.NumberPurchaseController = NumberPurchaseController;
