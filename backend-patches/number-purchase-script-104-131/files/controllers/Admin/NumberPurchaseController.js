"use strict";
/* number-purchase-script-104-131 (replaces number-purchase-otp-104-131) - super-admin number buying
 * on Number Stock, through the stock script (/opt/did-inventory/stock-inventory.js --plan).
 *
 *   GET  /options                        states, default plan, per-run cap
 *   POST /request   {plan}               -> status 'previewing'; the dry run becomes the quote
 *   GET  /status/:uuid                   poll: previewing -> ready | nothing_to_buy | preview_failed
 *   POST /send-code {request_id}         the quote is emailed with a 6-digit code  -> awaiting_otp
 *   POST /resend    {request_id}         POST /verify {request_id, otp} -> running
 *   POST /cancel    {request_id}         GET /list        GET /record/:uuid
 *
 * running -> completed | partial | failed, with a purchase record PUR-<year>-<n> (NumberPurchaseRunner).
 *
 * Rules, all enforced here or in the runner:
 *   - super-admins only (admins.role = 'SA'), behind AdminMiddleware
 *   - the code goes only to APPROVER_EMAIL, is bound to one request and its quote, single use,
 *     10 minutes, HMAC-hashed at rest, 5 wrong tries lock, resend after 60 s x3, 6 emails/hour/admin
 *   - the code approves the QUOTE: its counts (never more than the plan) and its highest unit price
 *     as a ceiling; a quote older than 15 minutes must be checked again
 *   - one check or purchase at a time; a dead run is detected and its record rebuilt from the shelf
 *   - never answers 401 (the portal signs out on any 401)
 *   - the sign-in "master OTP" is never consulted */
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
exports.NumberPurchaseController = exports.rules = void 0;
const crypto = require("crypto");
const joi = require("joi");
const R = require("../../helpers/NumberPurchaseRules");
const Schema = require("../../helpers/NumberPurchaseSchema");
const Mail = require("../../helpers/NumberPurchaseMail");
const Exec = require("../../helpers/NumberPurchaseExecutor");

const APPROVER_EMAIL = Mail.APPROVER_EMAIL;
const CODE_TTL_S = 10 * 60;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 3;
const RESEND_AFTER_S = 60;
const MAX_EMAILS_PER_HOUR = 6;
const RUN_MAX_AGE_S = 40 * 60; /* longer than the runner's own timeouts */

/* ---------- pure rules (unit-tested) ---------- */
const rules = {
    newCode: () => String(crypto.randomInt(0, 1000000)).padStart(6, "0"),
    hash: (uuid, code, secret) => crypto.createHmac("sha256", String(secret)).update(`${uuid}:${code}`).digest("hex"),
    codeMatches(stored, uuid, code, secret) {
        if (!stored || !/^\d{6}$/.test(String(code || ""))) return false;
        const a = Buffer.from(String(stored), "hex"), b = Buffer.from(rules.hash(uuid, String(code), secret), "hex");
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
    mask(email) {
        const [u, d] = String(email).split("@");
        return d ? `${u.slice(0, 1)}${"*".repeat(Math.max(1, u.length - 2))}${u.length > 1 ? u.slice(-1) : ""}@${d}` : "***";
    },
    isSuperAdmin: (auth) => String((auth && auth.role) || "") === "SA",
    verifyProblem(row) {
        if (!row) return [404, "Request not found."];
        if (row.status === "locked") return [423, "Too many wrong codes. Start a new request."];
        if (row.status !== "awaiting_otp") return [409, `This request is ${String(row.status).replace(/_/g, " ")}.`];
        if (!(Number(row.expires_in_s) > 0)) return [410, "The code has expired. Send a new one."];
        return null;
    },
    resendProblem(row) {
        if (!row) return [404, "Request not found."];
        if (row.status !== "awaiting_otp") return [409, `This request is ${String(row.status).replace(/_/g, " ")}.`];
        if (Number(row.otp_sends) >= MAX_SENDS) return [429, "Code already sent 3 times. Start a new request."];
        const wait = RESEND_AFTER_S - Number(row.since_sent_s || 0);
        if (wait > 0) return [429, `Wait ${Math.ceil(wait)} s before sending again.`];
        return null;
    },
    sendCodeProblem(row) {
        if (!row) return [404, "Request not found."];
        if (row.status === "nothing_to_buy") return [409, "The carrier has nothing to sell for this plan."];
        if (row.status !== "ready") return [409, `This request is ${String(row.status).replace(/_/g, " ")}.`];
        if (Number(row.quote_age_s) > R.QUOTE_TTL_S) return [410, "The quote is older than 15 minutes. Check prices again."];
        return null;
    },
    CODE_TTL_S, MAX_ATTEMPTS, MAX_SENDS, RESEND_AFTER_S, MAX_EMAILS_PER_HOUR,
};
exports.rules = rules;

/* ---------- storage ---------- */
const db = () => require("../../models/Company").default.sequelize;
const q = (sql, params = []) => __awaiter(void 0, void 0, void 0, function* () { return (yield db().query(sql, { replacements: params }))[0]; });
const affected = (r) => Number((r && r[1] && r[1].affectedRows) || (r && r[0] && r[0].affectedRows) || 0);
const exec = (sql, params = []) => __awaiter(void 0, void 0, void 0, function* () { return affected(yield db().query(sql, { replacements: params })); });
const ensure = () => Schema.ensure(q);
const secret = () => {
    const s = process.env.JWT_SECRET;
    if (!s || String(s).length < 16) throw new Error("Server signing key missing.");
    return s;
};
const CLOCK = `timestampdiff(second, utc_timestamp(), otp_expires_at) as expires_in_s, timestampdiff(second, last_sent_at, utc_timestamp()) as since_sent_s,
    timestampdiff(second, run_finished_at, utc_timestamp()) as quote_age_s, timestampdiff(second, run_started_at, utc_timestamp()) as run_age_s,
    timestampdiff(second, created_at, utc_timestamp()) as age_s`;
const load = (uuid) => __awaiter(void 0, void 0, void 0, function* () { return (yield q(`select *, ${CLOCK} from admin_number_purchases where uuid = ? limit 1`, [uuid]))[0] || null; });
const json = (v) => { if (typeof v !== "string") return v == null ? null : v; try { return JSON.parse(v); } catch (e) { return null; } };
const publicRow = (r) => {
    if (!r) return null;
    const open = r.status === "awaiting_otp";
    return {
        uuid: r.uuid, status: r.status, quantity: r.quantity, did_type: r.did_type, admin_email: r.admin_email,
        plan: json(r.plan), approved_plan: json(r.approved_plan), quote: json(r.quote), progress: json(r.progress),
        record_no: r.record_no || null, error: r.error || null,
        approver_email: rules.mask(r.approver_email), otp_attempts: r.otp_attempts, otp_sends: r.otp_sends,
        expires_in_s: open ? Math.max(0, Number(r.expires_in_s || 0)) : 0,
        resend_in_s: open && Number(r.otp_sends) < MAX_SENDS ? Math.max(0, RESEND_AFTER_S - Number(r.since_sent_s || 0)) : null,
        quote_expires_in_s: r.status === "ready" ? Math.max(0, R.QUOTE_TTL_S - Number(r.quote_age_s || 0)) : null,
        verified_at: r.verified_at, created_at: r.created_at, run_started_at: r.run_started_at, run_finished_at: r.run_finished_at,
    };
};

/* A check or purchase whose runner is gone: a check is marked failed; a purchase gets its record
   rebuilt from the shelf rows it tagged (money may have moved, so it is never just dropped). */
const heal = (r) => __awaiter(void 0, void 0, void 0, function* () {
    if (!r || !["previewing", "running"].includes(r.status)) return r;
    const alive = Exec.isAlive(r.runner_pid) && Number(r.run_age_s || 0) < RUN_MAX_AGE_S;
    const starting = !r.runner_pid && Number(r.age_s || 0) < 60;
    if (alive || starting) return r;
    if (r.status === "previewing") {
        yield exec("update admin_number_purchases set status = 'preview_failed', error = coalesce(error, 'The price check stopped unexpectedly. Try again.'), run_finished_at = utc_timestamp() where uuid = ? and status = 'previewing'", [r.uuid]);
    }
    else if (r.run_mode !== "finalize" || !Exec.isAlive(r.runner_pid)) {
        const pid = Exec.start(r.uuid, "finalize");
        yield exec("update admin_number_purchases set run_mode = 'finalize', runner_pid = ? where uuid = ? and status = 'running'", [pid, r.uuid]);
    }
    return yield load(r.uuid);
});
const activeRun = () => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield q(`select *, ${CLOCK} from admin_number_purchases where status in ('previewing','running')`);
    for (const r of rows) { const h = yield heal(r); if (h && ["previewing", "running"].includes(h.status)) return h; }
    return null;
});
const overHourlyCap = (adminUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const [row] = yield q("select coalesce(sum(otp_sends), 0) n from admin_number_purchases where admin_uuid = ? and last_sent_at > (utc_timestamp() - interval 1 hour)", [adminUuid]);
    return Number(row.n) >= MAX_EMAILS_PER_HOUR;
});

/* ---------- the approval email ---------- */
const esc = Mail.escapeHtml;
const quoteHtml = (row, quote, code) => {
    const plan = json(row.plan) || {};
    const byBucket = (quote.buckets || []).map((b) => `<tr><td style="padding:2px 12px 2px 0">${esc(b.type === "tollfree" ? "Toll-free" : `Local · ${b.region}`)}</td><td style="text-align:right">${esc(b.buying)} of ${esc(b.asked)}</td></tr>`).join("");
    return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#101828;line-height:1.5">
<p style="margin:0 0 12px">Approve this number purchase on the super-admin portal.</p>
<p style="margin:0 0 4px;font-size:12px;color:#667085">Code</p>
<p style="margin:0 0 16px;font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>
<table style="font-size:13px;border-collapse:collapse;margin-bottom:10px">
<tr><td style="padding:2px 12px 2px 0;color:#667085">Numbers</td><td style="text-align:right;font-weight:700">${esc(quote.count)}</td></tr>
${byBucket}
<tr><td style="padding:6px 12px 2px 0;color:#667085">Setup (one-off)</td><td style="padding-top:6px;text-align:right">${R.money(quote.setup_micros)}</td></tr>
<tr><td style="padding:2px 12px 2px 0;color:#667085">Monthly (recurring)</td><td style="text-align:right">${R.money(quote.monthly_micros)}</td></tr>
<tr><td style="padding:2px 12px 2px 0;color:#667085">Carrier balance</td><td style="text-align:right">${quote.balance_micros == null ? "—" : R.money(quote.balance_micros)}</td></tr>
</table>
<p style="margin:0;font-size:12px;color:#667085">Chosen: ${esc(R.describePlan(plan))}. Requested by ${esc(row.admin_email || "super-admin")} · request ${esc(String(row.uuid).slice(0, 8))} · expires in 10 minutes. Nothing is bought above these unit prices.</p>
<p style="margin:12px 0 0;font-size:12px;color:#667085">Not you? Do not share this code. Change the super-admin password.</p>
</div>`;
};
const emailCode = (req, row, quote, code) => Mail.send((req.auth || {}).org_id, `Code ${code} - approve buying ${quote.count} number${quote.count === 1 ? "" : "s"} (${R.money(quote.setup_micros)} setup, ${R.money(quote.monthly_micros)}/month)`, quoteHtml(row, quote, code), "super_admin_purchase_otp");

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const ok = (res, message, data) => res.status(200).json({ success: true, message, data });
const own = (row, req) => row && row.admin_uuid === (req.auth || {}).uuid;

class NumberPurchaseController {
    static superAdminOnly(req, res, next) {
        if (!rules.isSuperAdmin(req.auth)) return fail(res, 403, "Only a super-admin can buy numbers.");
        return next();
    }
    options(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return ok(res, "Options", { states: R.STATES, default_plan: R.DEFAULT_PLAN, max_per_run: R.MAX_PER_RUN, approver: rules.mask(APPROVER_EMAIL) });
        });
    }
    request(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            let plan;
            try { plan = R.normalisePlan((req.body || {}).plan); }
            catch (e) { return fail(res, 422, e.message); }
            for (const k of Object.keys(req.body || {})) if (k !== "plan") return fail(res, 422, `"${k}" is not allowed.`);
            yield ensure();
            const a = req.auth || {};
            const busy = yield activeRun();
            if (busy) return fail(res, 409, busy.status === "running" ? "A purchase is running. Wait for it to finish." : "A price check is running. Wait a moment.");
            yield exec("update admin_number_purchases set status = 'superseded', otp_hash = null where admin_uuid = ? and status in ('ready','awaiting_otp','nothing_to_buy')", [a.uuid]);
            const uuid = crypto.randomUUID();
            yield exec(`insert into admin_number_purchases (uuid, org_id, admin_uuid, admin_email, quantity, country, region, did_type, status, approver_email, plan)
                values (?, ?, ?, ?, ?, 'US', null, ?, 'previewing', ?, ?)`, [uuid, a.org_id || null, a.uuid, a.email || null, R.planTotal(plan), R.planType(plan), APPROVER_EMAIL, JSON.stringify(plan)]);
            try {
                const pid = Exec.start(uuid, "dry");
                yield exec("update admin_number_purchases set runner_pid = ?, run_mode = 'dry' where uuid = ? and runner_pid is null", [pid, uuid]);
            }
            catch (e) {
                yield exec("update admin_number_purchases set status = 'preview_failed', error = ? where uuid = ?", [String(e.message).slice(0, 500), uuid]);
                return fail(res, 500, "The price check could not start.");
            }
            return ok(res, "Checking the carrier's prices…", publicRow(yield load(uuid)));
        });
    }
    status(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield ensure();
            const uuid = String((req.params || {}).uuid || "");
            if (!/^[0-9a-f-]{36}$/i.test(uuid)) return fail(res, 422, "Invalid request.");
            const row = yield heal(yield load(uuid));
            if (!row) return fail(res, 404, "Request not found.");
            return ok(res, "Status", publicRow(row));
        });
    }
    sendCode(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required() }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensure();
            const row = yield load(value.request_id);
            if (row && !own(row, req)) return fail(res, 404, "Request not found.");
            const problem = rules.sendCodeProblem(row);
            if (problem) return fail(res, problem[0], problem[1]);
            if (yield overHourlyCap(row.admin_uuid)) return fail(res, 429, "Too many codes this hour. Try again later.");
            const quote = json(row.quote);
            const code = rules.newCode();
            const n = yield exec("update admin_number_purchases set status = 'awaiting_otp', otp_hash = ?, otp_expires_at = utc_timestamp() + interval ? second, otp_sends = 1, otp_attempts = 0, last_sent_at = utc_timestamp() where uuid = ? and status = 'ready'", [rules.hash(row.uuid, code, secret()), CODE_TTL_S, row.uuid]);
            if (!n) return fail(res, 409, "This request changed. Refresh and try again.");
            try { yield emailCode(req, row, quote, code); }
            catch (e) {
                yield exec("update admin_number_purchases set status = 'cancelled', otp_hash = null, error = ? where uuid = ?", [String(e.message).slice(0, 500), row.uuid]);
                console.error("numberPurchase: code email failed:", e && e.message);
                return fail(res, 502, "The code email could not be sent, so the request was cancelled. Try again.");
            }
            return ok(res, `Code sent to ${rules.mask(APPROVER_EMAIL)}.`, publicRow(yield load(row.uuid)));
        });
    }
    resend(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required() }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensure();
            const row = yield load(value.request_id);
            if (row && !own(row, req)) return fail(res, 404, "Request not found.");
            const problem = rules.resendProblem(row);
            if (problem) return fail(res, problem[0], problem[1]);
            if (yield overHourlyCap(row.admin_uuid)) return fail(res, 429, "Too many codes this hour. Try again later.");
            const code = rules.newCode();
            const n = yield exec("update admin_number_purchases set otp_hash = ?, otp_expires_at = utc_timestamp() + interval ? second, otp_sends = otp_sends + 1, otp_attempts = 0, last_sent_at = utc_timestamp() where uuid = ? and status = 'awaiting_otp' and otp_sends < ? and timestampdiff(second, last_sent_at, utc_timestamp()) >= ?", [rules.hash(row.uuid, code, secret()), CODE_TTL_S, row.uuid, MAX_SENDS, RESEND_AFTER_S]);
            if (!n) return fail(res, 409, "This request changed. Refresh and try again.");
            try { yield emailCode(req, row, json(row.quote), code); }
            catch (e) { console.error("numberPurchase: resend failed:", e && e.message); return fail(res, 502, "The code email could not be sent. Try again in a minute."); }
            return ok(res, `New code sent to ${rules.mask(APPROVER_EMAIL)}. Earlier codes no longer work.`, publicRow(yield load(row.uuid)));
        });
    }
    verify(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required(), otp: joi.string().trim().pattern(/^\d{6}$/).required().messages({ "string.pattern.base": "Enter the 6-digit code." }) }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensure();
            const row = yield load(value.request_id);
            if (row && !own(row, req)) return fail(res, 404, "Request not found.");
            const problem = rules.verifyProblem(row);
            if (problem) {
                if (problem[0] === 410) yield exec("update admin_number_purchases set status = 'expired', otp_hash = null where uuid = ? and status = 'awaiting_otp'", [row.uuid]);
                return fail(res, problem[0], problem[1]);
            }
            if (!rules.codeMatches(row.otp_hash, row.uuid, value.otp, secret())) {
                const attempts = Number(row.otp_attempts) + 1, locked = attempts >= MAX_ATTEMPTS;
                yield exec(`update admin_number_purchases set otp_attempts = otp_attempts + 1${locked ? ", status = 'locked', otp_hash = null" : ""} where uuid = ? and status = 'awaiting_otp'`, [row.uuid]);
                return fail(res, locked ? 423 : 422, locked ? "Too many wrong codes. This request is locked; start a new one." : `Wrong code. ${MAX_ATTEMPTS - attempts} ${MAX_ATTEMPTS - attempts === 1 ? "try" : "tries"} left.`);
            }
            const busy = yield activeRun();
            if (busy) return fail(res, 409, "Another purchase is running. Wait for it to finish; this code stays valid until it expires.");
            const approved = R.approvedFromQuote(json(row.quote));
            /* single use: only one caller moves it out of awaiting_otp, and only with this code */
            const won = yield exec("update admin_number_purchases set status = 'running', otp_hash = null, verified_at = utc_timestamp(), approved_plan = ?, max_unit_setup = ?, max_unit_monthly = ?, runner_pid = null, run_mode = 'apply', run_started_at = null, run_finished_at = null, progress = null where uuid = ? and status = 'awaiting_otp' and otp_hash = ? and otp_expires_at > utc_timestamp()", [JSON.stringify(approved.plan), approved.max_unit_setup, approved.max_unit_monthly, row.uuid, row.otp_hash]);
            if (!won) return fail(res, 409, "This code was already used or has expired.");
            try {
                const pid = Exec.start(row.uuid, "apply");
                yield exec("update admin_number_purchases set runner_pid = ? where uuid = ? and runner_pid is null", [pid, row.uuid]);
            }
            catch (e) {
                yield exec("update admin_number_purchases set status = 'failed', error = ? where uuid = ? and status = 'running'", [`The purchase could not start: ${String(e.message).slice(0, 400)}`, row.uuid]);
                return fail(res, 500, "Verified, but the purchase could not start. Nothing was bought.");
            }
            return ok(res, `Verified. Buying ${approved.count} number${approved.count === 1 ? "" : "s"}…`, publicRow(yield load(row.uuid)));
        });
    }
    cancel(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = joi.object({ request_id: joi.string().uuid().required() }).validate(req.body || {});
            if (error) return fail(res, 422, error.details[0].message);
            yield ensure();
            const n = yield exec("update admin_number_purchases set status = 'cancelled', otp_hash = null where uuid = ? and admin_uuid = ? and status in ('ready','awaiting_otp','nothing_to_buy','previewing')", [value.request_id, (req.auth || {}).uuid]);
            if (!n) return fail(res, 409, "Nothing to cancel.");
            return ok(res, "Request cancelled.", publicRow(yield load(value.request_id)));
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield ensure();
            yield activeRun(); /* heals dead runs before listing */
            const rows = yield q(`select *, ${CLOCK} from admin_number_purchases order by id desc limit 20`);
            return ok(res, "Purchases", rows.map(publicRow));
        });
    }
    record(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield ensure();
            const id = String((req.params || {}).uuid || "");
            if (!/^([0-9a-f-]{36}|PUR-\d{4}-\d{6})$/i.test(id)) return fail(res, 422, "Invalid record.");
            const rec = (yield q("select * from number_purchase_records where request_uuid = ? or record_no = ? limit 1", [id, id]))[0];
            if (!rec) return fail(res, 404, "No purchase record yet.");
            const lines = yield q("select line_no, outcome, did_number, did_type, region, area_code, area_name, setup_micros, monthly_micros, didww_order_id, note from number_purchase_record_lines where record_id = ? order by line_no", [rec.id]);
            const out = Object.assign({}, rec, { plan: json(rec.plan) });
            delete out.id;
            return ok(res, "Record", { record: out, lines });
        });
    }
}
exports.NumberPurchaseController = NumberPurchaseController;
