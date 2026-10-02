"use strict";
/* What the two command-line scripts decide - with no database in it, so it can
 * be tested:
 *
 *   set-fax-licence-config.sh   the command-line twin of the back office's
 *                               Add-ons screen, row `fax`
 *   backfill-fax-licences.sh    gives each company one licence per fax number
 *                               it already has
 *
 * The scripts read the database, hand what they read to these functions, print
 * what comes back and - only with --apply - write it.
 *
 * Neither invents a figure. The config script writes the values it was given
 * on the command line and nothing else; a setting with no flag is left exactly
 * as it is. The backfill prices a licence at what its number was paying.
 *
 * Not installed into default-api. Tested by fax-licence/test/scripts.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const faxLicence = require("./faxLicence");

const text = (value) => String(value === null || value === undefined ? "" : value).trim();

/* --- set-fax-licence-config.sh ------------------------------------------------- */

const NONE = "none";
const decimal = (places) => new RegExp(`^\\d{1,6}(\\.\\d{1,${places}})?$`);
const WHOLE = /^\d{1,9}$/;

/* flag -> how its value is read. `null` from a reader means "not a value". */
const FLAGS = {
    "--price": { key: "price", hint: "a price per line per month, e.g. 12 or 12.50", read: (v) => (decimal(4).test(v) ? Number(v) : null) },
    "--setup-fee": { key: "setupFee", hint: "a one-off fee, e.g. 0 or 4.99", read: (v) => (decimal(2).test(v) ? Number(v) : null) },
    "--included-pages": { key: "includedPages", hint: `a whole number of pages a month, or "${NONE}" to leave lines with no allowance`, read: (v) => (v === NONE ? NONE : (WHOLE.test(v) ? Number(v) : null)) },
    "--max-pages-per-fax": { key: "maxPagesPerFax", hint: `a whole number of at least 1, or "${NONE}" for no limit of its own`, read: (v) => (v === NONE ? NONE : (WHOLE.test(v) && Number(v) >= 1 ? Number(v) : null)) },
    "--max-lines": { key: "maxLines", hint: `a whole number of at least 1, or "${NONE}" for no limit`, read: (v) => (v === NONE ? NONE : (WHOLE.test(v) && Number(v) >= 1 ? Number(v) : null)) },
    "--on-sale": { key: "onSale", hint: "yes or no", read: (v) => (v === "yes" ? true : (v === "no" ? false : null)) },
};
exports.CONFIG_FLAGS = Object.keys(FLAGS);

/** The command line of set-fax-licence-config.sh.
 *
 *    { ok: true, apply, changes }    `changes` holds only what was given
 *    { ok: false, message }
 *
 *  Every flag is optional and none has a default. A flag given twice, a flag
 *  with no value, a value that is not one, and anything unknown are refused. */
function parseConfigFlags(argv) {
    const args = Array.isArray(argv) ? argv.slice() : [];
    const changes = {};
    let apply = false;
    for (let i = 0; i < args.length; i += 1) {
        const flag = args[i];
        if (flag === "--apply") {
            if (apply) return { ok: false, message: "--apply was given twice." };
            apply = true;
            continue;
        }
        const known = FLAGS[flag];
        if (!known) return { ok: false, message: `unknown argument '${flag}'.` };
        if (known.key in changes) return { ok: false, message: `${flag} was given twice.` };
        if (i + 1 >= args.length) return { ok: false, message: `${flag} needs a value: ${known.hint}.` };
        const value = known.read(String(args[i + 1]).trim());
        if (value === null) return { ok: false, message: `${flag} '${args[i + 1]}' is not ${known.hint}.` };
        changes[known.key] = value;
        i += 1;
    }
    if (apply && !Object.keys(changes).length) {
        return { ok: false, message: "--apply was given with nothing to write. Name the settings to change; none has a default." };
    }
    return { ok: true, apply, changes };
}
exports.parseConfigFlags = parseConfigFlags;

const grantsOf = (value) => {
    if (typeof value === "string") {
        try { return grantsOf(JSON.parse(value)); } catch (error) { return {}; }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? Object.assign({}, value) : {};
};
const shown = (value) => (value === null || value === undefined ? "not set" : String(value));

/** What `changes` does to the `fax` row.
 *
 *    { set, lines, changed }
 *
 *  `set` is the columns to write, and only those the changes touch; `lines`
 *  says each change as "was -> will be"; `changed` is false when every value
 *  given is the value already there. `grants` is written whole, with every key
 *  this script does not own left as it was. */
function configUpdate(row, changes) {
    const set = {};
    const lines = [];
    const note = (label, was, will) => lines.push(`${label}: ${shown(was)} -> ${shown(will)}${String(was) === String(will) ? "   (no change)" : ""}`);
    const wanted = changes || {};
    if ("price" in wanted) {
        set.price = wanted.price;
        note("price per line per month", Number(row.price), wanted.price);
    }
    if ("setupFee" in wanted) {
        set.setup_fee = wanted.setupFee;
        note("one-off fee per licence", Number(row.setup_fee), wanted.setupFee);
    }
    if ("maxLines" in wanted) {
        /* The column's own way of saying "no limit" is 0. */
        set.max_qty = wanted.maxLines === NONE ? 0 : wanted.maxLines;
        note("most licences a company may hold", Number(row.max_qty) > 0 ? Number(row.max_qty) : "no limit", wanted.maxLines === NONE ? "no limit" : wanted.maxLines);
    }
    if ("includedPages" in wanted || "maxPagesPerFax" in wanted) {
        const grants = grantsOf(row.grants);
        const before = grantsOf(row.grants);
        const put = (key, value) => { if (value === NONE) delete grants[key]; else grants[key] = value; };
        if ("includedPages" in wanted) {
            put("fax_included_pages", wanted.includedPages);
            note("pages included per line per month", before.fax_included_pages, wanted.includedPages === NONE ? undefined : wanted.includedPages);
        }
        if ("maxPagesPerFax" in wanted) {
            put("fax_max_pages_per_fax", wanted.maxPagesPerFax);
            note("most pages in one fax", before.fax_max_pages_per_fax, wanted.maxPagesPerFax === NONE ? undefined : wanted.maxPagesPerFax);
        }
        set.grants = Object.keys(grants).length ? grants : null;
    }
    if ("onSale" in wanted) {
        const isOn = Number(row.purchasable) === 1 && text(row.status).toUpperCase() === "A";
        set.purchasable = wanted.onSale ? 1 : 0;
        /* Switching it on has to lift a deactivation too, or it is still not
           on sale. Switching it off leaves the status alone. */
        if (wanted.onSale) set.status = "A";
        note("on sale", isOn ? "yes" : "no", wanted.onSale ? "yes" : "no");
    }
    const grantsNow = grantsOf(row.grants);
    const current = {
        price: Number(row.price),
        setup_fee: Number(row.setup_fee),
        max_qty: Number(row.max_qty),
        purchasable: Number(row.purchasable) === 1 ? 1 : 0,
        status: text(row.status).toUpperCase(),
        grants: Object.keys(grantsNow).length ? grantsNow : null,
    };
    const changed = Object.entries(set).some(([column, value]) => JSON.stringify(current[column]) !== JSON.stringify(value));
    return { set, lines, changed };
}
exports.configUpdate = configUpdate;

/** The one statement that writes `set` (from configUpdate) to the fax row.
    `grants` goes in as JSON text, or NULL when nothing is left in it. */
function configStatement(rowUuid, set) {
    const columns = Object.keys(set || {});
    if (!columns.length) return null;
    return {
        sql: `UPDATE addon_catalogue SET ${columns.map((column) => `\`${column}\` = ?`).join(", ")} WHERE uuid = ? AND addon_key = 'fax'`,
        values: [...columns.map((column) => (column === "grants" ? (set.grants === null ? null : JSON.stringify(set.grants)) : set[column])), rowUuid],
    };
}
exports.configStatement = configStatement;

/** The command that puts back what `changes` replaced: the same flags, with
    the values the row had. */
function configUndoFlags(row, changes) {
    const was = grantsOf(row.grants);
    const flags = [];
    const wanted = changes || {};
    if ("price" in wanted) flags.push(`--price ${Number(row.price)}`);
    if ("setupFee" in wanted) flags.push(`--setup-fee ${Number(row.setup_fee)}`);
    if ("includedPages" in wanted) flags.push(`--included-pages ${was.fax_included_pages === undefined ? NONE : was.fax_included_pages}`);
    if ("maxPagesPerFax" in wanted) flags.push(`--max-pages-per-fax ${was.fax_max_pages_per_fax === undefined ? NONE : was.fax_max_pages_per_fax}`);
    if ("maxLines" in wanted) flags.push(`--max-lines ${Number(row.max_qty) > 0 ? Number(row.max_qty) : NONE}`);
    if ("onSale" in wanted) flags.push(`--on-sale ${Number(row.purchasable) === 1 && text(row.status).toUpperCase() === "A" ? "yes" : "no"}`);
    return flags;
}
exports.configUndoFlags = configUndoFlags;

/** What somebody running the config script should be told about the row as it
    will stand - the licence answer default-api would give on a plan with no
    override. */
function configWarnings(rowAfter) {
    const config = faxLicence.licenceConfig(rowAfter, null);
    const warnings = [];
    const sellable = Number(rowAfter.purchasable) === 1 && text(rowAfter.status).toUpperCase() === "A";
    if (sellable && config.reason === faxLicence.NO_PRICE) {
        warnings.push("switched on with no price and no one-off fee: a licence can only be had on a plan that INCLUDES it (addon_plan_overrides). On every other plan it is still not on sale.");
    }
    if (config.included_pages > 0) {
        warnings.push("an allowance is set: every send from a fax line now asks the SMS service for it, and is refused if it cannot. The SMS service must have its allowance endpoints (install-sms-api-fax.sh) before this is written.");
    }
    return warnings;
}
exports.configWarnings = configWarnings;

/* --- backfill-fax-licences.sh ----------------------------------------------------- */

const cost = (value) => { const parsed = Number(value); return Number.isFinite(parsed) && parsed > 0 ? parsed : 0; };
exports.backfillToken = (numberUuid) => `backfill:${text(numberUuid)}`;

/** What bringing existing fax lines under the licence model would write.
 *
 *  For each company: `held` and `consumed` as the licence rules count them. A
 *  company with more lines than licences gets one licence per line that has
 *  none, priced at what that line's number was paying (`monthly_cost`), and
 *  that number's own monthly cost goes to 0 - one charge, not two.
 *
 *  Licences are a pool, so "a line that has none" is decided in an order: a
 *  number that still carries a monthly cost first (it is certainly not under
 *  the model yet), then the oldest. A number this has already given a licence
 *  to (its token is on a licence row) is never given a second.
 *
 *    entry     the `fax` row of addon_catalogue (name, per, entitlement_key)
 *    numbers   fax-enabled did_numbers rows that are not released
 *    held      company_addons rows for `fax`, any status
 *    today     YYYY-MM-DD
 *
 *  Answers `{ ok: false, message }` when there is no fax row to name a licence
 *  after; otherwise `{ ok: true, companies, inserts, updates, notes }`. */
function backfillPlan({ entry, numbers, held, today } = {}) {
    if (!entry) return { ok: false, message: "there is no `fax` row in addon_catalogue. A licence row carries that row's name and unit; create it in the back office first." };
    const byCompany = new Map();
    const of = (companyUuid) => {
        if (!byCompany.has(companyUuid)) byCompany.set(companyUuid, { company_uuid: companyUuid, numbers: [], held: [] });
        return byCompany.get(companyUuid);
    };
    for (const number of Array.isArray(numbers) ? numbers : []) of(number.company_uuid).numbers.push(number);
    for (const row of Array.isArray(held) ? held : []) of(row.company_uuid).held.push(row);
    const done = new Set((Array.isArray(held) ? held : []).map((row) => text(row.charge_token)).filter((token) => token.startsWith("backfill:")));

    const companies = [];
    const inserts = [];
    const updates = [];
    const notes = [];
    for (const company of [...byCompany.values()].sort((a, b) => text(a.company_uuid).localeCompare(text(b.company_uuid)))) {
        if (!company.numbers.length) continue;
        const capacity = faxLicence.capacity(company.held, company.numbers.length, today);
        const missing = Math.max(capacity.consumed - capacity.held, 0);
        const candidates = company.numbers
            .filter((number) => !done.has(exports.backfillToken(number.uuid)))
            .sort((a, b) => (cost(b.monthly_cost) > 0) - (cost(a.monthly_cost) > 0)
                || text(a.created_at).localeCompare(text(b.created_at))
                || text(a.did_number).localeCompare(text(b.did_number)));
        const chosen = candidates.slice(0, missing);
        for (const number of chosen) {
            const price = cost(number.monthly_cost);
            inserts.push({
                company_uuid: company.company_uuid,
                user_uuid: number.created_by || number.user_uuid || null,
                addon_id: faxLicence.ADDON_KEY,
                name: entry.name,
                qty: 1,
                unit_price: price,
                setup_fee: 0,
                per: entry.per,
                entitlement_key: entry.entitlement_key || null,
                status: "ACTIVE",
                starts_at: text(number.buy_date).slice(0, 10) || today,
                ends_at: null,
                charge_token: exports.backfillToken(number.uuid),
                for_number: number.did_number,
            });
            if (price > 0) updates.push({ uuid: number.uuid, did_number: number.did_number, company_uuid: company.company_uuid, monthly_cost_was: price, monthly_cost: 0 });
            else notes.push(`${number.did_number}: was paying nothing, so its licence is recorded at 0.00 and renews at 0.00. If it should be charged, set the licence's unit_price by hand.`);
        }
        /* A number the pool already covers, still paying for itself: that is
           two charges for one line, and a person has to say which stays. */
        for (const number of candidates.slice(missing)) {
            if (cost(number.monthly_cost) > 0) {
                notes.push(`${number.did_number}: the company already holds a licence for it and the number still carries a monthly cost of ${cost(number.monthly_cost).toFixed(2)}. Left as it is - decide which of the two charges stays.`);
            }
        }
        companies.push({ company_uuid: company.company_uuid, held: capacity.held, consumed: capacity.consumed, missing, adding: chosen.length });
    }
    return { ok: true, companies, inserts, updates, notes };
}
exports.backfillPlan = backfillPlan;

const LICENCE_COLUMNS = ["uuid", "company_uuid", "user_uuid", "addon_id", "name", "qty", "unit_price", "setup_fee", "per", "entitlement_key", "status", "starts_at", "ends_at", "charge_token"];

/** The statements an applied backfill runs, in order, each with how many rows
 *  it must touch. `uuidFor` makes the new rows' ids.
 *
 *  A number's cost is set to 0 only if it is still what the plan saw - not
 *  released, still a fax number, still paying that amount - so a row that has
 *  changed since stops the whole transaction instead of being overwritten. */
function backfillStatements(plan, uuidFor) {
    const statements = [];
    for (const row of plan.inserts) {
        const full = Object.assign({}, row, { uuid: row.uuid || uuidFor() });
        statements.push({
            sql: `INSERT INTO company_addons (${LICENCE_COLUMNS.join(", ")}) VALUES (${LICENCE_COLUMNS.map(() => "?").join(", ")})`,
            values: LICENCE_COLUMNS.map((column) => full[column]),
            rows: 1,
        });
    }
    for (const update of plan.updates) {
        statements.push({
            sql: "UPDATE did_numbers SET monthly_cost = 0 WHERE uuid = ? AND is_fax_enabled = 1 AND deleted_at IS NULL AND monthly_cost = ?",
            values: [update.uuid, update.monthly_cost_was],
            rows: 1,
        });
    }
    return statements;
}
exports.backfillStatements = backfillStatements;

/** Two plans made from two reads of the database are the same work. */
function samePlan(a, b) {
    const key = (plan) => JSON.stringify([
        plan.inserts.map((row) => [row.charge_token, row.company_uuid, row.unit_price]),
        plan.updates.map((update) => [update.uuid, update.monthly_cost_was]),
    ]);
    return Boolean(a && b && a.ok && b.ok) && key(a) === key(b);
}
exports.samePlan = samePlan;

/** The statements that undo an applied backfill, exactly. */
function backfillBackOut(plan) {
    const lines = [];
    for (const row of plan.inserts) lines.push(`DELETE FROM company_addons WHERE charge_token = '${row.charge_token}' AND addon_id = 'fax';`);
    for (const update of plan.updates) lines.push(`UPDATE did_numbers SET monthly_cost = ${update.monthly_cost_was} WHERE uuid = '${update.uuid}';`);
    return lines;
}
exports.backfillBackOut = backfillBackOut;
