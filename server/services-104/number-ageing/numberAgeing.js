"use strict";
/* Number ageing - the decisions, with no database and no network in them.
 *
 * THE RULE (the product owner, 2 October 2026; it replaces "a released number
 * never goes back on sale"). A number taken off a person stays on the
 * company's account. A number the company releases is kept 30 days, and can
 * be brought back with Undo. After that:
 *
 *   a fax number               goes back to its carrier (unchanged)
 *   a call number ordered      goes back to its carrier, when the nightly job
 *   straight from the carrier  may tell it so (unchanged)
 *   a CALL number that came    is NOT given back. It is the provider's own
 *   from the provider's stock  number: it goes back ON SALE - but not before
 *                              it has AGED. In the United States a number may
 *                              not be given to a different customer until at
 *                              least 45 days after the last one released it
 *                              (47 CFR 52.15(f)(1)(ii): aging numbers)
 *
 * So a stock number has two more states after its 30 days, both written on
 * its stock row (did_inventory), whose status stays `released` through both:
 *
 *   ageing   from the night its 30 days are up until it has aged. Not on
 *            sale: the customer-facing search offers `free` rows only, and a
 *            claim of a `released` row is refused
 *   free     once it has aged, the carrier still holds it - the provider's
 *            own holding, by the id its stock row recorded - and nobody has
 *            it. Written by the nightly job and by nothing else
 *
 * WHERE THE FIGURES ARE.
 *   the ageing time   NUMBER_AGEING_DAYS in default-api's .env; 45 when it is
 *                     not set. default-api has no table of platform settings
 *                     the back office edits (website_settings is one row of
 *                     branding and credentials per organisation, with fixed
 *                     columns), so there is nowhere in the database to keep it
 *                     yet. For a +1 number a figure under 45 is raised to 45,
 *                     and for any number a figure under the Undo time is
 *                     raised to it: both are said in the log, once a run
 *   the Undo time     30 days, and it is NOT set here: it is typed into
 *                     default-api's own code in two places
 *                     (controllers/DID/DidController: RELEASE_COOLING_OFF_DAYS;
 *                     controllers/CronController: the cut-off of the nightly
 *                     release). UNDO_WINDOW_DAYS below repeats it, and
 *                     number-ageing/test holds the three to one figure
 *
 * Installed as dist/helpers/numberAgeing.js by
 * server/services-104/apply-number-ageing.sh; tested by
 * number-ageing/test/rules.test.cjs.
 */
Object.defineProperty(exports, "__esModule", { value: true });

exports.MARKER = "MCM_NUMBER_AGEING_V1";

const DAY_MS = 24 * 60 * 60 * 1000;
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const oneLine = (value) => text(value).replace(/\s+/g, " ").slice(0, 240);
const digitsOf = (value) => text(value).replace(/\D/g, "");
exports.digitsOf = digitsOf;

/** The last four digits of a number: what a log line names it by. */
const last4 = (value) => digitsOf(value).slice(-4) || "none";
exports.last4 = last4;

/** A moment as milliseconds, or NaN. A Date; or text as the database gives a
 *  DATETIME ("2026-09-18 11:10:26", which is UTC here); or ISO text. */
function timeOf(value) {
    if (value instanceof Date) return value.getTime();
    const written = text(value);
    if (!written) return NaN;
    const plain = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d(?:\.\d+)?)$/.exec(written);
    return Date.parse(plain ? `${plain[1]}T${plain[2]}Z` : written);
}
exports.timeOf = timeOf;

const dayOf = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : "unknown");

/* --- the figures --------------------------------------------------------------------- */

/* How long a released number can be brought back with Undo. default-api's own
   figure, repeated (see the top of this file). */
exports.UNDO_WINDOW_DAYS = 30;
/* The least a +1 number must age before another customer may have it. A rule
   of the regulator's, not a setting. */
exports.NANP_MINIMUM_DAYS = 45;
/* What NUMBER_AGEING_DAYS is taken to be when it is not set. */
exports.DEFAULT_AGEING_DAYS = 45;

/** Is this a +1 number (the United States, Canada and the rest of that plan)? */
const isNanp = (didNumber) => /^1\d{10}$/.test(digitsOf(didNumber));
exports.isNanp = isNanp;

/** How many days a released stock number ages before it may be sold again.
 *
 *    { days, raised }    `raised` is null, or `{ from, to, why }` when the
 *                        figure asked for was too small for this number:
 *                        "nanp" (a +1 number ages 45 days at least) or "undo"
 *                        (no number ages less than the Undo time)
 *                        or "unread" (the setting is not a whole number of
 *                        days: the default is used)
 *
 *  `setting` is NUMBER_AGEING_DAYS as it is written in .env. */
function ageingDays(setting, didNumber) {
    const written = text(setting);
    let days = exports.DEFAULT_AGEING_DAYS;
    let raised = null;
    if (written) {
        if (/^\d{1,5}$/.test(written)) days = Number(written);
        else raised = { from: written.slice(0, 20), to: days, why: "unread" };
    }
    const nanp = isNanp(didNumber);
    const least = nanp ? Math.max(exports.NANP_MINIMUM_DAYS, exports.UNDO_WINDOW_DAYS) : exports.UNDO_WINDOW_DAYS;
    if (days < least) {
        raised = { from: days, to: least, why: nanp && least > exports.UNDO_WINDOW_DAYS ? "nanp" : "undo" };
        days = least;
    }
    return { days, raised };
}
exports.ageingDays = ageingDays;

function daysRaisedLine(raised) {
    const why = raised && raised.why === "nanp" ? `a +1 number may not be given to another customer before ${exports.NANP_MINIMUM_DAYS} days after its release`
        : raised && raised.why === "undo" ? `a number does not age for less than the ${exports.UNDO_WINDOW_DAYS} days in which it can be brought back`
            : "it is not a whole number of days";
    return `NUMBER_AGEING_DAYS_RAISED setting=${oneLine(raised && raised.from) || "none"} used=${Number(raised && raised.to) || 0}`
        + ` - NUMBER_AGEING_DAYS is not used as it is written: ${why}.`;
}
exports.daysRaisedLine = daysRaisedLine;

/** NUMBER_RELIST_MODE in default-api's .env: may the nightly job put an aged
 *  stock number back on sale?
 *
 *    relist           it may
 *    anything else    (unset, "report", a typo) it may not: it says what it
 *                     would have put back on sale, and changes nothing
 */
function relistMode(setting) {
    return text(setting).toLowerCase() === "relist" ? "relist" : "report";
}
exports.relistMode = relistMode;

/* --- a released number that is the provider's own stock ----------------------------- */

/** Does a released call number, whose 30 days are up and which the voice
 *  carrier still holds, AGE - or is it given back to the carrier as before?
 *  `shelf` is its row in the stock (did_inventory), if it has one.
 *
 *    it has a stock row    it came from the provider's stock, or was put into
 *                          it: it is the provider's own number. It is NEVER
 *                          given back to the carrier by the nightly job,
 *                          whatever VOICE_NUMBER_RELEASE_MODE says. It ages
 *    no stock row          a number ordered straight from the carrier: as
 *                          before - given back when that switch allows it
 *
 *  Whatever the row says. In practice it says `sold` to the company that
 *  released the number (the sale that is ending), `released` (taken off sale
 *  by hand, or by an earlier night) or `failed` (an order the stock's own
 *  record gave up on, whose number was put on an account all the same): the
 *  nightly job has already found a number whose row says free, held, ordering
 *  or sold to another company to be in use again, and told the carrier
 *  nothing. Which rows the ageing may WRITE is the statement's own business
 *  (helpers/numberAgeingStore: START_AGEING); a row it may not write stops
 *  the release, and the number is kept for the next night. */
function agesInStock(shelf) {
    const rows = Array.isArray(shelf) ? shelf : shelf ? [shelf] : [];
    /* a stock row is a row: something that says its status. An answer that holds no row holds no stock row */
    return rows.some((entry) => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry) && "status" in entry);
}
exports.agesInStock = agesInStock;

/* Which of the release job's steps (helpers/numbersRound3: voiceReleaseStep)
   are replaced by ageing for a stock number: the two in which the carrier
   still holds the number. A number the carrier no longer has is archived as
   before, and its stock row says so. */
exports.agesAtStep = (step) => step === "terminate" || step === "keep";

exports.STOCK_ROW_CHANGED = "its stock row is not one a release may write (it is not sold to this company, released or failed), so its ageing was not begun; the carrier was told nothing and the row is kept for the next night";

/* What is written on the stock row. Each fits the column (255). */
function ageingNote({ releasedAt, days, when } = {}) {
    const released = timeOf(releasedAt);
    const due = Number.isFinite(released) ? dayOf(released + (Number(days) || 0) * DAY_MS) : "unknown";
    return `ageing since ${dayOf(when instanceof Date ? when.getTime() : Date.now())}: released ${dayOf(released)}, not given back to the carrier;`
        + ` the nightly job puts it back on sale once it has aged ${Number(days) || 0} days (not before ${due})`;
}
exports.ageingNote = ageingNote;

function relistedNote({ releasedAt, agedDays, when } = {}) {
    return `back on sale ${dayOf(when instanceof Date ? when.getTime() : Date.now())}: released ${dayOf(timeOf(releasedAt))}, aged ${Number(agedDays) || 0} days`;
}
exports.relistedNote = relistedNote;

/* A stock row whose number the carrier no longer has is never offered. It
   stays `released` - the stock's own word for "not stock, and nobody's",
   which the stock list leaves out and the stock totals do not count the cost
   of - and its note begins with these words, by which the nightly job knows
   not to ask about it again. (Not `failed`: the stock list shows a failed row
   that has an order as "owned, maybe billed, not usable", and a purchase
   run's record counts it as a number that was charged for and never
   arrived - neither is true of a number that was sold, used and let go.) */
exports.GONE_NOTE_PREFIX = "gone at the carrier";
const goneBecause = (how) => (how === "terminated" ? "it is down as terminated there"
    : how === "other" ? "the carrier holds the number under another id than this row's - it is somebody else's now"
        : "it is no longer on the carrier's account");
function goneNote({ how, when } = {}) {
    return `${exports.GONE_NOTE_PREFIX} ${dayOf(when instanceof Date ? when.getTime() : Date.now())}: ${goneBecause(how)}, so it is not put back on sale`;
}
exports.goneNote = goneNote;
exports.isGoneNote = (note) => text(note).startsWith(exports.GONE_NOTE_PREFIX);

/* --- has it aged? --------------------------------------------------------------------- */

/** Where a released stock number stands. `numbers` are the rows of
 *  did_numbers that hold the number (released ones included), `archived` the
 *  rows of deleted_did_numbers; each is read for its `deleted_at`, which is
 *  when that company released it. `days` is how long this number ages.
 *
 *    { state: "in-use" }     a number row holds it, not released: it is on an
 *                            account
 *    { state: "undo" }       a released row is still inside its Undo time
 *    { state: "undated" }    no release of it is recorded, or one is recorded
 *                            with no date that can be read. Its age cannot be
 *                            established: it is NOT put back on sale, and a
 *                            line says so
 *    { state: "ageing", releasedAt, agedDays, dueAt }
 *                            the LATEST release is less than `days` ago
 *    { state: "due", releasedAt, agedDays }
 *                            it has aged: `days` whole days, each of 24
 *                            hours, have passed since the latest release
 */
function releaseState({ numbers, archived, now, days } = {}) {
    const at = now instanceof Date ? now.getTime() : Date.now();
    let latest = null;
    let undated = false;
    const held = (Array.isArray(numbers) ? numbers : []).filter(Boolean);
    if (held.some((row) => row.deleted_at === null || row.deleted_at === undefined)) return { state: "in-use" };
    for (const row of held) {
        const released = timeOf(row.deleted_at);
        if (!Number.isFinite(released)) { undated = true; continue; }
        if (at - released < exports.UNDO_WINDOW_DAYS * DAY_MS) return { state: "undo" };
        latest = latest === null ? released : Math.max(latest, released);
    }
    for (const row of Array.isArray(archived) ? archived : []) {
        if (!row) continue;
        const released = timeOf(row.deleted_at);
        if (!Number.isFinite(released)) { undated = true; continue; }
        latest = latest === null ? released : Math.max(latest, released);
    }
    if (undated || latest === null) return { state: "undated" };
    const agedDays = Math.floor((at - latest) / DAY_MS);
    const need = (Number(days) || 0) * DAY_MS;
    if (at - latest < need) return { state: "ageing", releasedAt: new Date(latest), agedDays, dueAt: new Date(latest + need) };
    return { state: "due", releasedAt: new Date(latest), agedDays };
}
exports.releaseState = releaseState;

/** The two moments the statement that puts a row back on sale is given: no
 *  number row may be live, or released after `undo`; and no release of the
 *  number, in either table, may be later than `aged`. */
function cutoffs(now, days) {
    const at = now instanceof Date ? now.getTime() : Date.now();
    return { undo: new Date(at - exports.UNDO_WINDOW_DAYS * DAY_MS), aged: new Date(at - (Number(days) || 0) * DAY_MS) };
}
exports.cutoffs = cutoffs;

/** Does the carrier hold a number, and go on holding it? Listed, and not down
 *  as terminated (a terminated number lapses when its period ends). */
function carrierHolds(held) {
    return Boolean(held && held.listed === true && held.terminated !== true);
}
exports.carrierHolds = carrierHolds;

/** What the carrier's answer about an aged stock number means for its stock
 *  row. `recordedId` is the carrier's id for the number as the stock row has
 *  it (didww_did_id), written when the provider bought the number.
 *
 *    "held"          the carrier holds it, under that id: it is the same
 *                    holding the provider bought, and can be sold
 *    "absent"        the carrier does not list it          } never offered:
 *    "terminated"    listed, and down as terminated        } the row is
 *    "other"         held, under ANOTHER id: the number    } marked "gone
 *                    was let go and taken again - by       } at the carrier"
 *                    another order, or by the other
 *                    deployment that shares the carrier
 *                    account. It is not this stock row's
 *    "unconfirmed"   held, and the stock row recorded no id to hold the
 *                    answer against: it cannot be told whose holding it is.
 *                    NOT put back on sale; a line says so, every night
 */
function stockHolding(held, recordedId) {
    if (!held || held.listed !== true) return "absent";
    if (held.terminated === true) return "terminated";
    const recorded = text(recordedId);
    if (!recorded) return "unconfirmed";
    return text(held.id) === recorded ? "held" : "other";
}
exports.stockHolding = stockHolding;

/* --- the lines ------------------------------------------------------------------------ */

function ageingStartedLine({ didNumber, releasedAt, days } = {}) {
    const released = timeOf(releasedAt);
    return `NUMBER_AGEING_STARTED number=${last4(didNumber)} released=${dayOf(released)} ageing_days=${Number(days) || 0}`
        + " - the number came from the provider's own stock and the carrier still holds it: it was NOT given back to the carrier."
        + ` Its stock row is marked released, and the nightly job puts it back on sale once it has aged (not before ${Number.isFinite(released) ? dayOf(released + (Number(days) || 0) * DAY_MS) : "unknown"}).`;
}
exports.ageingStartedLine = ageingStartedLine;

function relistedLine({ didNumber, releasedAt, agedDays } = {}) {
    return `NUMBER_RELISTED number=${last4(didNumber)} released=${dayOf(timeOf(releasedAt))} aged=${Number(agedDays) || 0}`
        + " - it has aged, the carrier still holds it and nobody has it: its stock row is on sale again.";
}
exports.relistedLine = relistedLine;

function relistReportLine({ didNumber, releasedAt, agedDays } = {}) {
    return `NUMBER_RELIST_REPORT number=${last4(didNumber)} released=${dayOf(timeOf(releasedAt))} aged=${Number(agedDays) || 0}`
        + " - it has aged and the carrier still holds it: it would have been put back on sale. NUMBER_RELIST_MODE is not `relist`, so nothing was changed.";
}
exports.relistReportLine = relistReportLine;

function relistUndatedLine({ didNumber } = {}) {
    return `NUMBER_RELIST_UNDATED number=${last4(didNumber)}`
        + " - its stock row says released, but no release of it with a date is recorded (did_numbers, deleted_did_numbers), so its age cannot be established."
        + " It was NOT put back on sale; a person has to look at it.";
}
exports.relistUndatedLine = relistUndatedLine;

function relistGoneLine({ didNumber, how, marked } = {}) {
    return `NUMBER_RELIST_GONE number=${last4(didNumber)}`
        + ` - it has aged, but ${goneBecause(how)}: it is not put back on sale.`
        + (marked ? " Its stock row says so now, and it is not asked about again." : " NUMBER_RELIST_MODE is not `relist`, so its stock row was left as it is.");
}
exports.relistGoneLine = relistGoneLine;

function relistUnconfirmedLine({ didNumber } = {}) {
    return `NUMBER_RELIST_UNCONFIRMED number=${last4(didNumber)}`
        + " - it has aged and the carrier holds the number, but its stock row recorded no carrier id (didww_did_id), so it cannot be told whether that is the provider's own holding of it."
        + " It was NOT put back on sale; a person has to look at it.";
}
exports.relistUnconfirmedLine = relistUnconfirmedLine;

function relistUnaskedLine({ didNumber, error } = {}) {
    return `NUMBER_RELIST_CARRIER_NOT_ASKED number=${last4(didNumber)} reason=${oneLine(error && error.message) || "unknown error"}`
        + " - it has aged, but the carrier could not be asked whether it still holds it. It was left as it is, for the next night.";
}
exports.relistUnaskedLine = relistUnaskedLine;

function relistLeftLine({ didNumber } = {}) {
    return `NUMBER_RELIST_LEFT number=${last4(didNumber)}`
        + " - it had aged when it was looked at, but the statement that puts it back on sale found it changed (a number row holds it, a later release, or its stock row no longer says released). Nothing was changed.";
}
exports.relistLeftLine = relistLeftLine;

function relistFailedLine({ didNumber, error } = {}) {
    return `NUMBER_RELIST_FAILED number=${last4(didNumber)} reason=${oneLine(error && error.message) || "unknown error"} - it was left as it is, for the next night.`;
}
exports.relistFailedLine = relistFailedLine;

function relistNotRunLine({ error } = {}) {
    return `NUMBER_RELIST_NOT_RUN reason=${oneLine(error && error.message) || "unknown error"} - the stock could not be read, so no number was put back on sale tonight.`;
}
exports.relistNotRunLine = relistNotRunLine;

/** A new, empty count of one night's run. */
function newCount(mode) {
    return {
        mode, released: 0, relisted: 0, wouldRelist: 0, ageing: 0, inUse: 0, undated: 0, unconfirmed: 0, gone: 0, goneBefore: 0, unasked: 0, left: 0, failed: 0,
        carrierOrigin: null, carrierOriginUnasked: 0, notRun: false,
    };
}
exports.newCount = newCount;

/** Does the night's count hold something a person has to look at? Such a
 *  summary is written where errors are read. */
exports.needsAPerson = (count) => Boolean(count && (count.notRun || count.undated > 0 || count.unconfirmed > 0 || count.unasked > 0 || count.failed > 0 || count.left > 0));

/** One line a night, after the last number.
 *
 *    released_rows                  stock rows that say `released`
 *    relisted / would_relist        put back on sale tonight / would have been
 *    still_ageing                   released, and not yet aged (or still
 *                                   inside its Undo time)
 *    on_an_account                  a number row holds the number again
 *    undated                        no dated release: a person has to look
 *    unconfirmed                    held at the carrier, and no carrier id
 *                                   on the stock row to hold that against:
 *                                   a person has to look
 *    gone, gone_before              the carrier no longer has it - or holds
 *                                   it for somebody else: found tonight, and
 *                                   marked on an earlier night
 *    carrier_not_asked, left,       left for the next night
 *    failed
 *    carrier_origin_past_ageing     call numbers ordered straight from the
 *                                   carrier (no stock row) that were released
 *                                   long enough ago to have aged and that the
 *                                   carrier still holds: they are NOT put on
 *                                   sale by this job, and each is still paid
 *                                   for. "unknown" when it could not be
 *                                   counted
 */
function relistSummaryLine(count, { days, otherDays } = {}) {
    const c = count || newCount("report");
    const origin = c.carrierOrigin === null || c.carrierOrigin === undefined ? "unknown" : String(Number(c.carrierOrigin) || 0);
    return `NUMBER_RELIST_SUMMARY mode=${c.mode} ageing_days=${Number(days) || 0}${Number(otherDays) && Number(otherDays) !== Number(days) ? ` ageing_days_outside_plus1=${Number(otherDays)}` : ""}`
        + ` released_rows=${c.released} relisted=${c.relisted} would_relist=${c.wouldRelist} still_ageing=${c.ageing} on_an_account=${c.inUse} undated=${c.undated} unconfirmed=${c.unconfirmed}`
        + ` gone=${c.gone} gone_before=${c.goneBefore} carrier_not_asked=${c.unasked} left=${c.left} failed=${c.failed}`
        + ` carrier_origin_past_ageing=${origin}${c.carrierOriginUnasked ? ` carrier_origin_not_asked=${c.carrierOriginUnasked}` : ""}`
        + (c.mode === "relist" ? "" : " - NUMBER_RELIST_MODE is not `relist`: nothing was put back on sale and no stock row was changed.");
}
exports.relistSummaryLine = relistSummaryLine;
