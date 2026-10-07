"use strict";
/* admin-company-ops-104-131: the super-admin's company actions, done safely.
 *
 *   POST /api/admin/company-ops/status    ACTIVE | SUSPENDED | INACTIVE. Company-level only: users keep
 *                                         their own states (the old /company/action overwrote them all).
 *                                         Leaving ACTIVE ends the company's sessions at once.
 *                                         SUSPENDED and INACTIVE are both STORED as plan_status INACTIVE - the
 *                                         one "off" value the database, default-api, campaign-api and sms-api
 *                                         all accept; which one it was, and why, is in the audit trail.
 *   POST /api/admin/company-ops/plan      plan + seats; plan_features and the price snapshot
 *                                         (purchase_plan_detail, which renewals charge) move with the plan,
 *                                         as a real purchase does. Expiry, status and wallet are untouched.
 *   POST /api/admin/company-ops/validity  +/- days, or a date. An EXPIRED company whose new date is in the
 *                                         future is reactivated; an ACTIVE one set into the past expires.
 *   POST /api/admin/company-ops/funds     add | deduct on the wallet (companies.amount), one transaction,
 *                                         never below zero, a billing-ledger row either way.
 *   GET  /api/admin/company-ops/history/:uuid   every action above, newest first.
 * Every write records admin, reason, before and after in admin_company_actions.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompanyOpsController = exports.rules = void 0;
const joi = require("joi");
const { Op } = require("sequelize");
const Company = require("../../models/Company").default;
const Plan = require("../../models/Plan").default;
const User = require("../../models/User").default;
const Billing = require("../../models/Billing").default;
const DeviceSecurity = require("../../models/DeviceSecurityModel").default;
const CommonHelper = require("../../helpers/CommonHelper").default;

/* ---------- pure rules (unit-tested, no database) ---------- */
const DAY = 24 * 60 * 60 * 1000;
const ymd = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const parseDay = (v) => {
    if (!v) return null;
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    const d = new Date(v);
    return isNaN(d) ? null : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
const rules = {
    /** The new expiry. Extending an already-lapsed plan counts from today, so "+30 days" always means 30 usable days. */
    nextExpiry({ current, days, date, today }) {
        const t = parseDay(today) || parseDay(new Date());
        if (date) return parseDay(date);
        const cur = parseDay(current);
        const base = days > 0 ? (cur && cur > t ? cur : t) : (cur || t);
        return new Date(base.getTime() + days * DAY);
    },
    /** What the status becomes once the expiry moves. Only EXPIRED <-> ACTIVE are automatic; a suspended or
        deactivated company stays that way until an admin says otherwise. */
    statusAfterExpiry({ status, expiry, today }) {
        const t = parseDay(today) || parseDay(new Date());
        const s = String(status || "").toUpperCase();
        if (s === "EXPIRED" && expiry >= t) return "ACTIVE";
        if (s === "ACTIVE" && expiry < t) return "EXPIRED";
        return s;
    },
    /** Seats on the new plan: whole, at least 1, and within the plan's ceiling when it has one. */
    seatsProblem({ seats, plan }) {
        if (!Number.isInteger(seats) || seats < 1) return "Seats must be a whole number, at least 1.";
        const cap = Number(plan && plan.licenses);
        if (cap > 0 && seats > cap) return `This plan holds up to ${cap} seats.`;
        return null;
    },
    /** SUSPENDED is recorded as such but stored as INACTIVE (see the header). */
    storedStatus(requested) {
        return requested === "ACTIVE" ? "ACTIVE" : "INACTIVE";
    },
    /** Status changes that make sense; activating a lapsed plan is refused with the fix spelled out. */
    statusProblem({ from, to, expiry, today }) {
        const t = parseDay(today) || parseDay(new Date());
        if (String(from || "").toUpperCase() === to) return to === "ACTIVE" ? "The company is already active." : "The company is already switched off (suspended or deactivated).";
        if (to === "ACTIVE" && expiry && parseDay(expiry) < t) return `The plan expired on ${ymd(parseDay(expiry))}. Extend its validity first.`;
        return null;
    },
    ymd,
    parseDay,
};
exports.rules = rules;

/* ---------- audit ---------- */
let auditReady = false;
const ensureAudit = async () => {
    if (auditReady) return;
    await Company.sequelize.query(`create table if not exists admin_company_actions (
        id bigint unsigned not null auto_increment primary key,
        company_uuid varchar(64) not null,
        action varchar(32) not null,
        admin_uuid varchar(64) null,
        admin_email varchar(255) null,
        reason varchar(500) null,
        before_state text null,
        after_state text null,
        created_at datetime not null default current_timestamp,
        key idx_admin_company_actions_company (company_uuid, created_at)
    )`);
    auditReady = true;
};
const audit = async (req, company_uuid, action, reason, before, after, transaction) => {
    await ensureAudit();
    const a = req.auth || {};
    await Company.sequelize.query("insert into admin_company_actions (company_uuid, action, admin_uuid, admin_email, reason, before_state, after_state) values (?, ?, ?, ?, ?, ?, ?)", {
        replacements: [company_uuid, action, a.uuid || null, a.email || null, reason || null, JSON.stringify(before || {}), JSON.stringify(after || {})],
        transaction,
    });
};

const fail = (res, status, message, extra = {}) => res.status(status).json(Object.assign({ success: false, message }, extra));
const ok = (res, message, data) => res.status(200).json({ success: true, message, data });
const COMPANY_FIELDS = ["uuid", "name", "plan_uuid", "plan_status", "plan_start_date", "plan_expiration_date", "plan_duration", "licenses", "amount", "is_trial"];
const loadCompany = (uuid, transaction, lock) => Company.findOne({ where: { uuid }, attributes: COMPANY_FIELDS, transaction, lock });
const snapshot = (c) => c ? Object.fromEntries(COMPANY_FIELDS.map((k) => [k, c[k] === undefined ? null : c[k]])) : null;
const reasonField = joi.string().trim().min(3).max(500);

class CompanyOpsController {
    /* POST /status {uuid, status, reason} */
    async status(req, res) {
        const { error, value } = joi.object({
            uuid: joi.string().uuid().required(),
            status: joi.string().valid("ACTIVE", "SUSPENDED", "INACTIVE").required(),
            reason: reasonField.when("status", { is: "ACTIVE", then: joi.optional().allow("", null), otherwise: joi.required() }),
        }).validate(req.body || {});
        if (error) return fail(res, 422, error.details[0].message);
        const company = await loadCompany(value.uuid);
        if (!company) return fail(res, 404, "Company not found.");
        const stored = rules.storedStatus(value.status);
        const problem = rules.statusProblem({ from: company.plan_status, to: stored, expiry: company.plan_expiration_date });
        if (problem) return fail(res, 409, problem);
        const before = snapshot(company);
        await Company.update({ plan_status: stored }, { where: { uuid: value.uuid } });
        let signedOut = 0;
        if (stored !== "ACTIVE") {
            /* Leaving ACTIVE ends every session of the company now, not at its next request. */
            const users = await User.findAll({ where: { company_uuid: value.uuid }, attributes: ["uuid"], raw: true });
            if (users.length) signedOut = await DeviceSecurity.destroy({ where: { user_uuid: { [Op.in]: users.map((u) => u.uuid) } } });
        }
        const after = snapshot(await loadCompany(value.uuid));
        await audit(req, value.uuid, `status:${value.status}`, value.reason, before, after);
        const word = { ACTIVE: "activated", SUSPENDED: "suspended", INACTIVE: "deactivated" }[value.status];
        return ok(res, `Company ${word}.`, { company: after, sessions_ended: signedOut });
    }
    /* POST /plan {uuid, plan_uuid, licenses?, reason} */
    async plan(req, res) {
        const { error, value } = joi.object({
            uuid: joi.string().uuid().required(),
            /*MCM_PLAN_ID_V1*/
            /* A plan id is a key, not a GUID: three plans' ids are not GUIDs
               (helpers/planId). The lookup just below decides whether there
               is such a plan. */
            plan_uuid: require("../../helpers/planId").rule(joi).required(),
            licenses: joi.number().integer().optional(),
            reason: reasonField.required(),
        }).validate(req.body || {});
        if (error) return fail(res, 422, error.details[0].message);
        const company = await loadCompany(value.uuid);
        if (!company) return fail(res, 404, "Company not found.");
        const plan = await Plan.findOne({ where: { uuid: value.plan_uuid }, attributes: ["uuid", "plan_name", "status", "licenses", "features"] });
        if (!plan || String(plan.status || "A") !== "A") return fail(res, 422, "That plan is not active.");
        const seats = value.licenses === undefined ? Number(company.licenses) || 1 : value.licenses;
        const seatsProblem = rules.seatsProblem({ seats, plan });
        if (seatsProblem) return fail(res, 422, seatsProblem);
        if (company.plan_uuid === value.plan_uuid && Number(company.licenses) === seats) return fail(res, 409, "The company is already on this plan with these seats.");
        /* The price snapshot renewals charge: today's price of the new plan for these seats and the
           company's current billing cycle - what a real purchase stores. */
        let costSnapshot;
        try {
            costSnapshot = await CommonHelper.planPricing(value.plan_uuid, seats, Number(company.plan_duration) || 1, "SIGNUP");
        }
        catch (e) {
            return fail(res, 422, "The new plan's price could not be worked out, so nothing was changed.");
        }
        const before = snapshot(company);
        await Company.update({ plan_uuid: value.plan_uuid, licenses: seats, plan_features: plan.features, purchase_plan_detail: costSnapshot }, { where: { uuid: value.uuid } });
        /*MCM_NUMBERS_ROUND3_V1*/
        /* The tree is the new plan's now; the add-ons the company holds are put
           back on it (helpers/planWiringStore: keepHeldSwitches - it never
           throws, and says in the log what it could not put back). */
        await require("../../helpers/planWiringStore").keepHeldSwitches(value.uuid, "the back office's plan move");
        const after = snapshot(await loadCompany(value.uuid));
        await audit(req, value.uuid, "plan", value.reason, Object.assign({}, before, { plan_name: undefined }), Object.assign({}, after, { plan_name: plan.plan_name }));
        return ok(res, `Plan changed to ${plan.plan_name}.`, { company: after });
    }
    /* POST /validity {uuid, days | expiration_date, reason} */
    async validity(req, res) {
        const { error, value } = joi.object({
            uuid: joi.string().uuid().required(),
            days: joi.number().integer().min(-3650).max(3650).invalid(0),
            expiration_date: joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
            reason: reasonField.required(),
        }).xor("days", "expiration_date").validate(req.body || {});
        if (error) return fail(res, 422, error.details[0].message);
        const company = await loadCompany(value.uuid);
        if (!company) return fail(res, 404, "Company not found.");
        const expiry = rules.nextExpiry({ current: company.plan_expiration_date, days: value.days, date: value.expiration_date });
        if (!expiry || isNaN(expiry)) return fail(res, 422, "That date is not valid.");
        const start = rules.parseDay(company.plan_start_date);
        if (start && expiry < start) return fail(res, 422, `The plan started on ${rules.ymd(start)}; it cannot end before that.`);
        const status = rules.statusAfterExpiry({ status: company.plan_status, expiry });
        const before = snapshot(company);
        await Company.update({ plan_expiration_date: rules.ymd(expiry), plan_status: status }, { where: { uuid: value.uuid } });
        const after = snapshot(await loadCompany(value.uuid));
        await audit(req, value.uuid, "validity", value.reason, before, after);
        const note = status !== String(company.plan_status || "").toUpperCase() ? ` The company is now ${status.toLowerCase()}.` : "";
        return ok(res, `Plan now ends on ${rules.ymd(expiry)}.${note}`, { company: after });
    }
    /* POST /funds {uuid, direction, amount, reason, reference?} */
    async funds(req, res) {
        const { error, value } = joi.object({
            uuid: joi.string().uuid().required(),
            direction: joi.string().valid("add", "deduct").required(),
            amount: joi.number().precision(2).greater(0).max(100000).required(),
            reason: reasonField.required(),
            reference: joi.string().trim().max(120).allow("", null),
        }).validate(req.body || {});
        if (error) return fail(res, 422, error.details[0].message);
        const t = await Company.sequelize.transaction();
        try {
            const company = await loadCompany(value.uuid, t, t.LOCK.UPDATE);
            if (!company) { await t.rollback(); return fail(res, 404, "Company not found."); }
            const current = Number(company.amount) || 0;
            const amount = Math.round(value.amount * 100) / 100;
            const next = value.direction === "add" ? current + amount : current - amount;
            if (next < 0) { await t.rollback(); return fail(res, 422, `The wallet holds $${current.toFixed(2)}; it cannot go below zero.`); }
            const before = snapshot(company);
            await Company.update({ amount: Math.round(next * 100) / 100 }, { where: { uuid: value.uuid }, transaction: t });
            const who = (req.auth && req.auth.email) || "super-admin";
            /* Ledger values the billings ENUMs accept: an addition is recorded the way the existing admin
               add_fund records it (TOPUP / Cash); a deduction as Balance Deduct from the Account Balance.
               amount is always positive - type says which way; total_amount carries the new balance, as
               add_fund does (billings.balance is an INTEGER column and would round it). */
            await Billing.create({
                company_uuid: value.uuid,
                type: value.direction === "add" ? "TOPUP" : "Balance Deduct",
                mode: value.direction === "add" ? "Cash" : "Account Balance",
                desc: `${value.direction === "add" ? "Added" : "Deducted"} $${amount.toFixed(2)} by ${who}: ${value.reason}${value.reference ? ` (ref ${value.reference})` : ""}`,
                amount,
                total_amount: Math.round(next * 100) / 100,
                reason: String(value.reason).slice(0, 255),
                status: "Completed",
                user_agent: "SUPER_ADMIN",
            }, { transaction: t });
            await audit(req, value.uuid, `funds:${value.direction}`, value.reason, before, Object.assign({}, before, { amount: Math.round(next * 100) / 100 }), t);
            await t.commit();
            return ok(res, `${value.direction === "add" ? "Added" : "Deducted"} $${amount.toFixed(2)}. Balance $${next.toFixed(2)}.`, { balance: Math.round(next * 100) / 100 });
        }
        catch (e) {
            try { await t.rollback(); } catch (x) { }
            console.error("companyOps funds failed:", e && e.message);
            return fail(res, 500, "The balance could not be changed; nothing was written.");
        }
    }
    /* GET /history/:uuid */
    async history(req, res) {
        const uuid = String((req.params && req.params.uuid) || "");
        if (!/^[0-9a-f-]{36}$/i.test(uuid)) return fail(res, 422, "Invalid company.");
        await ensureAudit();
        const [rows] = await Company.sequelize.query("select id, action, admin_email, reason, before_state, after_state, created_at from admin_company_actions where company_uuid = ? order by id desc limit 100", { replacements: [uuid] });
        const parse = (s) => { try { return JSON.parse(s || "{}"); } catch (e) { return {}; } };
        return ok(res, "History", rows.map((r) => Object.assign({}, r, { before_state: parse(r.before_state), after_state: parse(r.after_state) })));
    }
}
exports.CompanyOpsController = CompanyOpsController;
/*MCM_PLAN_ID_CUT d27a5cc6c46b*/
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
