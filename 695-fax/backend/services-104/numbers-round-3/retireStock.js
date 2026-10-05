"use strict";
/* What retire-released-stock.sh decides - with no database in it, so it can be
 * tested.
 *
 * THE RULE (the product owner, 2 October 2026): a call number from the
 * provider's own stock that a company has released does not go back on sale
 * before it has aged - 45 days from its release for a +1 number - and then
 * only by the nightly job (number-ageing/numberAgeing.js).
 *
 * The third round and number ageing keep that rule for what happens from now
 * on. This is for what is ALREADY in the platform's own stock (did_inventory):
 * a row that says `free` - on sale - for a number that a company has had,
 * put back the moment it was released with no ageing at all. The script reads
 * the stock and the number rows, hands them to these functions, prints what
 * comes back and - only with --apply - writes it.
 *
 * It changes one kind of row and reports another:
 *
 *   changed    a stock row that is `free` and whose number has a number row
 *              (did_numbers - on an account now, or released and still kept)
 *              or a row in the archive of released numbers
 *              (deleted_did_numbers) - unless the nightly job itself put the
 *              row back on sale after its number had aged (its note says
 *              so): that row is on sale by the rule, and is left on sale:
 *                - on an account NOW      -> `sold`, to the company that has it
 *                - released, or archived  -> `released`: the stock's own word
 *                                            for "not on sale, not anybody's".
 *                                            It is held back while it ages,
 *                                            and the nightly job puts it back
 *                                            on sale
 *   reported   a stock row that is `sold` and whose number has no number row
 *              at all. It is not on sale, so the rule is not broken; what it
 *              should say is for a person to decide. Never changed.
 *
 * Not installed into default-api. Tested by
 * numbers-round-3/test/retire-stock.test.cjs (these functions) and
 * numbers-round-3/test/retire-released-stock.test.sh (the script itself,
 * against a stand-in for the database).
 */
Object.defineProperty(exports, "__esModule", { value: true });

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const digitsOf = (value) => text(value).replace(/\D/g, "");

/* --- the status column ------------------------------------------------------------ */

/** The values a column may hold, from its type as information_schema gives it
 *  (COLUMN_TYPE): the list of an enum, or null for a column that takes any
 *  text. */
function statusValues(columnType) {
    const type = text(columnType);
    const found = /^enum\((.*)\)$/i.exec(type);
    if (!found) return null;
    return [...found[1].matchAll(/'((?:[^']|'')*)'/g)].map((one) => one[1].replace(/''/g, "'"));
}
exports.statusValues = statusValues;

/** Can the stock's status column hold `released` and `sold`? `{ ok }`, or
 *  `{ ok: false, message }` - and the script then changes nothing. */
function columnAccepts(columnType) {
    const type = text(columnType);
    if (!type) return { ok: false, message: "the table did_inventory has no status column that could be read" };
    const values = statusValues(type);
    if (values === null) {
        return /^(var)?char\(/i.test(type) ? { ok: true } : { ok: false, message: `the stock's status column is ${type}, which this script does not know how to write` };
    }
    for (const wanted of ["released", "sold", "free"]) {
        if (!values.includes(wanted)) return { ok: false, message: `the stock's status column (${type}) cannot hold "${wanted}"` };
    }
    return { ok: true };
}
exports.columnAccepts = columnAccepts;

/* --- the plan ------------------------------------------------------------------------ */

const NOTE_MAX = 255;

/* What the nightly job writes at the start of the note of a row it has put
   back on sale (number-ageing/numberAgeing.js: RELISTED_NOTE_PREFIX - the
   test holds the two to one text). */
const RELISTED_NOTE_PREFIX = "back on sale ";
exports.RELISTED_NOTE_PREFIX = RELISTED_NOTE_PREFIX;

/** What is written on a row that is taken off sale: one that is on an account
 *  is not for sale; one that was released is held back while it ages, and the
 *  nightly job puts it back on sale. The note the row had is kept in it, cut
 *  to fit the column. */
function retiredNote(to, today, was) {
    const what = to === "sold" ? `not for sale since ${text(today)}: the number is on an account`
        : `held back since ${text(today)} while it ages: the number was on an account and has been released`;
    const before = text(was);
    const note = `${what}${before ? ` (was free; note was: ${before})` : " (was free)"}`;
    return note.length > NOTE_MAX ? `${note.slice(0, NOTE_MAX - 4)}...)` : note;
}
exports.retiredNote = retiredNote;

/** The plan.
 *
 *    stock      rows of did_inventory: { uuid, did_number, status, status_note,
 *               company_uuid, sold_at, held_until, held_by, updated_at }
 *    numbers    rows of did_numbers for those numbers, in either stored form,
 *               released ones included: { did_number, company_uuid, deleted_at }
 *    archived   rows of deleted_did_numbers for those numbers: { did_number }
 *    today      YYYY-MM-DD
 *
 *  Resolves to
 *    retire              [{ uuid, did_number, to, company, note, was, why }]
 *    soldWithoutNumber   [{ uuid, did_number, company_uuid, sold_at, archived }]
 *    counts              { stock, free, sold, freeAndNeverHeld, relisted }
 */
function plan({ stock, numbers, archived, today } = {}) {
    const rowsOf = new Map();
    for (const row of Array.isArray(numbers) ? numbers : []) {
        const key = digitsOf(row && row.did_number);
        if (!key) continue;
        if (!rowsOf.has(key)) rowsOf.set(key, []);
        rowsOf.get(key).push(row);
    }
    const inArchive = new Map();
    for (const row of Array.isArray(archived) ? archived : []) {
        const key = digitsOf(row && row.did_number);
        if (key) inArchive.set(key, (inArchive.get(key) || 0) + 1);
    }
    const retire = [];
    const soldWithoutNumber = [];
    const counts = { stock: 0, free: 0, sold: 0, freeAndNeverHeld: 0, relisted: 0 };
    for (const row of Array.isArray(stock) ? stock : []) {
        counts.stock += 1;
        const status = text(row && row.status).toLowerCase();
        const key = digitsOf(row && row.did_number);
        const held = key ? rowsOf.get(key) || [] : [];
        const archive = key ? inArchive.get(key) || 0 : 0;
        if (status === "free") {
            counts.free += 1;
            if (!key || (held.length === 0 && archive === 0)) { counts.freeAndNeverHeld += 1; continue; }
            const live = held.filter((one) => one.deleted_at === null || one.deleted_at === undefined);
            /* A row the nightly job put back on sale after its number had aged
               is on sale because the rule says so. Its number has been on an
               account - that is why it aged - and it is NOT taken off sale a
               second time: the job would only put it back the next night.
               (A number that is on an account NOW is somebody's, whatever
               the note says: that row is still put right, below.) */
            if (live.length === 0 && text(row.status_note).startsWith(RELISTED_NOTE_PREFIX)) { counts.relisted += 1; continue; }
            const to = live.length > 0 ? "sold" : "released";
            const company = to === "sold" ? text(live[0].company_uuid) || null : null;
            /* a number on an account whose company cannot be told is taken off sale as `released`: it is never left on sale */
            const settled = to === "sold" && !company ? "released" : to;
            retire.push({
                uuid: row.uuid, did_number: row.did_number, to: settled, company: settled === "sold" ? company : null,
                note: retiredNote(settled, today, row.status_note),
                why: live.length > 0 ? `on an account now (${live.length} number row${live.length === 1 ? "" : "s"})`
                    : held.length > 0 ? `released and still kept (${held.length} number row${held.length === 1 ? "" : "s"})`
                        : `in the archive of released numbers (${archive} row${archive === 1 ? "" : "s"})`,
                was: { status: row.status, status_note: row.status_note === undefined ? null : row.status_note, company_uuid: row.company_uuid === undefined ? null : row.company_uuid, sold_at: row.sold_at === undefined ? null : row.sold_at, held_until: row.held_until === undefined ? null : row.held_until, held_by: row.held_by === undefined ? null : row.held_by, updated_at: row.updated_at === undefined ? null : row.updated_at },
            });
        } else if (status === "sold") {
            counts.sold += 1;
            if (held.length === 0) soldWithoutNumber.push({ uuid: row.uuid, did_number: row.did_number, company_uuid: row.company_uuid || null, sold_at: row.sold_at || null, archived: archive });
        }
    }
    return { retire, soldWithoutNumber, counts };
}
exports.plan = plan;

/** Two plans made from the same rows are the same plan: the same rows, to the
 *  same states. (Made once to show, and again inside the transaction.) */
function samePlan(a, b) {
    const shape = (made) => JSON.stringify(((made && made.retire) || []).map((one) => [one.uuid, one.to, one.company]).sort());
    return shape(a) === shape(b);
}
exports.samePlan = samePlan;

/* --- the statements ---------------------------------------------------------------------- */

/** The statements that carry the plan out, each with the number of rows it
 *  must change - exactly one. A row that is no longer `free` is not touched. */
function statements(made) {
    return ((made && made.retire) || []).map((one) => ({
        sql: "UPDATE did_inventory SET status = ?, company_uuid = ?, status_note = ?, held_until = NULL, held_by = NULL, updated_at = NOW() WHERE uuid = ? AND status = 'free'",
        values: [one.to, one.to === "sold" ? one.company : null, one.note, one.uuid],
        rows: 1,
    }));
}
exports.statements = statements;

const quoted = (value) => (value === null || value === undefined ? "NULL" : `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "''")}'`);

/** The statements that put every changed row back exactly as it was - for a
 *  person to run, in mysql, if this should not have been done. Each names the
 *  row and the state this script left it in, so that a row somebody has
 *  changed since is not written over. */
function putBack(made) {
    return ((made && made.retire) || []).map((one) => `UPDATE did_inventory SET status = ${quoted(one.was.status)}, company_uuid = ${quoted(one.was.company_uuid)}, status_note = ${quoted(one.was.status_note)}, sold_at = ${quoted(one.was.sold_at)}, held_until = ${quoted(one.was.held_until)}, held_by = ${quoted(one.was.held_by)}, updated_at = ${quoted(one.was.updated_at)} WHERE uuid = ${quoted(one.uuid)} AND status = ${quoted(one.to)};`);
}
exports.putBack = putBack;
