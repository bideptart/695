/* What retire-released-stock.sh decides, on its own. No database, no network:
 *   node --test server/services-104/numbers-round-3/test/retire-stock.test.cjs
 *
 * The script itself is run, against a stand-in for the database, by
 * ./retire-released-stock.test.sh. Every number and id below is made up.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const R = require(path.join(__dirname, "..", "retireStock.js"));

const MINE = "c0000000-0000-4000-8000-000000000001";
const OTHER = "c0000000-0000-4000-8000-000000000002";
const stock = (uuid, number, status, extra = {}) => Object.assign({ uuid, did_number: number, status, status_note: null, company_uuid: null, sold_at: null, held_until: null, held_by: null, updated_at: "2026-09-11 10:57:44" }, extra);

test("the status column: an enum's own list, or any text", () => {
    assert.deepEqual(R.statusValues("enum('ordering','free','held','sold','released','failed')"), ["ordering", "free", "held", "sold", "released", "failed"]);
    assert.deepEqual(R.statusValues("ENUM('a','it''s')"), ["a", "it's"]);
    assert.equal(R.statusValues("varchar(16)"), null);
    assert.deepEqual(R.columnAccepts("enum('ordering','free','held','sold','released','failed')"), { ok: true });
    assert.deepEqual(R.columnAccepts("varchar(16)"), { ok: true });
    assert.deepEqual(R.columnAccepts("char(8)"), { ok: true });
});

test("a status column that cannot hold the words is refused, and so is one this does not know", () => {
    assert.match(R.columnAccepts("enum('ordering','free','held','sold','failed')").message, /cannot hold "released"/);
    assert.match(R.columnAccepts("enum('free','released')").message, /cannot hold "sold"/);
    assert.match(R.columnAccepts("enum('sold','released')").message, /cannot hold "free"/);
    assert.match(R.columnAccepts("int").message, /does not know how to write/);
    for (const none of ["", null, undefined]) assert.match(R.columnAccepts(none).message, /no status column/);
});

test("a free row for a number that was released - its number row kept, in either stored form, or only in the archive - is released", () => {
    const made = R.plan({
        today: "2026-10-02",
        stock: [stock("s-1", "12125551627", "free", { status_note: "released 2026-09-18: unused" }), stock("s-2", "12125554735", "free"), stock("s-3", "12125551735", "free")],
        numbers: [{ did_number: "+12125551627", company_uuid: MINE, deleted_at: "2026-09-18 11:10:26" }, { did_number: "12125554735", company_uuid: OTHER, deleted_at: "2026-09-18 11:10:26" }],
        archived: [{ did_number: "+12125551735" }, { did_number: "+12125551735" }],
    });
    assert.deepEqual(made.retire.map((one) => [one.uuid, one.to, one.company, one.why]), [
        ["s-1", "released", null, "released and still kept (1 number row)"],
        ["s-2", "released", null, "released and still kept (1 number row)"],
        ["s-3", "released", null, "in the archive of released numbers (2 rows)"],
    ]);
    /* a released number is held back while it ages - the nightly job puts it back on sale (number-ageing) - and the note says so */
    assert.equal(made.retire[0].note, "held back since 2026-10-02 while it ages: the number was on an account and has been released (was free; note was: released 2026-09-18: unused)");
    assert.equal(made.retire[1].note, "held back since 2026-10-02 while it ages: the number was on an account and has been released (was free)");
    assert.deepEqual(made.retire[0].was, { status: "free", status_note: "released 2026-09-18: unused", company_uuid: null, sold_at: null, held_until: null, held_by: null, updated_at: "2026-09-11 10:57:44" });
});

test("a free row for a number that is on an account NOW is sold, to the company that has it - and never left on sale if that company cannot be told", () => {
    const made = R.plan({
        today: "2026-10-02",
        stock: [stock("s-1", "12125558070", "free"), stock("s-2", "12125558071", "free")],
        numbers: [{ did_number: "+12125558070", company_uuid: OTHER, deleted_at: null }, { did_number: "+12125558070", company_uuid: MINE, deleted_at: "2026-08-01 00:00:00" }, { did_number: "+12125558071", company_uuid: "", deleted_at: null }],
        archived: [],
    });
    assert.deepEqual(made.retire.map((one) => [one.uuid, one.to, one.company]), [["s-1", "sold", OTHER], ["s-2", "released", null]]);
    assert.equal(made.retire[0].why, "on an account now (1 number row)");
    assert.match(made.retire[0].note, /^not for sale since 2026-10-02: the number is on an account \(was free\)$/);
});

test("NEGATIVE CONTROL: a free row for a number no company has had stays on sale; held, released, failed and ordering rows are not this script's", () => {
    const made = R.plan({
        today: "2026-10-02",
        stock: [stock("s-1", "12125550101", "free"), stock("s-2", "12125550111", "held"), stock("s-3", "12125550112", "released"), stock("s-4", "12125550113", "failed"), stock("s-5", "12125550114", "ordering"), stock("s-6", "", "free")],
        numbers: [{ did_number: "+12125550111", company_uuid: MINE, deleted_at: null }, { did_number: "+12125550112", company_uuid: MINE, deleted_at: "2026-09-01 00:00:00" }],
        archived: [],
    });
    assert.deepEqual(made.retire, []);
    assert.deepEqual(made.counts, { stock: 6, free: 2, sold: 0, freeAndNeverHeld: 2, relisted: 0 });
});

test("NEGATIVE CONTROL: a row the nightly job put back on sale after its number had aged is left on sale - it is not taken off sale a second time", () => {
    const ageing = require(path.join(__dirname, "..", "..", "number-ageing", "numberAgeing.js"));
    assert.equal(R.RELISTED_NOTE_PREFIX, ageing.RELISTED_NOTE_PREFIX, "the two files know a re-listed row by the same words");
    const relisted = ageing.relistedNote({ releasedAt: new Date("2026-09-18T11:10:26Z"), agedDays: 45, when: new Date("2026-11-03T02:30:00Z") });
    const rows = {
        stock: [
            stock("s-relisted", "12125551627", "free", { status_note: relisted }),                         /* aged, and put back on sale by the job */
            stock("s-early", "12125551628", "free", { status_note: "released 2026-09-18: unused" }),       /* put back the moment it was released: what this script is for */
            stock("s-early-2", "12125551629", "free", { status_note: `was ${relisted}` }),                  /* the words must BEGIN the note */
        ],
        numbers: [],
        archived: [{ did_number: "+12125551627" }, { did_number: "+12125551628" }, { did_number: "+12125551629" }],
        today: "2026-11-04",
    };
    const made = R.plan(rows);
    assert.deepEqual(made.retire.map((one) => [one.uuid, one.to]), [["s-early", "released"], ["s-early-2", "released"]]);
    assert.deepEqual(made.counts, { stock: 3, free: 3, sold: 0, freeAndNeverHeld: 0, relisted: 1 });
    assert.equal(R.statements(made).some((one) => one.values.includes("s-relisted")), false, "no statement names the re-listed row");
    /* a re-listed number that is on an account again NOW is somebody's: its row is not on sale by any rule, and is still put right */
    const sold = R.plan(Object.assign({}, rows, { numbers: [{ did_number: "+12125551627", company_uuid: MINE, deleted_at: null }] }));
    assert.deepEqual(sold.retire.map((one) => [one.uuid, one.to, one.company]).slice(0, 1), [["s-relisted", "sold", MINE]]);
});

test("a sold row whose number has no number row at all is reported - with whether the archive knows it - and is never in what is changed", () => {
    const made = R.plan({
        today: "2026-10-02",
        stock: [stock("s-1", "12125552435", "sold", { company_uuid: OTHER, sold_at: "2026-09-11 12:22:20" }), stock("s-2", "12125558235", "sold", { company_uuid: OTHER }), stock("s-3", "12125550110", "sold", { company_uuid: MINE }), stock("s-4", "12125550115", "sold", { company_uuid: MINE })],
        numbers: [{ did_number: "+12125550110", company_uuid: MINE, deleted_at: null }, { did_number: "+12125550115", company_uuid: MINE, deleted_at: "2026-09-30 00:00:00" }],
        archived: [{ did_number: "+12125552435" }],
    });
    assert.deepEqual(made.soldWithoutNumber, [
        { uuid: "s-1", did_number: "12125552435", company_uuid: OTHER, sold_at: "2026-09-11 12:22:20", archived: 1 },
        { uuid: "s-2", did_number: "12125558235", company_uuid: OTHER, sold_at: null, archived: 0 },
    ]);
    assert.deepEqual(made.retire, [], "a sold row is not on sale: none is changed - not the one on an account, not the one released and kept");
    assert.deepEqual(R.statements(made), []);
});

test("the statements: one a row, by the row's id, only while it still says free - and each must change exactly one row", () => {
    const made = R.plan({ today: "2026-10-02", stock: [stock("s-1", "12125551627", "free"), stock("s-2", "12125558070", "free")], numbers: [{ did_number: "+12125551627", company_uuid: MINE, deleted_at: "2026-09-18 11:10:26" }, { did_number: "+12125558070", company_uuid: OTHER, deleted_at: null }], archived: [] });
    const statements = R.statements(made);
    assert.equal(statements.length, 2);
    for (const statement of statements) {
        assert.equal(statement.sql, "UPDATE did_inventory SET status = ?, company_uuid = ?, status_note = ?, held_until = NULL, held_by = NULL, updated_at = NOW() WHERE uuid = ? AND status = 'free'");
        assert.equal(statement.rows, 1);
    }
    assert.deepEqual(statements.map((one) => [one.values[0], one.values[1], one.values[3]]), [["released", null, "s-1"], ["sold", OTHER, "s-2"]]);
    assert.equal(statements.some((one) => /'free'/.test(String(one.values[0]))), false, "no statement can put a row on sale");
});

test("how it is put back: every column it changed, as it was - for the row, and only while the row still says what this left it saying", () => {
    const made = R.plan({ today: "2026-10-02", stock: [stock("s-1", "12125551627", "free", { status_note: "it's a 100% \\ note", updated_at: "2026-09-18 11:10:26" })], numbers: [{ did_number: "+12125551627", company_uuid: MINE, deleted_at: "2026-09-18 11:10:26" }], archived: [] });
    assert.deepEqual(R.putBack(made), ["UPDATE did_inventory SET status = 'free', company_uuid = NULL, status_note = 'it''s a 100% \\\\ note', sold_at = NULL, held_until = NULL, held_by = NULL, updated_at = '2026-09-18 11:10:26' WHERE uuid = 's-1' AND status = 'released';"]);
    assert.deepEqual(R.putBack({ retire: [] }), []);
});

test("a note is cut to fit its column", () => {
    const note = R.retiredNote("released", "2026-10-02", "x".repeat(400));
    assert.equal(note.length, 255);
    assert.match(note, /^held back since 2026-10-02 while it ages: the number was on an account and has been released \(was free; note was: x+\.\.\.\)$/);
});

test("two plans are the same plan when they change the same rows to the same states", () => {
    const rows = { today: "2026-10-02", stock: [stock("s-1", "12125551627", "free"), stock("s-2", "12125558070", "free")], numbers: [{ did_number: "+12125551627", company_uuid: MINE, deleted_at: "2026-09-18 11:10:26" }, { did_number: "+12125558070", company_uuid: OTHER, deleted_at: null }], archived: [] };
    const first = R.plan(rows);
    assert.equal(R.samePlan(first, R.plan(rows)), true);
    /* one of the rows was sold while the script ran: it is no longer free, so it is no longer in the plan */
    const second = R.plan(Object.assign({}, rows, { stock: [rows.stock[0], stock("s-2", "12125558070", "sold", { company_uuid: MINE })] }));
    assert.equal(R.samePlan(first, second), false);
    /* the number came back onto an account in between: the row would be sold now, not released */
    const third = R.plan(Object.assign({}, rows, { numbers: rows.numbers.concat([{ did_number: "+12125551627", company_uuid: OTHER, deleted_at: null }]) }));
    assert.equal(R.samePlan(first, third), false);
    assert.equal(R.samePlan(first, undefined), false);
    assert.equal(R.samePlan({ retire: [] }, { retire: [] }), true);
});
