"use strict";
/* What the back office is told about plans, add-ons, a company's plan, the
 * number stock and fax lines: the decisions, with no database and no network
 * in them. docs/BACK-OFFICE-PLANS.md ("What the admin API adds") is the
 * specification; the numbers below are its items.
 *
 *   1  a plan in the back office's list: how many companies are on it, whether
 *      the signed-out plan list returns it, and each add-on's stored setting
 *      beside the cell the public list carries
 *   2  whether an add-on DOES anything: a switch some code reads, or a reader
 *      of what companies hold
 *   3  a company's plan at a glance
 *   4  the fax lines of the platform: one row a line, made field by named
 *      field, with nothing of any document in it
 *   5  what the carrier says about one fax line
 *   6  a stock number: whether it is a fax line, and who it is sold to
 *
 * EVERYTHING HERE IS A VIEW. Nothing is decided about money, and no rule of
 * the product is written a second time: the public plan list asks THIS file
 * what "for sale" means (publicPlanWhere), and the other figures are handed
 * in by the helpers that own them (planWiring, faxLicence) - as arguments, so
 * that this file can be tested with nothing installed.
 *
 * What cannot be worked out is null - never 0, and never a guess.
 *
 * Installed as dist/helpers/backOffice.js by
 * server/services-104/apply-back-office-api.sh; tested by
 * back-office-api/test/rules.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

exports.MARKER = "MCM_BACK_OFFICE_API_V1";
/* MCM_BACK_OFFICE_API_V2 - what the review of the live patch asked for is in
   this same file (apply-back-office-api-2.sh installs it): a fax line's
   licence says whether the plan includes it; every answer says which of its
   parts could NOT BE READ (`unread`), so that "none" and "not read" are never
   the same null; an organisation that is named and cannot be read is refused;
   the companies on a plan are counted across the platform; a page beyond the
   ceiling is refused; and the company record the back office is given is
   made of named fields (companyInfo) instead of the company's whole row. */
exports.MARKER_2 = "MCM_BACK_OFFICE_API_V2";

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const plain = (row) => (row && typeof row.get === "function" ? row.get({ plain: true }) : row);
const blank = (value) => value === null || value === undefined || value === "";
/** A number that was really given: not null, not "", not a boolean, finite. */
const given = (value) => {
    if (blank(value) || typeof value === "boolean") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
/** A whole number of zero or more that was really given, or null. */
const count = (value) => {
    const parsed = given(value);
    return parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
};
const asList = (value) => {
    if (typeof value === "string") {
        try { return asList(JSON.parse(value)); } catch (error) { return null; }
    }
    return Array.isArray(value) ? value : null;
};
const asObject = (value) => {
    if (typeof value === "string") {
        try { return asObject(JSON.parse(value)); } catch (error) { return null; }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
};
const moment = (value) => {
    if (blank(value)) return null;
    const at = value instanceof Date ? value : new Date(value);
    return Number.isNaN(at.getTime()) ? null : at;
};
/** `2026-10-02T12:43:44.000Z`, or null. */
const stamp = (value) => { const at = moment(value); return at ? at.toISOString() : null; };
/** `2026-10-02` (UTC). A value that is already a day is given back as it is. */
const day = (value) => {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
    const at = moment(value);
    return at ? at.toISOString().slice(0, 10) : null;
};
const DAY_MS = 24 * 60 * 60 * 1000;
const refuse = (message, status = 422) => ({ ok: false, status, message });
/* AN ID IS AN OPAQUE KEY: text, 1 to 64 letters, digits, dashes and underscores.
   It is never held to the shape of a GUID. Three plans on 695 that most
   companies are on have ids typed by hand - GUID-shaped, with letters that
   are not hex ("b7b0c1d2-e3f4-5678-g9h0-abcdefg01234") - and a check for "a
   uuid" refuses them. So nothing here asks what an id looks like beyond this:
   the lookup decides, and an id that names nothing is "not found". A plan's
   id is not checked at all - no route here takes one; they come from the
   plans' own rows. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const idOf = (value) => (typeof value === "string" && ID.test(value.trim()) ? value.trim() : "");

/* =============================================================================
 * 1. Plans
 * ========================================================================== */

/* WHAT "FOR SALE" MEANS, in one place. The signed-out plan list
   (controllers/PlanController.list) asks the plans table for exactly this -
   it calls publicPlanWhere() - and the back office's `on_pricing_page.shown`
   is this same object held against a plan's row. Change it here and both
   change. (A deleted plan is left out by the plans model itself, for both.) */
const FOR_SALE = Object.freeze({ status: "A", show_on_pricing: 1 });
/** The `where` of the signed-out plan list: a fresh object each time. */
exports.publicPlanWhere = () => Object.assign({}, FOR_SALE);

/* Why a plan is not for sale, by the column that says so - in the order they
   are told. Every column of FOR_SALE has its word (tested). */
const NOT_SHOWN_BECAUSE = Object.freeze({ status: "deactivated", show_on_pricing: "hidden" });
exports.NOT_SHOWN_BECAUSE = NOT_SHOWN_BECAUSE;

/** Does a row's value answer an `=` on its column? A figure is compared as a
    figure (the column is a small integer: 1, "1" and true are the same; null
    and "" are not 0), anything else letter for letter. */
function columnIs(value, wanted) {
    if (typeof wanted === "number") {
        if (blank(value)) return false;
        return Number(value === true ? 1 : value === false ? 0 : value) === wanted;
    }
    return !blank(value) && String(value) === String(wanted);
}

/** Would the signed-out plan list return this row? The public list's own
    `where`, column by column, plus the one thing its model adds: not deleted. */
function forSale(planRow) {
    const row = plain(planRow);
    if (!row || !blank(row.deleted_at)) return false;
    const where = exports.publicPlanWhere();
    return Object.keys(where).every((column) => columnIs(row[column], where[column]));
}
exports.forSale = forSale;

/** A plan's monthly price as a card could print it: the plan's MONTHLY price
    row read by the renewal's own rule for what a seat costs (`seatCost` is
    helpers/planWiring.seatCost, handed in). Null when there is none. */
function monthlyPrice(planRow, seatCost) {
    const row = plain(planRow);
    const costs = asList(row && row.cost);
    if (!costs || typeof seatCost !== "function") return null;
    const monthly = costs.find((cost) => cost && cost.type === "MONTHLY");
    return monthly ? seatCost(monthly) : null;
}
exports.monthlyPrice = monthlyPrice;

/** `{ shown, reason }` for one plan.
 *
 *    shown    exactly whether the signed-out plan list returns the plan
 *    reason   "deactivated" | "hidden" when it is not shown; "no price" when
 *             it IS returned but carries no monthly price a card could print
 *             (the page then prints "Let's talk" for it - which is what a
 *             plan sold on a quote is meant to do, so a QUOTE plan is not
 *             told off for it); otherwise null
 *
 *  What the public PORTAL does with the list after that - it carries no
 *  Contact centre line and prices no AI line - is the portal's, and is not
 *  said here. */
function onPricingPage(planRow, { seatCost } = {}) {
    const row = plain(planRow);
    const shown = forSale(row);
    if (!shown) {
        const where = exports.publicPlanWhere();
        const column = Object.keys(where).find((name) => !columnIs(row && row[name], where[name]));
        /* a deleted plan answers every column and is still not returned */
        return { shown, reason: (column && NOT_SHOWN_BECAUSE[column]) || "deactivated" };
    }
    const quoted = text(row.billing_model).toUpperCase() === "QUOTE";
    return { shown, reason: !quoted && monthlyPrice(row, seatCost) === null ? "no price" : null };
}
exports.onPricingPage = onPricingPage;

/* THE ORGANISATION. The back office is opened for one organisation (the portal
   sends it as the X-ORG-ID header), and its other lists - companies, numbers,
   the stock - show that organisation's companies. So do a company's overview
   and the fax lines: when an organisation is given, a company outside it is
   not listed and not found. When none is given nothing is narrowed, as the
   stock list has it.

   AN ORGANISATION THAT IS NAMED AND CANNOT BE READ IS REFUSED (orgAsk). It
   used to narrow nothing: a header that was blank, too long or not a key was
   taken for no header at all, and the answer was then every organisation's -
   the opposite of what was asked. */
const orgOf = (value) => idOf(typeof value === "number" ? String(value) : value);
exports.orgOf = orgOf;
exports.ORG_NOT_READABLE = "The organisation named in X-ORG-ID is not an organisation's id.";

/** The X-ORG-ID header, as the request carries it:
 *
 *    { ok: true, org: null }        no header: nothing is narrowed
 *    { ok: true, org }              a key: only that organisation's companies
 *    { ok: false, status: 422, message }   a header that is there and is not a
 *                                   key - blank, over 64 letters, other
 *                                   characters, sent twice */
function orgAsk(header) {
    if (header === undefined || header === null) return { ok: true, org: null };
    const org = idOf(header);
    return org ? { ok: true, org } : refuse(exports.ORG_NOT_READABLE);
}
exports.orgAsk = orgAsk;

/** How many companies are on each of these plans: ONE statement for the whole
 *  page, grouped by plan - never one a plan. A deleted company is not counted.
 *
 *  ACROSS THE PLATFORM, whichever organisation the back office is open for: a
 *  plan is the platform's, and "how many companies are on it" is asked before
 *  it is deactivated or repriced - for every company that will meet the
 *  change, not for one organisation's share of them. */
function planCountsStatement(planUuids) {
    return {
        sql: "SELECT c.plan_uuid, COUNT(*) AS companies_count, SUM(CASE WHEN c.plan_status = 'ACTIVE' THEN 1 ELSE 0 END) AS companies_active_count"
            + " FROM companies c WHERE c.deleted_at IS NULL AND c.plan_uuid IN (:plans) GROUP BY c.plan_uuid",
        replacements: { plans: planUuids },
    };
}
exports.planCountsStatement = planCountsStatement;

/** The stored per-plan settings of every add-on, for the whole page of plans:
    ONE statement, with the add-on's key beside each (the cells are keyed by
    it). The two tables share a collation; `plans` does not, and is not joined. */
function planOverridesStatement(planUuids) {
    return {
        sql: "SELECT o.plan_uuid, a.addon_key, o.state, o.override_price"
            + " FROM addon_plan_overrides o JOIN addon_catalogue a ON a.uuid = o.addon_uuid WHERE o.plan_uuid IN (:plans)",
        replacements: { plans: planUuids },
    };
}
exports.planOverridesStatement = planOverridesStatement;

const OVERRIDE_STATES = ["ADD_ON", "INCLUDED", "NOT_AVAILABLE"];

/** One add-on cell of the public plan list, with what the back office stored
 *  for that plan beside it:
 *
 *    override         "ADD_ON" | "INCLUDED" | "NOT_AVAILABLE", or null when
 *                     the plan has no setting for the add-on - which is not
 *                     the same as a setting that says ADD_ON
 *    override_price   the plan's own price as stored, or null
 *
 *  The cell itself is not touched: it is the public list's. */
function adminAddonCell(cell, override) {
    const stored = plain(override);
    const state = text(stored && stored.state).toUpperCase();
    return Object.assign({}, cell, {
        override: OVERRIDE_STATES.includes(state) ? state : null,
        override_price: stored ? given(stored.override_price) : null,
    });
}
exports.adminAddonCell = adminAddonCell;

/** The back office's plan rows. `rows` are the plan list's rows as the public
 *  list makes them (each already carrying `addons`, or null when the add-ons
 *  could not be read); `counts` and `overrides` are the answers of the two
 *  statements above, or null when one could not be read - and then what it
 *  feeds is null, not 0 and not "no setting".
 *
 *  Each row gains
 *    companies_count, companies_active_count
 *    on_pricing_page: { shown, reason }
 *    addons: [{ ...the public cell, override, override_price }] */
function adminPlanRows(rows, { counts, overrides, seatCost } = {}) {
    const counted = Array.isArray(counts) ? new Map(counts.map((entry) => [text(entry.plan_uuid), entry])) : null;
    const stored = Array.isArray(overrides) ? new Map(overrides.map((entry) => [`${text(entry.plan_uuid)}|${text(entry.addon_key).toLowerCase()}`, entry])) : null;
    return (Array.isArray(rows) ? rows : []).map((entry) => {
        const row = plain(entry);
        const uuid = text(row && row.uuid);
        const on = counted ? counted.get(uuid) : null;
        return Object.assign({}, row, {
            /* a plan no company is on is not in the grouped answer: that is 0 */
            companies_count: counted ? (on ? count(on.companies_count) : 0) : null,
            companies_active_count: counted ? (on ? count(on.companies_active_count) : 0) : null,
            on_pricing_page: onPricingPage(row, { seatCost }),
            addons: Array.isArray(row.addons) && stored
                ? row.addons.map((cell) => adminAddonCell(cell, stored.get(`${uuid}|${text(cell && cell.id).toLowerCase()}`) || null))
                : null,
        });
    });
}
exports.adminPlanRows = adminPlanRows;

/* =============================================================================
 * 2. Does an add-on do anything?
 * ========================================================================== */

/* An add-on changes something in one of two ways:
 *
 *   A SWITCH. Buying it sets its `entitlement_key` - a dotted path - to true
 *   in the company's feature tree (helpers/AddonCatalogue.entitlementPatch).
 *   That does something only if some code READS that path.
 *
 *   A READER OF WHAT IS HELD. Some code counts the company's rows of that
 *   add-on and acts on the count - as fax does: a fax line needs a licence
 *   (helpers/faxLicenceStore.capacityFor).
 *
 * Which paths code reads was worked out FROM the code, and is written down
 * here as data so that it can be checked against the code again:
 *
 *   THE TENANT PORTAL (src/, this repository) reads the company's feature
 *   tree by property (`plan_features?.video?.IS_SHOW`) and by route guard
 *   (`feature: 'video.IS_SHOW'`). The list below is every such path in
 *   src/, comments and tests left out. test/rules.test.cjs scans src/ again
 *   and fails when the two differ - in either direction.
 *
 *   default-api reads three more places: the plan guard's own table
 *   (helpers/PlanEntitlementGuard.MODULE_BY_PREFIX - taken from it when the
 *   answer is made, not copied here), the dialler's tier flags
 *   (helpers/DialTierGuard) and the `video` part of the tree, handed whole to
 *   a meeting (controllers/VideoController). test/patched-admin.test.cjs
 *   checks those two against the files.
 *
 * A path counts as read when it is one of these, or sits UNDER one of these:
 * code that holds `reports.action` as an object goes on to read its members
 * by name, where no scan can follow. So a switch under a listed object is
 * given the benefit of the doubt; a switch nowhere near anything read is not.
 */
exports.SWITCHES_THE_PORTAL_READS = Object.freeze([
    "account_setting.access.SITE.action", "account_setting.access.SITE.action.edit", "account_setting.access.SITE.action.view",
    "account_setting.access.USER.action", "account_setting.access.USER.action.add", "account_setting.access.USER.action.edit",
    "account_setting.access.USER.action.view",
    "advance_call_management.access", "advance_call_management.access.RECORDING", "advance_call_management.access.TRANSCRIPTION",
    "ai.IS_SHOW", "ai.access.CHAT", "ai.access.VOICE", "ai.action.agent.view", "ai.action.knowledge_base.view",
    "billing", "billing.action.view",
    "calling_rates.IS_SHOW", "calling_rates.action.view",
    "campaign", "campaign.IS_SHOW", "campaign.action", "campaign.action.view",
    "chat", "chat.IS_SHOW", "chat.action", "chat.action.view",
    "contact", "contact.IS_SHOW", "contact.action", "contact.action.view",
    "integration.IS_SHOW", "integration.action.view",
    "messages.IS_SHOW", "messages.action.send_fax", "messages.action.send_message", "messages.action.send_mms",
    "monitoring.access.ALL_CALLS", "monitoring.action.barge", "monitoring.action.hangup", "monitoring.action.listen",
    "monitoring.action.view", "monitoring.action.wishper",
    "monitoring_features.action", "monitoring_features.action.intercept",
    "omni_channel", "omni_channel.IS_SHOW", "omni_channel.access", "omni_channel.action.view",
    "phone_system_action", "phone_system_action.IS_SHOW", "phone_system_action.access", "phone_system_action.access.ANNOUNCEMENT",
    "phone_system_action.access.DEPARTMENT", "phone_system_action.access.IVR", "phone_system_action.access.QUEUE",
    "phone_system_action.action", "phone_system_action.action.add", "phone_system_action.action.view",
    "reports.IS_SHOW", "reports.action", "reports.action.call_recording_listen", "reports.action.sms",
    "settings.action.greeting", "settings.action.greeting.view",
    "video", "video.IS_SHOW", "video.access.RECORDING", "video.action", "video.action.create", "video.action.view",
    "virtual_numbers", "virtual_numbers.action", "virtual_numbers.action.assign_number", "virtual_numbers.action.buy",
    "virtual_numbers.action.view",
]);

/* default-api's own reads that are not in a table of its own. */
exports.SWITCHES_THE_SERVER_READS = Object.freeze([
    /* helpers/DialTierGuard: which dialling modes a Sell plan's campaign may use */
    "campaign.access.POWER_DIALER", "campaign.access.PROGRESSIVE_DIALER", "campaign.access.PREDICTIVE_DIALER",
    /* controllers/VideoController: the whole `video` part goes to the meeting */
    "video",
]);

/* Add-ons whose HELD ROWS some code counts and acts on, by the add-on's key. */
exports.HOLDING_READERS = Object.freeze([
    /* helpers/faxLicenceStore.capacityFor: a fax line needs a fax licence */
    "fax",
]);

/** The paths a text of TypeScript reads out of a feature tree, comments left
 *  out: every `plan_features.a.b.c` property chain and every route guard's
 *  `feature: 'a.b'` / `permission: 'a.b.c'`. This is how the list above was
 *  made, and how the test makes it again. */
function switchesReadBy(source) {
    const code = String(source || "").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:'"`])\/\/[^\n]*/g, "$1");
    const found = new Set();
    for (const hit of code.matchAll(/plan_features((?:\??\.[A-Za-z_][A-Za-z0-9_]*)+)/g)) found.add(hit[1].replace(/\?/g, "").slice(1));
    for (const hit of code.matchAll(/\b(?:feature|permission):\s*['"]([A-Za-z_]+(?:\.[A-Za-z_]+)+)['"]/g)) found.add(hit[1]);
    /* the tree is stored wrapped in itself; unwrapping it is not reading a switch */
    found.delete("plan_features");
    return [...found].sort();
}
exports.switchesReadBy = switchesReadBy;

/** What code reads, as the answer is made: the two lists above, the plan
    guard's own keys (`guardKeys`, from its table) and any others handed in. */
function readers({ guardKeys, holders } = {}) {
    return {
        switches: [...new Set([
            ...exports.SWITCHES_THE_PORTAL_READS,
            ...exports.SWITCHES_THE_SERVER_READS,
            ...(Array.isArray(guardKeys) ? guardKeys.map(text).filter(Boolean) : []),
        ])],
        holders: [...new Set([...exports.HOLDING_READERS, ...(Array.isArray(holders) ? holders : [])].map((key) => text(key).toLowerCase()).filter(Boolean))],
    };
}
exports.readers = readers;

/** Is this dotted path read by any code? It is one of `switches`, or sits
    under one of them. A path that is only the START of something read
    (`messages`, when what is read is `messages.IS_SHOW`) is not: nothing
    reads the whole of it. */
function switchIsRead(path, switches) {
    const key = text(path);
    if (!key) return false;
    return (Array.isArray(switches) ? switches : []).some((read) => key === read || key.startsWith(`${read}.`));
}
exports.switchIsRead = switchIsRead;

/** Does this add-on do anything? True when its switch is one some code reads,
 *  or when some code reads what companies hold of it. False is an add-on that
 *  can be bought and changes nothing: the money is taken and the customer has
 *  what they had. `known` is `readers()`. */
function doesSomething(entry, known) {
    const row = plain(entry);
    if (!row) return false;
    const reads = known || readers();
    if (reads.holders.includes(text(row.addon_key || row.id).toLowerCase())) return true;
    return switchIsRead(row.entitlement_key, reads.switches);
}
exports.doesSomething = doesSomething;

/** The add-on list's rows, each with `does_something`. Nothing else changes. */
function adminAddonRows(rows, known) {
    return (Array.isArray(rows) ? rows : []).map((entry) => {
        const row = plain(entry);
        return Object.assign({}, row, { does_something: doesSomething(row, known) });
    });
}
exports.adminAddonRows = adminAddonRows;

/* =============================================================================
 * 3. A company's plan
 * ========================================================================== */

exports.COMPANY_NOT_FOUND = "Company not found.";
exports.COMPANY_NOT_NAMED = "Say which company: company_uuid.";

/** POST /api/admin/company-ops/overview, read from its body. */
function overviewAsk(body) {
    const companyUuid = idOf(body && body.company_uuid);
    return companyUuid ? { ok: true, companyUuid } : refuse(exports.COMPANY_NOT_NAMED);
}
exports.overviewAsk = overviewAsk;

/** The company's status in the back office's words: ACTIVE, EXPIRED,
 *  SUSPENDED or INACTIVE. A suspended and a deactivated company are both
 *  STORED as INACTIVE (controllers/Admin/CompanyOpsController); which of the
 *  two it was is the last status action an administrator took, and that is
 *  where it is read from - as the Manage drawer already reads it. */
function companyStatus(planStatus, lastStatusAction) {
    const stored = text(planStatus).toUpperCase();
    if (!stored) return null;
    return stored === "INACTIVE" && text(lastStatusAction) === "status:SUSPENDED" ? "SUSPENDED" : stored;
}
exports.companyStatus = companyStatus;

/** The seats the next renewal will charge for: the company's seats less the
 *  ones waiting to be given up. It is the figure the tenant's own
 *  current-plan answer hands to the next bill (controllers/UserController:
 *  `payable_licenses`); test/patched-admin.test.cjs runs that handler beside
 *  this and compares. Null when the company's seats are not a figure. */
function payableSeats(licenses, licenceRows) {
    const seats = given(licenses);
    if (seats === null) return null;
    const revoked = (Array.isArray(licenceRows) ? licenceRows : []).filter((row) => Boolean(row && row.is_license_revoked)).length;
    return Number(seats - revoked);
}
exports.payableSeats = payableSeats;

/** What a seat cost when the company bought the plan it is on: the price kept
 *  at the purchase (`purchase_plan_detail`), read by the renewal's own rule
 *  for what a seat costs. Null when nothing was kept, when it cannot be read,
 *  or when what was kept is for another plan than the one the company is on. */
function costBoughtAt(company, seatCost) {
    const row = plain(company);
    const bought = asObject(row && row.purchase_plan_detail);
    if (!bought || typeof seatCost !== "function") return null;
    if (text(bought.plan_uuid) && text(bought.plan_uuid) !== text(row.plan_uuid)) return null;
    return seatCost(bought);
}
exports.costBoughtAt = costBoughtAt;

/** One add-on the company holds, field by named field. `included` is whether
    the plan the company is on includes it - the renewal then charges nothing
    for it, whatever price the row carries. */
function heldAddon(entry) {
    const row = plain(entry);
    return {
        uuid: row.uuid,
        addon_id: row.addon_id,
        name: row.name,
        qty: count(row.qty),
        unit_price: given(row.unit_price),
        per: row.per || null,
        status: row.status,
        starts_at: day(row.starts_at),
        ends_at: day(row.ends_at),
        included: row.included_in_plan === true,
    };
}
exports.heldAddon = heldAddon;

/** A plan change or a cancellation that is waiting for the next billing date,
 *  or null. `type` is what was asked: "UPGRADE", "DOWNGRADE" or "CANCEL". */
function pendingRequest(request, requestedPlan) {
    const row = plain(request);
    if (!row) return null;
    const plan = plain(requestedPlan);
    const cancel = text(row.action_type).toUpperCase() === "CANCEL";
    return {
        type: text(row.action_type).toUpperCase() || null,
        /* a cancellation moves the company to no plan; the row still names the one it is leaving */
        plan_uuid: cancel ? null : text(row.plan_uuid) || null,
        plan_name: cancel ? null : (plan && plan.plan_name) || null,
        effective_on: day(row.next_billing_date),
    };
}
exports.pendingRequest = pendingRequest;

const STATUS_WORD = { ACTIVE: "activated", SUSPENDED: "suspended", INACTIVE: "deactivated" };
const dollars = (value) => { const amount = given(value); return amount === null ? null : `$${amount.toFixed(2)}`; };

/** What one administrator's action did, in a sentence, from what was kept of
    the company before and after it; then the reason they gave. */
function historyDetail(action, before, after, reason) {
    const was = asObject(before) || {};
    const is = asObject(after) || {};
    const kind = text(action);
    let what = "";
    if (kind === "plan") {
        const seats = given(is.licenses) !== null && given(is.licenses) !== given(was.licenses) ? `, ${given(is.licenses)} seats` : "";
        what = text(is.plan_name) ? `Plan changed to ${text(is.plan_name)}${seats}` : "Plan changed";
    }
    else if (kind === "validity") what = day(is.plan_expiration_date) ? `Plan now ends on ${day(is.plan_expiration_date)}` : "Plan end date changed";
    else if (kind.startsWith("status:")) what = STATUS_WORD[kind.slice(7)] ? `Company ${STATUS_WORD[kind.slice(7)]}` : "";
    else if (kind.startsWith("funds:")) {
        const moved = given(is.amount) !== null && given(was.amount) !== null ? dollars(Math.abs(given(is.amount) - given(was.amount))) : null;
        what = `${kind === "funds:add" ? "Added" : "Deducted"}${moved ? ` ${moved}` : ""}${dollars(is.amount) ? `; balance ${dollars(is.amount)}` : ""}`;
    }
    const why = text(reason);
    return [what, why].filter(Boolean).join(" - ") || null;
}
exports.historyDetail = historyDetail;

/** One row of `history`: `{ at, admin, action, detail }`. */
function historyRow(row) {
    return {
        at: stamp(row.created_at),
        admin: text(row.admin_email) || null,
        action: text(row.action) || null,
        detail: historyDetail(row.action, row.before_state, row.after_state, row.reason),
    };
}
exports.historyRow = historyRow;

exports.HISTORY_LIMIT = 20;
/** The last actions administrators took on a company, newest first. */
function historyStatement(companyUuid) {
    return {
        sql: "SELECT action, admin_email, reason, before_state, after_state, created_at FROM admin_company_actions WHERE company_uuid = :company ORDER BY id DESC LIMIT :limit",
        replacements: { company: companyUuid, limit: exports.HISTORY_LIMIT },
    };
}
exports.historyStatement = historyStatement;
/** The last time an administrator set the company's status, whenever it was. */
function lastStatusStatement(companyUuid) {
    return {
        sql: "SELECT action FROM admin_company_actions WHERE company_uuid = :company AND action LIKE 'status:%' ORDER BY id DESC LIMIT 1",
        replacements: { company: companyUuid },
    };
}
exports.lastStatusStatement = lastStatusStatement;

/* The parts of the overview that can fail to be read, in the order they are
   named in `unread`. Each is the path of the key it leaves null (or, for the
   company's status, unable to tell suspended from deactivated). */
const OVERVIEW_PARTS = ["plan", "company.status", "next_bill.plan_amount", "next_bill.addons", "addons", "pending_request", "pending_request.plan_name", "history"];
exports.OVERVIEW_PARTS = OVERVIEW_PARTS;

/** The answer of POST /api/admin/company-ops/overview.
 *
 *  `nextBill` is helpers/planWiringStore.nextBill's `next_bill` - the object
 *  the tenant's current-plan answer carries - handed in whole and handed on
 *  whole. `history` is null when it could not be read, [] when there is none.
 *
 *  `unread` names the parts that COULD NOT BE READ, so that a null that means
 *  "not read" is told from a null that means "none": `pending_request: null`
 *  with "pending_request" in `unread` is "it is not known whether anything is
 *  waiting", and with it absent is "nothing is waiting". It is [] when
 *  everything was read. `failed` is what the caller could not read (names
 *  from OVERVIEW_PARTS); the next bill's own nulls are added here - its
 *  add-ons are null only when they could not be read. A plan amount that is
 *  null because no price is set is NOT in `unread`: that was read, and there
 *  is none. */
function overview({ company, plan, lastStatusAction, nextBill, held, request, requestedPlan, history, seatCost, failed } = {}) {
    const row = plain(company);
    const planRow = plain(plan);
    const notRead = new Set(Array.isArray(failed) ? failed : []);
    if (!nextBill) { notRead.add("next_bill.plan_amount"); notRead.add("next_bill.addons"); }
    else if (nextBill.addons === null || nextBill.addons === undefined) notRead.add("next_bill.addons");
    if (!Array.isArray(held)) notRead.add("addons");
    if (!Array.isArray(history)) notRead.add("history");
    return {
        company: {
            uuid: row.uuid,
            name: row.name,
            status: companyStatus(row.plan_status, lastStatusAction),
            is_trial: row.is_trial,
            plan_status: row.plan_status,
            plan_expiration_date: day(row.plan_expiration_date),
            plan_duration: given(row.plan_duration),
            seats: count(row.licenses),
        },
        plan: text(row.plan_uuid) ? {
            uuid: text(row.plan_uuid),
            name: (planRow && planRow.plan_name) || null,
            product_line: (planRow && planRow.product_line) || null,
            status: (planRow && planRow.status) || null,
            cost_bought_at: costBoughtAt(row, seatCost),
        } : null,
        next_bill: nextBill === undefined ? null : nextBill,
        addons: Array.isArray(held) ? held.map(heldAddon) : null,
        pending_request: pendingRequest(request, requestedPlan),
        history: Array.isArray(history) ? history.map(historyRow) : null,
        unread: OVERVIEW_PARTS.filter((name) => notRead.has(name)),
    };
}
exports.overview = overview;

/* =============================================================================
 * 4. Fax lines
 * ========================================================================== */

exports.FAX_LINE_STATES = Object.freeze(["live", "released", "gone"]);

/* How long a released number is kept before the nightly job gives it back to
   the carrier. It is the job's own figure (controllers/CronController.
   cleanupDeletedDIDNumbersCron: `subtract(30, "days")`) - test/
   patched-admin.test.cjs reads the job's file and fails if the two differ. */
exports.RELEASE_KEEP_DAYS = 30;

exports.FAX_LINES_DEFAULT_LIMIT = 25;
exports.FAX_LINES_MAX_LIMIT = 200;
exports.FAX_LINES_BAD_STATE = "The state must be live, released or gone.";
exports.FAX_LINES_BAD_COMPANY = "That is not a company's id.";
exports.FAX_LINES_BAD_PAGE = "The page and the limit must be whole numbers of 1 or more.";
/* The furthest page that is answered. Not a figure of the business: a page
   number beyond anything the table could hold is refused in a sentence here,
   so that it never reaches the database as an offset it would refuse in words
   of its own. */
exports.FAX_LINES_MAX_PAGE = 10000;
exports.FAX_LINES_PAGE_TOO_FAR = "There is no page that far: the page must be no more than 10000.";

/** POST /api/admin/fax/lines, read from its body:
 *  `{ company_uuid?, state?, search?, page?, limit? }`. Nothing asked for is
 *  every line; something asked for that cannot be read is refused, not
 *  ignored - a filter that silently does not apply shows the wrong lines. */
function faxLinesAsk(body) {
    const asked = body && typeof body === "object" ? body : {};
    const ask = { ok: true, companyUuid: null, state: null, search: "", page: 1, limit: exports.FAX_LINES_DEFAULT_LIMIT };
    if (!blank(asked.company_uuid)) {
        ask.companyUuid = idOf(asked.company_uuid);
        if (!ask.companyUuid) return refuse(exports.FAX_LINES_BAD_COMPANY);
    }
    if (!blank(asked.state)) {
        if (!exports.FAX_LINE_STATES.includes(asked.state)) return refuse(exports.FAX_LINES_BAD_STATE);
        ask.state = asked.state;
    }
    if (!blank(asked.search)) ask.search = String(asked.search).trim().slice(0, 60);
    for (const name of ["page", "limit"]) {
        if (blank(asked[name])) continue;
        const figure = given(asked[name]);
        if (figure === null || !Number.isInteger(figure) || figure < 1) return refuse(exports.FAX_LINES_BAD_PAGE);
        ask[name] = figure;
    }
    if (ask.page > exports.FAX_LINES_MAX_PAGE) return refuse(exports.FAX_LINES_PAGE_TOO_FAR);
    ask.limit = Math.min(ask.limit, exports.FAX_LINES_MAX_LIMIT);
    return ask;
}
exports.faxLinesAsk = faxLinesAsk;

/* Every fax line there is or was, one row each, in the three places a line
 * can be:
 *
 *   did_numbers, not released        live
 *   did_numbers, released            released: out of service, kept for
 *                                    RELEASE_KEEP_DAYS, then given back
 *   deleted_did_numbers              gone: the nightly job gave it back and
 *                                    moved the row here. This table has no
 *                                    `is_fax_enabled` column; a fax line is
 *                                    known in it by the `features` every fax
 *                                    line's row is made with (["fax"])
 *
 * with the company's name and the person's beside it. Nothing of a fax - no
 * document, no file name, no address - is in any of these tables' columns
 * that are read here. */
const FAX_LINES_FROM = "FROM ("
    + "SELECT d.uuid, d.did_number, d.company_uuid, d.user_uuid, d.did_id AS carrier_id, d.created_at AS added_at, d.deleted_at AS released_at,"
    + " CASE WHEN d.deleted_at IS NULL THEN 'live' ELSE 'released' END AS state"
    + " FROM did_numbers d WHERE d.is_fax_enabled = 1"
    + " UNION ALL "
    + "SELECT x.uuid, x.did_number, x.company_uuid, x.user_uuid, x.did_id, x.created_at, x.deleted_at, 'gone'"
    + " FROM deleted_did_numbers x WHERE JSON_CONTAINS(x.features, '\"fax\"')"
    + ") f"
    + " LEFT JOIN companies c ON c.uuid = f.company_uuid"
    + " LEFT JOIN users u ON u.uuid = f.user_uuid AND u.company_uuid = f.company_uuid";

/* What is typed into the search, as a LIKE pattern that means those letters. */
const likeOf = (value) => `%${String(value).replace(/[\\%_]/g, (letter) => `\\${letter}`)}%`;

/** The two statements of the list: the page, and how many there are in all.
 *  The filters, the order and the page are the DATABASE's work - every value
 *  asked for travels as a replacement, never as text in the statement. */
function faxLinesStatements(ask, org) {
    const where = [];
    const replacements = {};
    const scope = orgOf(org);
    if (scope) { where.push("c.website_uuid = :org"); replacements.org = scope; }
    if (ask.companyUuid) { where.push("f.company_uuid = :company"); replacements.company = ask.companyUuid; }
    if (ask.state) { where.push("f.state = :state"); replacements.state = ask.state; }
    if (ask.search) {
        const parts = ["c.name LIKE :search", "CONCAT_WS(' ', u.first_name, u.last_name) LIKE :search"];
        replacements.search = likeOf(ask.search);
        const digits = ask.search.replace(/\D/g, "");
        if (digits.length >= 2) { parts.push("REPLACE(f.did_number, '+', '') LIKE :digits"); replacements.digits = likeOf(digits); }
        where.push(`(${parts.join(" OR ")})`);
    }
    const filter = where.length ? ` WHERE ${where.join(" AND ")}` : "";
    return {
        list: {
            /* (the company's plan is read for one thing: whether that plan includes the licence) */
            sql: "SELECT f.uuid, f.did_number, f.company_uuid, c.name AS company_name, c.plan_uuid AS company_plan_uuid, f.user_uuid, u.first_name, u.last_name,"
                + ` f.state, f.added_at, f.released_at, f.carrier_id ${FAX_LINES_FROM}${filter}`
                + " ORDER BY FIELD(f.state, 'live', 'released', 'gone'), f.added_at DESC, f.did_number LIMIT :limit OFFSET :offset",
            replacements: Object.assign({}, replacements, { limit: ask.limit, offset: (ask.page - 1) * ask.limit }),
        },
        count: { sql: `SELECT COUNT(*) AS total ${FAX_LINES_FROM}${filter}`, replacements },
    };
}
exports.faxLinesStatements = faxLinesStatements;

/** Does the row carry the carrier's own id for the NUMBER? The carrier knows
 *  a number by a long run of digits. Rows made before lines were added with a
 *  licence kept an ORDER LINE's id there instead - a uuid, which the carrier
 *  does not know the number by (helpers/faxCarrier says why nothing trusts
 *  it) - and a number that had not appeared at the carrier when its row was
 *  written has nothing. */
function carrierIdKnown(carrierId) {
    return /^\d{6,}$/.test(text(carrierId));
}
exports.carrierIdKnown = carrierIdKnown;

/** Which licence row stands behind each LIVE fax line of one company.
 *
 *  Nothing ties a line to a licence row: a company holds so many licences and
 *  has so many lines. So they are matched in order - the oldest line first,
 *  and licences that are STAYING before ones that have been stopped and are
 *  running out, because a line needs a licence that is staying (the rule
 *  helpers/faxLicence.capacity counts by). A line beyond what the company
 *  holds has none.
 *
 *    lineUuids   the company's live fax lines, oldest first
 *    rows        its fax licence rows, each as it is STORED - with
 *                `included_in_plan: true` on a row the company's plan
 *                includes (the renewal's own answer, faxLicenceStore.
 *                rowsForRenewal)
 *    capacity    helpers/faxLicence.capacity, handed in: asked of ONE row it
 *                says how many of its licences are held and how many stay
 *
 *  Gives a Map of line uuid -> `{ status, unit_price, ends_at, included }`.
 *  `unit_price` is the price the row carries; `included` is whether the plan
 *  includes the licence - the renewal then charges nothing for it, whatever
 *  that price is. An included licence is stored at the list price, so without
 *  `included` a free licence read as one that costs. */
function licencesFor(lineUuids, rows, capacity, today) {
    const units = [];
    const list = (Array.isArray(rows) ? rows : []).map(plain).filter(Boolean)
        .sort((a, b) => String(day(a.starts_at) || "").localeCompare(String(day(b.starts_at) || "")) || String(a.uuid).localeCompare(String(b.uuid)));
    for (const staying of [true, false]) {
        for (const row of list) {
            const held = capacity([row], 0, today);
            if ((held.continuing > 0) !== staying) continue;
            for (let unit = 0; unit < held.held; unit += 1) units.push({ status: row.status, unit_price: given(row.unit_price), ends_at: day(row.ends_at), included: row.included_in_plan === true });
        }
    }
    const behind = new Map();
    (Array.isArray(lineUuids) ? lineUuids : []).forEach((uuid, index) => { if (units[index]) behind.set(uuid, units[index]); });
    return behind;
}
exports.licencesFor = licencesFor;

/** One row of the fax lines list, made FIELD BY NAMED FIELD from what the
 *  database's row says - so that whatever else that row might one day carry,
 *  none of it reaches the answer. There is no document, file name, address or
 *  fax content among these names.
 *
 *    raw       the statement's row
 *    usage     this month's figures for the line (helpers/faxLicence.
 *              usageLines' entry), or null when the SMS service could not be
 *              asked: then every figure is null, not 0
 *    licence   licencesFor's entry, or nothing
 *    licenceUnread   true when the company's licences (or whether its plan
 *              includes them) could not be read
 *
 *  `unread` names what could not be read for THIS row: "licence" on a live
 *  line whose licence is null because it could not be read (without it, null
 *  is "the company holds none for this line"), "usage" when the five figures
 *  are null. It is [] when everything was read. */
function faxLineRow(raw, { now, usage, licence, licenceUnread } = {}) {
    const state = exports.FAX_LINE_STATES.includes(raw.state) ? raw.state : null;
    const released = state === "live" ? null : moment(raw.released_at);
    const due = state === "released" && released ? new Date(released.getTime() + exports.RELEASE_KEEP_DAYS * DAY_MS) : null;
    const at = moment(now) || new Date();
    const figure = (name) => (usage ? given(usage[name]) : null);
    return {
        uuid: raw.uuid,
        did_number: raw.did_number,
        company_uuid: raw.company_uuid || null,
        company_name: raw.company_name || null,
        user_uuid: raw.user_uuid || null,
        user_name: raw.user_uuid ? [raw.first_name, raw.last_name].map(text).filter(Boolean).join(" ") || null : null,
        state,
        added_on: day(raw.added_at),
        released_at: released ? released.toISOString() : null,
        /* the day the nightly job gives it back, and how many days that is from now */
        release_on: due ? day(due) : null,
        days_left: due ? Math.max(Math.ceil((due.getTime() - at.getTime()) / DAY_MS), 0) : null,
        licence: state === "live" && licence && !licenceUnread ? { status: licence.status, unit_price: licence.unit_price, ends_at: licence.ends_at, included: licence.included === true } : null,
        used: figure("used"),
        remaining: figure("remaining"),
        faxes: figure("faxes"),
        charged_pages: figure("charged_pages"),
        cost: figure("cost"),
        carrier_id_known: carrierIdKnown(raw.carrier_id),
        unread: [state === "live" && licenceUnread ? "licence" : null, usage ? null : "usage"].filter(Boolean),
    };
}
exports.faxLineRow = faxLineRow;

/** The answer of POST /api/admin/fax/lines. `includedUnread` is true when
    what a line includes could not be read: `included_pages` is then null and
    `unread` says ["included_pages"] - without it, null is "not set". */
function faxLinesAnswer({ ask, total, includedPages, includedUnread, rows } = {}) {
    return {
        total: count(total), page: ask.page, limit: ask.limit,
        included_pages: includedUnread ? null : count(includedPages),
        rows,
        unread: includedUnread ? ["included_pages"] : [],
    };
}
exports.faxLinesAnswer = faxLinesAnswer;

/* =============================================================================
 * 5. What the carrier says about one line
 * ========================================================================== */

exports.LINE_NOT_NAMED = "Say which fax line: uuid.";
exports.LINE_NOT_FOUND = "That fax line was not found.";
exports.CARRIER_NOT_ASKED = "The carrier could not be asked about this number just now. Nothing was changed. Please try again in a moment.";
/* How many times a minute one administrator may ask the carrier, and what is
   said to the one who asks more. A patience, not a price: each question is a
   call to the carrier on the provider's account. */
exports.CARRIER_ASKS_A_MINUTE = 10;
exports.CARRIER_TOO_MANY = "The carrier has been asked too many times in a minute. Please try again in a minute.";
exports.NOT_READ_NOW = "That could not be read just now. Nothing was changed. Please try again in a moment.";

/** POST /api/admin/fax/lines/carrier, read from its body: `{ uuid }`. */
function carrierAsk(body) {
    const uuid = idOf(body && body.uuid);
    return uuid ? { ok: true, uuid } : refuse(exports.LINE_NOT_NAMED);
}
exports.carrierAsk = carrierAsk;

/** One fax line by its id, wherever it is - with its number and its company,
    which is all the lookup needs. */
function faxLineStatement(uuid, org) {
    const scope = orgOf(org);
    return {
        sql: "SELECT f.did_number, f.company_uuid FROM ("
            + "SELECT d.uuid, d.did_number, d.company_uuid FROM did_numbers d WHERE d.is_fax_enabled = 1 AND d.uuid = :uuid"
            + " UNION ALL "
            + "SELECT x.uuid, x.did_number, x.company_uuid FROM deleted_did_numbers x WHERE JSON_CONTAINS(x.features, '\"fax\"') AND x.uuid = :uuid"
            + `) f${scope ? " JOIN companies c ON c.uuid = f.company_uuid AND c.website_uuid = :org" : ""} LIMIT 1`,
        replacements: Object.assign({ uuid }, scope ? { org: scope } : {}),
    };
}
exports.faxLineStatement = faxLineStatement;

/** `{ listed, status, application }` from helpers/faxCarrier.findNumber's
 *  answer: whether the carrier lists the number on the account, the status it
 *  gives it, and the application (the carrier's connection) it is attached
 *  to. An answer that is not one is null - the caller then says the carrier
 *  could not be asked; it does not guess. The carrier's id for the number is
 *  not handed on. */
function carrierAnswer(found) {
    if (!found || typeof found.listed !== "boolean") return null;
    if (!found.listed) return { listed: false, status: null, application: null };
    return { listed: true, status: text(found.status) || null, application: text(found.connectionId) || null };
}
exports.carrierAnswer = carrierAnswer;

function carrierNotAskedLine({ uuid, error } = {}) {
    return `BACK_OFFICE_CARRIER_NOT_ASKED line=${text(uuid) || "unknown"} reason=${text((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200) || "unknown"}`;
}
exports.carrierNotAskedLine = carrierNotAskedLine;

/* =============================================================================
 * 6. The number stock
 * ========================================================================== */

/** Which of these stock rows are fax lines: ONE statement for the page. A row
    of the list is a number on an account (or released from one), a number in
    the archive, or a number on the shelf - which is never a fax line. */
function stockFaxStatement(uuids) {
    return {
        sql: "SELECT d.uuid FROM did_numbers d WHERE d.is_fax_enabled = 1 AND d.uuid IN (:uuids)"
            + " UNION ALL SELECT x.uuid FROM deleted_did_numbers x WHERE JSON_CONTAINS(x.features, '\"fax\"') AND x.uuid IN (:uuids)",
        replacements: { uuids },
    };
}
exports.stockFaxStatement = stockFaxStatement;

/* Where a stock row sits when its number is on a company's account now. */
const ON_AN_ACCOUNT = ["live"];

/** One stock row with the two things it did not say:
 *
 *    is_fax_line   true, false - or null when that could not be read
 *    sold_to       `{ company_uuid, company_name }` while the number is on a
 *                  company's account; null for a number on the shelf, held,
 *                  being ordered or failed, and for one that has been
 *                  released (its `company_uuid` and `company_name`, which the
 *                  row has always carried, still say who had it)
 *
 *  `state`, `stage` and `status` are left exactly as the list makes them. */
function stockRow(row, faxUuids) {
    const onAccount = ON_AN_ACCOUNT.includes(row.stage) && text(row.company_uuid) !== "";
    return Object.assign({}, row, {
        is_fax_line: faxUuids ? faxUuids.has(row.uuid) : null,
        sold_to: onAccount ? { company_uuid: row.company_uuid, company_name: row.company_name || null } : null,
    });
}
exports.stockRow = stockRow;

/** The stock list's answer with every row so marked; the rest of it untouched. */
function stockAnswer(answer, faxUuids) {
    if (!answer || !Array.isArray(answer.rows)) return answer;
    return Object.assign({}, answer, { rows: answer.rows.map((row) => stockRow(row, faxUuids)) });
}
exports.stockAnswer = stockAnswer;

/* =============================================================================
 * 7. The company record the back office is given (MCM_BACK_OFFICE_API_V2)
 * ========================================================================== */

/* GET /api/admin/company/info/:uuid answered the company's WHOLE row to the
 * back-office browser: the payment provider's customer id (`stripe_token`),
 * the name of the company's own database (`db_name`), the row's internal id,
 * a second copy of its feature tree, and the two proof columns. The answer is
 * now made of the fields the back office's screens read, by name, and of
 * nothing else:
 *
 *   UserInfo/Layout/Sidebar                  name
 *   UserInfo/Screens/Profile                 uuid, name, address, city, state, country, postal_code,
 *                                            plan_start_date, plan_expiration_date, amount,
 *                                            did_count, members_count, plan.plan_name
 *   UserInfo/Screens/Settings                plan_uuid, plan_duration
 *   UserInfo/Screens/PlanDetails (the build  licenses, extra_storage_space,
 *     that is deployed)                      plan.free_storage, plan.per_gb_price
 *   CompanyPlanDetails/overview (the Plan    uuid, name, is_trial, plan_status, plan_expiration_date,
 *     Details fallback)                      plan_duration, licenses, plan_uuid, plan.uuid, plan.plan_name
 *   UserInfo/Layout/CompanyHeader (the       name, amount, plan.plan_name, plan_start_date,
 *     company's header, and the Manage       plan_expiration_date; its status in words (companyRow
 *     drawer it opens with the record)       statusWords): plan_status, and for "Registration
 *                                            pending" payment_verified, free_did, email_verified;
 *                                            the drawer (ManageCompanyDrawer, CompanyIdentity
 *                                            companyFacts): uuid, plan_uuid, plan.uuid, licenses,
 *                                            plan_duration, is_trial, "customer since" created_at,
 *                                            the verified marks email_verified and payment_verified,
 *                                            did_count, members_count
 *   UserInfo/Screens/Profile                 also "Registered": created_at
 *
 * (created_at, email_verified, payment_verified and free_did were left out of
 * the first cut of this list, which read only `companyInfo.<field>`; the
 * header and the drawer read the same record under other names. They are a
 * date and three yes/no flags - nothing of a payment, a database or a proof.)
 *
 * (Those screens also ask for `phone`, `email`, `account_number`, `users`,
 * `sms`, `cost`, `plan.monthly_cost` and `plan.cloud_space_amount`, which the
 * row never had: they were undefined before and are undefined now.) No screen
 * shows a proof, so `address_proofs` and `identity_proofs` are not answered. */
const COMPANY_INFO_FIELDS = Object.freeze([
    "uuid", "name", "address", "city", "state", "country", "postal_code",
    "plan_uuid", "plan_duration", "plan_start_date", "plan_expiration_date", "plan_status", "is_trial",
    "licenses", "amount", "extra_storage_space", "did_count", "members_count",
    "created_at", "email_verified", "payment_verified", "free_did",
]);
exports.COMPANY_INFO_FIELDS = COMPANY_INFO_FIELDS;
const COMPANY_INFO_PLAN_FIELDS = Object.freeze(["uuid", "plan_name", "free_storage", "per_gb_price"]);
exports.COMPANY_INFO_PLAN_FIELDS = COMPANY_INFO_PLAN_FIELDS;

const named = (row, names) => {
    const made = {};
    for (const name of names) made[name] = row[name] === undefined ? null : row[name];
    return made;
};

/** The company record the back office is given: the named fields, each with
    the value the row had, and its plan's four. */
function companyInfo(entry) {
    const row = plain(entry && typeof entry.toJSON === "function" ? entry.toJSON() : entry);
    if (!row || typeof row !== "object") return null;
    const plan = row.plan && typeof row.plan.toJSON === "function" ? row.plan.toJSON() : plain(row.plan);
    return Object.assign(named(row, COMPANY_INFO_FIELDS), { plan: plan && typeof plan === "object" ? named(plan, COMPANY_INFO_PLAN_FIELDS) : null });
}
exports.companyInfo = companyInfo;

/* One line for the log when a part of an answer could not be read. */
function unreadLine(part, error) {
    return `BACK_OFFICE_UNREAD part=${text(part) || "unknown"} reason=${text((error && error.message) || error).replace(/\s+/g, " ").slice(0, 200) || "unknown"}`;
}
exports.unreadLine = unreadLine;
