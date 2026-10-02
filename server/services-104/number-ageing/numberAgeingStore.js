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
/* Each is one text, here, so that what the tests hold it to is what is sent.
   A stock row is found by its number in EITHER stored form - bare digits, as
   the stock script writes them, or with a "+" before them, as a row entered
   by hand may be: a row that could not be found would make its number look
   like one ordered straight from the carrier, which the release switch may
   give back. */

/* (Asked once for each stored form, the second only when the first finds no
   row: the statement is the one the third round's own checks know.) */
exports.SHELF_READ = "SELECT status, company_uuid, status_note FROM did_inventory WHERE did_number = :number";

/* A stock number's ageing begins: its row stops saying `sold`. Only the row
   sold to the company that released the number, or one that is not on sale
   and is nobody's (released, or a failed order), is written - never a row
   that is on sale, held, or another company's. */
exports.START_AGEING = "UPDATE did_inventory SET status = 'released', status_note = :note, held_until = NULL, held_by = NULL, updated_at = NOW()"
    + " WHERE did_number IN (:number, :plus) AND ((status = 'sold' AND company_uuid = :company) OR status IN ('released', 'failed'))";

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
    + " WHERE did_number IN (:number, :plus) AND status = 'released' AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :undo OR deleted_at > :aged)) AND NOT EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :aged)) AND (EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged) OR EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged))";

/* What the carrier said about a number that is not held under its row's id:
   written on the row, which stays `released` (helpers/numberAgeing:
   notHeldStep). Only a note. */
exports.NOTE_NOT_HELD = "UPDATE did_inventory SET status_note = :note, updated_at = NOW() WHERE did_number IN (:number, :plus) AND status = 'released'";

/* Numbers the stock believes the carrier holds - not released, and with the
   carrier's id recorded: asked about only on a night when nothing else that
   was asked about was there, to tell a number that is gone from a carrier
   that is answering for another account. */
exports.KNOWN_HELD = "SELECT did_number, didww_did_id FROM did_inventory WHERE status IN ('sold', 'free', 'held') AND didww_did_id IS NOT NULL AND did_number IS NOT NULL ORDER BY updated_at DESC LIMIT 3";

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

/* --- what the carrier said tonight ---------------------------------------------------- */

/* The release work asks the carrier about every call number whose 30 days are
   up; the step after it counts the ones that have aged and are still held.
   The same question is not asked twice in one night: what the release work
   was told is kept here until the step has run (or for an hour, if it never
   does), and nowhere else. */
const HEARD_FOR_MS = 60 * 60 * 1000;
const heardTonight = new Map();

/** The release work was told this about a number. Never throws. */
function heard(didNumber, held) {
    try {
        const number = numberAgeing.digitsOf(didNumber);
        if (number && held && typeof held === "object") heardTonight.set(number, { held, at: Date.now() });
    }
    catch (error) {
        /* nothing: an answer that could not be kept is asked for again */
    }
}
exports.heard = heard;

const recall = (number) => {
    const kept = heardTonight.get(number);
    return kept && Date.now() - kept.at >= 0 && Date.now() - kept.at < HEARD_FOR_MS ? kept.held : null;
};

/* --- the night a number's 30 days are up ------------------------------------------------ */

/** A row about to be archived: given the country the archive requires when
 *  it has none (helpers/numberAgeing: archiveCountry) - on the snapshot that
 *  is archived, never on the number row - and then held to everything else
 *  the archive requires. Resolves to the country it supplied, or null when
 *  the row had its own. THROWS when the row cannot be archived: the caller
 *  must then do nothing with the number - ask no carrier, clear no routing -
 *  so that nothing is done every night for a row that can never be finished. */
function readyForArchive(snapshot) {
    const rule = numberAgeing.archiveCountry(snapshot);
    if (rule.defaulted) snapshot.did_country = rule.country;
    const missing = numberAgeing.archiveMissing(snapshot);
    if (missing.length) throw new Error(numberAgeing.notArchivableMessage(missing));
    return rule.defaulted ? rule.country : null;
}
exports.readyForArchive = readyForArchive;

/** Said once the row is archived with a country that was supplied. */
function countryDefaulted(snapshot, country) {
    console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numberAgeing.countryDefaultedLine({ didNumber: snapshot && snapshot.did_number, country })}`);
}
exports.countryDefaulted = countryDefaulted;

/** Is this released call number the provider's own stock - so that it ages
 *  and is sold again, and is NEVER given back to the carrier? Reads its stock
 *  row, in either stored form of the number: a number that has one is the
 *  provider's (numberAgeing.agesInStock). Throws when the stock cannot be
 *  read: the caller must then keep the row, and tell the carrier nothing. */
async function agesInStock(row) {
    const number = numberAgeing.digitsOf(row && row.did_number);
    if (!number) return false;
    const bare = await read(exports.SHELF_READ, { number });
    return numberAgeing.agesInStock(bare.length ? bare : await read(exports.SHELF_READ, { number: `+${number}` }));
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
    const changed = number ? await write(exports.START_AGEING, { number, plus: `+${number}`, company, note }, transaction) : 0;
    if (changed < 1) throw new Error(numberAgeing.STOCK_ROW_CHANGED);
    console.log(`CRON:- cleanupDeletedDIDNumbersCron ${numberAgeing.ageingStartedLine({ didNumber: row.did_number, releasedAt: row.deleted_at, days })}`);
    return changed;
}
exports.startAgeing = startAgeing;

/* --- the night it has aged --------------------------------------------------------------- */

/** One released stock row, looked at: where it stands, and - if it has aged -
 *  what the carrier says of it. Adds to `count` for everything that ends
 *  here, and resolves to `{ row, number, plus, days, state, how }` for a row
 *  the carrier was asked about, or null. Writes nothing. Throws when the
 *  database cannot be read: the caller counts the number as failed. */
async function lookAt(row, { now, count, daysFor, carrier }) {
    const number = numberAgeing.digitsOf(row.did_number);
    const plus = `+${number}`;
    const days = daysFor(number);
    const state = numberAgeing.releaseState({
        numbers: await read(exports.NUMBER_ROWS, { number, plus }),
        archived: await read(exports.ARCHIVED_ROWS, { number, plus }),
        now, days,
    });
    if (state.state === "in-use") { count.inUse += 1; return null; }
    if (state.state === "undo" || state.state === "ageing") { count.ageing += 1; return null; }
    if (state.state === "undated") {
        count.undated += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistUndatedLine({ didNumber: number })}`);
        return null;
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
        return null;
    }
    const how = numberAgeing.stockHolding(held, row.didww_did_id);
    if (how === "unconfirmed") {
        count.unconfirmed += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistUnconfirmedLine({ didNumber: number })}`);
    }
    return { row, number, plus, days, state, how };
}

/** A number that has aged and that the carrier holds under its row's id: back
 *  on sale - in `relist` mode. In any other it says what it would have done. */
async function relist(seen, { now, mode, count }) {
    const { number, plus, days, state } = seen;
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

/** A number that has aged and is NOT held under its row's id tonight. One
 *  night is not taken as final (helpers/numberAgeing: notHeldStep); and on a
 *  night when nothing the carrier was asked about was there (`suspect`),
 *  nothing is written about it at all. */
async function notHeld(seen, { now, mode, count, suspect }) {
    const { row, number, plus, how } = seen;
    const rule = numberAgeing.notHeldStep(row.status_note, how, now);
    if (rule.step === "still") { count.goneBefore += 1; return; }
    if (suspect || rule.step === "wait") { count.absent += 1; return; }
    if (rule.step === "gone" && mode === "relist") {
        await write(exports.NOTE_NOT_HELD, { number, plus, note: rule.note });
        count.gone += 1;
        console.error(`${RELIST_TAG} ${numberAgeing.relistGoneLine({ didNumber: number, how, since: rule.since })}`);
        return;
    }
    /* the first night - or, when nothing may be written, every night: said, and in `relist` mode noted on the row */
    count.absent += 1;
    const noted = mode === "relist" && (await write(exports.NOTE_NOT_HELD, { number, plus, note: rule.note })) > 0;
    console.error(`${RELIST_TAG} ${numberAgeing.relistAbsentLine({ didNumber: number, how, noted })}`);
}

/** Is the carrier's "not there" to be believed tonight? When every stock
 *  number asked about came back as not on the account, up to three numbers
 *  the stock believes ARE held are asked about too: if none of them is there
 *  either, the carrier is answering for another account, or for none. */
async function carrierSuspect(answers, carrier) {
    if (!numberAgeing.carrierSuspect(answers)) return false;
    let known = [];
    try {
        known = await read(exports.KNOWN_HELD);
    }
    catch (error) {
        known = [];
    }
    for (const row of known) {
        const number = numberAgeing.digitsOf(row && row.did_number);
        if (!number) continue;
        try {
            if (numberAgeing.stockHolding(await carrier.findNumber(`+${number}`), row.didww_did_id) === "held") return false;
        }
        catch (error) {
            /* it could not be asked: that tells nothing either way */
        }
    }
    return true;
}

/** How many call numbers that were ordered straight from the carrier (no
 *  stock row) were released long enough ago to have aged, and are still held
 *  at the carrier. They are not put on sale by this job: counted, for the
 *  summary. What the release work was told about a number a moment ago is
 *  used; the carrier is asked (a read) only about one it was not asked
 *  about. One it cannot be asked about is counted apart. */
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
    const forms = [...aged.keys()].flatMap((number) => [number, `+${number}`]);
    for (const row of await read(exports.STOCK_NUMBERS, { numbers: forms })) aged.delete(numberAgeing.digitsOf(row && row.did_number));
    let held = 0;
    for (const number of aged.keys()) {
        try {
            if (numberAgeing.carrierHolds(recall(number) || (await carrier.findNumber(`+${number}`)))) held += 1;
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
    const figure = numberAgeing.ageingDays(setting, "12000000000");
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
        const rows = (await read(exports.RELEASED_ROWS)).filter((row) => numberAgeing.digitsOf(row && row.did_number));
        count.released = rows.length;
        if (figure.unreadable !== null) {
            /* The setting is there and cannot be read: no age is worked out, and nothing is put back on sale. */
            count.unreadable = figure.unreadable;
            console.error(`${RELIST_TAG} ${numberAgeing.daysUnreadableLine(figure.unreadable)}`);
        }
        else {
            /* First every row is looked at, and the carrier asked about the ones that have aged ... */
            const asked = [];
            for (const row of rows) {
                try {
                    const seen = await lookAt(row, { now, count, daysFor, carrier });
                    if (seen) asked.push(seen);
                }
                catch (error) {
                    count.failed += 1;
                    console.error(`${RELIST_TAG} ${numberAgeing.relistFailedLine({ didNumber: row.did_number, error })}`);
                }
            }
            /* ... then, knowing what it said about ALL of them, whether its "not there" is to be believed ... */
            const notThere = asked.filter((seen) => seen.how !== "held" && seen.how !== "unconfirmed");
            if (notThere.length && (await carrierSuspect(asked.map((seen) => seen.how), carrier))) {
                count.suspect = true;
                console.error(`${RELIST_TAG} ${numberAgeing.carrierSuspectLine({ asked: asked.length })}`);
            }
            /* ... and only then is anything written. */
            for (const seen of asked) {
                if (seen.how === "unconfirmed") continue;
                try {
                    if (seen.how === "held") await relist(seen, { now, mode, count });
                    else await notHeld(seen, { now, mode, count, suspect: count.suspect });
                }
                catch (error) {
                    count.failed += 1;
                    console.error(`${RELIST_TAG} ${numberAgeing.relistFailedLine({ didNumber: seen.number, error })}`);
                }
            }
            try {
                count.carrierOrigin = await carrierOriginPastAgeing({ now, count, daysFor, carrier });
            }
            catch (error) {
                count.carrierOrigin = null;
            }
        }
    }
    catch (error) {
        count.notRun = true;
        console.error(`${RELIST_TAG} ${numberAgeing.relistNotRunLine({ error })}`);
    }
    heardTonight.clear();
    try {
        const line = numberAgeing.relistSummaryLine(count, {
            days: figure.days,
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
