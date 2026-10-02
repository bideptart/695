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
 *                     yet. For a +1 number a figure under 45 is raised to 45
 *                     and one over 365 brought down to 365, and for any
 *                     number a figure under the Undo time is raised to it:
 *                     each is said in the log, once a run. A setting that
 *                     is there and cannot be read as a whole number of days
 *                     is NOT replaced by the default: nothing is put back on
 *                     sale until it is corrected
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

/* The most a +1 number may age: the regulator's ceiling for a number a
   business had (47 CFR 52.15(f)(1)(ii): 365 days; 90 for a residential one).
   A larger setting is brought down to it, and said: a figure such as 4500 is
   a slip of the hand, and would keep every released number off sale for
   twelve years with nothing to show for it but a rental bill. */
exports.NANP_MAXIMUM_DAYS = 365;

/** How many days a released stock number ages before it may be sold again.
 *  `setting` is NUMBER_AGEING_DAYS as it is written in .env.
 *
 *    { days, raised, unreadable }
 *
 *    not set, or blank        the default, 45
 *    a whole number of days   that figure - unless it is too small or too
 *                             large for this number, and then `raised` says
 *                             what was done: { from, to, why }
 *                               "nanp"  a +1 number ages 45 days at least
 *                               "undo"  no number ages less than the Undo time
 *                               "cap"   a +1 number ages 365 days at most
 *    anything else            ("90d", "90 days", "60.0", six digits) it is
 *                             set and CANNOT BE READ: `days` is null and
 *                             `unreadable` is the text, cut short. Nothing is
 *                             guessed, and nothing may be put back on sale
 *                             until it is corrected - a setting somebody
 *                             wrote to make numbers wait LONGER must not
 *                             quietly become 45
 */
function ageingDays(setting, didNumber) {
    const written = text(setting);
    if (written && !/^\d{1,5}$/.test(written)) return { days: null, raised: null, unreadable: oneLine(written).slice(0, 20) };
    let days = written ? Number(written) : exports.DEFAULT_AGEING_DAYS;
    let raised = null;
    const nanp = isNanp(didNumber);
    const least = nanp ? Math.max(exports.NANP_MINIMUM_DAYS, exports.UNDO_WINDOW_DAYS) : exports.UNDO_WINDOW_DAYS;
    if (days < least) {
        raised = { from: days, to: least, why: nanp && least > exports.UNDO_WINDOW_DAYS ? "nanp" : "undo" };
        days = least;
    }
    else if (nanp && days > exports.NANP_MAXIMUM_DAYS) {
        raised = { from: days, to: exports.NANP_MAXIMUM_DAYS, why: "cap" };
        days = exports.NANP_MAXIMUM_DAYS;
    }
    return { days, raised, unreadable: null };
}
exports.ageingDays = ageingDays;

function daysRaisedLine(raised) {
    if (raised && raised.why === "cap") {
        return `NUMBER_AGEING_DAYS_CAPPED setting=${oneLine(raised.from) || "none"} used=${Number(raised.to) || 0}`
            + ` - NUMBER_AGEING_DAYS is not used as it is written: a +1 number ages ${exports.NANP_MAXIMUM_DAYS} days at most.`;
    }
    const why = raised && raised.why === "nanp" ? `a +1 number may not be given to another customer before ${exports.NANP_MINIMUM_DAYS} days after its release`
        : `a number does not age for less than the ${exports.UNDO_WINDOW_DAYS} days in which it can be brought back`;
    return `NUMBER_AGEING_DAYS_RAISED setting=${oneLine(raised && raised.from) || "none"} used=${Number(raised && raised.to) || 0}`
        + ` - NUMBER_AGEING_DAYS is not used as it is written: ${why}.`;
}
exports.daysRaisedLine = daysRaisedLine;

function daysUnreadableLine(unreadable) {
    return `NUMBER_AGEING_DAYS_UNREADABLE setting=${oneLine(unreadable).slice(0, 20) || "none"}`
        + " - NUMBER_AGEING_DAYS is set in .env and is not a whole number of days (write it as digits only, such as 60)."
        + " No figure was guessed: NOTHING was put back on sale tonight, and nothing will be until it is corrected and default-api restarted.";
}
exports.daysUnreadableLine = daysUnreadableLine;

/** What the setting comes to, in words, for the script that installs this:
 *  never "as set" for a value that cannot be read. */
function ageingSettingInWords(setting) {
    const plus1 = ageingDays(setting, "12000000000");
    const other = ageingDays(setting, "440000000000");
    if (plus1.unreadable !== null) return `UNREADABLE ("${plus1.unreadable}"): it is not a whole number of days. NOTHING will be put back on sale until it is corrected`;
    const said = (rule) => (rule.raised ? ` (the setting, ${rule.raised.from}, is ${rule.raised.why === "cap" ? "brought down" : "raised"} to it)` : "");
    return `${plus1.days} days for a +1 number${said(plus1)}${other.days === plus1.days ? ", and for any other" : `; ${other.days} days for any other${said(other)}`}${text(setting) ? "" : " - the default"}`;
}
exports.ageingSettingInWords = ageingSettingInWords;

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
    const lead = `ageing since ${dayOf(when instanceof Date ? when.getTime() : Date.now())}: released ${dayOf(released)}, not given back to the carrier;`;
    /* (NUMBER_AGEING_DAYS could not be read the night its ageing began: no figure is written that nobody set) */
    if (!Number.isInteger(days) || days <= 0) return `${lead} the nightly job puts it back on sale once it has aged (NUMBER_AGEING_DAYS)`;
    const due = Number.isFinite(released) ? dayOf(released + days * DAY_MS) : "unknown";
    return `${lead} the nightly job puts it back on sale once it has aged ${days} days (not before ${due})`;
}
exports.ageingNote = ageingNote;

/* What a re-listed row's note begins with. retire-released-stock.sh knows a
   row the nightly job put back on sale by it, and leaves that row on sale. */
exports.RELISTED_NOTE_PREFIX = "back on sale ";
function relistedNote({ releasedAt, agedDays, when } = {}) {
    return `${exports.RELISTED_NOTE_PREFIX}${dayOf(when instanceof Date ? when.getTime() : Date.now())}: released ${dayOf(timeOf(releasedAt))}, aged ${Number(agedDays) || 0} days`;
}
exports.relistedNote = relistedNote;

/* A STOCK ROW WHOSE NUMBER THE CARRIER NO LONGER HAS IS NOT OFFERED. It stays
   `released` - the stock's own word for "not stock, and nobody's", which the
   stock list leaves out and the stock totals do not count the cost of. (Not
   `failed`: the stock list shows a failed row that has an order as "owned,
   maybe billed, not usable", and a purchase run's record counts it as a
   number that was charged for and never arrived - neither is true of a
   number that was sold, used and let go.)

   BUT ONE ANSWER FROM THE CARRIER IS NOT TAKEN AS FINAL. A carrier that
   answers with an empty list - a wrong key, an account that was split, a
   bad night - says "not there" about every number at once. So:

     - the first night a number is not there, its note says so and no more
       ("absent at the carrier since <date>")
     - only when it is not there again on a LATER night does the note say
       "gone at the carrier since <first date>"
     - whatever its note says, the row is asked about again every night, and
       goes back on sale the night the carrier holds it under the id the row
       recorded
     - and on a night when no number asked about was there, nothing is
       written at all (carrierSuspect, below) */
exports.ABSENT_NOTE_PREFIX = "absent at the carrier since ";
exports.GONE_NOTE_PREFIX = "gone at the carrier since ";
const goneBecause = (how) => (how === "terminated" ? "it is down as terminated there"
    : how === "other" ? "the carrier holds the number under another id than this row's - it is somebody else's now"
        : "it is no longer on the carrier's account");
const today = (when) => dayOf(when instanceof Date ? when.getTime() : Date.now());

function absentNote({ how, when } = {}) {
    return `${exports.ABSENT_NOTE_PREFIX}${today(when)}: ${goneBecause(how)}; one night is not taken as final - asked again each night`;
}
exports.absentNote = absentNote;
function goneNote({ how, since, when } = {}) {
    return `${exports.GONE_NOTE_PREFIX}${text(since) || today(when)}, and still on ${today(when)}: ${goneBecause(how)}, so it is not put back on sale; asked again each night`;
}
exports.goneNote = goneNote;

/** What a stock row's note says about the carrier, if it says anything:
 *  `{ state: "absent" | "gone", since: "YYYY-MM-DD" }`, or null. */
function sighting(note) {
    const found = /^(absent|gone) at the carrier since (\d{4}-\d\d-\d\d)/.exec(text(note));
    return found ? { state: found[1], since: found[2] } : null;
}
exports.sighting = sighting;

/** A number that has aged was NOT found held under its row's id tonight
 *  (`how`: "absent", "terminated", "other"). What is done about it, from what
 *  the row's note already says:
 *
 *    { step: "note", note }     the first night: the note says absent since today
 *    { step: "wait" }           the note already says absent since TODAY (a
 *                               second run the same night): nothing more
 *    { step: "gone", note }     absent since an EARLIER night, and again
 *                               tonight: the note says gone, with the first date
 *    { step: "still" }          already said to be gone: nothing more
 */
function notHeldStep(note, how, when) {
    const known = sighting(note);
    const day = today(when);
    if (!known) return { step: "note", note: absentNote({ how, when }) };
    if (known.state === "gone") return { step: "still" };
    if (known.since >= day) return { step: "wait" };
    return { step: "gone", since: known.since, note: goneNote({ how, since: known.since, when }) };
}
exports.notHeldStep = notHeldStep;

/** Is tonight's answer from the carrier to be believed about what is NOT
 *  there? `answers` is what each number asked about came to ("held",
 *  "absent", "terminated", "other", "unconfirmed" - the stock rows that have
 *  aged, and any number asked about beside them to tell). It is suspect when
 *  at least one number was asked about and EVERY one came back absent: that
 *  is what a carrier with the wrong key, or another account, answers. */
function carrierSuspect(answers) {
    const asked = (Array.isArray(answers) ? answers : []).filter(Boolean);
    return asked.length > 0 && asked.every((answer) => answer === "absent");
}
exports.carrierSuspect = carrierSuspect;

/* --- a row that can be archived -------------------------------------------------------- */

/* The archive of released numbers (deleted_did_numbers) requires what the
   number rows do not: a country. A number row with none could never be
   archived - the nightly job cleared its routing, failed the archive, rolled
   back and did it again the next night, for ever. A +1 number with no country
   is written with the value most +1 rows carry; any other with none is
   written with no country ("" - which the stock list already reads as
   "unknown"). The number row itself is not changed. */
exports.NANP_COUNTRY = "US";
exports.UNKNOWN_COUNTRY = "";

/** The country an archived row is written with, and whether it had to be
 *  supplied: `{ country, defaulted }`. A row of the table always carries the
 *  column - NULL when it is not set - and that, or a blank, is what is
 *  supplied for. */
function archiveCountry(row) {
    const has = row && row.did_country;
    if (has === undefined || text(has)) return { country: has, defaulted: false };
    return { country: isNanp(row && row.did_number) ? exports.NANP_COUNTRY : exports.UNKNOWN_COUNTRY, defaulted: true };
}
exports.archiveCountry = archiveCountry;

/* What the archive requires of a row and the number table does not: the
   columns that are NOT NULL in deleted_did_numbers (and in
   models/DeletedDIDNumber) and may be NULL in did_numbers. Held to the model
   by number-ageing/test/patched-ageing.test.cjs. */
exports.ARCHIVE_REQUIRES = Object.freeze(["company_uuid", "created_by", "did_number", "did_country", "monthly_cost"]);

/** The fields the archive requires and this row has as NULL (or, but for the
 *  country, as nothing): [] when it can be archived. */
function archiveMissing(snapshot) {
    return exports.ARCHIVE_REQUIRES.filter((name) => {
        const value = snapshot ? snapshot[name] : undefined;
        if (value === null) return true;
        return name !== "did_country" && typeof value === "string" && value.trim() === "";
    });
}
exports.archiveMissing = archiveMissing;

function notArchivableMessage(missing) {
    return `NUMBER_NOT_ARCHIVABLE reason=the archive of released numbers requires ${missing.join(", ")}, which this row does not have`
        + " - nothing was asked of the carrier, its routing was not touched, and the row is kept as it is until a person completes it";
}
exports.notArchivableMessage = notArchivableMessage;

function countryDefaultedLine({ didNumber, country } = {}) {
    return `NUMBER_ARCHIVE_COUNTRY_DEFAULTED number=${last4(didNumber)} country=${text(country) || "(none)"}`
        + " - the number row had no country, which the archive requires: it was archived with this one. The number row was not changed.";
}
exports.countryDefaultedLine = countryDefaultedLine;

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
 *    "absent"        the carrier does not list it          } not offered -
 *    "terminated"    listed, and down as terminated        } and not final
 *    "other"         held, under ANOTHER id: the number    } on one night's
 *                    was let go and taken again - by       } answer
 *                    another order, or by the other        } (notHeldStep)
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

function relistAbsentLine({ didNumber, how, noted } = {}) {
    return `NUMBER_RELIST_ABSENT number=${last4(didNumber)}`
        + ` - it has aged, but ${goneBecause(how)} tonight: it is not put back on sale. One night is not taken as final: it is asked about again each night.`
        + (noted ? " Its stock row says since when." : " NUMBER_RELIST_MODE is not `relist`, so its stock row was left as it is.");
}
exports.relistAbsentLine = relistAbsentLine;

function relistGoneLine({ didNumber, how, since } = {}) {
    return `NUMBER_RELIST_GONE number=${last4(didNumber)} since=${text(since) || "unknown"}`
        + ` - it has aged, and ${goneBecause(how)} - on an earlier night and again tonight: it is not put back on sale. Its stock row says so.`
        + " It is still asked about each night, and goes back on sale if the carrier holds it under its row's id again.";
}
exports.relistGoneLine = relistGoneLine;

function carrierSuspectLine({ asked } = {}) {
    return `NUMBER_RELIST_CARRIER_SUSPECT asked=${Number(asked) || 0}`
        + " - every number the carrier was asked about tonight came back as not on its account. That is what a wrong key or another account answers,"
        + " so nothing was written about any of them: no row was noted absent or gone, and all are asked about again tomorrow.";
}
exports.carrierSuspectLine = carrierSuspectLine;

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
        mode, released: 0, relisted: 0, wouldRelist: 0, ageing: 0, inUse: 0, undated: 0, unconfirmed: 0, absent: 0, gone: 0, goneBefore: 0, unasked: 0, left: 0, failed: 0,
        carrierOrigin: null, carrierOriginUnasked: 0, notRun: false, suspect: false, unreadable: null,
    };
}
exports.newCount = newCount;

/** Does the night's count hold something a person has to look at? Such a
 *  summary is written where errors are read. */
exports.needsAPerson = (count) => Boolean(count && (count.notRun || count.suspect || count.unreadable !== null || count.undated > 0 || count.unconfirmed > 0 || count.unasked > 0 || count.failed > 0 || count.left > 0));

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
 *    absent                         not held at the carrier under its row's
 *                                   id TONIGHT, for the first night (or a
 *                                   night on which nothing is written): one
 *                                   night is not taken as final
 *    gone, gone_before              not held on an earlier night and again
 *                                   tonight: said to be gone tonight, and
 *                                   said so on an earlier night. Both are
 *                                   still asked about each night
 *    carrier_suspect                (only when it is so) every number asked
 *                                   about tonight came back as not there:
 *                                   nothing was written about any of them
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
    const figure = c.unreadable !== null && c.unreadable !== undefined ? "unreadable"
        : `${Number(days) || 0}${Number(otherDays) && Number(otherDays) !== Number(days) ? ` ageing_days_outside_plus1=${Number(otherDays)}` : ""}`;
    return `NUMBER_RELIST_SUMMARY mode=${c.mode} ageing_days=${figure}`
        + ` released_rows=${c.released} relisted=${c.relisted} would_relist=${c.wouldRelist} still_ageing=${c.ageing} on_an_account=${c.inUse} undated=${c.undated} unconfirmed=${c.unconfirmed}`
        + ` absent=${c.absent} gone=${c.gone} gone_before=${c.goneBefore}${c.suspect ? " carrier_suspect=yes" : ""} carrier_not_asked=${c.unasked} left=${c.left} failed=${c.failed}`
        + ` carrier_origin_past_ageing=${origin}${c.carrierOriginUnasked ? ` carrier_origin_not_asked=${c.carrierOriginUnasked}` : ""}`
        + (c.unreadable !== null && c.unreadable !== undefined ? " - NUMBER_AGEING_DAYS could not be read: nothing was put back on sale, and no number's age was worked out."
            : c.mode === "relist" ? "" : " - NUMBER_RELIST_MODE is not `relist`: nothing was put back on sale and no stock row was changed.");
}
exports.relistSummaryLine = relistSummaryLine;
