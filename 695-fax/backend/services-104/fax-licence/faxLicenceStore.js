"use strict";
/* Fax licences - the part that reads and writes the database. Thin: every
 * decision it reports is made by ./faxLicence, which has no database in it.
 *
 * Nothing is cached here. The fax row, its plan overrides and a company's held
 * licences are read when they are asked for, so an edit in the back office
 * applies to the next request - the catalogue's own cache (helpers/
 * AddonCatalogue, refreshed every 60 seconds) is not consulted for a price.
 *
 * The models are loaded when first used, not when this file is: the fax
 * controller loads this file, and it should not have to load the add-on, role
 * and billing models to send a fax.
 *
 * Installed as dist/helpers/faxLicenceStore.js by
 * server/services-104/apply-fax-licence.sh; exercised by
 * fax-licence/test/patched-*.test.cjs with stand-ins for the models.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const faxLicence = require("./faxLicence");

const model = (name) => {
    const loaded = require(`../models/${name}`);
    return loaded && loaded.default ? loaded.default : loaded;
};
const database = () => require("../config/database").sequelize;
const commonHelper = () => require("./CommonHelper").default;
const today = () => require("../utils").formatDate();
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const appError = (message, statusCode) => Object.assign(new Error(message), { statusCode });

/* How long a second "add a line" for the same company waits for the first.
   A carrier order takes a few seconds; this is a patience, not a price. */
const LINE_LOCK_WAIT_SECONDS = 20;

/* --- the catalogue row after the plan override --------------------------------- */

/** One add-on as a plan sees it, read now. Null when there is no such row. */
async function addonForPlan(addonKey, planUuid, options = {}) {
    const key = text(addonKey).toLowerCase();
    if (!key) return null;
    const entry = await model("AddonCatalogueEntry").findOne({ where: { addon_key: key }, transaction: options.transaction });
    if (!entry) return null;
    const plan = text(planUuid);
    const override = plan
        ? await model("AddonPlanOverride").findOne({ where: { addon_uuid: entry.uuid, plan_uuid: plan }, transaction: options.transaction })
        : null;
    return { entry, override };
}

/** What is known of a plan that fax depends on: whether it has a fax rate
    card (MCM_FAX_LICENCE_V2). Read now, like everything else here. */
async function planFactsFor(planUuid, options = {}) {
    const plan = text(planUuid);
    const row = plan
        ? await model("Plan").findOne({ where: { uuid: plan }, attributes: ["uuid", "fax_rate_card_uuid"], transaction: options.transaction })
        : null;
    return faxLicence.planFacts(row);
}
exports.planFactsFor = planFactsFor;

/** The fax licence's settings for a plan - `faxLicence.licenceConfig`. */
async function configForPlan(planUuid) {
    const [found, plan] = await Promise.all([addonForPlan(faxLicence.ADDON_KEY, planUuid), planFactsFor(planUuid)]);
    return found ? faxLicence.licenceConfig(found.entry, found.override, plan) : faxLicence.licenceConfig(null, null, plan);
}
exports.configForPlan = configForPlan;

/** The same, for a company: its plan is read first. */
async function configForCompany(companyUuid) {
    const company = await model("Company").findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "plan_uuid"] });
    if (!company) throw appError("Company not found.", 422);
    return configForPlan(company.plan_uuid);
}
exports.configForCompany = configForCompany;

/* --- licences held, lines using them ------------------------------------------- */

/** `{ held, consumed, spare, continuing }` for a company, read now. */
async function capacityFor(companyUuid, options = {}) {
    const [rows, lines] = await Promise.all([
        model("CompanyAddon").findAll({
            where: { company_uuid: companyUuid, addon_id: faxLicence.ADDON_KEY, status: ["ACTIVE", "CANCELLED"] },
            attributes: ["uuid", "addon_id", "qty", "status", "ends_at"],
            transaction: options.transaction,
        }),
        /* A released number carries deleted_at and is left out by the
           model itself; said here as well so the rule can be read. */
        model("DIDNumber").count({
            where: { company_uuid: companyUuid, is_fax_enabled: true, deleted_at: null },
            transaction: options.transaction,
        }),
    ]);
    return faxLicence.capacity(rows, lines, today());
}
exports.capacityFor = capacityFor;

/** The dates a line's row starts with - the same two the old purchase wrote.
    The number-renewal job looks at the second; at a monthly cost of 0 it
    charges nothing and moves the date on. */
function lineDates() {
    const { formatDate, addDays } = require("../utils");
    return { buyDate: formatDate(), renewalDate: addDays(formatDate(), 30) };
}
exports.lineDates = lineDates;

/* --- quoting -------------------------------------------------------------------- */

/** The quote for `qty` of an add-on for this company: the one code path the
 *  add-on quote, the add-on purchase and `POST /api/fax/licence` all use.
 *
 *    { ok: true, addon, quote }     `addon` in the shape the add-on code reads
 *    { ok: false, error }
 *
 *  `period` is `{ planDays, remainingDays }` from
 *  CommonHelper.calculateRemainingAndPlanDays. No tax in it. */
async function quoteForCompany(company, addonId, qty, period, options = {}) {
    const found = await addonForPlan(addonId, company && company.plan_uuid, options);
    const addon = found ? faxLicence.effectiveAddon(found.entry, found.override) : null;
    /* A deactivated add-on is unknown to a buyer, as it always was. */
    if (!addon || addon.status !== "A") return { ok: false, error: "Unknown add-on." };
    const quote = faxLicence.quote(addon, qty, {
        months: company.plan_duration,
        planDays: period.planDays,
        remainingDays: period.remainingDays,
    });
    if (!quote.ok) return { ok: false, error: quote.error };
    if (addon.id === faxLicence.ADDON_KEY) {
        /* A plan with no fax rate card cannot send, so it is not sold a
           licence: the same answer the licence itself gives. */
        if (faxLicence.planLacksFaxRates(await planFactsFor(company && company.plan_uuid, options))) {
            return { ok: false, error: faxLicence.NO_RATE_CARD };
        }
        const capacity = await capacityFor(company.uuid, options);
        const limit = faxLicence.checkLicenceLimit(capacity.held, quote.qty, addon.max_qty);
        if (!limit.ok) return { ok: false, error: limit.message };
    }
    return { ok: true, addon, quote };
}
exports.quoteForCompany = quoteForCompany;

/** What one more fax licence would cost today, without tax; null when it
    cannot be quoted - not on sale, a trial, a period that has ended, the
    limit reached. */
async function dueTodayForOne(company, period, config) {
    if (!config || !config.on_sale) return null;
    if (text(company.is_trial).toUpperCase() === "Y" || !(Number(period.remainingDays) > 0)) return null;
    const priced = await quoteForCompany(company, faxLicence.ADDON_KEY, 1, period);
    return priced.ok ? priced.quote.sub_total : null;
}
exports.dueTodayForOne = dueTodayForOne;

/** Every add-on on sale, as this company's plan sells it: what
    `GET /api/company-addon/catalogue` answers. Read now, in the catalogue's
    own order. */
async function catalogueForCompany(companyUuid) {
    const company = await model("Company").findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "plan_uuid"] });
    const entries = await model("AddonCatalogueEntry").findAll({ where: { status: "A" }, order: [["sort_order", "ASC"], ["created_at", "ASC"]] });
    const plan = text(company && company.plan_uuid);
    const overrides = plan && entries.length
        ? await model("AddonPlanOverride").findAll({ where: { plan_uuid: plan, addon_uuid: entries.map((entry) => entry.uuid) } })
        : [];
    const byAddon = {};
    for (const override of overrides) byAddon[override.addon_uuid] = override;
    const planFacts = await planFactsFor(plan);
    return entries.map((entry) => faxLicence.catalogueCard(entry, byAddon[entry.uuid] || null, planFacts)).filter(Boolean);
}
exports.catalogueForCompany = catalogueForCompany;

/* --- a paid add-on, recorded when the payment succeeds ------------------------------ */

/** An add-on as its catalogue row stands NOW, in the shape
 *  helpers/AddonCatalogue keeps its list in (faxLicence.catalogueDef) - for
 *  recording a purchase that has been paid for. Whatever the row's status: an
 *  add-on switched off since it was quoted has still been paid for. Null when
 *  there is no such row. Used by the request that made the payment (below)
 *  and by the payment webhook, so that both record from the row and neither
 *  from the minute-old copy. */
async function addonDefNow(addonId, options = {}) {
    const found = await addonForPlan(addonId, null, options);
    return found ? faxLicence.catalogueDef(found.entry) : null;
}
exports.addonDefNow = addonDefNow;

/** Records an add-on whose payment has just SUCCEEDED, in the request that
 *  made the payment - instead of waiting for a payment webhook that may be
 *  late, or may never come.
 *
 *  It writes exactly what the webhook's `buy_addon` branch writes
 *  (controllers/Stripe/PaymentController), from the same things the webhook
 *  reads: the payment intent as the payments provider returned it (its
 *  metadata, amount and payment method), the card's last four digits and
 *  brand asked of the provider, helpers/AddonCatalogue's recordShape and
 *  entitlementPatch. And it is idempotent the way the webhook is: the
 *  company's row is locked, and a `billings` row with this intent's id as
 *  `charge_token` and status Completed means it has been done - whichever of
 *  the two runs second finds that row and writes nothing.
 *
 *    { written: true, addon }      recorded here
 *    { written: false }            already recorded (the webhook was first)
 *
 *  Throws when it cannot be done faithfully - the caller logs it and leaves
 *  the webhook to do it. It does not send the webhook's notification. */
async function fulfilPaidAddon({ intent, company, userUuid }) {
    const meta = (intent && intent.metadata) || {};
    const intentId = text(intent && intent.id);
    if (!intentId || intent.status !== "succeeded") throw new Error("the payment has not succeeded");
    if (text(meta.triggered_by) !== "buy_addon") throw new Error("the payment is not an add-on purchase");
    const paymentMethodId = text(intent.payment_method && typeof intent.payment_method === "object" ? intent.payment_method.id : intent.payment_method);
    const amount = Number(intent.amount) / 100;
    if (!paymentMethodId || !Number.isFinite(amount)) throw new Error("the payment carries no payment method or no amount");
    const catalogue = require("./AddonCatalogue");
    const helper = commonHelper();
    /* The date the webhook writes: today, at midnight. */
    const day = new Date(today());
    /* The card, as the webhook asks for it. */
    const stripeDetails = await helper.getStripeDetails(company.uuid, null);
    const stripeKey = text(stripeDetails && stripeDetails.stripe_secret_key);
    if (!stripeKey) throw new Error("Stripe is not configured for this company");
    const stripeLibrary = require("stripe");
    const paymentMethod = await new (stripeLibrary.default || stripeLibrary)(stripeKey).paymentMethods.retrieve(paymentMethodId);
    if (!paymentMethod || !paymentMethod.card) throw new Error("the payment method's card could not be read");
    /* The add-on's own row, READ NOW - as the quote and the purchase read it.
       helpers/AddonCatalogue keeps a copy of the catalogue that is up to a
       minute old; an add-on the back office created or switched back on
       within that minute was quoted and charged from its row and then not
       found in the copy, so the payment was taken and nothing was recorded.
       What is written is field for field what the webhook writes
       (faxLicence.recordFor is AddonCatalogue.recordShape with the add-on
       handed in). Whatever its status is now: it was on sale when it was
       quoted, seconds ago, and it has been paid for. */
    const addonDef = await addonDefNow(meta.addon_id);
    const addonRow = faxLicence.recordFor(meta, addonDef, company.uuid, userUuid, intentId, day);
    /* No such add-on, or no quantity on the payment: the webhook would write
       the ledger row and no add-on. That is not something to do on purpose;
       it is left to the webhook, and said by the caller. */
    if (!addonRow) throw new Error("the add-on the payment names is not in the catalogue, or the payment carries no quantity");
    const Company = model("Company");
    const Billing = model("Billing");
    const tx = await database().transaction();
    try {
        const lockedCompany = await Company.findOne({ where: { uuid: company.uuid }, transaction: tx, lock: tx.LOCK.UPDATE });
        const alreadyProcessed = await Billing.findOne({ where: { charge_token: intentId, status: "Completed" }, transaction: tx, lock: tx.LOCK.UPDATE });
        if (alreadyProcessed) {
            await tx.rollback();
            return { written: false };
        }
        const createdAddon = await model("CompanyAddon").create(addonRow, { transaction: tx });
        const addonUuid = (createdAddon && createdAddon.uuid) || null;
        const patchedFeatures = catalogue.entitlementPatch(lockedCompany && lockedCompany.plan_features, addonDef);
        if (patchedFeatures) {
            await Company.update({ plan_features: patchedFeatures }, { where: { uuid: company.uuid }, transaction: tx });
        }
        let taxDetail = {};
        try {
            taxDetail = JSON.parse(meta.tax_detail || "{}");
        }
        catch (error) {
            taxDetail = {};
        }
        await Billing.create({
            bill_no: await helper.generateUniqueTimeString(),
            user_uuid: userUuid,
            company_uuid: company.uuid,
            type: "Add-on Purchase",
            mode: "Credit Card",
            desc: `Add-on: ${meta.addon_name || meta.addon_id} x ${meta.qty}`,
            amount: meta.actual_cost,
            total_amount: amount,
            payment_method_id: paymentMethodId,
            paid_date: day,
            last_four_digit: paymentMethod.card.last4,
            brand: paymentMethod.card.brand,
            status: "Completed",
            total_license: Number(meta.qty) || 0,
            purchase_detail: {
                addon_id: meta.addon_id,
                addon_uuid: addonUuid,
                qty: Number(meta.qty) || 0,
                unit_price: meta.unit_price,
                monthly_price: meta.monthly_price,
                setup_fee: meta.setup_fee,
                prorated_unit: meta.actual_cost,
                entitlement_key: meta.entitlement_key || null,
            },
            ip_address: meta.ip_address,
            user_agent: meta.user_agent,
            tax_calculation_id: meta.tax_calculation_id,
            tax_amount: meta.tax_amount,
            tax_percentage: meta.tax_percentage,
            tax_detail: taxDetail,
            charge_token: intentId,
        }, { transaction: tx });
        await tx.commit();
        return { written: true, addon: createdAddon };
    }
    catch (error) {
        await tx.rollback().catch(() => null);
        throw error;
    }
}
exports.fulfilPaidAddon = fulfilPaidAddon;

/* --- an add-on the plan includes -------------------------------------------------- */

/** Records an add-on that costs nothing on the company's plan. There is no
 *  payment, so there is no payment webhook to write the row: it is written
 *  here, the way the webhook writes it - company row locked, the add-on
 *  recorded, its switch turned on where it has one, one ledger row - and all
 *  of it or none of it.
 *
 *  The row's `unit_price` is the catalogue's price, not 0. The plan is what
 *  makes it free, and the renewal asks the plan again each period; if the
 *  company moves to a plan that does not include it, it renews at that price
 *  rather than staying free for ever. */
async function grantIncluded({ company, userUuid, addon, quote, request }) {
    if (!quote || quote.free !== true || !addon || addon.plan_state !== "INCLUDED") {
        throw appError("This add-on is not included in your plan.", 422);
    }
    if (addon.list_price === null) throw appError(faxLicence.ADDON_NO_PRICE, 422);
    const Company = model("Company");
    const CompanyAddon = model("CompanyAddon");
    const helper = commonHelper();
    const day = today();
    const billNo = await helper.generateUniqueTimeString();
    const ipAddress = await helper.getClientIp(request);
    const userAgent = (request && request.headers && request.headers["user-agent"]) || "Unknown";
    return database().transaction(async (transaction) => {
        const locked = await Company.findOne({ where: { uuid: company.uuid }, transaction, lock: transaction.LOCK.UPDATE });
        if (!locked) throw appError("Invalid company uuid!", 422);
        /* Asked again under the lock: two requests at once must not both
           take the last one. */
        if (addon.max_qty === 1) {
            const already = await CompanyAddon.count({ where: { company_uuid: company.uuid, addon_id: addon.id, status: "ACTIVE" }, transaction });
            if (already > 0) throw appError("This add-on is already on your account.", 422);
        }
        if (addon.id === faxLicence.ADDON_KEY) {
            if (faxLicence.planLacksFaxRates(await planFactsFor(locked.plan_uuid, { transaction }))) throw appError(faxLicence.NO_RATE_CARD, 422);
            const capacity = await capacityFor(company.uuid, { transaction });
            const limit = faxLicence.checkLicenceLimit(capacity.held, quote.qty, addon.max_qty);
            if (!limit.ok) throw appError(limit.message, 422);
        }
        const row = await CompanyAddon.create({
            company_uuid: company.uuid,
            user_uuid: userUuid || null,
            addon_id: addon.id,
            name: addon.name,
            qty: quote.qty,
            unit_price: addon.list_price,
            setup_fee: 0,
            per: addon.per,
            entitlement_key: addon.entitlement_key,
            status: "ACTIVE",
            starts_at: day,
            ends_at: null,
            charge_token: null,
        }, { transaction });
        const patchedFeatures = require("./AddonCatalogue").entitlementPatch(locked.plan_features, addon);
        if (patchedFeatures) {
            await Company.update({ plan_features: patchedFeatures }, { where: { uuid: company.uuid }, transaction });
        }
        await model("Billing").create({
            bill_no: billNo,
            user_uuid: userUuid || null,
            company_uuid: company.uuid,
            type: "Add-on Purchase",
            mode: null,
            desc: `Add-on: ${addon.name} x ${quote.qty} (included in the plan - no charge)`.slice(0, 250),
            amount: 0,
            total_amount: 0,
            paid_date: day,
            status: "Completed",
            total_license: quote.qty,
            purchase_detail: {
                addon_id: addon.id,
                addon_uuid: row.uuid,
                qty: quote.qty,
                unit_price: addon.list_price,
                monthly_price: 0,
                setup_fee: 0,
                prorated_unit: 0,
                entitlement_key: addon.entitlement_key || null,
                included_in_plan: true,
            },
            ip_address: ipAddress,
            user_agent: userAgent,
            tax_amount: 0,
            tax_percentage: 0,
            tax_detail: {},
            charge_token: null,
        }, { transaction });
        return row;
    });
}
exports.grantIncluded = grantIncluded;

/* --- removing a licence ------------------------------------------------------------ */

/** May this held row be cancelled? Only a `fax` row is asked anything. */
async function cancelRuleFor(row, companyUuid) {
    if (!row || text(row.addon_id).toLowerCase() !== faxLicence.ADDON_KEY) return { ok: true };
    return faxLicence.checkCancel(row, await capacityFor(companyUuid));
}
exports.cancelRuleFor = cancelRuleFor;

/* --- renewal ------------------------------------------------------------------------ */

/** The held rows as the renewal should charge them on this plan: an add-on
    the plan includes costs nothing for the period. */
async function rowsForRenewal(rows, planUuid) {
    const plan = text(planUuid);
    const list = Array.isArray(rows) ? rows : [];
    if (!plan || !list.length) return list;
    const included = await model("AddonPlanOverride").findAll({
        where: { plan_uuid: plan, state: "INCLUDED" },
        attributes: ["addon_uuid", "state"],
    });
    if (!included.length) return list;
    const entries = await model("AddonCatalogueEntry").findAll({
        where: { uuid: included.map((override) => override.addon_uuid) },
        attributes: ["uuid", "addon_key"],
    });
    const states = {};
    for (const entry of entries) states[text(entry.addon_key).toLowerCase()] = "INCLUDED";
    return faxLicence.renewalRows(list, states);
}
exports.rowsForRenewal = rowsForRenewal;

/** Turns the given switches on in companies.plan_features, under a row lock. */
async function switchOn(companyUuid, keys) {
    const wanted = (Array.isArray(keys) ? keys : []).map(text).filter(Boolean);
    if (!wanted.length) return;
    const Company = model("Company");
    const { setDeep } = require("./AddonCatalogue");
    await database().transaction(async (transaction) => {
        const locked = await Company.findOne({ where: { uuid: companyUuid }, transaction, lock: transaction.LOCK.UPDATE });
        if (!locked) return;
        let tree = locked.plan_features;
        for (const key of wanted) tree = setDeep(tree, key, true);
        await Company.update({ plan_features: tree }, { where: { uuid: companyUuid }, transaction });
    });
}
exports.switchOn = switchOn;

/* --- who may buy ---------------------------------------------------------------------- */

/** Does the caller hold a permission key? Asked the way the route guard asks
 *  (middlewares/PermissionGuard): the same tree, the same mode switch, the
 *  same answer when the check itself fails.
 *
 *  `strict` ignores the mode: it is for deciding what somebody may SEE, where
 *  "report" must not mean "everything". */
async function mayDo(auth, key, options = {}) {
    const { permissionMode, applyMode } = require("./permissionTree");
    const mode = text(process.env.FAX_PERMISSION_MODE).toLowerCase() === "report" ? "report" : permissionMode(process.env.PERMISSION_ENFORCE);
    try {
        const service = require("../services/PermissionTreeService");
        const { decision } = await (service.default || service).decide(auth, key, { isSelf: false });
        return options.strict ? decision.ok === true : applyMode(decision, mode, key).pass === true;
    }
    catch (error) {
        console.error("faxLicence: a permission could not be checked:", (error && error.message) || error);
        return options.strict ? false : mode !== "enforce";
    }
}
exports.mayDo = mayDo;

/* --- one line at a time ------------------------------------------------------------------ */

/* Inside this process: one "add a fax line" per company at a time, the next
   waiting for the one before. */
const lineQueues = new Map();
async function oneAtATime(key, work) {
    const before = lineQueues.get(key) || Promise.resolve();
    let finished;
    const mine = new Promise((resolve) => { finished = resolve; });
    const tail = before.then(() => mine);
    lineQueues.set(key, tail);
    await before;
    try {
        return await work();
    }
    finally {
        finished();
        if (lineQueues.get(key) === tail) lineQueues.delete(key);
    }
}

/* Across processes: a named lock on the database server (GET_LOCK), held on a
   connection of its own. It is not a row lock, so the company's row stays free
   for the charges that lock it. Returns how to let go of it.

   GET_LOCK answers 1 (taken), 0 (somebody else still holds it after the wait)
   or NULL (it could not be asked). 0 refuses the request. If the lock cannot
   be asked at all, one line says so and the request goes on under the
   in-process queue alone - which is the whole of the protection while
   default-api runs as one process, and is not if it is ever run as several. */
async function databaseLock(name) {
    const sequelize = database();
    let connection = null;
    let got = null;
    let unasked = "the database did not grant or refuse the lock";
    try {
        connection = await sequelize.transaction();
        const rows = await sequelize.query("SELECT GET_LOCK(:name, :wait) AS got", {
            replacements: { name, wait: LINE_LOCK_WAIT_SECONDS }, type: "SELECT", transaction: connection,
        });
        got = rows && rows[0] && rows[0].got !== null && rows[0].got !== undefined ? Number(rows[0].got) : null;
    }
    catch (error) {
        unasked = String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200);
    }
    const letGo = async () => {
        if (!connection) return;
        if (got === 1) {
            await sequelize.query("SELECT RELEASE_LOCK(:name) AS freed", { replacements: { name }, type: "SELECT", transaction: connection })
                .catch((error) => console.error(`FAX_LINE_LOCK_NOT_RELEASED lock=${name} reason=${String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200)}`));
        }
        /* Nothing was written on this connection. */
        await connection.rollback().catch(() => null);
    };
    if (got === 0) {
        await letGo();
        throw appError(faxLicence.LINE_BUSY, 503);
    }
    if (got !== 1) console.error(`FAX_LINE_LOCK_UNAVAILABLE lock=${name} reason=${unasked}`);
    return letGo;
}

/** Runs `work` while this company's "adding a fax line" lock is held, so two
 *  requests at once cannot both find the same licence spare: the second waits
 *  for the first - carrier order and all - then counts again and finds the
 *  licence taken. If the process dies, the connection closes and the lock
 *  goes with it. */
async function withLineLock(companyUuid, work) {
    const name = `mcm-fax-line:${text(companyUuid)}`;
    return oneAtATime(name, async () => {
        const letGo = await databaseLock(name);
        try {
            return await work();
        }
        finally {
            await letGo();
        }
    });
}
exports.withLineLock = withLineLock;
