"use strict";
/* The back office's Stripe test / live screens.
 *
 *   POST /api/admin/stripe-modes/organisation  { uuid }                    both sets (masked), the default, counts
 *   POST /api/admin/stripe-modes/keys          { uuid, mode, account_name?, publish_key?, secret_key?, webhook_secret? }
 *                                              checks with Stripe, then saves; a field left out keeps its value
 *   POST /api/admin/stripe-modes/check         { uuid, mode }              the same checks on what is saved
 *   POST /api/admin/stripe-modes/default       { uuid, mode, scope, confirm, reason, password }
 *                                              the mode NEW companies start in
 *   POST /api/admin/stripe-modes/companies     { uuid, search?, mode?, page?, limit? }
 *   POST /api/admin/stripe-modes/preview       { company_uuids, mode }     warnings and money in flight, per company
 *   POST /api/admin/stripe-modes/switch        { company_uuids, mode, confirm, reason, password?, accept_warnings? }
 *   POST /api/admin/stripe-modes/audit         { uuid, limit? }
 *
 * All behind AdminMiddleware (mounted in routers/Admin/index.js). Anything that
 * can move a company into LIVE, or change the default, needs the
 * administrator's password again, a typed confirmation and a reason. No answer
 * carries a secret. Stripe is only READ (account, keys, webhook endpoints,
 * payments in progress).
 *
 * The decisions: helpers/stripeModes.js. The database: helpers/stripeModeStore.js.
 * Marker: MCM_STRIPE_MODES_V2.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StripeModesController = void 0;
const modes = require("../../helpers/stripeModes");
const store = require("../../helpers/stripeModeStore");

const STRIPE_API = () => String(process.env.STRIPE_API_URL || "https://api.stripe.com/v1").replace(/\/+$/, "");
const TIMEOUT_MS = 10000;
const MAX_BATCH = 25;
const WEBHOOK_EVENTS = [
    "payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.amount_capturable_updated",
    "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
    "charge.refunded", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
    "charge.dispute.funds_withdrawn", "charge.dispute.funds_reinstated",
];

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const ok = (res, message, result) => res.status(200).json({ success: true, data: { message, result } });
const refuse = (res, message, data, status = 422) => res.status(status).json(Object.assign({ success: false, message }, data ? { data } : {}));

const actorOf = (req, reason) => {
    const auth = (req && req.auth) || {};
    return {
        uuid: text(auth.uuid),
        email: text(auth.email),
        ip: text((req.headers && (req.headers["x-forwarded-for"] || "")).split(",")[0]) || text(req.ip),
        reason: text(reason),
    };
};

/** Stripe, read only. Answers { status, body, error } - status 0 when not reached. */
const stripeGet = async (key, path) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const answer = await fetch(`${STRIPE_API()}${path}`, {
            method: "GET",
            headers: { Authorization: `Bearer ${key}`, "Stripe-Version": "2024-06-20" },
            signal: controller.signal,
        });
        return { status: answer.status, body: await answer.json().catch(() => null) };
    }
    catch (error) {
        return { status: 0, body: null, error: error && error.name === "AbortError" ? "no answer within 10 seconds" : text(error && error.message) };
    }
    finally {
        clearTimeout(timer);
    }
};

/* A publishable key is checked the way Stripe.js uses it: a token request with
   no card answers "parameter_missing" for a good key, 401 for a bad one. */
const checkPublishableKey = async (key) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const answer = await fetch(`${STRIPE_API()}/tokens`, {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
            body: "",
            signal: controller.signal,
        });
        if (answer.status === 401)
            return "Stripe refused the publishable key. Copy it again from the API keys page.";
        return "";
    }
    catch (error) {
        return "";
    }
    finally {
        clearTimeout(timer);
    }
};

/**
 * Checks a set with Stripe. Answers { problems, warnings, account_id, account_name }.
 * Problems stop a save; warnings do not.
 */
const checkWithStripe = async (mode, set, webhookUrl) => {
    const problems = {};
    const warnings = [];
    const account = modes.readAccountCheck(mode, set, await stripeGet(set.secret_key, "/account"));
    if (!account.ok) {
        problems.secret_key = account.problem;
        return { problems, warnings, account_id: account.account_id || "" };
    }
    const publishable = await checkPublishableKey(set.publish_key);
    if (publishable)
        problems.publish_key = publishable;
    if (webhookUrl) {
        const endpoints = await stripeGet(set.secret_key, "/webhook_endpoints?limit=100");
        if (endpoints.status === 200 && endpoints.body && Array.isArray(endpoints.body.data)) {
            const ours = endpoints.body.data.find((endpoint) => text(endpoint.url) === webhookUrl);
            if (!ours) {
                warnings.push({ code: "webhook_missing", text: `This Stripe account has no ${mode} webhook for ${webhookUrl}. Add it in Stripe (Developers › Webhooks), then paste its signing secret here.` });
            }
            else {
                if (text(ours.status) !== "enabled")
                    warnings.push({ code: "webhook_disabled", text: "The webhook for this platform is disabled in Stripe." });
                const enabled = Array.isArray(ours.enabled_events) ? ours.enabled_events : [];
                const missing = enabled.includes("*") ? [] : WEBHOOK_EVENTS.filter((event) => !enabled.includes(event));
                if (missing.length)
                    warnings.push({ code: "webhook_events", text: `The webhook is missing ${missing.length} event${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.` });
            }
        }
        else if (endpoints.status === 403) {
            warnings.push({ code: "webhook_unreadable", text: "This key may not read webhook endpoints, so the webhook could not be checked." });
        }
    }
    return { problems, warnings, account_id: account.account_id, account_name: account.account_name };
};

/** Asks Stripe whether the company's current customer has money still moving. */
const moneyInFlight = async (companyUuid, customerId) => {
    const customer = text(customerId);
    if (!customer)
        return { ok: true, moving: [] };
    const keys = await require("../../helpers/CommonHelper").default.getStripeDetails(companyUuid);
    const secret = text(keys && keys.stripe_secret_key);
    if (!secret)
        return { ok: false, problem: "The company's current mode has no secret key, so Stripe could not be asked about payments in progress." };
    const intents = await stripeGet(secret, `/payment_intents?customer=${encodeURIComponent(customer)}&limit=20`);
    if (intents.status === 404 || (intents.status === 400 && intents.body && intents.body.error && intents.body.error.code === "resource_missing"))
        return { ok: true, moving: [] };
    if (intents.status !== 200)
        return { ok: false, problem: `Stripe could not be asked about payments in progress (${intents.status || intents.error || "no answer"}). Nothing was changed.` };
    const sessions = await stripeGet(secret, `/checkout/sessions?customer=${encodeURIComponent(customer)}&status=open&limit=10`);
    const moving = modes.inFlight({
        paymentIntents: intents.body && intents.body.data,
        sessions: sessions.status === 200 && sessions.body ? sessions.body.data : [],
    });
    return { ok: true, moving };
};

/** The password, checked again, for anything that moves companies or touches live. */
const passwordOk = async (req, password) => {
    if (!text(password))
        return false;
    try {
        const Admin = __importDefault(require("../../models/Admin/Admin")).default;
        const { validatePassword } = require("../../helpers/authHelper");
        const admin = await Admin.findOne({ where: { uuid: text(req.auth && req.auth.uuid) }, attributes: ["uuid", "password"] });
        return Boolean(admin && admin.password && (await validatePassword(String(password), admin.password)));
    }
    catch (error) {
        return false;
    }
};

const guard = async (req, { mode, confirm, reason, password, needPassword }) => {
    if (text(confirm).toUpperCase() !== mode.toUpperCase())
        return `Type ${mode.toUpperCase()} to confirm.`;
    if (text(reason).length < 10)
        return "Give a reason of at least 10 characters; it is kept in the history.";
    if (needPassword && !(await passwordOk(req, password)))
        return "Your password is needed again for this, and the one given is not right.";
    return "";
};

class StripeModesController {
    constructor() {
        for (const name of ["organisation", "keys", "check", "setDefault", "companies", "preview", "switchCompanies", "audit", "legacyStripeDetails"])
            this[name] = this[name].bind(this);
    }

    async organisation(req, res) {
        const result = await store.organisation((req.body || {}).uuid);
        return result ? ok(res, "Stripe settings", result) : refuse(res, "Website settings not found.");
    }

    async keys(req, res) {
        const body = req.body || {};
        const mode = modes.normalMode(body.mode);
        if (!mode)
            return refuse(res, "Say which keys these are: test or live.");
        const stored = await store.storedSet(body.uuid, mode);
        if (stored === null)
            return refuse(res, "Website settings not found.");
        const plan = modes.mergeSet(mode, stored, body);
        const first = Object.values(plan.problems)[0];
        if (first)
            return refuse(res, first, { problems: plan.problems });
        const org = await store.organisation(body.uuid);
        const checked = await checkWithStripe(mode, plan.next, org && org.webhook_url);
        const problem = Object.values(checked.problems)[0];
        const actor = actorOf(req, "");
        if (problem) {
            await store.audit({ org_uuid: body.uuid, action: "keys.refused", mode, account_id: checked.account_id, detail: { problems: Object.keys(checked.problems) }, admin_uuid: actor.uuid, admin_email: actor.email, client_ip: actor.ip }).catch(() => undefined);
            return refuse(res, problem, { problems: checked.problems });
        }
        const set = Object.assign({}, plan.next, {
            account_id: checked.account_id,
            account_name: text(plan.next.account_name) || checked.account_name || "",
            checked_at: new Date().toISOString(),
        });
        await store.saveSet(body.uuid, mode, set, Object.assign(actor, { changed: plan.changed }));
        console.log(`[stripe-modes] ${actor.email || actor.uuid} saved the ${mode} keys of organisation ${body.uuid} (${checked.account_id})`);
        return ok(res, `The ${mode} keys are saved.`, { organisation: await store.organisation(body.uuid), warnings: checked.warnings });
    }

    async check(req, res) {
        const body = req.body || {};
        const mode = modes.normalMode(body.mode);
        if (!mode)
            return refuse(res, "Say which keys to check: test or live.");
        const stored = await store.storedSet(body.uuid, mode);
        if (stored === null)
            return refuse(res, "Website settings not found.");
        if (!modes.setComplete(mode, stored))
            return ok(res, "Checked", { ok: false, problems: modes.mergeSet(mode, stored, {}).problems, warnings: [] });
        const org = await store.organisation(body.uuid);
        const checked = await checkWithStripe(mode, stored, org && org.webhook_url);
        return ok(res, "Checked", { ok: Object.keys(checked.problems).length === 0, problems: checked.problems, warnings: checked.warnings, account_id: checked.account_id });
    }

    async setDefault(req, res) {
        const body = req.body || {};
        const mode = modes.normalMode(body.mode);
        const scope = text(body.scope) === "all" ? "all" : "new";
        if (!mode)
            return refuse(res, "Say which mode: test or live.");
        const why = await guard(req, { mode, confirm: body.confirm, reason: body.reason, password: body.password, needPassword: true });
        if (why)
            return refuse(res, why);
        try {
            const actor = actorOf(req, body.reason);
            const result = await store.setDefault(body.uuid, mode, scope, actor);
            console.log(`[stripe-modes] ${actor.email || actor.uuid} set the default of organisation ${body.uuid} to ${mode} (${scope})`);
            return ok(res, `New companies now start in ${mode} mode.`, Object.assign({ scope, organisation: await store.organisation(body.uuid) }, result));
        }
        catch (error) {
            return refuse(res, text(error && error.message) || "The default could not be changed.");
        }
    }

    async companies(req, res) {
        const body = req.body || {};
        const result = await store.companies(body.uuid, body);
        return result ? ok(res, "Companies", result) : refuse(res, "Website settings not found.");
    }

    /** What switching these companies would mean, without changing anything. */
    async preview(req, res) {
        const body = req.body || {};
        const mode = modes.normalMode(body.mode);
        const uuids = Array.isArray(body.company_uuids) ? body.company_uuids.map(text).filter(Boolean) : [];
        if (!mode || !uuids.length)
            return refuse(res, "Say which companies and which mode.");
        if (uuids.length > MAX_BATCH)
            return refuse(res, `At most ${MAX_BATCH} companies at a time.`);
        const rows = [];
        for (const uuid of uuids) {
            const facts = await store.companyFacts(uuid, mode);
            if (!facts) {
                rows.push({ company_uuid: uuid, problem: "Company not found." });
                continue;
            }
            const flight = facts.from === mode ? { ok: true, moving: [] } : await moneyInFlight(uuid, facts.customer);
            rows.push({
                company_uuid: uuid,
                name: facts.company.name,
                from: facts.from,
                to: mode,
                unchanged: facts.from === mode,
                warnings: facts.from === mode ? [] : modes.switchWarnings(mode, facts),
                blocked: flight.ok ? modes.inFlightWords(flight.moving) : flight.problem,
                cards_now: facts.cardsNow,
                cards_after: facts.cardsInTarget,
                customer_after: facts.customerInTarget,
            });
        }
        return ok(res, "Preview", { mode, rows });
    }

    async switchCompanies(req, res) {
        const body = req.body || {};
        const mode = modes.normalMode(body.mode);
        const uuids = Array.isArray(body.company_uuids) ? Array.from(new Set(body.company_uuids.map(text).filter(Boolean))) : [];
        if (!mode || !uuids.length)
            return refuse(res, "Say which companies and which mode.");
        if (uuids.length > MAX_BATCH)
            return refuse(res, `At most ${MAX_BATCH} companies at a time.`);
        const why = await guard(req, { mode, confirm: body.confirm, reason: body.reason, password: body.password, needPassword: mode === "live" });
        if (why)
            return refuse(res, why);
        const actor = actorOf(req, body.reason);
        const results = [];
        for (const uuid of uuids) {
            try {
                const facts = await store.companyFacts(uuid, mode);
                if (!facts) {
                    results.push({ company_uuid: uuid, done: false, problem: "Company not found." });
                    continue;
                }
                if (facts.from === mode) {
                    results.push({ company_uuid: uuid, name: facts.company.name, done: false, unchanged: true });
                    continue;
                }
                const org = await store.organisation(facts.company.website_uuid);
                if (!org || !org.sets[mode].complete) {
                    results.push({ company_uuid: uuid, name: facts.company.name, done: false, problem: `The organisation has no complete ${mode} keys yet.` });
                    continue;
                }
                const warnings = modes.switchWarnings(mode, facts);
                if (warnings.some((w) => w.needsConsent) && body.accept_warnings !== true) {
                    results.push({ company_uuid: uuid, name: facts.company.name, done: false, problem: warnings.find((w) => w.needsConsent).text, needs_consent: true });
                    continue;
                }
                const flight = await moneyInFlight(uuid, facts.customer);
                if (!flight.ok || flight.moving.length) {
                    const problem = flight.ok ? modes.inFlightWords(flight.moving) : flight.problem;
                    await store.audit({ org_uuid: facts.company.website_uuid, company_uuid: uuid, action: "switch.refused", from_mode: facts.from, to_mode: mode, detail: { problem }, admin_uuid: actor.uuid, admin_email: actor.email, reason: actor.reason, client_ip: actor.ip }).catch(() => undefined);
                    results.push({ company_uuid: uuid, name: facts.company.name, done: false, problem });
                    continue;
                }
                const moved = await store.switchCompany(uuid, mode, actor);
                results.push(Object.assign({ company_uuid: uuid, name: facts.company.name, done: true, warnings }, moved));
            }
            catch (error) {
                console.error(`[stripe-modes] switching company ${uuid} failed:`, error && error.message);
                results.push({ company_uuid: uuid, done: false, problem: "It could not be switched. Nothing was changed for it." });
            }
        }
        const done = results.filter((r) => r.done).length;
        console.log(`[stripe-modes] ${actor.email || actor.uuid} switched ${done} of ${uuids.length} companies to ${mode}`);
        return ok(res, `${done} of ${uuids.length} switched to ${mode}.`, { mode, results });
    }

    /**
     * The old POST /api/admin/organisation/add-stripe-details, kept for the
     * screens that still use it: the set's mode is read from the keys' own
     * prefixes and the save goes through the same checks as /keys - so a
     * test key beside a live one, or two accounts, can no longer be saved by
     * any route.
     */
    async legacyStripeDetails(req, res) {
        const body = req.body || {};
        const mode = modes.keyFacts(body.stripe_publish_key).mode || modes.keyFacts(body.stripe_secret_key).mode;
        if (!mode)
            return refuse(res, "A publishable key starts with pk_test_ or pk_live_.", { problems: { publish_key: "A publishable key starts with pk_test_ or pk_live_." } });
        req.body = {
            uuid: body.uuid,
            mode,
            account_name: body.stripe_account_name,
            publish_key: body.stripe_publish_key,
            secret_key: body.stripe_secret_key,
            webhook_secret: body.stripe_webhook_secret,
        };
        return this.keys(req, res);
    }

    async audit(req, res) {
        const body = req.body || {};
        return ok(res, "History", { rows: await store.auditList(body.uuid, body) });
    }
}
exports.StripeModesController = StripeModesController;
exports.default = StripeModesController;
