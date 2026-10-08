"use strict";
/* Plans and add-ons, wired through: the decisions, with no database and no
 * network in them. The letters are the items of the plans-and-add-ons wiring
 * audit that joined docs/FAX-ROUND-3.md.
 *
 *   W1  a plan is changed by paying for it: what POST /api/plan/change/request
 *       may still be asked, and what it is refused
 *   W2  what the next renewal will charge - the plan by the renewal job's own
 *       rule (the job calls the same function), and the add-ons it would
 *       charge for
 *   W3  the switches of the add-ons a company holds, which a change of plan
 *       must not take away
 *   W4  one add-on as ONE PLAN sells it, for the plan list the pricing page
 *       and Billing read
 *
 * NOT ONE FIGURE IS DECIDED HERE. A plan's price is the plan's (or the price
 * the company bought at); an add-on's is the catalogue's, the plan's own, or
 * the price on the row the company holds. What cannot be worked out is null -
 * never 0, and never a guess.
 *
 * Installed as dist/helpers/planWiring.js by
 * server/services-104/apply-numbers-round-3.sh; tested by
 * plan-wiring/test/rules.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const plain = (row) => (row && typeof row.get === "function" ? row.get({ plain: true }) : row);
/** A number that was really given: not null, not "", not a boolean, finite. */
const given = (value) => {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
const money = (value) => Number(Number(value).toFixed(2));

/* =============================================================================
 * W1. A plan is changed by paying for it
 * ========================================================================== */

exports.PLAN_CHANGE_BY_PAYING = "A plan is changed by paying for it.";
exports.PLAN_NOT_OFFERED = "That plan cannot be chosen.";
exports.PLAN_CYCLE_NOT_PRICED = "That plan has no price for the billing cycle chosen.";
exports.PLAN_CYCLE_NOT_RENEWABLE = "That billing cycle cannot be chosen.";
exports.PLAN_CHANGE_UNKNOWN = "Say whether this is an upgrade, a downgrade or a cancellation.";

const REQUEST_ACTIONS = ["UPGRADE", "DOWNGRADE", "CANCEL"];

/** What POST /api/plan/change/request is being asked, read from its body.
 *
 *    { ok: false, status: 422, message }
 *    { ok: true, cancel: true }                         stop at the period's end
 *    { ok: true, cancel: false, planUuid, duration }    move at the period's end
 *
 *  `type: "IMMEDIATE"` used to write the company's plan there and then - no
 *  payment, no check of who was asking or of what plan. Nothing sends it: the
 *  portal's "upgrade now" goes through a payment, and the back office moves a
 *  plan by its own route. It is refused, whatever else the body says.
 *
 *  Every other `type` is a request for the NEXT billing date (the portal
 *  sends "REQUESTED"): it writes nothing to the company, and the renewal job
 *  charges for the plan asked for before the company is moved to it. So it
 *  must name something the renewal can act on: an upgrade or a downgrade to a
 *  plan and a cycle, or a cancellation. */
function planChangeAsk(body) {
    const refuse = (message) => ({ ok: false, status: 422, message });
    const asked = body && typeof body === "object" ? body : {};
    if (text(asked.type).toUpperCase() === "IMMEDIATE") return refuse(exports.PLAN_CHANGE_BY_PAYING);
    const action = text(asked.action_type).toUpperCase();
    if (!REQUEST_ACTIONS.includes(action) || action !== asked.action_type) return refuse(exports.PLAN_CHANGE_UNKNOWN);
    if (action === "CANCEL") return { ok: true, cancel: true };
    const planUuid = typeof asked.requested_plan_uuid === "string" ? asked.requested_plan_uuid.trim() : "";
    if (!planUuid) return refuse(exports.PLAN_NOT_OFFERED);
    const duration = given(asked.duration);
    if (duration === null || !Number.isInteger(duration) || duration < 1) return refuse(exports.PLAN_CYCLE_NOT_PRICED);
    return { ok: true, cancel: false, planUuid, duration };
}
exports.planChangeAsk = planChangeAsk;

/** May this company ask to be moved to this plan at its next billing date?
 *
 *  Only to a plan it could have seen in the plan list - one that is for sale
 *  (active and shown on the pricing page), or the plan it is already on (a
 *  change of cycle) - and only for a cycle that plan has a price for. The
 *  request used to be stored whatever it named: a plan that is not sold, a
 *  cycle with no price - and the renewal job then charged that plan's price,
 *  or failed every night on a price that is not there.
 *
 *  And only for a cycle the renewal knows how to run: when the renewal is
 *  paid, the payment webhook sets the date the plan runs to, and for a cycle
 *  it has no rule for that date is the day of the payment - the company would
 *  be charged a whole cycle and be due again the next night. `renewable` is
 *  whether that date moves forward for this cycle (asked of the webhook's own
 *  date function by the caller); only an explicit false refuses.
 *
 *  `plan` is the plan's row, or null; `cycleLabel` is what the renewal's own
 *  pricing calls the cycle (CommonHelper.getPlanLabel). */
function planRequestRule({ plan, ownPlanUuid, cycleLabel, renewable } = {}) {
    const refuse = (message) => ({ ok: false, status: 422, message });
    const row = plain(plan);
    if (!row || (row.deleted_at !== null && row.deleted_at !== undefined)) return refuse(exports.PLAN_NOT_OFFERED);
    const own = text(ownPlanUuid) !== "" && text(row.uuid) === text(ownPlanUuid);
    const forSale = text(row.status) === "A" && (row.show_on_pricing === true || Number(row.show_on_pricing) === 1);
    if (!own && !forSale) return refuse(exports.PLAN_NOT_OFFERED);
    let costs = row.cost;
    if (typeof costs === "string") {
        try { costs = JSON.parse(costs); } catch (error) { costs = null; }
    }
    const priced = Array.isArray(costs) && text(cycleLabel) !== ""
        && costs.some((cost) => cost && cost.type === cycleLabel && given(cost.original_price) !== null && given(cost.original_price) >= 0);
    if (!priced) return refuse(exports.PLAN_CYCLE_NOT_PRICED);
    if (renewable === false) return refuse(exports.PLAN_CYCLE_NOT_RENEWABLE);
    return { ok: true };
}
exports.planRequestRule = planRequestRule;

/* =============================================================================
 * W2. What the next renewal will charge
 * ========================================================================== */

/* The renewal job's names for the cycles, exactly as it wrote them. (They are
   not CommonHelper.getPlanLabel's: that calls six months HALF-YEARLY. The job
   compares the price a company bought at with THESE, so a six-month company
   is never found on "the same cycle" and is charged the plan's current
   price. That is how the job has behaved; it is kept, and it is reported.) */
const DURATION_TYPE = { 1: "MONTHLY", 3: "QUARTERLY", 6: "SIX_MONTH", 12: "YEARLY" };

/** Which price the renewal job charges a company's plan at - the job's own
 *  rule, moved here word for word so that the job and the next bill a company
 *  is SHOWN are worked out by one piece of code.
 *
 *    { locked, trial }   charge this price object: the one the company bought
 *                        at (`purchase_plan_detail`). A trial always; a paid
 *                        company while it is on the plan and the cycle it
 *                        bought, and that purchase has a price
 *    { live: true }      charge the plan's price as it stands today
 *                        (CommonHelper.planPricing) - the company has changed
 *                        plan or cycle since, or has no purchase on record
 *
 *  `company` carries `is_trial` and `purchase_plan_detail`; `planUuid` and
 *  `planDuration` are what is being renewed ONTO (the plan and cycle asked for
 *  at the next billing date, when one has been). A trial's purchase that is
 *  not readable text throws, as it did in the job. */
function renewalCostChoice(company, planUuid, planDuration) {
    const detail = company === null || company === undefined ? undefined : company.purchase_plan_detail;
    if ((company === null || company === undefined ? undefined : company.is_trial) === "Y") {
        return { locked: typeof detail === "string" ? JSON.parse(detail) : detail, trial: true };
    }
    /* Charge what they bought, for as long as they are on it. Editing a plan
       in super-admin used to reprice every company already on it at their
       next renewal. A trial already honoured the price stored at purchase; a
       paid renewal now does too, unless the company has since changed plan or
       billing cycle. */
    let bought = null;
    try {
        bought = typeof detail === "string" ? JSON.parse(detail) : detail;
    }
    catch (e) {
        bought = null;
    }
    const samePlan = bought && String(bought.plan_uuid || "") === String(planUuid || "");
    const sameCycle = bought && String(bought.type || "") === DURATION_TYPE[Number(planDuration)];
    const priced = bought && Number(bought.original_price) >= 0;
    if (samePlan && sameCycle && priced) return { locked: bought, trial: false };
    return { live: true };
}
exports.renewalCostChoice = renewalCostChoice;

/** What one seat costs under a price object - CommonHelper.getPlanCost's rule
 *  (the discounted price when the object says the discount applies, otherwise
 *  the original), as a number of dollars; null when it is not a price. */
function seatCost(costObject) {
    if (!costObject || typeof costObject !== "object") return null;
    const cost = given(costObject.discount_enabled === true ? costObject.discount_price : costObject.original_price);
    return cost !== null && cost >= 0 ? cost : null;
}
exports.seatCost = seatCost;

/** The plan's part of the next bill, before tax: the seat cost times the seats
    the renewal will charge for. Null when either is not known. */
function planAmount(seat, seats) {
    const each = given(seat);
    const count = given(seats);
    if (each === null || each < 0 || count === null || !Number.isInteger(count) || count < 1) return null;
    return money(each * count);
}
exports.planAmount = planAmount;

/** The add-ons' part of the next bill: what the renewal would charge for.
 *
 *  `pricedRows` are the company's ACTIVE held rows as the renewal prices them
 *  on the plan being renewed onto (faxLicenceStore.rowsForRenewal: an add-on
 *  that plan INCLUDES costs nothing), and `renewalLines` is
 *  helpers/AddonCatalogue.renewalLines - the arithmetic the renewal itself
 *  charges by, handed in so that it is not written a second time.
 *
 *    { addons: [{ addon_id, name, qty, unit_price, amount, included }], addons_amount }
 *
 *  One entry for every row that stays held: a charged row with what it will be
 *  charged (qty x unit price x the months of the period); a row the plan
 *  includes with amount 0 and `included: true`; a row held at no price that
 *  the plan does not include with amount 0 and `included: false` - it is
 *  kept, and nothing is charged for it. A row that has been stopped is not
 *  here: the renewal does not charge it, and it ends with the period. */
function nextBillAddons(pricedRows, months, renewalLines) {
    const rows = (Array.isArray(pricedRows) ? pricedRows : []).map(plain).filter((row) => row && row.status === "ACTIVE" && Number(row.qty) > 0);
    const due = renewalLines(rows, months);
    const charged = new Map();
    for (const line of due.lines) charged.set(line.uuid, line);
    const addons = rows.map((row) => {
        const line = charged.get(row.uuid);
        return {
            addon_id: row.addon_id,
            name: row.name,
            qty: Number(row.qty),
            unit_price: line ? line.unit_price : 0,
            amount: line ? line.amount : 0,
            included: row.included_in_plan === true,
        };
    });
    return { addons, addons_amount: due.sub_total };
}
exports.nextBillAddons = nextBillAddons;

/** The two parts together. A part that could not be worked out is null, and
    then so is the total - a total that leaves something out is not a total. */
function nextBill(plan_amount, addonsPart) {
    const addons = addonsPart && Array.isArray(addonsPart.addons) ? addonsPart.addons : null;
    const addons_amount = addons && given(addonsPart.addons_amount) !== null ? money(addonsPart.addons_amount) : null;
    const plan = given(plan_amount);
    return {
        plan_amount: plan === null ? null : money(plan),
        addons,
        addons_amount: addons === null ? null : addons_amount,
        total: plan === null || addons === null || addons_amount === null ? null : money(plan + addons_amount),
    };
}
exports.nextBill = nextBill;

/* =============================================================================
 * W3. What a company holds survives a change of plan
 * ========================================================================== */

/** The switches of the add-ons a company holds: the `entitlement_key` stored
 *  on each held row. Held is ACTIVE, or stopped and still inside the time it
 *  was paid for; `expired` is helpers/AddonCatalogue.expiredAt's answer for
 *  the same rows today (the uuids of the stopped rows whose time has run
 *  out), handed in so that "run out" is decided in one place. */
function heldSwitchKeys(rows, expired) {
    const over = new Set(Array.isArray(expired) ? expired : []);
    const keys = new Set();
    for (const entry of Array.isArray(rows) ? rows : []) {
        const row = plain(entry);
        if (!row || !["ACTIVE", "CANCELLED"].includes(row.status) || over.has(row.uuid)) continue;
        if (text(row.entitlement_key)) keys.add(text(row.entitlement_key));
    }
    return [...keys];
}
exports.heldSwitchKeys = heldSwitchKeys;

function switchesNotKeptLine({ companyUuid, where, error } = {}) {
    return `ADDON_SWITCHES_NOT_KEPT company=${text(companyUuid) || "unknown"} after=${text(where) || "unknown"}`
        + ` reason=${text((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200) || "unknown"}`
        + " - the plan's own feature tree was written and the switches of the add-ons the company holds could not be put back on it.";
}
exports.switchesNotKeptLine = switchesNotKeptLine;

/* =============================================================================
 * W4. An add-on as one plan sells it
 * ========================================================================== */

/** One add-on as ONE PLAN sells it, for the plan list:
 *
 *    { id, name, per, state, price, setup_fee, purchasable, reason }
 *
 *  It is made FROM the card the tenant catalogue answers a company on that
 *  plan with (faxLicence.catalogueCard) - the same function, the same
 *  arguments - so the pricing page and Billing cannot disagree:
 *
 *    state        INCLUDED | NOT_AVAILABLE | ADD_ON (when the plan says
 *                 nothing). For `fax`, a plan with no fax rate card is
 *                 NOT_AVAILABLE, with the licence's own sentence as the reason
 *    price        the plan's own price when it has one, else the catalogue's;
 *                 0 when INCLUDED; null when it is not set - a 0 that is not
 *                 "included" is no price, not a free add-on - or when the
 *                 plan's own price cannot be read as one
 *    setup_fee    the one-off fee; 0 when INCLUDED
 *    purchasable  the card's - so, for `fax`, false while nobody has priced a
 *                 licence; for any other add-on, as the back office set it
 *    reason       the card's
 *
 *  Nothing else of the catalogue row is in it: no switch name, no grants. This
 *  is answered to somebody who is not signed in. */
function planAddonCell(entry, override, planFacts, faxLicence) {
    const card = faxLicence.catalogueCard(entry, override, planFacts);
    const addon = faxLicence.effectiveAddon(entry, override);
    if (!card || !addon) return null;
    let state = addon.plan_state;
    if (addon.id === faxLicence.ADDON_KEY && faxLicence.planLacksFaxRates(planFacts)) state = "NOT_AVAILABLE";
    const price = given(card.price);
    const setupFee = given(card.setup_fee);
    return {
        id: card.id,
        name: card.name,
        per: card.per,
        state,
        /* the plan's own price that cannot be read as a price is no price:
           the card falls back to showing the catalogue's, the cell does not */
        price: card.included ? 0 : (addon.price !== null && price !== null && price > 0 ? price : null),
        setup_fee: card.included ? 0 : (setupFee !== null && setupFee >= 0 ? setupFee : null),
        purchasable: card.purchasable === true,
        reason: card.reason === undefined ? null : card.reason,
    };
}
exports.planAddonCell = planAddonCell;

/** Every add-on on sale, as one plan sells it, in the catalogue's order.
    `overrides` are that plan's override rows; `entries` the catalogue's rows
    with status A, already in order. */
function planAddons(entries, overrides, planRow, faxLicence) {
    const byAddon = {};
    for (const override of Array.isArray(overrides) ? overrides : []) {
        const row = plain(override);
        if (row) byAddon[row.addon_uuid] = row;
    }
    const facts = faxLicence.planFacts(planRow);
    return (Array.isArray(entries) ? entries : [])
        .map((entry) => { const row = plain(entry); return row ? planAddonCell(row, byAddon[row.uuid] || null, facts, faxLicence) : null; })
        .filter(Boolean);
}
exports.planAddons = planAddons;
