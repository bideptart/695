/* Number ageing on the patched default-api files, loaded from a dist/ tree:
 *
 *   NUMBER_AGEING_DIST=/path/to/dist node --test test/patched-ageing.test.cjs
 *
 * Real, from the tree under test: controllers/CronController (the release of
 * a number whose 30 days are up, and the step that puts aged numbers back on
 * sale), the 02:30 UTC job as the tree's own app.js schedules it,
 * helpers/numberAgeing and numberAgeingStore, the third round's helpers, and
 * helpers/didInventory (the claim). The tables and the carrier are stand-ins
 * (test/worlda.cjs); the clock is set for each night. Every number below is
 * made up.
 *
 * THE RULE (the product owner, 2 October 2026): a call number that came from
 * the provider's own stock, once its company has released it and its 30 days
 * are up, is not given back to the carrier. It goes back on sale - not before
 * it has aged (45 days from its release for a +1 number), and only by the
 * nightly job.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const W = require("./worlda.cjs");
const { world, reset, at, numberRow, nightlyJob, SQL, COMPANY, OTHER_COMPANY, ADMIN } = W;

const CronController = require(at("controllers/CronController.js")).default;
const job = nightlyJob(CronController);
/* (a tree that does not carry the patch has neither file: the tests below then fail for what that tree does) */
const installed = (rel) => (fs.existsSync(at(rel)) ? require(at(rel)) : null);
const rules = installed("helpers/numberAgeing.js");
const store = installed("helpers/numberAgeingStore.js");
const round3 = require(at("helpers/numbersRound3.js"));
const round3Store = require(at("helpers/numbersRound3Store.js"));
const stock = require(at("helpers/didInventory.js"));
const DIDNumber = require(at("models/DIDNumber.js")).default;

const DAY = 24 * 60 * 60 * 1000;
const STOCK = "+12125551627";
const DIGITS = "12125551627";
const RELEASED = "2026-09-18T11:10:26Z";
const HELD = () => ({ id: "didww-abc", terminated: false });
const after = (days, seconds = 0) => new Date(Date.parse(RELEASED) + days * DAY + seconds * 1000).toISOString();

/* One night: the 02:30 UTC job, as app.js runs it, at the moment given.
   Telling the voice carrier is as it is on the server unless a test says
   otherwise (not switched on); re-listing is switched ON unless a test says
   otherwise - the tests of the switch itself say so. */
const night = async (iso, env = {}) => {
    test.mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
    try {
        return await W.withEnv(Object.assign({ VOICE_NUMBER_RELEASE_MODE: undefined, FAX_NUMBER_RELEASE_MODE: undefined, NUMBER_RELIST_MODE: "relist", NUMBER_AGEING_DAYS: undefined }, env),
            () => written(() => job.run()));
    }
    finally { test.mock.timers.reset(); }
};
/* What was written while `work` ran, in order - and, as `.errors`, the lines that went where errors are read. */
const written = async (work) => {
    const lines = [];
    lines.errors = [];
    const { error, log, warn } = console;
    console.error = (...parts) => { const line = parts.map(String).join(" "); lines.push(line); lines.errors.push(line); };
    console.log = (...parts) => lines.push(parts.map(String).join(" "));
    console.warn = console.log;
    try { await work(); } finally { console.error = error; console.log = log; console.warn = warn; }
    return lines;
};
const start = ({ numbers = [], archived = [], inventory = {}, voice = {} } = {}) => {
    reset();
    world.numbers = numbers;
    world.archived = archived;
    world.inventory = inventory;
    Object.assign(world.voice.numbers, voice);
};
/* A number row its company released, still among the number rows. */
const releasedRow = (extra = {}) => numberRow(Object.assign({ uuid: "d-stock", did_number: STOCK, deleted_at: new Date(RELEASED), user_uuid: null, created_by: ADMIN }, extra));
/* The same release once the nightly job has archived it. */
const archivedRow = (extra = {}) => Object.assign({ uuid: "d-stock", did_number: STOCK, company_uuid: COMPANY, deleted_at: new Date(RELEASED) }, extra);
/* (a stock row carries the carrier's id for its number, written when the provider bought it: HELD() is that holding) */
const OWN_SALE = () => ({ status: "sold", company_uuid: COMPANY, didww_did_id: "didww-abc" });
const AGEING = (extra = {}) => Object.assign({ status: "released", company_uuid: COMPANY, status_note: "ageing since 2026-10-19: released 2026-09-18", didww_did_id: "didww-abc" }, extra);
/* A stock number that is ageing: archived, off sale, and still on the carrier's account. */
const startAgeing = (extra = {}) => start(Object.assign({ archived: [archivedRow()], inventory: { [DIGITS]: AGEING() }, voice: { [DIGITS]: HELD() } }, extra));
const about = (lines, word) => lines.filter((line) => line.includes(word));
const summary = (lines) => {
    const found = about(lines, "NUMBER_RELIST_SUMMARY");
    assert.equal(found.length, 1, "the run ends with one summary line");
    return Object.fromEntries([...found[0].matchAll(/(\w+)=(\S+)/g)].map((pair) => [pair[1], /^\d+$/.test(pair[2]) ? Number(pair[2]) : pair[2]]));
};
const ON_SALE = ["free", "held", "ordering"];
const onSale = (number = DIGITS) => ON_SALE.includes(world.inventory[number] && world.inventory[number].status);

/* =============================================================================
 * The night a stock number's 30 days are up: it is not given back
 * ========================================================================== */

test("a stock number whose 30 days are up, and that the carrier still holds, is NOT given back to the carrier - whatever the release switch says - and its ageing begins", async () => {
    for (const mode of [undefined, "report", "release"]) {
        start({ numbers: [releasedRow({ user_uuid: ADMIN })], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
        const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.deepEqual([world.voice.lookups, world.voice.terminations, world.oldRelease], [[DIGITS], [], []], `${mode}: the carrier is asked - a read - and told nothing`);
        assert.deepEqual([world.archived.map((row) => row.uuid), world.numbers.map((row) => row.uuid)], [["d-stock"], []], `${mode}: the number row is archived`);
        assert.equal(world.archived[0].deleted_at.toISOString(), new Date(RELEASED).toISOString(), "the archive keeps the moment of the release: the age is counted from it");
        const shelf = world.inventory[DIGITS];
        assert.equal(shelf.status, "released", `${mode}: off sale, and nobody's`);
        assert.equal(onSale(), false);
        assert.equal(shelf.status_note, "ageing since 2026-10-19: released 2026-09-18, not given back to the carrier; the nightly job puts it back on sale once it has aged 45 days (not before 2026-11-02)");
        assert.deepEqual(world.stockWrites.map((write) => [write.kind, write.number, write.changed, write.inTransaction]), [["ageing", DIGITS, 1, true]], "written with the archive, in its transaction");
        assert.deepEqual(world.did.saved, ["d-stock"], "its routing is cleared, as any released number's");
        assert.deepEqual(world.carrierLog, [], "no release is recorded: none was made");
        assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627 released=2026-09-18 ageing_days=45").length, 1);
        assert.equal(about(lines, "VOICE_NUMBER_RELEASE_REPORT").length + about(lines, "VOICE_NUMBER_RELEASED").length, 0);
        assert.equal(about(lines, "VOICE_NUMBER_RELEASE_PENDING count=0").length, 1, "it is not waiting on the release switch");
        assert.equal(about(lines, "Processed=1, Failed=0, HeldNotReleased=0").length, 1);
        /* the same night's second step sees it, and leaves it: it has not aged */
        const run = summary(lines);
        assert.deepEqual([run.released_rows, run.still_ageing, run.relisted, run.would_relist], [1, 1, 0, 0]);
    }
});

test("a row that was taken off sale by hand ages the same way: it is not given back either", async () => {
    for (const mode of [undefined, "release"]) {
        const retired = { status: "released", company_uuid: null, didww_did_id: "didww-abc", status_note: "held back since 2026-10-02 while it ages: the number was on an account and has been released (was free)" };
        start({ numbers: [releasedRow()], inventory: { [DIGITS]: retired }, voice: { [DIGITS]: HELD() } });
        const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.deepEqual([world.voice.terminations, world.archived.map((row) => row.uuid), world.numbers.length], [[], ["d-stock"], 0], String(mode));
        assert.equal(world.inventory[DIGITS].status, "released");
        assert.match(world.inventory[DIGITS].status_note, /^ageing since 2026-10-19: released 2026-09-18, /);
        assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627").length, 1);
    }
});

test("a released call number that has a stock row is NEVER terminated at the carrier by the nightly job, whatever VOICE_NUMBER_RELEASE_MODE says - it ages and is put back on sale; only a number with no stock row follows that switch", async () => {
    const RETIRED = () => ({ status: "released", company_uuid: null, didww_did_id: "didww-abc", status_note: "held back since 2026-10-02 while it ages: the number was on an account and has been released (was free)" });
    const FAILED = () => ({ status: "failed", company_uuid: COMPANY, didww_did_id: "didww-abc", status_note: "the order never completed" });
    for (const mode of ["release", "report", undefined]) {
        /* a stock row the release may write: sold to the company that released the number, off sale already, or a failed order */
        for (const [what, shelf] of [["sold to its company", OWN_SALE], ["released", RETIRED], ["failed", FAILED]]) {
            start({ numbers: [releasedRow()], inventory: { [DIGITS]: shelf() }, voice: { [DIGITS]: HELD() } });
            let lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: mode });
            assert.deepEqual([world.voice.terminations, world.oldRelease, world.carrierLog], [[], [], []], `${mode}, ${what}: the carrier is told nothing`);
            assert.deepEqual([world.archived.map((row) => row.uuid), world.numbers.length], [["d-stock"], 0], `${mode}, ${what}: the number row is archived`);
            assert.equal(world.inventory[DIGITS].status, "released", `${mode}, ${what}`);
            assert.match(world.inventory[DIGITS].status_note, /^ageing since 2026-10-19: released 2026-09-18, not given back to the carrier; /, `${mode}, ${what}`);
            assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627").length, 1, `${mode}, ${what}`);
            assert.equal(about(lines, "VOICE_NUMBER_RELEASED").length + about(lines, "VOICE_NUMBER_RELEASE_REPORT").length, 0, `${mode}, ${what}: it neither was released nor waits on the switch`);
            assert.equal(about(lines, "VOICE_NUMBER_RELEASE_PENDING count=0").length, 1);
            /* ...and it is put back on sale once it has aged, with either value of the switch */
            await night(after(44), { VOICE_NUMBER_RELEASE_MODE: mode });
            assert.equal(onSale(), false, `${mode}, ${what}: day 44`);
            lines = await night(after(45), { VOICE_NUMBER_RELEASE_MODE: mode });
            assert.deepEqual([onSale(), about(lines, "NUMBER_RELISTED number=1627 released=2026-09-18 aged=45").length, world.voice.terminations], [true, 1, []], `${mode}, ${what}: day 45`);
        }
        /* a stock row that is on sale, held, being ordered or another company's: the number is in use again - the
           third round's rule - and the carrier is told nothing about it either; its stock row is not touched */
        for (const shelf of [{ status: "free", company_uuid: null }, { status: "held", company_uuid: null }, { status: "ordering", company_uuid: null }, { status: "sold", company_uuid: OTHER_COMPANY }]) {
            start({ numbers: [releasedRow()], inventory: { [DIGITS]: Object.assign({}, shelf) }, voice: { [DIGITS]: HELD() } });
            const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: mode });
            assert.deepEqual([world.voice.terminations, world.voice.lookups, world.inventory[DIGITS], world.stockWrites], [[], [], shelf, []], `${mode}, ${shelf.status}`);
            assert.equal(about(lines, "NUMBER_RELEASE_SUPERSEDED number=+12125551627").length, 1);
        }
    }
    /* NEGATIVE CONTROL: a number with NO stock row - ordered straight from the carrier - follows the switch, as before */
    start({ numbers: [releasedRow()], voice: { [DIGITS]: HELD() } });
    let lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, world.archived.map((row) => row.uuid)], [["didww-abc"], ["d-stock"]], "switched on: the carrier is told to let it go");
    assert.equal(about(lines, "VOICE_NUMBER_RELEASED number=+12125551627 carrier_id=didww-abc").length, 1);
    assert.equal(about(lines, "NUMBER_AGEING_STARTED").length, 0);
    assert.deepEqual([world.inventory, world.stockWrites], [{}, []], "no stock row is made for it");
    for (const mode of ["report", undefined]) {
        start({ numbers: [releasedRow()], voice: { [DIGITS]: HELD() } });
        lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.deepEqual([world.voice.terminations, world.archived, world.numbers.map((row) => row.uuid)], [[], [], ["d-stock"]], "switched off: kept, and reported");
        assert.equal(about(lines, "VOICE_NUMBER_RELEASE_REPORT number=+12125551627 carrier_id=didww-abc").length, 1);
        assert.equal(about(lines, "VOICE_NUMBER_RELEASE_PENDING count=1").length, 1);
        assert.equal(about(lines, "NUMBER_AGEING_STARTED").length, 0);
        assert.deepEqual([world.inventory, world.stockWrites], [{}, []]);
    }
});

/* Another stock number, on an account and held at the carrier: what tells a
   number that is gone from a carrier that answers "not there" about everything. */
const OTHER = "12125559001";
const KNOWN = () => ({ [OTHER]: { status: "sold", company_uuid: OTHER_COMPANY, didww_did_id: "didww-other" } });
const KNOWN_AT_CARRIER = () => ({ [OTHER]: { id: "didww-other", terminated: false } });

test("NEGATIVE CONTROL: a stock number the carrier no longer has is archived as before, its stock row says why - and it is not offered: absent the first night, gone the second", async () => {
    for (const [carrierHas, note, why] of [
        [null, /^no longer on the carrier's account 2026-10-19, after its 30 days released$/, "it is no longer on the carrier's account"],
        [{ id: "didww-abc", terminated: true }, /^already terminated at the carrier 2026-10-19, after its 30 days released$/, "it is down as terminated there"],
    ]) {
        start({ numbers: [releasedRow()], inventory: Object.assign({ [DIGITS]: OWN_SALE() }, KNOWN()), voice: Object.assign(carrierHas ? { [DIGITS]: carrierHas } : {}, KNOWN_AT_CARRIER()) });
        let lines = await night(after(31));
        assert.deepEqual([world.voice.terminations, world.archived.map((row) => row.uuid)], [[], ["d-stock"]]);
        assert.equal(world.inventory[DIGITS].status, "released");
        assert.match(world.inventory[DIGITS].status_note, note);
        assert.equal(about(lines, "NUMBER_AGEING_STARTED").length, 0, "nothing ages: there is no number to sell");
        /* every night until it would have aged: not on sale, and the carrier is not asked again */
        world.voice.lookups = [];
        for (let day = 32; day <= 44; day += 1) {
            await night(after(day));
            assert.equal(onSale(), false, `day ${day}`);
        }
        assert.deepEqual(world.voice.lookups, [], "it is not asked about before it has aged");
        /* the night it has aged: the carrier is asked and says it is not there. ONE night is not final: noted, and no more */
        lines = await night(after(45));
        assert.ok(world.voice.lookups.includes(DIGITS));
        assert.equal(world.inventory[DIGITS].status, "released");
        assert.equal(world.inventory[DIGITS].status_note, `absent at the carrier since ${after(45).slice(0, 10)}: ${why}; one night is not taken as final - asked again each night`);
        assert.equal(about(lines.errors, "NUMBER_RELIST_ABSENT number=1627").length, 1);
        assert.equal(about(lines, "NUMBER_RELIST_GONE").length + about(lines, "NUMBER_RELISTED").length, 0);
        assert.deepEqual([summary(lines).absent, summary(lines).gone, summary(lines).relisted], [1, 0, 0]);
        /* a second run the same night is the same night: nothing more is written */
        world.stockWrites = [];
        lines = await night(after(45, 3600));
        assert.deepEqual([world.stockWrites, about(lines, "NUMBER_RELIST_GONE").length, summary(lines).absent], [[], 0, 1]);
        /* the NEXT night, not there again: gone - and the note keeps the first night */
        lines = await night(after(46));
        assert.equal(world.inventory[DIGITS].status, "released");
        assert.equal(world.inventory[DIGITS].status_note, `gone at the carrier since ${after(45).slice(0, 10)}, and still on ${after(46).slice(0, 10)}: ${why}, so it is not put back on sale; asked again each night`);
        assert.equal(about(lines.errors, `CRON:- relistAgedNumbersCron NUMBER_RELIST_GONE number=1627 since=${after(45).slice(0, 10)} - it has aged, and ${why} - on an earlier night and again tonight`).length, 1);
        assert.deepEqual([summary(lines).gone, summary(lines).relisted], [1, 0]);
        /* and from then on: not on sale, nothing more written, and STILL ASKED ABOUT each night */
        world.voice.lookups = []; world.stockWrites = [];
        for (let day = 47; day <= 50; day += 1) {
            lines = await night(after(day));
            assert.equal(onSale(), false, `day ${day}`);
            assert.deepEqual([summary(lines).gone_before, summary(lines).gone, summary(lines).relisted], [1, 0, 0]);
            assert.equal(about(lines, "NUMBER_RELIST_GONE").length + about(lines, "NUMBER_RELIST_ABSENT").length, 0, "it was said; it is not said again every night");
        }
        assert.deepEqual([world.voice.lookups.filter((asked) => asked === DIGITS).length, world.stockWrites], [4, []]);
    }
});

test("NEGATIVE CONTROL: \"gone\" is not for ever - a row said to be gone is asked about each night and goes back on sale the night the carrier holds it under its row's id", async () => {
    const said = "gone at the carrier since 2026-11-02, and still on 2026-11-03: it is no longer on the carrier's account, so it is not put back on sale; asked again each night";
    for (const note of [said, "absent at the carrier since 2026-11-02: it is no longer on the carrier's account; one night is not taken as final - asked again each night"]) {
        /* the carrier answered for another account for two nights; tonight it answers for the right one */
        startAgeing({ inventory: { [DIGITS]: AGEING({ status_note: note }) } });
        const lines = await night(after(50));
        assert.deepEqual(world.voice.lookups, [DIGITS], "asked again");
        assert.deepEqual(world.inventory[DIGITS], { status: "free", company_uuid: null, didww_did_id: "didww-abc", status_note: `back on sale ${after(50).slice(0, 10)}: released 2026-09-18, aged 50 days` });
        assert.equal(about(lines, "NUMBER_RELISTED number=1627 released=2026-09-18 aged=50").length, 1);
        assert.deepEqual([summary(lines).relisted, summary(lines).gone_before], [1, 0]);
        /* in report mode it is said, and nothing is written */
        startAgeing({ inventory: { [DIGITS]: AGEING({ status_note: note }) } });
        const report = await night(after(50), { NUMBER_RELIST_MODE: undefined });
        assert.deepEqual([world.inventory[DIGITS].status_note, world.stockWrites, about(report, "NUMBER_RELIST_REPORT number=1627").length], [note, [], 1]);
    }
    /* NEGATIVE CONTROL: held again, but under ANOTHER id - somebody else's - it stays gone */
    startAgeing({ inventory: { [DIGITS]: AGEING({ status_note: said }) }, voice: { [DIGITS]: { id: "didww-somebody-else", terminated: false } } });
    const lines = await night(after(50));
    assert.deepEqual([onSale(), world.inventory[DIGITS].status_note, summary(lines).gone_before], [false, said, 1]);
});

test("NEGATIVE CONTROL: on a night when EVERY number asked about came back as not there, nothing is written about any of them - the carrier is answering for another account", async () => {
    const numbers = ["12125551627", "12125551628", "12125551629"];
    const three = (extra = {}) => start(Object.assign({
        archived: numbers.map((digits, index) => archivedRow({ uuid: `d-${index}`, did_number: `+${digits}` })),
        inventory: Object.assign(Object.fromEntries(numbers.map((digits, index) => [digits, AGEING({ didww_did_id: `didww-${index}` })])), KNOWN()),
        voice: {},
    }, extra));
    /* a wrong key: 200, and an empty list for every number - the three that have aged, and the one the stock knows is on an account */
    three();
    const before = JSON.stringify(world.inventory);
    let lines = await night(after(46));
    assert.equal(JSON.stringify(world.inventory), before, "no row is noted absent, none is marked gone");
    assert.deepEqual(world.stockWrites, []);
    assert.deepEqual(about(lines.errors, "NUMBER_RELIST_CARRIER_SUSPECT"), ["CRON:- relistAgedNumbersCron NUMBER_RELIST_CARRIER_SUSPECT asked=3 - every number the carrier was asked about tonight came back as not on its account."
        + " That is what a wrong key or another account answers, so nothing was written about any of them: no row was noted absent or gone, and all are asked about again tomorrow."]);
    assert.equal(about(lines, "NUMBER_RELIST_ABSENT").length + about(lines, "NUMBER_RELIST_GONE").length, 0);
    assert.deepEqual([summary(lines).absent, summary(lines).gone, summary(lines).carrier_suspect, summary(lines).relisted], [3, 0, "yes", 0]);
    assert.equal(about(lines.errors, "NUMBER_RELIST_SUMMARY").length, 1, "said where errors are read");
    assert.ok(world.voice.lookups.includes(OTHER), "a number the stock knows to be held was asked about too, to tell");
    /* night after night of it: still nothing written - not one of them is ever said to be gone on such answers */
    for (const day of [47, 48, 49]) await night(after(day));
    assert.equal(JSON.stringify(world.inventory), before);
    /* the carrier answers for the right account again: all three go back on sale, as if nothing had been */
    numbers.forEach((digits, index) => { world.voice.numbers[digits] = { id: `didww-${index}`, terminated: false }; });
    lines = await night(after(50));
    assert.deepEqual([numbers.map((digits) => onSale(digits)), summary(lines).relisted, summary(lines).carrier_suspect], [[true, true, true], 3, undefined]);

    /* NEGATIVE CONTROL: the same three answers, but the number the stock knows to be held IS there: the carrier is believed, and each is noted */
    three({ voice: KNOWN_AT_CARRIER() });
    lines = await night(after(46));
    assert.deepEqual([summary(lines).absent, summary(lines).carrier_suspect, about(lines, "NUMBER_RELIST_ABSENT").length, about(lines, "NUMBER_RELIST_CARRIER_SUSPECT").length], [3, undefined, 3, 0]);
    for (const digits of numbers) assert.match(world.inventory[digits].status_note, /^absent at the carrier since /);
    /* NEGATIVE CONTROL: one of the three IS there: the other two are believed without asking about anything else */
    three({ voice: { [numbers[0]]: { id: "didww-0", terminated: false } } });
    lines = await night(after(46));
    assert.deepEqual([onSale(numbers[0]), summary(lines).relisted, summary(lines).absent, about(lines, "NUMBER_RELIST_CARRIER_SUSPECT").length], [true, 1, 2, 0]);
    assert.equal(world.voice.lookups.includes(OTHER), false);
    /* a lone number that is not there, and nothing else in the stock to tell by: not believed either - it is not on sale, and is asked again tomorrow */
    startAgeing({ voice: {} });
    lines = await night(after(46));
    assert.deepEqual([world.inventory[DIGITS], world.stockWrites, summary(lines).carrier_suspect], [AGEING(), [], "yes"]);
});

test("NEGATIVE CONTROL: if the stock cannot be read, the carrier is told nothing and the row is kept - a number is not given up on missing information", async () => {
    start({ numbers: [releasedRow()], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
    world.shelfReadFails = new Error("Lock wait timeout exceeded");
    const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, world.archived, world.numbers.map((row) => row.uuid)], [[], [], ["d-stock"]]);
    assert.deepEqual(world.inventory[DIGITS], OWN_SALE());
    assert.equal(about(lines, "failed to archive/purge DID +12125551627 (uuid=d-stock): Lock wait timeout exceeded").length, 1);
    assert.equal(about(lines, "Processed=0, Failed=1, HeldNotReleased=0").length, 1);
});

test("NEGATIVE CONTROL: if the stock row cannot be written the archive is taken back with it - the row is kept, and the next night finishes both", async () => {
    start({ numbers: [releasedRow()], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
    world.inventoryWriteFails = new Error("Deadlock found when trying to get lock");
    let lines = await night(after(31));
    assert.deepEqual([world.archived, world.numbers.map((row) => row.uuid), world.voice.terminations], [[], ["d-stock"], []]);
    assert.deepEqual(world.inventory[DIGITS], OWN_SALE(), "still sold, to its company");
    assert.equal(about(lines, "failed to archive/purge DID +12125551627").length, 1);
    assert.equal(about(lines, "NUMBER_AGEING_STARTED").length, 0, "nothing is said to have begun");
    world.inventoryWriteFails = null;
    lines = await night(after(32));
    assert.deepEqual([world.archived.map((row) => row.uuid), world.numbers.length, world.inventory[DIGITS].status], [["d-stock"], 0, "released"]);
    assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627").length, 1);
});

test("NEGATIVE CONTROL: a stock row that changed between the look and the write is not written over - the archive is taken back and the row is kept", async () => {
    start({ numbers: [releasedRow()], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
    /* (it cannot happen by any path of the application - a sold row is only ever changed by this job - but the statement names what it changes) */
    world.afterShelfRead = async () => { world.inventory[DIGITS] = { status: "sold", company_uuid: OTHER_COMPANY }; };
    const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.archived, world.numbers.map((row) => row.uuid)], [[], ["d-stock"]]);
    assert.deepEqual(world.inventory[DIGITS], { status: "sold", company_uuid: OTHER_COMPANY }, "another company's sale is not touched");
    assert.deepEqual(world.stockWrites.map((write) => [write.kind, write.changed]), [["ageing", 0]]);
    assert.deepEqual(world.voice.terminations, [], "and the carrier is told nothing");
    assert.equal(about(lines, "failed to archive/purge DID +12125551627 (uuid=d-stock): its stock row is not one a release may write").length, 1);
});

test("a stock number whose company has no database ages too: nothing is given up, so there is nothing to hold back for", async () => {
    start({ numbers: [releasedRow()], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
    world.company.db_name = null;
    const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, world.archived.map((row) => row.uuid), world.inventory[DIGITS].status], [[], ["d-stock"], "released"]);
    assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627").length, 1);
    /* NEGATIVE CONTROL: a number ordered straight from the carrier, in the same state, is still kept - the third round's rule */
    start({ numbers: [releasedRow()], voice: { [DIGITS]: HELD() } });
    world.company.db_name = null;
    await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, world.archived, world.numbers.map((row) => row.uuid)], [[], [], ["d-stock"]]);
});

/* =============================================================================
 * The night it has aged: it goes back on sale
 * ========================================================================== */

test("not put back on sale at 44 days; put back at 45 - counted from the moment of the release", async () => {
    startAgeing();
    for (const [when, what] of [[after(44), "44 days to the second"], ["2026-11-02T02:30:00Z", "the 02:30 run of 2 November: 44 days and 15 hours"], [after(45, -1), "one second short of 45 days"]]) {
        const lines = await night(when);
        assert.deepEqual(world.inventory[DIGITS], AGEING(), what);
        assert.deepEqual([world.voice.lookups, world.stockWrites], [[], []], `${what}: the carrier is not asked, nothing is written`);
        assert.deepEqual([summary(lines).still_ageing, summary(lines).relisted, summary(lines).would_relist], [1, 0, 0], what);
        assert.equal(about(lines, "NUMBER_RELISTED").length + about(lines, "NUMBER_RELIST_REPORT").length, 0);
    }
    const lines = await night(after(45));
    assert.deepEqual(world.inventory[DIGITS], { status: "free", company_uuid: null, didww_did_id: "didww-abc", status_note: "back on sale 2026-11-02: released 2026-09-18, aged 45 days" });
    assert.equal(onSale(), true);
    assert.deepEqual(world.voice.lookups, [DIGITS], "the carrier is asked once whether it still holds it");
    assert.deepEqual([world.voice.terminations, world.oldRelease], [[], []]);
    assert.deepEqual(world.stockWrites.map((write) => [write.kind, write.number, write.changed]), [["relist", DIGITS, 1]]);
    assert.deepEqual(about(lines, "NUMBER_RELISTED"), ["CRON:- relistAgedNumbersCron NUMBER_RELISTED number=1627 released=2026-09-18 aged=45 - it has aged, the carrier still holds it and nobody has it: its stock row is on sale again."]);
    const run = summary(lines);
    assert.deepEqual([run.mode, run.ageing_days, run.released_rows, run.relisted, run.still_ageing], ["relist", 45, 1, 1, 0]);
    assert.equal(lines.some((line) => line.includes("2125551627")), false, "no line of the step writes the whole number");
});

test("NEGATIVE CONTROL: a +1 number with NUMBER_AGEING_DAYS=10 still waits its 45 days - and the raise is said once a run", async () => {
    const SECOND = "12125551628";
    const both = () => startAgeing({
        archived: [archivedRow(), archivedRow({ uuid: "d-second", did_number: `+${SECOND}` })],
        inventory: { [DIGITS]: AGEING(), [SECOND]: AGEING() }, voice: { [DIGITS]: HELD(), [SECOND]: HELD() },
    });
    both();
    for (const day of [11, 31, 44]) {
        const lines = await night(after(day), { NUMBER_AGEING_DAYS: "10" });
        assert.deepEqual([onSale(), onSale(SECOND)], [false, false], `day ${day}`);
        assert.equal(about(lines, "NUMBER_AGEING_DAYS_RAISED setting=10 used=45").length, 1, "once for the run, not once for each number");
        assert.equal(summary(lines).ageing_days, 45);
    }
    await night(after(45), { NUMBER_AGEING_DAYS: "10" });
    assert.deepEqual([onSale(), onSale(SECOND)], [true, true]);
    /* a longer ageing is the setting's to say */
    both();
    await night(after(59), { NUMBER_AGEING_DAYS: "60" });
    assert.deepEqual([onSale(), onSale(SECOND)], [false, false]);
    const lines = await night(after(60), { NUMBER_AGEING_DAYS: "60" });
    assert.deepEqual([onSale(), onSale(SECOND)], [true, true]);
    assert.equal(about(lines, "NUMBER_AGEING_DAYS_RAISED").length, 0);
    assert.match(world.inventory[DIGITS].status_note, /aged 60 days$/);
    /* outside +1 the floor is the Undo time: 30 days, never less */
    const UK = "442079460000";
    start({ archived: [archivedRow({ did_number: `+${UK}` })], inventory: { [UK]: AGEING() }, voice: { [UK]: HELD() } });
    let run = await night(after(29, 86399), { NUMBER_AGEING_DAYS: "10" });
    assert.equal(onSale(UK), false, "one second short of 30 days");
    assert.equal(about(run, "NUMBER_AGEING_DAYS_RAISED setting=10 used=30").length, 1);
    run = await night(after(30), { NUMBER_AGEING_DAYS: "10" });
    assert.equal(onSale(UK), true);
    assert.deepEqual([summary(run).ageing_days, summary(run).ageing_days_outside_plus1], [45, 30]);
});

test("NEGATIVE CONTROL: a number that is on an account, or whose release is still inside its Undo time, is left - and the carrier is not asked", async () => {
    /* brought back with Undo, or bought again: a live number row */
    startAgeing({ numbers: [numberRow({ uuid: "d-live", did_number: STOCK, deleted_at: null })] });
    let lines = await night(after(60));
    assert.deepEqual([world.inventory[DIGITS], world.voice.lookups, world.stockWrites], [AGEING(), [], []]);
    assert.deepEqual([summary(lines).on_an_account, summary(lines).relisted], [1, 0]);
    /* the stored form without a plus is the same number */
    startAgeing({ numbers: [numberRow({ uuid: "d-live", did_number: DIGITS, deleted_at: null })] });
    await night(after(60));
    assert.deepEqual([world.inventory[DIGITS], world.stockWrites], [AGEING(), []]);
    /* released again 10 days ago: its company can still bring it back. (The old release has aged; the new one has not.) */
    const recent = new Date(Date.parse(after(60)) - 10 * DAY);
    startAgeing({ numbers: [numberRow({ uuid: "d-again", did_number: STOCK, deleted_at: recent, company_uuid: OTHER_COMPANY })] });
    lines = await night(after(60));
    assert.deepEqual([world.inventory[DIGITS], world.voice.lookups, world.stockWrites], [AGEING(), [], []]);
    assert.deepEqual([summary(lines).still_ageing, summary(lines).relisted], [1, 0]);
});

test("NEGATIVE CONTROL: a released stock row with no dated release is NOT put back on sale - it is reported, every night, where errors are read", async () => {
    for (const archived of [[], [archivedRow({ deleted_at: null })], [archivedRow(), archivedRow({ uuid: "d-undated", deleted_at: null })]]) {
        start({ archived, inventory: { [DIGITS]: AGEING() }, voice: { [DIGITS]: HELD() } });
        for (const day of [400, 401]) {
            const lines = await night(after(day));
            assert.deepEqual([world.inventory[DIGITS], world.voice.lookups, world.stockWrites], [AGEING(), [], []]);
            assert.equal(about(lines.errors, "NUMBER_RELIST_UNDATED number=1627").length, 1);
            assert.equal(about(lines.errors, "NUMBER_RELIST_SUMMARY").length, 1, "the run's line is written where errors are read when a person has to look");
            assert.deepEqual([summary(lines).undated, summary(lines).relisted], [1, 0]);
        }
    }
    /* (a run with nothing for a person to look at writes its line in the ordinary log) */
    startAgeing();
    const quiet = await night(after(46));
    assert.deepEqual([about(quiet, "NUMBER_RELIST_SUMMARY").length, about(quiet.errors, "NUMBER_RELIST_SUMMARY").length], [1, 0]);
});

test("NEGATIVE CONTROL: a number the carrier holds under ANOTHER id than the stock row's is somebody else's holding - it is not put back on sale; and with no id on the stock row it cannot be confirmed", async () => {
    /* the provider's holding lapsed, and the number was taken again - by another order, or by the deployment that shares the carrier account */
    startAgeing({ voice: { [DIGITS]: { id: "didww-somebody-else", terminated: false } } });
    let lines = await night(after(46));
    assert.equal(onSale(), false);
    assert.equal(world.inventory[DIGITS].status, "released");
    assert.equal(world.inventory[DIGITS].status_note, `absent at the carrier since ${after(46).slice(0, 10)}: the carrier holds the number under another id than this row's - it is somebody else's now; one night is not taken as final - asked again each night`);
    assert.equal(about(lines.errors, "NUMBER_RELIST_ABSENT number=1627").length, 1);
    assert.deepEqual([summary(lines).absent, summary(lines).relisted, summary(lines).carrier_suspect], [1, 0, undefined], "the carrier said something particular about the number: that is not the answer of a wrong key");
    lines = await night(after(47));
    assert.match(world.inventory[DIGITS].status_note, new RegExp(`^gone at the carrier since ${after(46).slice(0, 10)}, and still on ${after(47).slice(0, 10)}: the carrier holds the number under another id`));
    assert.deepEqual([onSale(), summary(lines).gone, about(lines.errors, "NUMBER_RELIST_GONE number=1627").length], [false, 1, 1]);
    /* report mode: said each night, and nothing written */
    startAgeing({ voice: { [DIGITS]: { id: "didww-somebody-else", terminated: false } } });
    for (const day of [46, 47]) {
        lines = await night(after(day), { NUMBER_RELIST_MODE: undefined });
        assert.deepEqual([world.inventory[DIGITS], world.stockWrites, summary(lines).absent, summary(lines).gone, summary(lines).would_relist], [AGEING(), [], 1, 0, 0]);
        assert.match(about(lines, "NUMBER_RELIST_ABSENT number=1627")[0], /its stock row was left as it is\.$/);
    }
    /* no id on the stock row: the carrier's answer cannot be held against anything. Not on sale; reported every night, where errors are read */
    for (const none of [null, undefined, "", "  "]) {
        startAgeing({ inventory: { [DIGITS]: AGEING({ didww_did_id: none }) } });
        for (const day of [46, 47]) {
            lines = await night(after(day));
            assert.deepEqual([onSale(), world.stockWrites], [false, []], JSON.stringify(none));
            assert.equal(about(lines.errors, "NUMBER_RELIST_UNCONFIRMED number=1627").length, 1);
            assert.equal(about(lines.errors, "NUMBER_RELIST_SUMMARY").length, 1);
            assert.deepEqual([summary(lines).unconfirmed, summary(lines).relisted, summary(lines).gone, summary(lines).absent], [1, 0, 0, 0]);
        }
    }
});

test("NEGATIVE CONTROL: a number the carrier cannot be asked about is left for the next night", async () => {
    startAgeing();
    world.voice.lookupFails = new Error("connect ECONNREFUSED 203.0.113.9:443");
    let lines = await night(after(46));
    assert.deepEqual([world.inventory[DIGITS], world.stockWrites], [AGEING(), []]);
    assert.equal(about(lines, "NUMBER_RELIST_CARRIER_NOT_ASKED number=1627 reason=connect ECONNREFUSED").length, 1);
    assert.deepEqual([summary(lines).carrier_not_asked, summary(lines).relisted, summary(lines).gone], [1, 0, 0], "not being able to ask is not 'the carrier no longer has it'");
    world.voice.lookupFails = null;
    lines = await night(after(47));
    assert.equal(onSale(), true);
    assert.equal(about(lines, "NUMBER_RELISTED number=1627 released=2026-09-18 aged=47").length, 1);
});

test("NEGATIVE CONTROL report mode: unless NUMBER_RELIST_MODE is 'relist' nothing is changed - the job says what it would have done", async () => {
    for (const mode of [undefined, "", "report", "release", "true", "re-list"]) {
        const GONE = "12125551629";
        startAgeing({
            archived: [archivedRow(), archivedRow({ uuid: "d-gone", did_number: `+${GONE}` })],
            inventory: { [DIGITS]: AGEING(), [GONE]: AGEING() },
        });
        const before = JSON.stringify(world.inventory);
        const lines = await night(after(46), { NUMBER_RELIST_MODE: mode });
        assert.equal(JSON.stringify(world.inventory), before, `${mode}: no stock row is changed`);
        assert.deepEqual(world.stockWrites, [], `${mode}: no statement that writes the stock is sent at all`);
        assert.deepEqual(world.voice.lookups.sort(), [DIGITS, GONE], "the carrier is asked - a read");
        assert.deepEqual(about(lines, "NUMBER_RELIST_REPORT"), ["CRON:- relistAgedNumbersCron NUMBER_RELIST_REPORT number=1627 released=2026-09-18 aged=46 - it has aged and the carrier still holds it: it would have been put back on sale. NUMBER_RELIST_MODE is not `relist`, so nothing was changed."]);
        assert.equal(about(lines, "NUMBER_RELIST_ABSENT number=1629").length, 1);
        assert.match(about(lines, "NUMBER_RELIST_ABSENT")[0], /its stock row was left as it is\.$/);
        assert.equal(about(lines, "NUMBER_RELISTED").length + about(lines, "NUMBER_RELIST_GONE").length, 0);
        const run = summary(lines);
        assert.deepEqual([run.mode, run.would_relist, run.relisted, run.absent, run.gone], ["report", 1, 0, 1, 0]);
        assert.match(about(lines, "NUMBER_RELIST_SUMMARY")[0], /NUMBER_RELIST_MODE is not `relist`: nothing was put back on sale and no stock row was changed\.$/);
        /* the next night says the same again: nothing was changed */
        const again = await night(after(47), { NUMBER_RELIST_MODE: mode });
        assert.equal(JSON.stringify(world.inventory), before);
        assert.deepEqual([summary(again).would_relist, summary(again).absent, summary(again).gone], [1, 1, 0]);
    }
    /* (the ageing itself does not wait for the switch: a stock number is not given back to the carrier in either mode - see the first test) */
});

test("ONCE: a second run the same night does nothing", async () => {
    startAgeing();
    await night(after(46));
    assert.equal(onSale(), true);
    const after1 = JSON.stringify(world.inventory);
    world.voice.lookups = []; world.stockWrites = [];
    const lines = await night(after(46, 60));
    assert.equal(JSON.stringify(world.inventory), after1);
    assert.deepEqual([world.voice.lookups, world.stockWrites], [[], []], "the row is no longer released: it is not looked at");
    assert.deepEqual([summary(lines).released_rows, summary(lines).relisted], [0, 0]);
    assert.equal(about(lines, "NUMBER_RELISTED").length, 0);
});

test("NEGATIVE CONTROL: the statement itself refuses a number that changed after it was looked at", async () => {
    /* a number row appears between the look and the write: the statement sees it, and the stock row is left */
    startAgeing();
    world.beforeRelist = async () => { world.numbers.push(numberRow({ uuid: "d-late", did_number: STOCK, deleted_at: null })); };
    let lines = await night(after(46));
    assert.deepEqual(world.inventory[DIGITS], AGEING());
    assert.deepEqual(world.stockWrites.map((write) => [write.kind, write.changed]), [["relist", 0]]);
    assert.equal(about(lines, "NUMBER_RELIST_LEFT number=1627").length, 1);
    assert.deepEqual([summary(lines).left, summary(lines).relisted], [1, 0]);
    /* the stock row itself stopped saying released */
    startAgeing();
    world.beforeRelist = async () => { world.inventory[DIGITS] = { status: "sold", company_uuid: OTHER_COMPANY }; };
    lines = await night(after(46));
    assert.deepEqual(world.inventory[DIGITS], { status: "sold", company_uuid: OTHER_COMPANY });
    assert.equal(about(lines, "NUMBER_RELIST_LEFT number=1627").length, 1);
    /* a later release, written into the archive in between */
    startAgeing();
    world.beforeRelist = async () => { world.archived.push(archivedRow({ uuid: "d-later", deleted_at: new Date(Date.parse(after(46)) - DAY) })); };
    await night(after(46));
    assert.deepEqual(world.inventory[DIGITS], AGEING());
    /* and what the statement is: the conditions are in it, not only in the code before it */
    assert.ok(store, "helpers/numberAgeingStore is installed");
    assert.equal(store.RELIST, SQL.RELIST);
    assert.match(store.RELIST, /^UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL, status_note = :note, updated_at = NOW\(\) WHERE did_number IN \(:number, :plus\) AND status = 'released' AND NOT EXISTS \(SELECT 1 FROM did_numbers WHERE did_number IN \(:number, :plus\) AND \(deleted_at IS NULL OR deleted_at > :undo OR deleted_at > :aged\)\) AND NOT EXISTS \(SELECT 1 FROM deleted_did_numbers /);
    for (const [name, sql] of Object.entries(SQL)) {
        if (name === "CLAIM" || name === "CLAIMED_ROW") continue;
        assert.equal(store[name], sql, `${name}: what the stand-in answers is what the helper sends`);
    }
});

test("one number that cannot be dealt with does not hold up the others, and the step never throws into the job", async () => {
    const SECOND = "12125551628";
    startAgeing({
        archived: [archivedRow(), archivedRow({ uuid: "d-second", did_number: `+${SECOND}` })],
        inventory: { [DIGITS]: AGEING(), [SECOND]: AGEING() }, voice: { [DIGITS]: HELD(), [SECOND]: HELD() },
    });
    world.numberRowsFail = { number: DIGITS, error: new Error("Lock wait timeout exceeded") };
    let lines = await night(after(46));
    assert.deepEqual([onSale(), onSale(SECOND)], [false, true]);
    assert.equal(about(lines, "NUMBER_RELIST_FAILED number=1627 reason=Lock wait timeout exceeded").length, 1);
    assert.deepEqual([summary(lines).failed, summary(lines).relisted], [1, 1]);
    assert.equal(world.purged, 1, "what follows the step in the job ran");
    /* the stock cannot be read at all: one line, and the job goes on */
    startAgeing();
    world.stockListFails = new Error("Table 'did_inventory' doesn't exist");
    lines = await night(after(46));
    assert.equal(onSale(), false);
    assert.equal(about(lines, "NUMBER_RELIST_NOT_RUN reason=Table 'did_inventory' doesn't exist").length, 1);
    assert.equal(summary(lines).relisted, 0);
    assert.equal(world.purged, 1);
    /* the write is refused by the database */
    startAgeing();
    world.relistWriteFails = new Error("Deadlock found when trying to get lock");
    lines = await night(after(46));
    assert.deepEqual([onSale(), summary(lines).failed], [false, 1]);
    assert.equal(world.purged, 1);
    /* even if the helper itself were to throw, the job's method does not */
    assert.ok(store, "helpers/numberAgeingStore is installed");
    const real = store.relistAged;
    store.relistAged = async () => { throw new Error("unexpected"); };
    try {
        lines = await written(async () => { assert.equal(await new CronController().relistAgedNumbersCron(), null); });
        assert.equal(about(lines, "NUMBER_RELIST_NOT_RUN reason=unexpected").length, 1);
    }
    finally { store.relistAged = real; }
});

test("the step is given its clock and its carrier, and is the same step the job runs", async () => {
    assert.ok(store, "helpers/numberAgeingStore is installed");
    startAgeing();
    const asked = [];
    const carrier = { findNumber: async (number) => { asked.push(number); return { listed: true, id: "didww-abc", terminated: false }; } };
    let count;
    let lines = await written(async () => { count = await store.relistAged({ now: new Date(after(44)), env: { NUMBER_RELIST_MODE: "relist" }, carrier }); });
    assert.deepEqual([count.ageing, count.relisted, asked, onSale()], [1, 0, [], false]);
    lines = await written(async () => { count = await store.relistAged({ now: new Date(after(45)), env: { NUMBER_RELIST_MODE: "relist" }, carrier }); });
    assert.deepEqual([count.ageing, count.relisted, asked, onSale()], [0, 1, [STOCK], true]);
    assert.equal(about(lines, "NUMBER_RELISTED number=1627 released=2026-09-18 aged=45").length, 1);
    /* with no env handed in it reads the server's own - where the switch is off unless it is set */
    startAgeing();
    await W.withEnv({ NUMBER_RELIST_MODE: undefined, NUMBER_AGEING_DAYS: undefined }, async () => {
        await written(async () => { count = await store.relistAged({ now: new Date(after(45)), carrier }); });
    });
    assert.deepEqual([count.mode, count.wouldRelist, onSale()], ["report", 1, false]);
});

/* =============================================================================
 * The ten rows that are in the stock today
 * ========================================================================== */

test("the ten stock numbers released on 18 September 2026 are off sale every night until 2 November, and on sale after the first run that finds them 45 days old", async () => {
    const numbers = Array.from({ length: 10 }, (_, index) => `121255516${String(index + 1).padStart(2, "0")}`);
    const retired = "not for sale since 2026-10-02: the number was on an account and has been released (was free)";
    const begin = () => {
        start({
            numbers: numbers.map((digits, index) => releasedRow({ uuid: `d-${index + 1}`, did_number: `+${digits}` })),
            inventory: Object.fromEntries(numbers.map((digits, index) => [digits, { status: "released", company_uuid: null, status_note: retired, didww_did_id: `didww-${index + 1}` }])),
            voice: Object.fromEntries(numbers.map((digits, index) => [digits, { id: `didww-${index + 1}`, terminated: false }])),
        });
    };
    const forSale = () => numbers.filter((digits) => onSale(digits)).length;
    begin();
    const nights = [];
    for (let at2 = Date.parse("2026-10-03T02:30:00Z"); at2 <= Date.parse("2026-11-04T02:30:00Z"); at2 += DAY) nights.push(new Date(at2).toISOString());
    for (const when of nights) {
        const lines = await night(when);
        const day = when.slice(0, 10);
        if (day < "2026-10-19") {
            /* inside the 30 days: its company can still bring it back, and nothing touches it */
            assert.deepEqual([world.numbers.length, world.archived.length, forSale(), world.voice.lookups.length], [10, 0, 0, 0], day);
            assert.equal(world.inventory[numbers[0]].status_note, retired, day);
        }
        else if (day === "2026-10-19") {
            /* the first run after the 30 days: archived, not given back, ageing */
            assert.deepEqual([world.numbers.length, world.archived.length, forSale(), world.voice.terminations], [0, 10, 0, []], day);
            assert.equal(about(lines, "NUMBER_AGEING_STARTED").length, 10);
            assert.match(world.inventory[numbers[0]].status_note, /^ageing since 2026-10-19: released 2026-09-18, .*\(not before 2026-11-02\)$/);
            assert.equal(world.voice.lookups.length, 10);
        }
        else if (day <= "2026-11-02") {
            /* ageing: 2 November's run is at 02:30, and the release was at 11:10 - 44 days and 15 hours */
            assert.deepEqual([forSale(), world.voice.lookups.length, summary(lines).still_ageing, summary(lines).relisted], [0, 10, 10, 0], day);
        }
        else if (day === "2026-11-03") {
            assert.deepEqual([forSale(), world.voice.lookups.length, summary(lines).relisted], [10, 20, 10], day);
            assert.equal(about(lines, "NUMBER_RELISTED").length, 10);
            assert.equal(about(lines, " released=2026-09-18 aged=45 ").length, 10);
            assert.equal(world.inventory[numbers[0]].status_note, "back on sale 2026-11-03: released 2026-09-18, aged 45 days");
        }
        else {
            assert.deepEqual([forSale(), world.voice.lookups.length, summary(lines).released_rows], [10, 20, 0], day);
        }
        assert.deepEqual(world.voice.terminations, [], day);
    }
    /* a run later on 2 November, after 11:10:26 UTC, would find them aged: it is the 45 days that decide, not the date */
    begin();
    await night("2026-10-19T02:30:00Z");
    await night("2026-11-02T11:10:25Z");
    assert.equal(forSale(), 0);
    await night("2026-11-02T11:10:26Z");
    assert.equal(forSale(), 10);
    /* and with the switch as it is when nothing is set: reported on 3 November, not put on sale */
    begin();
    await night("2026-10-19T02:30:00Z", { NUMBER_RELIST_MODE: undefined });
    const lines = await night("2026-11-03T02:30:00Z", { NUMBER_RELIST_MODE: undefined });
    assert.deepEqual([forSale(), summary(lines).would_relist, about(lines, "NUMBER_RELIST_REPORT").length], [0, 10, 10]);
});

/* =============================================================================
 * Call numbers that did not come from the stock: counted, not sold
 * ========================================================================== */

test("call numbers ordered straight from the carrier that have aged and are still held are counted in the run's line - and are not put into the stock", async () => {
    const begin = () => start({
        numbers: [
            releasedRow({ uuid: "d-old", did_number: "+12125550201", deleted_at: new Date(Date.parse(after(100)) - 50 * DAY) }),      /* aged, held */
            releasedRow({ uuid: "d-old-2", did_number: "+12125550202", deleted_at: new Date(Date.parse(after(100)) - 45 * DAY) }),    /* aged to the second, held */
            releasedRow({ uuid: "d-young", did_number: "+12125550203", deleted_at: new Date(Date.parse(after(100)) - 35 * DAY) }),    /* past its 30 days, not yet aged */
            releasedRow({ uuid: "d-undo", did_number: "+12125550204", deleted_at: new Date(Date.parse(after(100)) - 5 * DAY) }),      /* inside its 30 days */
            numberRow({ uuid: "d-live", did_number: "+12125550205", deleted_at: null }),                                              /* on an account */
        ],
        voice: { 12125550201: { id: "c-1", terminated: false }, 12125550202: { id: "c-2", terminated: false }, 12125550203: { id: "c-3", terminated: false } },
    });
    begin();
    let lines = await night(after(100));
    assert.equal(summary(lines).carrier_origin_past_ageing, 2);
    assert.deepEqual(world.inventory, {}, "no stock row is made for any of them");
    assert.deepEqual(world.numbers.map((row) => row.uuid).sort(), ["d-live", "d-old", "d-old-2", "d-undo", "d-young"], "with the release switched off they are kept, as before");
    assert.equal(about(lines, "VOICE_NUMBER_RELEASE_PENDING count=3").length, 1);
    assert.deepEqual(world.voice.terminations, []);
    /* a stock number in the same state is not one of them: it ages, and is counted where it belongs */
    begin();
    world.numbers.push(releasedRow({ deleted_at: new Date(Date.parse(after(100)) - 50 * DAY) }));
    world.inventory[DIGITS] = OWN_SALE();
    world.voice.numbers[DIGITS] = HELD();
    lines = await night(after(100));
    assert.deepEqual([summary(lines).carrier_origin_past_ageing, summary(lines).released_rows], [2, 1]);
    /* ONCE: what the release work was told about a number a moment ago is used - the carrier is not asked a second time the same night */
    begin();
    lines = await night(after(100));
    assert.deepEqual(world.voice.lookups.slice().sort(), ["12125550201", "12125550202", "12125550203"], "three numbers past their 30 days, three questions - not five");
    assert.equal(summary(lines).carrier_origin_past_ageing, 2);
    /* (the next night asks afresh: what was heard is not kept beyond the night) */
    world.voice.lookups = [];
    await night(after(101));
    assert.equal(world.voice.lookups.length, 3);
    /* the carrier cannot be asked about one of them: it is counted apart, not as held and not as gone */
    begin();
    const real = require(at("helpers/voiceCarrier.js")).findNumber;
    require(at("helpers/voiceCarrier.js")).findNumber = async (number) => { if (String(number).endsWith("0201")) throw new Error("timeout"); return real(number); };
    try { lines = await night(after(100)); } finally { require(at("helpers/voiceCarrier.js")).findNumber = real; }
    assert.deepEqual([summary(lines).carrier_origin_past_ageing, summary(lines).carrier_origin_not_asked], [1, 1]);
    /* it cannot be counted at all: unknown, never 0 */
    begin();
    world.releasedNumbersFail = new Error("Lock wait timeout exceeded");
    lines = await night(after(100));
    assert.equal(summary(lines).carrier_origin_past_ageing, "unknown");
    /* with the release switched on they are given back to the carrier as before, and none is left to count */
    begin();
    lines = await night(after(100), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations.sort(), summary(lines).carrier_origin_past_ageing], [["c-1", "c-2", "c-3"], 0]);
});

/* =============================================================================
 * Undo, the claim and the number row's own hook
 * ========================================================================== */

test("while it ages a claim is refused; once it is on sale the last company's Undo is refused, and another company buys it through the hook - and its next release ages from ITS date", async () => {
    startAgeing();
    /* ageing: nobody can take it - not another company, not the one that released it */
    for (const company of [OTHER_COMPANY, COMPANY]) {
        await assert.rejects(stock.claimFromInventory(DIGITS, company), (error) => error.inventoryConflict === true && /That number has just been taken/.test(error.message));
        await assert.rejects(stock.claimFromInventory(STOCK, company), /That number has just been taken/);
    }
    assert.deepEqual(world.inventory[DIGITS], AGEING());
    /* the night it has aged */
    await night(after(45));
    assert.equal(onSale(), true);
    /* the company that released it tries to bring it back: the sentence it has always been given */
    const old = releasedRow();
    assert.deepEqual(round3.shelfReuse(old, [{ status: "free", company_uuid: null }]), { reused: true, where: "shelf", status: "free" });
    world.numbers = [old];   /* (even if its released row were still there to be found) */
    assert.deepEqual(await round3Store.bringBack(old, COMPANY), { ok: false, status: 409, message: "This number has been given out again, or returned to stock, since it was released, so it cannot be brought back." });
    assert.equal(old.deleted_at.toISOString(), new Date(RELEASED).toISOString(), "nothing was brought back");
    world.numbers = [];
    /* another company buys it: the claim takes it, and its number row is written through the hook */
    const claimed = await stock.claimFromInventory(DIGITS, OTHER_COMPANY);
    assert.deepEqual([claimed.taken_now, world.inventory[DIGITS].status, world.inventory[DIGITS].company_uuid], [true, "sold", OTHER_COMPANY]);
    await DIDNumber.create({ did_number: STOCK, company_uuid: OTHER_COMPANY, created_by: ADMIN, user_uuid: null }, {});
    assert.deepEqual(world.numbers.map((row) => [row.did_number, row.company_uuid, row.deleted_at]), [[STOCK, OTHER_COMPANY, null]]);
    /* NEGATIVE CONTROL: the company that used to have it cannot write a number row for it now */
    await assert.rejects(DIDNumber.create({ did_number: STOCK, company_uuid: COMPANY, created_by: ADMIN }, {}), /That number has just been taken/);
    assert.deepEqual([world.inventory[DIGITS].status, world.inventory[DIGITS].company_uuid], ["sold", OTHER_COMPANY]);
    /* sold: the nightly step does not look at it */
    let lines = await night(after(200));
    assert.deepEqual([summary(lines).released_rows, world.inventory[DIGITS].status], [0, "sold"]);

    /* the new company releases it on day 200: 30 days to bring it back, then it ages - from day 200, not from the first release */
    world.company.uuid = OTHER_COMPANY;
    world.numbers[0].deleted_at = new Date(after(200));
    world.numbers[0].uuid = "d-second-sale";
    await night(after(229));
    assert.deepEqual([world.inventory[DIGITS].status, world.numbers.length], ["sold", 1], "inside its 30 days: still sold to the company that can bring it back");
    lines = await night(after(231));
    assert.deepEqual([world.inventory[DIGITS].status, world.numbers.length, world.archived.map((row) => row.uuid)], ["released", 0, ["d-stock", "d-second-sale"]]);
    assert.equal(about(lines, `NUMBER_AGEING_STARTED number=1627 released=${after(200).slice(0, 10)}`).length, 1);
    await night(after(244));
    assert.equal(onSale(), false, "the first release is 244 days old; the latest is 44");
    lines = await night(after(245));
    assert.equal(onSale(), true);
    assert.equal(about(lines, `NUMBER_RELISTED number=1627 released=${after(200).slice(0, 10)} aged=45`).length, 1);
    assert.deepEqual(world.voice.terminations, [], "in all of it the carrier was told nothing");
});

/* =============================================================================
 * THE RULE: not back on sale before it has aged, and only by the nightly job
 * ========================================================================== */

test("a number that has been released is not back on sale before it has aged, and only by the nightly job", async () => {
    /* Every way the nightly job ends a stock number's 30 days, then every night until the 45th day. */
    const endings = [
        ["its 30 days are up, the carrier holds it and the release is switched on", () => { world.voice.numbers[DIGITS] = HELD(); }, "release", true],
        ["its 30 days are up, the carrier holds it and the release is switched off", () => { world.voice.numbers[DIGITS] = HELD(); }, undefined, true],
        ["the carrier already has it down as terminated", () => { world.voice.numbers[DIGITS] = { id: "didww-abc", terminated: true }; }, "release", false],
        ["it has expired: the carrier's account no longer has it", () => {}, "release", false],
        ["already terminated, with the release switched off", () => { world.voice.numbers[DIGITS] = { id: "didww-abc", terminated: true }; }, undefined, false],
        ["expired, with the release switched off", () => {}, undefined, false],
    ];
    for (const [what, prepare, mode, sellable] of endings) {
        start({ numbers: [releasedRow()], inventory: { [DIGITS]: OWN_SALE() } });
        prepare();
        /* released, and still inside its 30 days: nothing is written, it stays sold to the company that released it */
        await night(after(29), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.deepEqual([world.inventory[DIGITS], world.stockWrites, world.inventoryWrites], [OWN_SALE(), [], []], what);
        for (let day = 31; day <= 44; day += 1) {
            await night(after(day), { VOICE_NUMBER_RELEASE_MODE: mode });
            assert.equal(world.inventory[DIGITS].status, "released", `${what}: day ${day}`);
            assert.equal(onSale(), false, `${what}: day ${day}, not on sale`);
        }
        await night(after(45, -1), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.equal(onSale(), false, `${what}: a second before its 45 days`);
        await night(after(45), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.equal(onSale(), sellable, `${what}: at 45 days`);
        assert.equal(world.inventory[DIGITS].status, sellable ? "free" : "released", what);
        assert.deepEqual(world.voice.terminations, [], `${what}: the carrier was never told to let a stock number go`);
    }

    /* THE WHOLE TREE: every statement that can put a stock row on sale
       (beside the hold itself, which the list names too). There are four.
       Two let go of a HOLD that was never a sale (somebody choosing a number
       who went away); one puts back a number an order took a moment ago and
       then went on without - only for the company whose order it was, and
       only while no number row holds it; and the fourth - this patch's,
       helpers/numberAgeingStore: RELIST - puts back a RELEASED number, and
       carries in itself that no number row holds it, that its latest release
       is old enough, and that a release of it is recorded at all. A fifth
       statement would be another way back on sale, and fails this test. */
    const toFree = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) {
                const src = fs.readFileSync(full, "utf8");
                for (const found of src.matchAll(/UPDATE did_inventory\s+SET status = '(\w+)'[\s\S]*?WHERE ([^`"]*)/g)) {
                    if (ON_SALE.includes(found[1])) toFree.push(`${path.relative(W.DIST, full)}: to ${found[1]} where ${found[2].replace(/\s+/g, " ").replace(/\$\{.*$/, "").trim()}`);
                }
            }
        }
    };
    walk(W.DIST);
    assert.deepEqual(toFree.sort(), [
        "controllers/DID/DidInventoryController.js: to free where held_by = :token AND status = 'held'",
        "controllers/DID/DidInventoryController.js: to free where status = 'held' AND held_until IS NOT NULL AND held_until < NOW()",
        "controllers/DID/DidInventoryController.js: to held where did_number = :number AND status = 'free'",
        "helpers/numberAgeingStore.js: to free where did_number IN (:number, :plus) AND status = 'released' AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :undo OR deleted_at > :aged)) AND NOT EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND (deleted_at IS NULL OR deleted_at > :aged)) AND (EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged) OR EXISTS (SELECT 1 FROM deleted_did_numbers WHERE did_number IN (:number, :plus) AND deleted_at <= :aged))",
        "helpers/numbersRound3Store.js: to free where did_number = :number AND status = 'sold' AND company_uuid <=> :company AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus))",
    ]);
    /* (a statement that writes the status from a value it is handed would not be seen by the walk above: there is none) */
    const anyStatus = [];
    const walkAll = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walkAll(full);
            else if (entry.name.endsWith(".js") && /UPDATE did_inventory[\s\S]{0,400}?status = :/.test(fs.readFileSync(full, "utf8"))) anyStatus.push(path.relative(W.DIST, full));
        }
    };
    walkAll(W.DIST);
    assert.deepEqual(anyStatus, []);

    /* ONLY BY THE NIGHTLY JOB. The fourth statement is sent by one function,
       which one method of the job's controller calls, which the 02:30 UTC
       schedule in app.js calls - and nothing else in the tree names any of
       the three. No route reaches it. */
    const naming = (word) => {
        const hits = [];
        const look = (dir) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) look(full);
                else if (entry.name.endsWith(".js") && fs.readFileSync(full, "utf8").includes(word)) hits.push(path.relative(W.DIST, full));
            }
        };
        look(W.DIST);
        return hits.sort();
    };
    assert.deepEqual(naming("exports.RELIST = "), ["helpers/numberAgeingStore.js"]);
    assert.deepEqual(naming("relistAged("), ["controllers/CronController.js", "helpers/numberAgeingStore.js"]);
    assert.deepEqual(naming("relistAgedNumbersCron("), ["app.js", "controllers/CronController.js"]);
    assert.deepEqual(naming("require(\"../helpers/numberAgeingStore\")").concat(naming("require(\"./numberAgeingStore\")")), ["controllers/CronController.js"], "one file loads the helper that writes");
    const cron = fs.readFileSync(at("controllers/CronController.js"), "utf8");
    assert.equal(cron.split("numberAgeingStore.relistAged(").length - 1, 1, "called in one place");
    const app = fs.readFileSync(at("app.js"), "utf8");
    assert.equal(app.split("relistAgedNumbersCron").length - 1, 2, "app.js names it in the 02:30 schedule's comment and its call, and nowhere else");
    assert.equal(job.text.split("cronHandle.relistAgedNumbersCron()").length - 1, 1, "the 02:30 UTC job calls it, once");
});

test("the nightly job runs the release work first, then puts aged numbers back on sale, then goes on - also on a night with nothing to release", async () => {
    const order = ["yield cronHandle.cleanupDeletedDIDNumbersCron();", "yield cronHandle.relistAgedNumbersCron();", "purgeEverywhere()"].map((call) => job.text.indexOf(call));
    assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], "in that order");
    assert.equal(job.when, "30 2 * * *");
    /* a night with no number past its 30 days: the release work returns early, and the step still runs */
    startAgeing();
    const lines = await night(after(46));
    assert.equal(about(lines, "found 0 soft-deleted DID numbers older than 30 days").length, 1);
    assert.equal(onSale(), true);
    assert.equal(world.purged, 1);
    assert.ok(lines.findIndex((line) => line.includes("found 0 soft-deleted")) < lines.findIndex((line) => line.includes("NUMBER_RELISTED")));
    /* a night with both: the release work's last line comes before the step's first */
    start({
        numbers: [releasedRow({ uuid: "d-other", did_number: "+12125550300", deleted_at: new Date(after(15)) })],
        archived: [archivedRow()], inventory: { [DIGITS]: AGEING(), 12125550300: { status: "sold", company_uuid: COMPANY, didww_did_id: "didww-300" } },
        voice: { [DIGITS]: HELD(), 12125550300: { id: "didww-300", terminated: false } },
    });
    const both = await night(after(46));
    const done = both.findIndex((line) => line.includes("cleanupDeletedDIDNumbersCron completed."));
    assert.ok(done > 0 && done < both.findIndex((line) => line.includes("relistAgedNumbersCron")), "the release work is finished before the step begins");
    assert.deepEqual([onSale(), world.inventory["12125550300"].status, summary(both).relisted, summary(both).still_ageing], [true, "released", 1, 1]);
});

/* =============================================================================
 * A row that could not be archived
 * ========================================================================== */

test("NEGATIVE CONTROL: a number row with no country is archived with one - it is not started on every night and rolled back; the number row is not changed", async () => {
    /* a stock number, +1, no country: its ageing begins, and the archive holds what +1 rows carry */
    for (const none of [null, "", "  "]) {
        const row = releasedRow({ did_country: none, user_uuid: ADMIN });
        start({ numbers: [row], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
        const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
        assert.deepEqual([world.archived.map((kept) => [kept.uuid, kept.did_country]), world.numbers.length, world.inventory[DIGITS].status, world.voice.terminations], [[["d-stock", "US"]], 0, "released", []], JSON.stringify(none));
        assert.deepEqual(about(lines, "NUMBER_ARCHIVE_COUNTRY_DEFAULTED"), ["CRON:- cleanupDeletedDIDNumbersCron NUMBER_ARCHIVE_COUNTRY_DEFAULTED number=1627 country=US - the number row had no country, which the archive requires: it was archived with this one. The number row was not changed."]);
        assert.equal(row.did_country, none, "the number row itself was not written to");
        assert.equal(about(lines, "Processed=1, Failed=0").length, 1);
    }
    /* a number ordered straight from the carrier, the release switched on: given back and archived - once, not every night */
    start({ numbers: [releasedRow({ did_country: null })], voice: { [DIGITS]: HELD() } });
    let lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, world.archived.map((kept) => kept.did_country), world.numbers.length], [["didww-abc"], ["US"], 0]);
    assert.equal(about(lines, "NUMBER_ARCHIVE_COUNTRY_DEFAULTED number=1627 country=US").length, 1);
    lines = await night(after(32), { VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, about(lines, "found 0 soft-deleted").length], [["didww-abc"], 1], "the next night has nothing left to do with it");
    /* the release switched off: it is kept and reported as before - and nothing is said about a country that was not written anywhere */
    start({ numbers: [releasedRow({ did_country: null })], voice: { [DIGITS]: HELD() } });
    lines = await night(after(31));
    assert.deepEqual([world.archived, about(lines, "VOICE_NUMBER_RELEASE_REPORT number=").length, about(lines, "NUMBER_ARCHIVE_COUNTRY_DEFAULTED").length], [[], 1, 0]);
    /* outside +1 there is no value to borrow: archived with none, which the stock list reads as "unknown" */
    const UK = "+442079460000";
    start({ numbers: [releasedRow({ did_number: UK, did_country: null })], voice: {} });
    lines = await night(after(31));
    assert.deepEqual(world.archived.map((kept) => [kept.did_number, kept.did_country]), [[UK, ""]]);
    assert.equal(about(lines, "NUMBER_ARCHIVE_COUNTRY_DEFAULTED number=0000 country=(none)").length, 1);
    /* a row that has a country keeps it, and nothing is said */
    start({ numbers: [releasedRow({ did_country: "United States" })], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
    lines = await night(after(31));
    assert.deepEqual([world.archived.map((kept) => kept.did_country), about(lines, "NUMBER_ARCHIVE_COUNTRY_DEFAULTED").length], [["United States"], 0]);
});

test("NEGATIVE CONTROL: a row the archive still cannot take is not started on - no carrier is asked, no routing is cleared, nothing is terminated - and the line says what it lacks", async () => {
    for (const [lacking, named] of [[{ created_by: null }, "created_by"], [{ monthly_cost: null }, "monthly_cost"], [{ created_by: null, monthly_cost: null }, "created_by, monthly_cost"]]) {
        for (const shelf of [OWN_SALE(), undefined]) {
            const row = releasedRow(Object.assign({ user_uuid: ADMIN, forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: "IVR", value: "5000" } } }) }, lacking));
            start({ numbers: [row], inventory: shelf ? { [DIGITS]: shelf } : {}, voice: { [DIGITS]: HELD() } });
            const lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: "release" });
            assert.deepEqual([world.voice.lookups, world.voice.terminations], [[], []], `${named}: the carrier is not asked, and is told nothing`);
            assert.deepEqual([world.did.saved, world.menuUpdates, world.userUpdates], [[], [], []], `${named}: its routing is as it was`);
            assert.equal(row.user_uuid, ADMIN);
            assert.deepEqual([world.archived, world.numbers.map((kept) => kept.uuid), world.stockWrites], [[], ["d-stock"], []]);
            assert.equal(about(lines, `failed to archive/purge DID +12125551627 (uuid=d-stock): NUMBER_NOT_ARCHIVABLE reason=the archive of released numbers requires ${named}, which this row does not have`).length, 1);
            assert.equal(about(lines, "Processed=0, Failed=1, HeldNotReleased=0").length, 1);
        }
    }
    /* and it does not hold up the rows beside it */
    start({
        numbers: [releasedRow({ uuid: "d-bad", did_number: "+12125550301", created_by: null }), releasedRow()],
        inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD(), 12125550301: { id: "c-301", terminated: false } },
    });
    const lines = await night(after(31));
    assert.deepEqual([world.archived.map((kept) => kept.uuid), world.numbers.map((kept) => kept.uuid)], [["d-stock"], ["d-bad"]]);
    assert.equal(about(lines, "Processed=1, Failed=1").length, 1);
});

test("what the archive requires of a row is what its model requires and the number table does not", () => {
    assert.ok(rules, "helpers/numberAgeing is installed");
    const model = fs.readFileSync(at("models/DeletedDIDNumber.js"), "utf8");
    const required = [...model.matchAll(/\n {4}([a-z_]+): \{\n(?:(?! {4}\},)[\s\S])*?allowNull: false,/g)].map((found) => found[1]);
    /* (the columns the number table itself never leaves empty, or the database fills, are not this patch's to check) */
    const filled = ["setup_cost", "type", "did_type", "created_at", "updated_at"];
    assert.deepEqual(required.filter((name) => !filled.includes(name)).sort(), [...rules.ARCHIVE_REQUIRES].sort());
});

/* =============================================================================
 * NUMBER_AGEING_DAYS that cannot be read
 * ========================================================================== */

test("NEGATIVE CONTROL: a NUMBER_AGEING_DAYS that is set and cannot be read does not become 45 - nothing is put back on sale that night, and the error log says so", async () => {
    for (const odd of ["90d", "90 days", "60.0", "123456"]) {
        startAgeing();
        const lines = await night(after(200), { NUMBER_AGEING_DAYS: odd });
        assert.deepEqual([world.inventory[DIGITS], world.stockWrites, world.voice.lookups], [AGEING(), [], []], `${odd}: nothing is written, and the carrier is not even asked`);
        assert.deepEqual(about(lines.errors, "NUMBER_AGEING_DAYS_UNREADABLE"), [`CRON:- relistAgedNumbersCron NUMBER_AGEING_DAYS_UNREADABLE setting=${odd} - NUMBER_AGEING_DAYS is set in .env and is not a whole number of days (write it as digits only, such as 60).`
            + " No figure was guessed: NOTHING was put back on sale tonight, and nothing will be until it is corrected and default-api restarted."]);
        assert.equal(about(lines, "NUMBER_RELISTED").length + about(lines, "NUMBER_RELIST_REPORT").length, 0);
        const said = about(lines.errors, "NUMBER_RELIST_SUMMARY");
        assert.equal(said.length, 1);
        assert.match(said[0], /ageing_days=unreadable released_rows=1 relisted=0 would_relist=0 .* carrier_origin_past_ageing=unknown - NUMBER_AGEING_DAYS could not be read: nothing was put back on sale/);
        /* the same in report mode: it does not say it WOULD re-list anything either */
        startAgeing();
        const report = await night(after(200), { NUMBER_AGEING_DAYS: odd, NUMBER_RELIST_MODE: undefined });
        assert.equal(about(report, "NUMBER_RELIST_REPORT").length, 0);
        assert.equal(about(report.errors, "NUMBER_AGEING_DAYS_UNREADABLE").length, 1);
    }
    /* corrected, the number goes back on sale the next night */
    startAgeing();
    await night(after(200), { NUMBER_AGEING_DAYS: "90d" });
    assert.equal(onSale(), false);
    await night(after(201), { NUMBER_AGEING_DAYS: "90" });
    assert.equal(onSale(), true);
    /* the release work does not wait for the setting: a stock number is still not given back, and its note names no figure nobody set */
    start({ numbers: [releasedRow()], inventory: { [DIGITS]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
    const lines = await night(after(31), { NUMBER_AGEING_DAYS: "90d", VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.deepEqual([world.voice.terminations, world.inventory[DIGITS].status], [[], "released"]);
    assert.equal(world.inventory[DIGITS].status_note, "ageing since 2026-10-19: released 2026-09-18, not given back to the carrier; the nightly job puts it back on sale once it has aged (NUMBER_AGEING_DAYS)");
    assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627").length, 1);
});

test("a setting above 365 is brought down to 365 for a +1 number, and said once a run", async () => {
    startAgeing();
    let lines = await night(after(364), { NUMBER_AGEING_DAYS: "4500" });
    assert.equal(onSale(), false);
    assert.deepEqual(about(lines.errors, "NUMBER_AGEING_DAYS_CAPPED"), ["CRON:- relistAgedNumbersCron NUMBER_AGEING_DAYS_CAPPED setting=4500 used=365 - NUMBER_AGEING_DAYS is not used as it is written: a +1 number ages 365 days at most."]);
    assert.equal(summary(lines).ageing_days, 365);
    lines = await night(after(365), { NUMBER_AGEING_DAYS: "4500" });
    assert.equal(onSale(), true);
    assert.match(world.inventory[DIGITS].status_note, /aged 365 days$/);
});

/* =============================================================================
 * A stock row stored with a "+"
 * ========================================================================== */

test("NEGATIVE CONTROL: a stock row entered by hand with a + before its number is still a stock row - its number is not taken for one ordered from the carrier, and is never given back", async () => {
    for (const mode of ["release", undefined]) {
        start({ numbers: [releasedRow()], inventory: { [STOCK]: OWN_SALE() }, voice: { [DIGITS]: HELD() } });
        let lines = await night(after(31), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.deepEqual(world.shelfReads, [DIGITS, STOCK], "looked for under the bare digits, and then with the +");
        assert.deepEqual([world.voice.terminations, world.archived.map((kept) => kept.uuid), world.inventory[STOCK].status], [[], ["d-stock"], "released"], String(mode));
        assert.equal(about(lines, "NUMBER_AGEING_STARTED number=1627").length, 1);
        assert.equal(about(lines, "VOICE_NUMBER_RELEASED").length + about(lines, "VOICE_NUMBER_RELEASE_REPORT").length, 0);
        /* and it goes back on sale, under the name it is stored by */
        lines = await night(after(45), { VOICE_NUMBER_RELEASE_MODE: mode });
        assert.deepEqual([world.inventory[STOCK].status, world.inventory[DIGITS], summary(lines).relisted, summary(lines).carrier_origin_past_ageing], ["free", undefined, 1, 0]);
    }
});

/* =============================================================================
 * The release work throws
 * ========================================================================== */

test("NEGATIVE CONTROL: if the release work throws, aged numbers are still put back on sale that night - and the error is thrown on exactly as it was", async () => {
    const Company = require(at("models/Company.js")).default;
    const real = Company.findOne;
    /* the number that has aged, and beside it a row whose 30 days are up: looking its company up is outside the release work's own per-row catch */
    startAgeing({ numbers: [releasedRow({ uuid: "d-other", did_number: "+12125550300", deleted_at: new Date(after(15)) })] });
    Company.findOne = async () => { throw new Error("connect ETIMEDOUT 10.0.0.5:3306"); };
    let lines = [];
    let thrown = null;
    try {
        test.mock.timers.enable({ apis: ["Date"], now: new Date(after(46)) });
        await W.withEnv({ VOICE_NUMBER_RELEASE_MODE: undefined, FAX_NUMBER_RELEASE_MODE: undefined, NUMBER_RELIST_MODE: "relist", NUMBER_AGEING_DAYS: undefined }, async () => {
            lines = await written(async () => { try { await job.run(); } catch (error) { thrown = error; } });
        });
    }
    finally { test.mock.timers.reset(); Company.findOne = real; }
    assert.ok(thrown && /ETIMEDOUT/.test(thrown.message), "the job ends with the release work's error, as it did before this patch");
    assert.equal(world.purged, 0, "and what followed the release work in the job is not run, as before");
    assert.equal(onSale(), true, "the number that had aged is on sale all the same");
    assert.equal(about(lines, "NUMBER_RELISTED number=1627").length, 1);
    assert.equal(about(lines.errors, "CRON:- cleanupDeletedDIDNumbersCron NUMBER_RELEASE_WORK_THREW reason=connect ETIMEDOUT 10.0.0.5:3306 - the release work did not finish tonight.").length, 1);
    assert.ok(lines.findIndex((line) => line.includes("NUMBER_RELEASE_WORK_THREW")) < lines.findIndex((line) => line.includes("NUMBER_RELISTED")));
    assert.deepEqual(world.numbers.map((row) => row.uuid), ["d-other"], "the release work itself did what it does on a throw: nothing more");
    /* the 02:30 schedule: the release work in a try of its own, the step after it, the error thrown on */
    assert.match(job.text, /let releaseWorkError = null;\s+try \{\s+yield cronHandle\.cleanupDeletedDIDNumbersCron\(\);\s+\}\s+catch \(error\) \{\s+releaseWorkError = error;[\s\S]+?\}\s+yield cronHandle\.relistAgedNumbersCron\(\);\s+if \(releaseWorkError\) \{\s+throw releaseWorkError;\s+\}/);
});

/* =============================================================================
 * The first nights on this host, with every switch as it is: not set
 * ========================================================================== */

test("the first nights with no switch set: what is written on 3, 8, 13, 19 and 23 October and on 2 and 3 November 2026", async () => {
    /* The shape of what is on the host on 2 October 2026 (every number made up):
         one call number ordered from the carrier, released 28 August
         ten more, released 7 September - three of them with no country
         ten stock numbers released 18 September and taken off sale by hand - one of them with no country
       and the carrier holds all twenty-one. No switch is set: the release is off, re-listing is off, the ageing time is the default. */
    const carrier = [numberRow({ uuid: "c-aug", did_number: "+12125557001", deleted_at: new Date("2026-08-28T22:08:01Z") })]
        .concat(Array.from({ length: 10 }, (_, i) => numberRow({ uuid: `c-sep-${i}`, did_number: `+121255571${String(i).padStart(2, "0")}`, deleted_at: new Date("2026-09-07T08:52:33Z"), did_country: i < 3 ? null : "US" })));
    const stocked = Array.from({ length: 10 }, (_, i) => numberRow({ uuid: `s-${i}`, did_number: `+121255572${String(i).padStart(2, "0")}`, deleted_at: new Date("2026-09-18T11:10:26Z"), did_country: i === 0 ? null : "US" }));
    start({
        numbers: carrier.concat(stocked),
        inventory: Object.fromEntries(stocked.map((row, i) => [row.did_number.slice(1), { status: "released", company_uuid: null, didww_did_id: `stock-${i}`, status_note: "not for sale since 2026-10-02: the number was on an account and has been released (was free)" }])),
        voice: Object.fromEntries(carrier.map((row, i) => [row.did_number.slice(1), { id: `carrier-${i}`, terminated: false }]).concat(stocked.map((row, i) => [row.did_number.slice(1), { id: `stock-${i}`, terminated: false }]))),
    });
    const NONE = { VOICE_NUMBER_RELEASE_MODE: undefined, NUMBER_RELIST_MODE: undefined, NUMBER_AGEING_DAYS: undefined };
    const tally = (lines) => Object.fromEntries(["VOICE_NUMBER_RELEASE_REPORT number=", "NUMBER_AGEING_STARTED", "NUMBER_ARCHIVE_COUNTRY_DEFAULTED", "NUMBER_RELIST_REPORT", "NUMBER_RELISTED", "NUMBER_NOT_ARCHIVABLE", "failed to archive"]
        .map((word) => [word, about(lines, word).length]).filter(([, n]) => n > 0));
    const pending = (lines) => (about(lines, "VOICE_NUMBER_RELEASE_PENDING count=")[0] || "").replace(/^.*count=(\d+).*$/, "$1");
    const nights = {};
    for (const day of ["2026-10-03", "2026-10-08", "2026-10-12", "2026-10-13", "2026-10-19", "2026-10-22", "2026-10-23", "2026-11-02", "2026-11-03"]) {
        const lines = await night(`${day}T02:30:00Z`, NONE);
        const run = summary(lines);
        nights[day] = { lines: tally(lines), pending: pending(lines), released_rows: run.released_rows, still_ageing: run.still_ageing, would_relist: run.would_relist, relisted: run.relisted, carrier_origin_past_ageing: run.carrier_origin_past_ageing, numberRows: world.numbers.length, archived: world.archived.length, terminated: world.voice.terminations.length, onSale: Object.values(world.inventory).filter((row) => row.status === "free").length };
    }
    assert.deepEqual(nights, {
        /* 3 Oct: one carrier number past its 30 days - reported, kept. The ten stock numbers are inside their 30 days. */
        "2026-10-03": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 1 }, pending: "1", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 0, numberRows: 21, archived: 0, terminated: 0, onSale: 0 },
        /* 8 Oct: the ten of 7 September are past their 30 days too - the three with no country among them, reported like the rest. */
        "2026-10-08": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 0, numberRows: 21, archived: 0, terminated: 0, onSale: 0 },
        /* 12 Oct, 02:30: the number released on 28 August at 22:08 is 44 days and 4 hours old. */
        "2026-10-12": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 0, numberRows: 21, archived: 0, terminated: 0, onSale: 0 },
        /* 13 Oct: it has aged 45 days and is still held and paid for: counted. */
        "2026-10-13": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 1, numberRows: 21, archived: 0, terminated: 0, onSale: 0 },
        /* 19 Oct: the ten stock numbers' 30 days are up. Not given back: archived - the one with no country too - and ageing. */
        "2026-10-19": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11, NUMBER_AGEING_STARTED: 10, NUMBER_ARCHIVE_COUNTRY_DEFAULTED: 1 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 1, numberRows: 11, archived: 10, terminated: 0, onSale: 0 },
        /* 22 Oct, 02:30: the ten released on 7 September at 08:52 are six hours short of 45 days. */
        "2026-10-22": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 1, numberRows: 11, archived: 10, terminated: 0, onSale: 0 },
        /* 23 Oct: they have aged as well. */
        "2026-10-23": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 11, numberRows: 11, archived: 10, terminated: 0, onSale: 0 },
        /* 2 Nov, 02:30: the stock numbers are 44 days and 15 hours old. */
        "2026-11-02": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11 }, pending: "11", released_rows: 10, still_ageing: 10, would_relist: 0, relisted: 0, carrier_origin_past_ageing: 11, numberRows: 11, archived: 10, terminated: 0, onSale: 0 },
        /* 3 Nov: they have aged. With re-listing not switched on: ten lines saying what would be put back on sale, and nothing changed. */
        "2026-11-03": { lines: { "VOICE_NUMBER_RELEASE_REPORT number=": 11, NUMBER_RELIST_REPORT: 10 }, pending: "11", released_rows: 10, still_ageing: 0, would_relist: 10, relisted: 0, carrier_origin_past_ageing: 11, numberRows: 11, archived: 10, terminated: 0, onSale: 0 },
    });
});

/* =============================================================================
 * Where the figures are
 * ========================================================================== */

test("the Undo time is default-api's own 30 days, typed in two places there - and this patch repeats that figure, it does not set it", () => {
    assert.ok(rules, "helpers/numberAgeing is installed");
    const did = fs.readFileSync(at("controllers/DID/DidController.js"), "utf8");
    const cron = fs.readFileSync(at("controllers/CronController.js"), "utf8");
    assert.equal(did.split(`const RELEASE_COOLING_OFF_DAYS = ${rules.UNDO_WINDOW_DAYS};`).length - 1, 1, "controllers/DID/DidController: Undo, and the list of numbers waiting");
    assert.equal(cron.split(`const cutoffDate = (0, moment_1.default)().subtract(${rules.UNDO_WINDOW_DAYS}, "days").toDate();`).length - 1, 1, "controllers/CronController: the nightly release");
    assert.equal(rules.UNDO_WINDOW_DAYS, 30);
    /* the ageing time is a setting, read each time the job runs: the helper holds its default and the regulator's floor, and nothing else decides it */
    assert.deepEqual([rules.DEFAULT_AGEING_DAYS, rules.NANP_MINIMUM_DAYS], [45, 45]);
    const storeText = fs.readFileSync(at("helpers/numberAgeingStore.js"), "utf8");
    assert.equal(storeText.includes("env.NUMBER_AGEING_DAYS"), true);
    assert.equal(/\b(30|45)\b/.test(storeText.replace(/\/\*[\s\S]*?\*\//g, "")), false, "no figure is typed into the file that acts");
});
