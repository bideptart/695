"use strict";
/* Number ageing - the part that reads and writes the stock (did_inventory),
 * reads the number rows and asks the voice carrier. Thin: every decision it
 * acts on is made by ./numberAgeing, which has no database and no network in
 * it. The carrier is only ever ASKED here (helpers/voiceCarrier: findNumber, a
 * read); nothing in this file tells a carrier anything.
 *
 * Two things happen to a call number that came from the provider's own stock,
 * both in the nightly job (app.js, 02:30 UTC):
 *
 *   its 30 days are up      controllers/CronController: cleanupDeletedDIDNumbersCron
 *                           asks `agesInStock` before it would give the number
 *                           back to the carrier; a stock number is not given
 *                           back - `startAgeing` marks its stock row, in the
 *                           transaction that archives the number row
 *   it has aged             controllers/CronController: relistAgedNumbersCron
 *                           runs `relistAged`, which puts it back on sale
 *
 * Installed as dist/helpers/numberAgeingStore.js by
 * server/services-104/apply-number-ageing.sh (marker MCM_NUMBER_AGEING_V1);
 * exercised by
 * number-ageing/test/patched-ageing.test.cjs with the real CronController and
 * stand-ins for the tables and the carrier.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const numberAgeing = require("./numberAgeing");

const DAY_MS = 24 * 60 * 60 * 1000;
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const db = () => require("../config/database").sequelize;
const isFax = (row) => row && (row.is_fax_enabled === true || row.is_fax_enabled === 1 || row.is_fax_enabled === "1");
const RELIST_TAG = "CRON:- relistAgedNumbersCron";

/* --- the statements ---------------------------------------------------------------- */
/* Each is one text, here, so that what the tests hold it to is what is sent. */

exports.SHELF_READ = "SELECT status, company_uuid, status_note FROM did_inventory WHERE did_number = :number";

/* A stock number's ageing begins: its row stops saying `sold`. Only the row
   sold to the company that released the number, or one that is not on sale
   and is nobody's (released, or a failed order), is written - never a row
   that is on sale, held, or another company's. */
exports.START_AGEING = "UPDATE did_inventory SET status = 'released', status_note = :note, held_until = NULL, held_by = NULL, updated_at = NOW()"
    + " WHERE did_number = :number AND ((status = 'sold' AND company_uuid = :company) OR status IN ('released', 'failed'))";

exports.RELEASED_ROWS = "SELECT did_number, status_note, didww_did_id FROM did_inventory WHERE status = 'released' ORDER BY did_number";
exports.NUMBER_ROWS = "SELECT deleted_at FROM did_numbers WHERE did_number IN (:number, :plus)";
exports.ARCHIVED_ROWS = "SELECT deleted_at FROM deleted_did_numbers WHERE did_number IN (:number, :plus)";

/* THE ONE STATEMENT THAT PUTS A RELEASED NUMBER BACK ON SALE. It carries its
   own conditions, so that what was true when the row was looked at is true
   when it is written:
     - the stock row still says `released`
     - no number row holds the number - live, or released and still inside
       its Undo time (`:undo`), or released later than the ageing allows
       (`:aged`) - in either stored form of the number
     - no release of it in the archive is later than the ageing allows, and
       none is there without a date
     - a release of it, with a date, IS recorded: a number whose age cannot be
       established is not put back on sale */
exports.RELIST = "UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL, status_note = :note, updated_at = NOW()"
    + " WHERE did_number = :number AND status = 'released' AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :undo OR deleted_at > :aged)) AND NOT EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :aged)) AND (EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged) OR EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged))";

/* The carrier no longer has it: the row stays `released`, and its note says
   why it is never offered (helpers/numberAgeing: GONE_NOTE_PREFIX). */
exports.MARK_GONE = "UPDATE did_inventory SET status_note = :note, updated_at = NOW() WHERE did_number = :number AND status = 'released'";

/* For the count of call numbers that did NOT come from the stock. */
exports.RELEASED_NUMBERS = "SELECT did_number, deleted_at, is_fax_enabled FROM did_numbers WHERE deleted_at IS NOT NULL AND deleted_at <= :undo";
exports.STOCK_NUMBERS = "SELECT did_number FROM did_inventory WHERE did_number IN (:numbers)";

const read = async (sql, replacements) => {
    const rows = await db().query(sql, { replacements: replacements || {}, type: "SELECT" });
    return Array.isArray(rows) ? rows : [];
};
const write = async (sql, replacements, transaction) => {
    const [, changed] = await db().query(sql, { replacements, type: "UPDATE", transaction });
    return Number(changed) || 0;
};

/* --- the night a stock number's 30 days are up --------------------------------------- */

/** Is this released call number the provider's own stock - so that it ages
 *  and is sold again, and is NEVER given back to the carrier? Reads its stock
 *  row: a number that has one is the provider's (numberAgeing.agesInStock).
 *  Throws when the stock cannot be read: the caller must then keep the row,
 *  and tell the carrier nothing. */
async function agesInStock(row) {
    const number = numberAgeing.digitsOf(row && row.did_number);
    if (!number) return false;
    return numberAgeing.agesInStock(await read(exports.SHELF_READ, { number }));
}
exports.agesInStock = agesInStock;

/** Begins a stock number's ageing: its stock row becomes `released`, with a
 *  note saying when it was released and that the nightly job puts it back on
 *  sale. Run inside the transaction that archives the number row, so the two
 *  happen together or not at all. It throws - and the number row is then kept
 *  for the next night - if the stock cannot be written, or if the stock row
 *  is not one a release may write (the statement names them). */
async function startAgeing(row, transaction, when = new Date()) {
    const number = numberAgeing.digitsOf(row && row.did_number);
    const company = text(row && row.company_uuid);
    const { days } = numberAgeing.ageingDays(process.env.NUMBER_AGEING_DAYS, number);
    const note = numberAgeing.ageingNote({ releasedAt: row && row.deleted_at, days, when });
    const changed = number ? await write(exports.START_AGEING, { number, company, note }, transaction) : 0;
    if (changed < 1) throw new Error(numberAgeing.STOCK_ROW_CHANGED);
    console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numberAgeing.ageingStartedLine({ didNumber: row.did_number, releasedAt: row.deleted_at, days })}`);
    return changed;
}
exports.startAgeing = startAgeing;

/* --- the night it has aged --------------------------------------------------------------- */

/** One released stock row. Adds to `count`, writes its line, and - in
 *  `relist` mode only - writes the stock. Throws when the database cannot be
 *  read or written: the caller counts the number as failed and goes on. */
async function relistOne(row, { now, mode, count, daysFor, carrier }) {
    const number = numberAgeing.digitsOf(row.did_number);
    if (numberAgeing.isGoneNote(row.status_note)) { count.goneBefore += 1; return; }
    const plus = `+${number}`;
    const days = daysFor(number);
    const state = numberAgeing.releaseState({
        numbers: await read(exports.NUMBER_ROWS, { number, plus }),
        archived: await read(exports.ARCHIVED_ROWS, { number, plus }),
        now, days,
    });
    if (state.state === "in-use") { count.inUse += 1; return; }
    if (state.state === "undo" || state.state === "ageing") { count.ageing += 1; return; }
    if (state.state === "undated") {
        count.undated += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistUndatedLine({ didNumber: number })}`);
        return;
    }
    /* It has aged. Does the carrier still hold it - under the id the stock
       row recorded when the provider bought it? A read; and when it cannot
       be asked, the number is left for the next night. */
    let held;
    try {
        held = await carrier.findNumber(plus);
    }
    catch (error) {
        count.unasked += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistUnaskedLine({ didNumber: number, error })}`);
        return;
    }
    const how = numberAgeing.stockHolding(held, row.didww_did_id);
    if (how === "unconfirmed") {
        count.unconfirmed += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistUnconfirmedLine({ didNumber: number })}`);
        return;
    }
    if (how !== "held") {
        count.gone += 1;
        const marked = mode === "relist" && (await write(exports.MARK_GONE, { number, note: numberAgeing.goneNote({ how, when: now }) })) > 0;
        console.error(`${RELIST_TAG} ${numberAgeing.relistGoneLine({ didNumber: number, how, marked })}`);
        return;
    }
    if (mode !== "relist") {
        count.wouldRelist += 1;
        console.log(`${RELIST_TAG} ${numberAgeing.relistReportLine({ didNumber: number, releasedAt: state.releasedAt, agedDays: state.agedDays })}`);
        return;
    }
    const { undo, aged } = numberAgeing.cutoffs(now, days);
    const note = numberAgeing.relistedNote({ releasedAt: state.releasedAt, agedDays: state.agedDays, when: now });
    if ((await write(exports.RELIST, { number, plus, undo, aged, note })) > 0) {
        count.relisted += 1;
        console.log(`${RELIST_TAG} ${numberAgeing.relistedLine({ didNumber: number, releasedAt: state.releasedAt, agedDays: state.agedDays })}`);
    }
    else {
        count.left += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistLeftLine({ didNumber: number })}`);
    }
}

/** How many call numbers that were ordered straight from the carrier (no
 *  stock row) were released long enough ago to have aged, and are still held
 *  at the carrier. They are not put on sale by this job: counted, for the
 *  summary. The carrier is asked about each (a read); one it cannot be asked
 *  about is counted apart. */
async function carrierOriginPastAgeing({ now, count, daysFor, carrier }) {
    const at = now.getTime();
    const { undo } = numberAgeing.cutoffs(now, 0);
    const aged = new Map();
    for (const row of await read(exports.RELEASED_NUMBERS, { undo })) {
        const number = numberAgeing.digitsOf(row && row.did_number);
        if (!number || isFax(row)) continue;
        const released = numberAgeing.timeOf(row.deleted_at);
        if (Number.isFinite(released) && at - released >= daysFor(number) * DAY_MS) aged.set(number, true);
    }
    if (!aged.size) return 0;
    for (const row of await read(exports.STOCK_NUMBERS, { numbers: [...aged.keys()] })) aged.delete(numberAgeing.digitsOf(row && row.did_number));
    let held = 0;
    for (const number of aged.keys()) {
        try {
            if (numberAgeing.carrierHolds(await carrier.findNumber(`+${number}`))) held += 1;
        }
        catch (error) {
            count.carrierOriginUnasked += 1;
        }
    }
    return held;
}

/** The second step of the nightly job: every stock row that says `released`
 *  is looked at, and the ones that have aged, that the carrier still holds
 *  and that nobody has are put back on sale - when NUMBER_RELIST_MODE is
 *  `relist`. In any other mode it writes what it would have done and changes
 *  nothing. One line for each number it acts on or cannot place, and one
 *  line for the run.
 *
 *  IT NEVER THROWS. A number that cannot be dealt with is counted and left
 *  for the next night; if the stock cannot be read at all, a line says so.
 *  Resolves to the night's count (numberAgeing.newCount).
 *
 *  `now` is the moment the ages are worked out for, and `carrier` what is
 *  asked whether a number is still held: both are the real ones unless a
 *  test hands in its own. */
async function relistAged({ now = new Date(), env = process.env, carrier = require("./voiceCarrier") } = {}) {
    const mode = numberAgeing.relistMode(env.NUMBER_RELIST_MODE);
    const count = numberAgeing.newCount(mode);
    const setting = env.NUMBER_AGEING_DAYS;
    const said = new Set();
    /* a figure that is not used as it is written is said once a run, for each reason */
    const daysFor = (number) => {
        const rule = numberAgeing.ageingDays(setting, number);
        if (rule.raised && !said.has(rule.raised.why)) {
            said.add(rule.raised.why);
            console.error(`${RELIST_TAG} ${numberAgeing.daysRaisedLine(rule.raised)}`);
        }
        return rule.days;
    };
    try {
        for (const row of await read(exports.RELEASED_ROWS)) {
            if (!numberAgeing.digitsOf(row && row.did_number)) continue;
            count.released += 1;
            try {
                await relistOne(row, { now, mode, count, daysFor, carrier });
            }
            catch (error) {
                count.failed += 1;
                console.error(`${RELIST_TAG} ${numberAgeing.relistFailedLine({ didNumber: row.did_number, error })}`);
            }
        }
        try {
            count.carrierOrigin = await carrierOriginPastAgeing({ now, count, daysFor, carrier });
        }
        catch (error) {
            count.carrierOrigin = null;
        }
    }
    catch (error) {
        count.notRun = true;
        console.error(`${RELIST_TAG} ${numberAgeing.relistNotRunLine({ error })}`);
    }
    try {
        const line = numberAgeing.relistSummaryLine(count, {
            days: numberAgeing.ageingDays(setting, "12000000000").days,
            otherDays: numberAgeing.ageingDays(setting, "440000000000").days,
        });
        (numberAgeing.needsAPerson(count) ? console.error : console.log)(`${RELIST_TAG} ${line}`);
    }
    catch (error) {
        /* nothing: a line that could not be written is not the job's failure */
    }
    return count;
}
exports.relistAged = relistAged;
