"use strict";
/* Fax as a licensed add-on - the decisions, with no database and no network in
 * them. docs/FAX-LICENCE-MODEL.md is the specification; the field names are
 * the ones written there.
 *
 * NOT ONE FIGURE IS DECIDED HERE. A price, a one-off fee, the pages a line
 * includes, the most pages in one fax, the most licences a company may hold:
 * each is a column or a `grants` key of the `fax` row in `addon_catalogue`,
 * after the company's plan override in `addon_plan_overrides`, and is edited in
 * the provider's back office. What is missing there is `null` here - "not set"
 * - and a licence with no row, or no price, is not on sale. Nothing below
 * falls back to a number of its own.
 *
 * The same rules about plan overrides apply to every add-on, not only to fax:
 *
 *   NOT_AVAILABLE   cannot be bought on that plan
 *   ADD_ON          sold; at `override_price` when one is set, else at the
 *                   catalogue's price
 *   INCLUDED        costs nothing on that plan - no price, no one-off fee, no
 *                   payment. `max_qty` still applies
 *
 * Installed as dist/helpers/faxLicence.js by
 * server/services-104/apply-fax-licence.sh; tested by fax-licence/test/.
 */
Object.defineProperty(exports, "__esModule", { value: true });

exports.ADDON_KEY = "fax";

/* The sentences. Wording only - none of them carries a figure of its own. */
exports.NOT_ON_SALE = "Fax licences are not on sale.";
exports.NOT_ON_PLAN = "Fax licences are not available on your plan.";
/* MCM_FAX_LICENCE_V2 - a plan with no fax rate card cannot send a fax (there is
   nothing to price a page by), so it is not sold a licence either. */
exports.NO_RATE_CARD = "Fax is not available on your plan yet.";
exports.NO_RATE_CARD_SEND = "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected.";
exports.NO_PRICE = "Fax licences have no price yet.";
exports.NO_SPARE = "No fax licence is spare.";
exports.RETIRED = "Fax lines are added with a fax licence. Buy a licence, then add the line.";
exports.RELEASE_FIRST = "Release a fax line first.";
exports.ADDON_NOT_SOLD_HERE = "This add-on cannot be bought here.";
exports.ADDON_NOT_ON_PLAN = "This add-on is not available on your plan.";
exports.CARD_NOT_ON_PLAN = "Not available on your plan.";
exports.ADDON_NO_PRICE = "This add-on has no usable price on your plan.";
exports.NOTHING_TO_CHARGE = "Nothing left to charge for this period.";
exports.ALLOWANCE_UNAVAILABLE = "The fax was not sent: this line's included pages could not be checked. Nothing was charged. Please try again in a moment.";
exports.LINE_BUSY = "Another fax line is being added for this account. Please try again in a moment.";
exports.LINE_NOT_ON_ACCOUNT = "That fax line is not on this account.";
exports.NOT_A_FAX_LINE = "That number is not a fax line.";
exports.NOT_A_CALL_NUMBER = "A fax line is assigned from its own action, not as a call number.";

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const oneLine = (value) => text(value).replace(/\s+/g, " ").slice(0, 240);
const ok = Object.freeze({ ok: true });
const refuse = (message, status = 422) => ({ ok: false, message, status });

/** A number that was really given: not null, not "", not a boolean, finite. */
const given = (value) => {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
/** A whole number of zero or more, or null. */
const whole = (value) => {
    const parsed = given(value);
    return parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
};
/** A whole number of one or more, or null. */
const positiveWhole = (value) => {
    const parsed = whole(value);
    return parsed !== null && parsed > 0 ? parsed : null;
};
const money2 = (value) => Number(Number(value).toFixed(2));
const asObject = (value) => {
    if (typeof value === "string") {
        try { return asObject(JSON.parse(value)); } catch (error) { return {}; }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
};
const plain = (row) => (row && typeof row.get === "function" ? row.get({ plain: true }) : row);

/* --- the catalogue row after the plan override ------------------------------- */

const STATES = new Set(["INCLUDED", "ADD_ON", "NOT_AVAILABLE"]);

/** How the company's plan treats an add-on. No override row means ADD_ON at
    the catalogue's price - the same default the back office documents. */
function planState(override) {
    const state = text(override && override.state).toUpperCase();
    return STATES.has(state) ? state : "ADD_ON";
}
exports.planState = planState;

/** One add-on as this company's plan sees it, in the shape the add-on code
 *  already reads (`id`, `name`, `price`, `setup_fee`, `per`, `max_qty`,
 *  `purchasable`, `entitlement_key`), with:
 *
 *    price        what a unit costs a month on this plan; 0 when INCLUDED;
 *                 null when the override's price cannot be read as a price
 *    setup_fee    the one-off fee; 0 when INCLUDED
 *    list_price   the catalogue's own price, whatever the plan
 *    plan_state   INCLUDED | ADD_ON | NOT_AVAILABLE
 *    free         true only when INCLUDED
 *
 *  `entry` is an `addon_catalogue` row (any status). Null in, null out. */
function effectiveAddon(entry, override) {
    const row = plain(entry);
    if (!row) return null;
    const over = plain(override);
    const state = planState(over);
    const listPrice = given(row.price);
    let price = listPrice;
    if (state === "INCLUDED") price = 0;
    else if (over && text(over.state).toUpperCase() === "ADD_ON" && over.override_price !== null && over.override_price !== undefined) {
        const overridePrice = given(over.override_price);
        price = overridePrice !== null && overridePrice >= 0 ? overridePrice : null;
    }
    const setupFee = given(row.setup_fee);
    return {
        id: text(row.addon_key || row.id).toLowerCase(),
        uuid: row.uuid || null,
        name: row.name,
        per: row.per,
        max_qty: whole(row.max_qty) || 0,
        purchasable: text(row.status || "A").toUpperCase() === "A" && (row.purchasable === true || Number(row.purchasable) === 1),
        status: text(row.status || "A").toUpperCase(),
        reason: row.reason || null,
        entitlement_key: row.entitlement_key || null,
        grants: row.grants === undefined ? null : row.grants,
        list_price: listPrice,
        price,
        setup_fee: state === "INCLUDED" ? 0 : setupFee,
        plan_state: state,
        free: state === "INCLUDED",
    };
}
exports.effectiveAddon = effectiveAddon;

/** Does what is known of the plan say it has no fax rate card? Only an
    explicit `fax_rate_card: false` does: nothing said is not "no". */
function planLacksFaxRates(plan) {
    return Boolean(plan) && plan.fax_rate_card === false;
}
exports.planLacksFaxRates = planLacksFaxRates;

/** What is known of a plan, from its row: `{ fax_rate_card }`. No row - the
    company has no plan, or it is gone - has no rate card either. */
function planFacts(planRow) {
    const row = plain(planRow);
    return { fax_rate_card: Boolean(row) && text(row.fax_rate_card_uuid) !== "" };
}
exports.planFacts = planFacts;

/** The fax licence as the document's answers state it:
 *  `{ on_sale, reason, price, setup_fee, included_pages, max_pages_per_fax, max_lines }`.
 *
 *  `null` is "not set". The allowance and the page limit are reported whether
 *  or not licences are on sale: lines that exist keep working, and they keep
 *  working under the figures the provider set.
 *
 *  `plan` is what is known of the company's plan: `{ fax_rate_card: boolean }`
 *  (MCM_FAX_LICENCE_V2). A plan with no fax rate card is treated exactly like
 *  a plan the licence is NOT_AVAILABLE on - a send from it is refused before a
 *  page is priced, so selling it a licence would sell something that cannot
 *  be used. A caller that says nothing about the plan (an older caller) is
 *  answered as before. */
function licenceConfig(entry, override, plan) {
    const addon = effectiveAddon(entry, override);
    if (!addon) {
        return {
            on_sale: false, reason: exports.NOT_ON_SALE,
            price: null, setup_fee: null, included_pages: null, max_pages_per_fax: null, max_lines: null,
            plan_state: null,
        };
    }
    const grants = asObject(addon.grants);
    const free = addon.plan_state === "INCLUDED";
    const price = free ? 0 : (addon.price !== null && addon.price > 0 ? addon.price : null);
    const setupFee = free ? 0 : (addon.setup_fee !== null && addon.setup_fee >= 0 ? addon.setup_fee : null);
    let reason = null;
    if (!addon.purchasable) reason = text(addon.reason) || exports.NOT_ON_SALE;
    else if (addon.plan_state === "NOT_AVAILABLE") reason = exports.NOT_ON_PLAN;
    else if (planLacksFaxRates(plan)) reason = exports.NO_RATE_CARD;
    /* Sold, but with nothing it could be sold for: that is a licence nobody
       has priced yet, not a free one. Free is said with INCLUDED. */
    else if (!free && (addon.price === null || (price === null && !(setupFee > 0)))) reason = exports.NO_PRICE;
    return {
        on_sale: reason === null,
        reason,
        price,
        setup_fee: setupFee,
        included_pages: whole(grants.fax_included_pages),
        max_pages_per_fax: positiveWhole(grants.fax_max_pages_per_fax),
        max_lines: positiveWhole(addon.max_qty),
        plan_state: addon.plan_state,
    };
}
exports.licenceConfig = licenceConfig;

/** One add-on as its card should show it to this company: the catalogue row
 *  after the plan's override, in the shape `GET /api/company-addon/catalogue`
 *  has always answered (`id`, `name`, `price`, `setup_fee`, `per`, `max_qty`,
 *  `purchasable`, `reason`, `entitlement_key`, `grants`) plus `included`.
 *
 *    not sold on the plan    purchasable false, reason "Not available on your plan."
 *    the plan's own price    that price
 *    included in the plan    price 0, no one-off fee, included true
 *
 *  So the card states what the quote will charge. For the `fax` row the
 *  licence's own "not on sale" - no price yet, or a plan with no fax rate card
 *  (`plan`, as in licenceConfig) - is applied as well, so the card and
 *  `POST /api/fax/licence` cannot disagree about whether it can be bought. */
function catalogueCard(entry, override, plan) {
    const row = plain(entry);
    const addon = effectiveAddon(row, override);
    if (!addon) return null;
    const card = {
        id: addon.id,
        name: row.name,
        price: Number(row.price),
        setup_fee: Number(row.setup_fee),
        per: row.per,
        max_qty: Number(row.max_qty),
        purchasable: Boolean(row.purchasable === true || Number(row.purchasable) === 1),
        reason: row.reason === undefined ? null : row.reason,
        entitlement_key: row.entitlement_key === undefined ? null : row.entitlement_key,
        grants: row.grants === undefined ? null : row.grants,
        included: false,
    };
    if (addon.plan_state === "NOT_AVAILABLE") {
        card.purchasable = false;
        card.reason = exports.CARD_NOT_ON_PLAN;
    }
    else if (addon.plan_state === "INCLUDED") {
        card.price = 0;
        card.setup_fee = 0;
        card.included = true;
    }
    else if (addon.price === null) {
        card.purchasable = false;
        card.reason = exports.ADDON_NO_PRICE;
    }
    else {
        card.price = addon.price;
    }
    if (addon.id === exports.ADDON_KEY && card.purchasable) {
        const config = licenceConfig(row, override, plan);
        if (!config.on_sale) {
            card.purchasable = false;
            card.reason = config.reason;
        }
    }
    return card;
}
exports.catalogueCard = catalogueCard;

/** The payment went through and the add-on could not be recorded in the same
    request. One line, with what is needed to record it by hand; the payment
    webhook is the backup. The intent's id is not a secret (its client secret
    is, and is not here). */
function fulfilDeferredLine({ intent, companyUuid, error } = {}) {
    const meta = (intent && intent.metadata) || {};
    return `ADDON_FULFIL_DEFERRED intent=${text(intent && intent.id) || "unknown"} company=${text(companyUuid) || "unknown"}`
        + ` addon=${text(meta.addon_id) || "unknown"} qty=${text(meta.qty) || "unknown"} amount=${Number.isFinite(Number(intent && intent.amount)) ? (Number(intent.amount) / 100).toFixed(2) : "unknown"}`
        + ` reason=${oneLine(error && error.message) || "unknown"}`
        + " - the card WAS charged; the add-on is not on the account until the payment webhook records it, or somebody does.";
}
exports.fulfilDeferredLine = fulfilDeferredLine;

/* --- what a purchase costs today --------------------------------------------- */

/** How many months one plan period is. The same reading the renewal uses
    (helpers/AddonRenewal), so the two cannot disagree about it. */
function periodMonths(planDuration) {
    return Math.max(1, Number(planDuration) || 1);
}
exports.periodMonths = periodMonths;

/** The price of the rest of this plan period, for one unit of an add-on whose
 *  price is MONTHLY.
 *
 *  A renewal charges `qty x unit price x months` for a whole period. So a whole
 *  period bought today costs `price x months`, and a part of one costs that in
 *  proportion to the days left. The purchase used to divide the MONTHLY price
 *  by the days of the whole period: on a twelve-month plan somebody buying on
 *  the first day paid one month's price for twelve months, and twelve times
 *  that at renewal. On a one-month plan the two sums are the same, which is
 *  why it went unnoticed.
 *
 *  Two decimals, and never under 51 cents once it is above zero - both as
 *  before (the second is the card processor's floor). */
function prorate(monthly, months, planDays, remainingDays) {
    const price = Number(monthly);
    const periods = Number(months);
    const days = Number(planDays);
    const left = Number(remainingDays);
    if (!Number.isFinite(price) || price <= 0) return 0;
    if (!Number.isFinite(periods) || periods <= 0) return 0;
    if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(left) || left <= 0) return 0;
    const cost = Number((((price * periods) / days) * Math.min(left, days)).toFixed(2));
    return cost > 0 && cost < 0.51 ? 0.51 : cost;
}
exports.prorate = prorate;

/** The quote for `qty` of an add-on as this plan sees it (`effectiveAddon`).
 *  The answer has the fields the add-on quote has always had, so the portal
 *  and the payment read it unchanged, plus `free`, `plan_state`, `months`.
 *
 *  `period` is `{ months, planDays, remainingDays }`. */
function quote(addon, qty, period = {}) {
    const n = Number(qty);
    if (!addon || !addon.purchasable) return { ok: false, error: exports.ADDON_NOT_SOLD_HERE };
    if (addon.plan_state === "NOT_AVAILABLE") return { ok: false, error: exports.ADDON_NOT_ON_PLAN };
    if (!Number.isInteger(n) || n < 1) return { ok: false, error: "Quantity must be a whole number of at least 1." };
    if (addon.max_qty && n > addon.max_qty) return { ok: false, error: `At most ${addon.max_qty} of this add-on can be held.` };
    const months = periodMonths(period.months);
    const shape = (pricedUnit, setup, actualCost, free) => ({
        ok: true,
        addon_id: addon.id,
        name: addon.name,
        per: addon.per,
        qty: n,
        monthly_price: free ? 0 : addon.price,
        setup_fee: setup,
        prorated_unit: pricedUnit,
        actual_cost: actualCost,
        sub_total: money2(actualCost * n),
        monthly_total: free ? 0 : money2(addon.price * n),
        plan_days: Number(period.planDays),
        remaining_days: Number(period.remainingDays),
        months,
        entitlement_key: addon.entitlement_key,
        plan_state: addon.plan_state,
        free,
    });
    if (addon.plan_state === "INCLUDED") return shape(0, 0, 0, true);
    if (addon.price === null || addon.setup_fee === null) return { ok: false, error: exports.ADDON_NO_PRICE };
    const proratedUnit = prorate(addon.price, months, period.planDays, period.remainingDays);
    const setup = Number(addon.setup_fee || 0);
    const actualCost = money2(proratedUnit + setup);
    if (!(actualCost > 0)) return { ok: false, error: exports.NOTHING_TO_CHARGE };
    return shape(proratedUnit, setup, actualCost, false);
}
exports.quote = quote;

/** The price a held add-on row is recorded at. A paid purchase carries the
    price it was quoted at on the payment (`unit_price`), so a plan's own price
    is what the row - and every renewal after it - charges. Anything that is
    not a price falls back to the catalogue's, as before. */
function recordedUnitPrice(meta, cataloguePrice) {
    const carried = given(meta && meta.unit_price);
    return carried !== null && carried >= 0 ? carried : cataloguePrice;
}
exports.recordedUnitPrice = recordedUnitPrice;

/** An `addon_catalogue` row in the shape helpers/AddonCatalogue keeps its
 *  list in (`id`, `name`, `price`, `setup_fee`, `per`, `max_qty`,
 *  `purchasable`, `reason`, `entitlement_key`, `grants`) - from the row itself,
 *  read when it is needed, instead of from that list, which is a copy up to a
 *  minute old. Null in, null out. */
function catalogueDef(entry) {
    const row = plain(entry);
    if (!row) return null;
    return {
        id: text(row.addon_key || row.id).toLowerCase(),
        name: row.name,
        price: Number(row.price),
        setup_fee: Number(row.setup_fee),
        per: row.per,
        max_qty: Number(row.max_qty),
        purchasable: Boolean(row.purchasable === true || Number(row.purchasable) === 1),
        reason: row.reason === undefined ? null : row.reason,
        entitlement_key: row.entitlement_key || null,
        grants: row.grants === undefined ? null : row.grants,
    };
}
exports.catalogueDef = catalogueDef;

/** The `company_addons` row a paid purchase is recorded as - field for field
 *  what helpers/AddonCatalogue.recordShape writes - from an add-on that is
 *  HANDED IN (catalogueDef of the row read now) instead of looked up in the
 *  minute-old list. An add-on the back office created, or switched back on,
 *  seconds before it was bought is not in that list yet: the purchase was
 *  quoted and charged from the row itself, and must be recorded from it too.
 *  Null when there is no add-on or the payment carries no whole quantity. */
function recordFor(meta, addon, companyUuid, userUuid, chargeToken, today) {
    const qty = Number(meta && meta.qty !== undefined && meta.qty !== null ? meta.qty : 0);
    if (!addon || !text(addon.id) || !Number.isInteger(qty) || qty < 1) return null;
    return {
        company_uuid: companyUuid,
        user_uuid: userUuid || null,
        addon_id: addon.id,
        name: addon.name,
        qty,
        unit_price: recordedUnitPrice(meta, addon.price),
        setup_fee: addon.setup_fee || 0,
        per: addon.per,
        entitlement_key: addon.entitlement_key,
        status: "ACTIVE",
        starts_at: today,
        ends_at: null,
        charge_token: chargeToken,
    };
}
exports.recordFor = recordFor;

/** The held rows as the renewal should charge them. A row keeps the price it
 *  was bought at - a renewal charges what the customer agreed to - except
 *  that an add-on the company's CURRENT plan includes costs nothing for the
 *  period. `statesByAddon` is `{ addon_id: "INCLUDED" | ... }` for that plan.
 *  The input is not changed. */
function renewalRows(rows, statesByAddon) {
    const states = statesByAddon || {};
    return (Array.isArray(rows) ? rows : []).map((row) => {
        if (!row || text(states[row.addon_id]).toUpperCase() !== "INCLUDED") return row;
        return Object.assign({}, row, { unit_price: 0, included_in_plan: true });
    });
}
exports.renewalRows = renewalRows;

/** The switches of the add-ons the plan includes. A plan renewal resets
    companies.plan_features to the plan's own tree, and the payment webhook
    puts back only the switches of the add-ons that were charged for. */
function includedSwitches(pricedRows) {
    const keys = new Set();
    for (const row of Array.isArray(pricedRows) ? pricedRows : []) {
        if (row && row.included_in_plan && row.status === "ACTIVE" && text(row.entitlement_key)) keys.add(text(row.entitlement_key));
    }
    return [...keys];
}
exports.includedSwitches = includedSwitches;

/* --- licences held, lines using them ----------------------------------------- */

const day = (value) => text(value instanceof Date ? value.toISOString() : value).slice(0, 10);
const isFaxRow = (row) => Boolean(row) && text(row.addon_id).toLowerCase() === exports.ADDON_KEY;
const qtyOf = (row) => whole(row && row.qty) || 0;

/** `held`: the quantity on the company's `fax` rows that are ACTIVE, or
 *  CANCELLED and not yet at their end date (the same test the renewal uses to
 *  mark a row ENDED). `consumed`: its fax numbers that are not released.
 *  `continuing` is the ACTIVE part of `held`: what is left once the cancelled
 *  licences run out.
 *
 *  MCM_FAX_LICENCE_V2 - `spare = continuing - consumed`, never below 0. It was
 *  `held - consumed`: a licence that had been stopped and was only running out
 *  its period still counted as spare, so a line could be added on it - and
 *  that line then outlived its licence. A line needs a licence that is
 *  staying. `held` is unchanged: a stopped licence is still held, and still
 *  counts towards the most a company may hold, until its period ends. */
function capacity(addonRows, lineCount, today) {
    const now = day(today);
    let held = 0;
    let continuing = 0;
    for (const row of Array.isArray(addonRows) ? addonRows : []) {
        if (!isFaxRow(row)) continue;
        if (row.status === "ACTIVE") { held += qtyOf(row); continuing += qtyOf(row); }
        else if (row.status === "CANCELLED" && !(row.ends_at && now && day(row.ends_at) <= now)) held += qtyOf(row);
    }
    const consumed = whole(lineCount) || 0;
    return { held, consumed, spare: Math.max(continuing - consumed, 0), continuing };
}
exports.capacity = capacity;

/** May `qty` more fax licences be taken? `held` may not pass `max_lines`;
    `null` is no limit. */
function checkLicenceLimit(held, qty, maxLines) {
    const limit = positiveWhole(maxLines);
    if (limit === null) return ok;
    const wanted = whole(qty) || 0;
    if (held + wanted <= limit) return ok;
    return refuse(`At most ${limit} fax ${limit === 1 ? "licence" : "licences"} can be held on this account, and it holds ${held}.`);
}
exports.checkLicenceLimit = checkLicenceLimit;

/** Removing a licence ends it with the period. It is refused while the
    licences that would be left - the ACTIVE ones, less this row - are fewer
    than the lines in use. Only a `fax` row is asked. */
function checkCancel(row, capacityNow) {
    if (!isFaxRow(row)) return ok;
    const left = (capacityNow ? capacityNow.continuing : 0) - qtyOf(row);
    return left >= (capacityNow ? capacityNow.consumed : 0) ? ok : refuse(exports.RELEASE_FIRST);
}
exports.checkCancel = checkCancel;

/* --- adding a line ------------------------------------------------------------- */

/** What `POST /api/fax/assign-line` was asked for. */
function assignRequest(body) {
    const source = body && typeof body === "object" ? body : {};
    const reservationId = text(source.reservation_id);
    if (reservationId.length > 100) return refuse("That reservation is not one of ours.");
    return { ok: true, didNumber: text(source.did_number), reservationId, assignee: text(source.assign_to_user_uuid) };
}
exports.assignRequest = assignRequest;

/** The `did_numbers` row for a line added with a licence. The licence carries
 *  the number: its own monthly cost and set-up cost are 0, so the number
 *  renewal charges nothing for it.
 *
 *  `carrierId` is the carrier's own id for the NUMBER, as the carrier's list
 *  of numbers gave it (helpers/faxCarrier) - or nothing, when the number had
 *  not appeared there yet. It is never taken from the order: an order answers
 *  with the order's id and the order line's, and neither is the number's. The
 *  order's id is kept as `did_order_id`. */
function lineRow({ companyUuid, siteUuid, ownerUuid, callerUuid, didNumber, order, carrierId, buyDate, renewalDate } = {}) {
    return {
        company_uuid: companyUuid,
        site_uuid: siteUuid || null,
        user_uuid: text(ownerUuid) || text(callerUuid),
        created_by: callerUuid,
        did_number: didNumber,
        did_country: "United States",
        did_city: null,
        did_state: null,
        did_name: "Fax DID",
        buy_date: buyDate,
        renewal_date: renewalDate,
        monthly_cost: 0,
        setup_cost: 0,
        type: "P",
        did_type: "L",
        is_fax_enabled: true,
        did_order_id: (order && order.id) || null,
        did_id: text(carrierId) || null,
        package_uuid: null,
        features: ["fax"],
        forward_call_actions: null,
        settings: null,
        status: "A",
    };
}
exports.lineRow = lineRow;

/* The carrier's HTTP status, wherever its library put it. */
const carrierStatus = (error) => Number((error && ((error.response && error.response.status) || error.statusCode || error.status)) || 0);
const carrierDetail = (error) => {
    const raw = error && (
        (error.error && error.error.errors && error.error.errors[0])
        || (error.raw && error.raw.errors && error.raw.errors[0])
        || (error.rawErrors && error.rawErrors[0])
        || (error.errors && error.errors[0]));
    return oneLine((raw && (raw.detail || raw.title)) || (error && error.message));
};

/** What the person is told when the carrier would not supply the number.
    default-api's own carrier errors (a reservation that ran out, fax not set
    up) already say what happened; anything else is the carrier's sentence. */
function carrierOrderError(error) {
    const status = carrierStatus(error);
    if (error && error.name === "TelnyxSearchError") return { status: status >= 400 && status <= 599 ? status : 502, message: text(error.message) || "The carrier could not supply that number." };
    const detail = carrierDetail(error);
    return { status: status >= 400 && status <= 499 ? 422 : 502, message: `The carrier could not supply that number${detail ? `: ${detail}` : "."} Your fax licence is still spare - pick another number.` };
}
exports.carrierOrderError = carrierOrderError;

/** The number was ordered and could not be recorded here. One line each way:
    given back, or still at the carrier with nobody's name on it. */
function lineNotRecordedLine({ companyUuid, didNumber, carrierId, orderId, error } = {}) {
    return `FAX_LINE_NOT_RECORDED company=${text(companyUuid) || "unknown"} number=${text(didNumber) || "unknown"}`
        + ` carrier_id=${text(carrierId) || "none"} order=${text(orderId) || "none"} reason=${oneLine(error && error.message) || "unknown"}`;
}
exports.lineNotRecordedLine = lineNotRecordedLine;
function lineNotReturnedLine({ companyUuid, didNumber, carrierId, orderId, error, notListed } = {}) {
    const why = notListed
        ? "the carrier does not list the number on the account yet, so there was nothing to release - the order may still deliver it"
        : (carrierDetail(error) || "unknown");
    return `FAX_LINE_NOT_RETURNED company=${text(companyUuid) || "unknown"} number=${text(didNumber) || "unknown"}`
        + ` carrier_id=${text(carrierId) || "none"} order=${text(orderId) || "none"} reason=${why}`
        + " - the number is, or will be, at the carrier and is on nobody's account here. Release it in the carrier's portal.";
}
exports.lineNotReturnedLine = lineNotReturnedLine;
exports.LINE_GIVEN_BACK = "The number could not be recorded, so it was given back to the carrier. Your fax licence is still spare - please pick a number again.";
exports.LINE_NOT_GIVEN_BACK = "The number could not be recorded, and it could not be given back to the carrier automatically. Your fax licence is still spare; please contact support about this number before trying again.";

/* --- giving a line to somebody else ---------------------------------------------- */

/** What `POST /api/fax/reassign-line` was asked for: `{ uuid, assign_to_user_uuid }`.
    The person must be SAID - a uuid, or null for "nobody". A request that
    leaves the field out is refused rather than read as "take it away". */
function reassignRequest(body) {
    const source = body && typeof body === "object" ? body : {};
    const uuid = typeof source.uuid === "string" ? source.uuid.trim() : "";
    if (!uuid || uuid.length > 64) return refuse("Say which fax line: its uuid.");
    if (!Object.prototype.hasOwnProperty.call(source, "assign_to_user_uuid")) {
        return refuse("Say who the line is for: a person's uuid, or null for nobody.");
    }
    const person = source.assign_to_user_uuid;
    if (person === null) return { ok: true, uuid, assignee: null };
    if (typeof person !== "string" || !person.trim() || person.trim().length > 64) {
        return refuse("Say who the line is for: a person's uuid, or null for nobody.");
    }
    return { ok: true, uuid, assignee: person.trim() };
}
exports.reassignRequest = reassignRequest;

const flag = (value) => value === true || value === 1 || value === "1" || text(value).toLowerCase() === "true";

/** Is this row one that can be given to somebody as a fax line? `row` is the
    caller's own company's live number with that uuid, or nothing. */
function checkReassignTarget(row) {
    if (!row) return refuse(exports.LINE_NOT_ON_ACCOUNT, 404);
    if (!flag(row.is_fax_enabled)) return refuse(exports.NOT_A_FAX_LINE, 422);
    return ok;
}
exports.checkReassignTarget = checkReassignTarget;

/** The general "assign this number to a person" action writes call handling
 *  that rings the person's extension, marks the number as included with the
 *  plan, and may make it the person's outgoing caller ID. None of that is right
 *  for a fax-only number, so a fax line is refused there.
 *
 *  `faxRow` is a fax-enabled row with that number in ANY company, or nothing.
 *  The caller's own fax line is refused in so many words. Somebody else's is
 *  answered exactly as a number that is not there, so the route cannot be used
 *  to find out which numbers are other companies' fax lines - and it is not
 *  touched either. Null means: not a fax line, carry on as before. */
function callNumberRefusal(faxRow, companyUuid, type) {
    if (!faxRow) return null;
    if (text(faxRow.company_uuid) && text(faxRow.company_uuid) === text(companyUuid)) {
        return { status: 422, message: exports.NOT_A_CALL_NUMBER };
    }
    return { status: 422, message: type == "re-assign" ? "DID Number does not found." : "DID number is already assigned." };
}
exports.callNumberRefusal = callNumberRefusal;

/* --- the allowance --------------------------------------------------------------- */

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
exports.isPeriod = (value) => typeof value === "string" && PERIOD.test(value);

/** `YYYY-MM` in UTC, the way the document counts a month. */
function currentPeriod(now = new Date()) {
    return now.toISOString().slice(0, 7);
}
exports.currentPeriod = currentPeriod;

/** Is there an allowance to claim from? Absent, or 0, is none: every page is
    charged and the SMS service is not asked. */
function hasAllowance(includedPages) {
    return positiveWhole(includedPages) !== null;
}
exports.hasAllowance = hasAllowance;

/** Refuses a fax of more pages than `max_pages_per_fax`, when that is set. */
function checkPagesPerFax(pageCount, maxPages) {
    const limit = positiveWhole(maxPages);
    if (limit === null || Number(pageCount) <= limit) return ok;
    return refuse(`This fax has ${pageCount} pages. The most that can be sent in one fax is ${limit}.`);
}
exports.checkPagesPerFax = checkPagesPerFax;

/** No allowance was claimed: every page is charged. */
function unclaimed(pages) {
    return { claimed: false, free: 0, charged: Number(pages), used: null, remaining: null, period: null };
}
exports.unclaimed = unclaimed;

/** What the SMS service said about a claim, checked before any money is
 *  decided from it: `{ free, charged, used, remaining, period }` with
 *  `free + charged = pages`, no more free pages than the line includes, and a
 *  period to give them back to. Anything else is null - the caller must then
 *  refuse the send, because it can neither charge for pages that may be free
 *  nor send for nothing pages that may not be.
 *
 *  `callSmsApi` hands back the axios response; its `.data` is the SMS
 *  service's envelope `{ success, data: { message, result } }`. */
function readClaim(response, pages, includedPages) {
    const envelope = response && response.data;
    const result = envelope && envelope.data && envelope.data.result;
    if (!result || typeof result !== "object") return null;
    const free = whole(result.free);
    const charged = whole(result.charged);
    const asked = positiveWhole(pages);
    const included = positiveWhole(includedPages);
    if (free === null || charged === null || asked === null || included === null) return null;
    if (free + charged !== asked || free > included) return null;
    if (!exports.isPeriod(result.period)) return null;
    const used = whole(result.used);
    const stated = whole(result.remaining);
    const remaining = stated !== null ? stated : (used !== null ? Math.max(included - used, 0) : null);
    return { claimed: true, free, charged, used, remaining, period: result.period };
}
exports.readClaim = readClaim;

/** Pages of the line's allowance left this period: `max(included - used, 0)`;
    null when the line has no allowance. */
function remainingPages(includedPages, used) {
    const included = positiveWhole(includedPages);
    if (included === null) return null;
    return Math.max(included - (whole(used) || 0), 0);
}
exports.remainingPages = remainingPages;

/** A send that charged nothing, in the shape a reservation has. */
function noCharge() {
    return { totalCharge: 0, creditsDeducted: 0, walletDeducted: 0, creditsRemaining: null, walletRemaining: null };
}
exports.noCharge = noCharge;

/** `data.fax_details` of a send. */
function sendDetails({ faxRate, pageCount, reservation, claim } = {}) {
    const taken = reservation || noCharge();
    const split = claim || unclaimed(pageCount);
    const charged = taken.totalCharge > 0;
    return {
        fax_rate: faxRate,
        page_count: pageCount,
        fax_cost: taken.totalCharge,
        credits_used: taken.creditsDeducted,
        credits_remaining: taken.creditsRemaining === undefined ? null : taken.creditsRemaining,
        wallet_amount_used: taken.walletDeducted,
        usage_charge_deducted: charged,
        usage_webhook_fulfilled: false,
        included_pages_used: split.free,
        charged_pages: split.charged,
        allowance_remaining: split.remaining,
    };
}
exports.sendDetails = sendDetails;

/** The allowance fields a send carries to the SMS service, which stores them
    on the fax and gives the pages back itself when the fax fails. */
function sendAllowanceFields(claim) {
    return claim && claim.claimed ? { allowance_pages: claim.free, allowance_period: claim.period } : {};
}
exports.sendAllowanceFields = sendAllowanceFields;

/** Why a claim could not be made, for the person sending. The SMS service
 *  answers 422 when the request itself is one it will not take (more pages
 *  than one fax may have, a line that is not a number): nothing was claimed,
 *  and its own sentence says why. Anything else - no answer, an error, a
 *  route that is not there - is "could not be checked": the fax is not sent,
 *  and whether pages were taken is not known. */
function claimRefusal(error) {
    const status = Number((error && (error.statusCode || error.status)) || 0);
    if (status === 422 && text(error && error.message)) return { status: 422, message: text(error.message), known: true };
    return { status: 503, message: exports.ALLOWANCE_UNAVAILABLE, known: false };
}
exports.claimRefusal = claimRefusal;

/** A claim was taken and could not be given back. One line, so it can be put
    right by hand. */
function allowanceNotReturnedLine({ companyUuid, line, claim, error } = {}) {
    return `FAX_ALLOWANCE_NOT_RETURNED company=${text(companyUuid) || "unknown"} line=${text(line) || "unknown"}`
        + ` pages=${claim ? claim.free : 0} period=${(claim && claim.period) || "unknown"} reason=${oneLine(error && error.message) || "unknown"}`;
}
exports.allowanceNotReturnedLine = allowanceNotReturnedLine;

/** The claim could not be made, or its answer could not be read. Whether
    pages were taken is not known, so nothing is given back by guesswork. */
function allowanceUnknownLine({ companyUuid, line, pages, error } = {}) {
    return `FAX_ALLOWANCE_CLAIM_FAILED company=${text(companyUuid) || "unknown"} line=${text(line) || "unknown"}`
        + ` pages=${Number(pages) || 0} reason=${oneLine(error && error.message) || "the answer could not be read"}`
        + " - the fax was not sent and nothing was charged. If the SMS service did record the claim, those pages are still counted against the line.";
}
exports.allowanceUnknownLine = allowanceUnknownLine;

/* --- usage ------------------------------------------------------------------------ */

/** The lines of `POST /api/fax/usage`, one per fax number, in the order the
    numbers were given. A line the SMS service says nothing about has sent
    nothing. */
function usageLines(numbers, usersByUuid, smsLines, includedPages) {
    const byLine = new Map();
    for (const entry of Array.isArray(smsLines) ? smsLines : []) {
        if (entry && text(entry.line)) byLine.set(text(entry.line), entry);
    }
    const users = usersByUuid || {};
    return (Array.isArray(numbers) ? numbers : []).map((number) => {
        const row = plain(number);
        const usage = byLine.get(text(row.did_number)) || {};
        const person = plain(users[row.user_uuid]);
        const used = whole(usage.used) || 0;
        return {
            did_number: row.did_number,
            user_uuid: row.user_uuid || null,
            user_name: person ? [person.first_name, person.last_name].map(text).filter(Boolean).join(" ") || null : null,
            used,
            remaining: remainingPages(includedPages, used),
            faxes: whole(usage.faxes) || 0,
            pages: whole(usage.pages) || 0,
            charged_pages: whole(usage.charged_pages) || 0,
            cost: Math.max(given(usage.cost) || 0, 0),
        };
    });
}
exports.usageLines = usageLines;

/** What the SMS service's `fax/usage` answered: `{ period, lines }`, or null. */
function readUsage(response) {
    const envelope = response && response.data;
    const result = envelope && envelope.data && envelope.data.result;
    if (!result || typeof result !== "object" || !Array.isArray(result.lines)) return null;
    return { period: exports.isPeriod(result.period) ? result.period : null, lines: result.lines };
}
exports.readUsage = readUsage;
