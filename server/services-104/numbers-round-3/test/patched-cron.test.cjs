/* The nightly job gives a released call number back to the voice carrier - by
 * its number, once - on the patched default-api files, loaded from a dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-cron.test.cjs
 *
 * controllers/CronController.cleanupDeletedDIDNumbersCron is the real one. The
 * voice carrier is the stand-in in ./world3.cjs (what the carrier's account
 * holds is `world.voice.numbers`); Telnyx is the fax licence tests' stand-in.
 * helpers/voiceCarrier itself - the two requests it really makes - is tested at
 * the end against a stand-in for the HTTP library.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const W = require("./world3.cjs");
const { world, reset, at, numberRow, stub, asDefault, allLines, COMPANY, OTHER_COMPANY, ADMIN } = W;

/* CronController pulls in most of the application. None of it is used by the
   job under test except what has a real stand-in. */
for (const rel of ["models/DeviceSecurityModel.js", "models/CompanyLicense.js", "models/RequestPlan.js", "models/AzureTtsVoice.js", "models/Admin/AdminNotification.js"]) stub(rel, asDefault({}));
for (const rel of [
    "services/VideoApiService.js", "services/CalendarApiService.js", "services/MediaApiService.js", "services/SocketApiService.js",
    "services/CRMApiService.js", "services/alerts/AlertService.js", "services/alerts/QueueAlertService.js", "helpers/AddonRenewal.js",
]) stub(rel, {});
world.archived = [];
/* What is archived inside a transaction is taken back if that transaction is rolled back. */
stub("models/DeletedDIDNumber.js", asDefault({
    findOne: async () => null,
    create: async (row, options) => {
        world.archived.push(row);
        if (options && options.transaction && options.transaction.undo) options.transaction.undo.push(() => { world.archived = world.archived.filter((kept) => kept !== row); });
        return row;
    },
}));
/* What the job called before this round. Its address is not one the carrier
   has: nothing may reach it now. */
world.oldRelease = [];
stub("controllers/DID/DidwwControllerOwn.js", asDefault(class DidwwControllerOwn {
    async releaseNumber(didNumber) { world.oldRelease.push(didNumber); throw new Error("Request failed with status code 404"); }
}));
const realVoiceCarrierFile = require.resolve(at("helpers/voiceCarrier.js"));
const CronController = require(at("controllers/CronController.js")).default;
const cron = new CronController();

const LONG_AGO = () => new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
const VOICE = "+12055550111";
const FAX = "+16145550100";
const faxRow = (extra = {}) => numberRow(Object.assign({ uuid: "d-fax", did_number: FAX, is_fax_enabled: true, did_id: "order-line-id", deleted_at: LONG_AGO(), user_uuid: null, created_by: ADMIN }, extra));
const voiceRow = (extra = {}) => numberRow(Object.assign({ uuid: "d-voice", did_number: VOICE, deleted_at: LONG_AGO(), user_uuid: null, created_by: ADMIN }, extra));
const start = (rows) => {
    reset();
    world.archived = []; world.oldRelease = [];
    world.numbers = rows;
};
/* Telling the voice carrier is off unless it is switched on. Most of what follows is
   about what the job does once it IS on; the tests of the switch itself say so. */
const nightly = async (env = {}) => W.withEnv(Object.assign({ VOICE_NUMBER_RELEASE_MODE: "release", FAX_NUMBER_RELEASE_MODE: undefined }, env), () => allLines(() => cron.cleanupDeletedDIDNumbersCron()));
const about = (lines, word) => lines.filter((line) => line.includes(word));
const kept = (uuid = "d-voice") => {
    assert.ok(world.numbers.some((row) => row.uuid === uuid), "the row is kept");
    assert.deepEqual(world.archived, []);
};

/* =============================================================================
 * (c) the carrier release happens, by the number, once
 * ========================================================================== */

test("a call number whose 30 days are up is terminated at the voice carrier by the id the carrier gives, then archived", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    const lines = await nightly();
    assert.deepEqual(world.voice.lookups, ["12055550111"], "the carrier is asked for the number");
    assert.deepEqual(world.voice.terminations, ["didww-abc"], "and told to let go of what it answered with");
    assert.deepEqual(world.archived.map((row) => row.did_number), [VOICE]);
    assert.deepEqual(world.did.destroyed, [{ uuid: "d-voice" }]);
    assert.equal(world.numbers.length, 0);
    assert.equal(about(lines, "VOICE_NUMBER_RELEASED number=+12055550111 carrier_id=didww-abc").length, 1);
    assert.deepEqual(world.oldRelease, [], "the address the carrier does not have is no longer called");
    /* the record, where the carrier calls have always been recorded */
    assert.deepEqual(world.carrierLog, [{ user_uuid: ADMIN, company_uuid: COMPANY, action: "releaseNumber", request_payload: { api: "v3", did_number: "12055550111" }, response_payload: { terminated: true, did_id: "didww-abc" }, success: true }]);
});

test("ONCE: a row that is archived is gone, so the next night asks the carrier nothing", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    await nightly();
    await nightly();
    assert.deepEqual(world.voice.terminations, ["didww-abc"]);
    assert.deepEqual(world.voice.lookups, ["12055550111"]);
});

test("ONCE: a number the carrier already has down as terminated is not terminated a second time - it is archived", async () => {
    /* a night on which the carrier accepted and the archive then failed leaves exactly this */
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: true };
    const lines = await nightly();
    assert.deepEqual(world.voice.terminations, []);
    assert.deepEqual(world.archived.map((row) => row.did_number), [VOICE]);
    assert.equal(about(lines, "VOICE_NUMBER_ALREADY_RELEASED number=+12055550111 carrier_id=didww-abc").length, 1);
    assert.deepEqual(world.carrierLog[0].response_payload, { already_terminated: true, did_id: "didww-abc" });
});

test("a number the carrier does not list has nothing to give back: it is archived, and nothing is asked for but the list", async () => {
    start([voiceRow()]);
    const lines = await nightly();
    assert.deepEqual([world.voice.lookups, world.voice.terminations], [["12055550111"], []]);
    assert.deepEqual(world.archived.map((row) => row.did_number), [VOICE]);
    assert.match(about(lines, "VOICE_NUMBER_ALREADY_RELEASED")[0], /the voice carrier does not list this number on the account/);
    assert.deepEqual(world.carrierLog[0].response_payload, { absent_at_carrier: true });
});

/* =============================================================================
 * NEGATIVE CONTROLS: when a number is NOT released, and NOT forgotten
 * ========================================================================== */

test("NEGATIVE CONTROL: the carrier cannot be asked - the row is kept, nothing is terminated, and the line says why", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    world.voice.lookupFails = Object.assign(new Error("Request failed with status code 401"), { response: { status: 401, data: { errors: [{ title: "Unauthorized" }] } }, config: { headers: { "Api-Key": "made-up-carrier-key-0123456789" } } });
    const lines = await nightly();
    kept();
    assert.deepEqual(world.voice.terminations, []);
    const refused = about(lines, "VOICE_NUMBER_RELEASE_REFUSED");
    assert.equal(refused.length, 1);
    assert.match(refused[0], /number=\+12055550111 carrier_id=unknown status=401 reason=the voice carrier could not be asked whether it still holds the number: Unauthorized/);
    assert.equal(lines.join("\n").includes("made-up-carrier-key"), false, "the carrier's key is in no line");
    assert.deepEqual(world.carrierLog, [], "nothing is recorded as released");
});

test("NEGATIVE CONTROL: an answer that cannot be read is not 'the carrier no longer has it' - the row is kept", async () => {
    /* the real helper, given a carrier that answers with something that is not a list */
    start([voiceRow()]);
    world.voice.lookupFails = new Error("the carrier's list of numbers could not be read");
    await nightly();
    kept();
});

test("NEGATIVE CONTROL: the carrier refuses the termination - the row is kept and tried again the next night", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    world.voice.terminateFails = Object.assign(new Error("Request failed with status code 422"), { response: { status: 422, data: { errors: [{ detail: "DID cannot be terminated" }] } } });
    const lines = await nightly();
    kept();
    assert.match(about(lines, "VOICE_NUMBER_RELEASE_REFUSED")[0], /number=\+12055550111 carrier_id=didww-abc status=422 reason=DID cannot be terminated/);
    assert.deepEqual(world.carrierLog, []);
    world.voice.terminateFails = null;
    await nightly();
    assert.deepEqual(world.voice.terminations, ["didww-abc", "didww-abc"]);
    assert.deepEqual(world.archived.map((row) => row.did_number), [VOICE]);
});

test("NEGATIVE CONTROL: a number released less than 30 days ago is not touched, and the carrier is not asked about it", async () => {
    start([voiceRow({ deleted_at: new Date(Date.now() - 29 * 24 * 60 * 60 * 1000) })]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    await nightly();
    kept();
    assert.deepEqual([world.voice.lookups, world.voice.terminations], [[], []]);
});

test("NEGATIVE CONTROL: a number that was never released is not touched", async () => {
    start([voiceRow({ deleted_at: null })]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    await nightly();
    assert.equal(world.numbers.length, 1);
    assert.deepEqual([world.voice.lookups, world.voice.terminations, world.archived], [[], [], []]);
});

test("NEGATIVE CONTROL: unless VOICE_NUMBER_RELEASE_MODE is 'release', the carrier is told NOTHING - the row is kept and the line says what would have been done", async () => {
    for (const setting of [undefined, "", "report", "on", "true", "enforce"]) {
        start([voiceRow()]);
        world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
        const lines = await nightly({ VOICE_NUMBER_RELEASE_MODE: setting });
        kept();
        assert.deepEqual(world.voice.terminations, [], String(setting));
        assert.deepEqual(world.voice.lookups, ["12055550111"], "it is asked - a read - so the line can say what it found");
        assert.match(about(lines, "VOICE_NUMBER_RELEASE_REPORT")[0], /number=\+12055550111 carrier_id=didww-abc reason=the voice carrier still holds this number and VOICE_NUMBER_RELEASE_MODE is not `release`, so it was NOT released and the row is kept\./);
        assert.equal(world.numbers[0].forward_call_actions, null);
        assert.deepEqual(world.carrierLog, []);
    }
});

test("with the switch off, a row whose number the carrier no longer has is still archived: that tells the carrier nothing", async () => {
    start([voiceRow()]);
    const lines = await nightly({ VOICE_NUMBER_RELEASE_MODE: undefined });
    assert.deepEqual(world.archived.map((row) => row.did_number), [VOICE]);
    assert.deepEqual(world.voice.terminations, []);
    assert.equal(about(lines, "VOICE_NUMBER_ALREADY_RELEASED").length, 1);
    /* and the fax switch is a different one: it does not hold a call number back */
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    await nightly({ FAX_NUMBER_RELEASE_MODE: "report" });
    assert.deepEqual(world.voice.terminations, ["didww-abc"]);
});

/* =============================================================================
 * NEGATIVE CONTROLS: a released number that is in use again is not given back
 * ========================================================================== */

test("NEGATIVE CONTROL: a released number that is on an account again is NOT terminated - the old row is archived and the live one is not touched", async () => {
    const handling = JSON.stringify({ call_handling: { business_hours: { type: "EXTENSION", value: 1002 } } });
    start([voiceRow(), numberRow({ uuid: "d-live", did_number: VOICE, deleted_at: null, user_uuid: W.COLLEAGUE, forward_call_actions: handling })]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    world.users[W.COLLEAGUE].caller_id = VOICE;
    const lines = await nightly();
    assert.deepEqual([world.voice.lookups, world.voice.terminations], [[], []], "the carrier was not even asked");
    assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"]);
    assert.deepEqual(world.did.destroyed, [{ uuid: "d-voice" }]);
    const live = world.numbers.find((row) => row.uuid === "d-live");
    assert.deepEqual([live.deleted_at, live.user_uuid, live.forward_call_actions], [null, W.COLLEAGUE, handling], "the number in use keeps its person and its call handling");
    assert.equal(world.users[W.COLLEAGUE].caller_id, VOICE, "and its person keeps it as a caller ID");
    assert.match(about(lines, "NUMBER_RELEASE_SUPERSEDED")[0], /number=\+12055550111 reason=the number is on an account again, so its carrier was NOT asked to let it go/);
    /* the same when the live row stores the number without its "+" , or belongs to another company */
    start([voiceRow(), numberRow({ uuid: "d-live", did_number: VOICE.slice(1), deleted_at: null, company_uuid: OTHER_COMPANY })]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    await nightly();
    assert.deepEqual(world.voice.terminations, []);
});

test("NEGATIVE CONTROL: a number back in the platform's own stock, or sold from it to another company, is NOT terminated - and its stock row is left alone", async () => {
    for (const [shelf, why] of [
        [{ status: "free", company_uuid: null }, /in the platform's own stock \(free\)/],
        [{ status: "held", company_uuid: null }, /in the platform's own stock \(held\)/],
        [{ status: "ordering", company_uuid: null }, /in the platform's own stock \(ordering\)/],
        [{ status: "sold", company_uuid: OTHER_COMPANY }, /sold again from the platform's own stock, to another company/],
        [{ status: "sold", company_uuid: null }, /sold again from the platform's own stock, to another company/],
    ]) {
        for (const mode of ["release", undefined]) {
            start([voiceRow()]);
            world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
            world.inventory["12055550111"] = shelf;
            const lines = await nightly({ VOICE_NUMBER_RELEASE_MODE: mode });
            const what = `${JSON.stringify(shelf)} ${mode}`;
            assert.deepEqual([world.voice.lookups, world.voice.terminations], [[], []], what);
            assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"], what);
            assert.match(about(lines, "NUMBER_RELEASE_SUPERSEDED")[0], why);
            assert.deepEqual([world.inventory["12055550111"], world.inventoryWrites], [shelf, []], "the stock row is somebody else's, or stock: it is not written");
            assert.equal(about(lines, "VOICE_NUMBER_RELEASE_PENDING count=0").length, 1, what);
        }
    }
});

/* =============================================================================
 * A number its company bought off the platform's own stock. Its stock row says
 * `sold`, to that company, for good - the ordinary state of such a number - and
 * the job must treat it exactly as a number bought the ordinary way.
 * ========================================================================== */

const OWN_SALE = () => ({ status: "sold", company_uuid: COMPANY });
/* One night, with and without a stock row that says "sold to this row's company". */
const bothWays = async (prepare, env) => {
    const night = async (shelf) => {
        start([voiceRow()]);
        if (shelf) world.inventory["12055550111"] = OWN_SALE();
        prepare();
        const lines = await nightly(env);
        return {
            lines, lookups: world.voice.lookups, terminations: world.voice.terminations, archived: world.archived.map((row) => row.uuid),
            left: world.numbers.map((row) => row.uuid), carrierLog: world.carrierLog, shelf: world.inventory["12055550111"], writes: world.inventoryWrites,
        };
    };
    return { ordinary: await night(false), offTheShelf: await night(true) };
};
const exceptShelfLine = (lines) => lines.filter((line) => !line.includes("NUMBER_SHELF_ROW_RELEASED"));

test("NEGATIVE CONTROL release mode: a number bought off the platform's stock IS given back to the carrier when its 30 days are up - exactly as one bought the ordinary way", async () => {
    const { ordinary, offTheShelf } = await bothWays(() => { world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false }; }, { VOICE_NUMBER_RELEASE_MODE: "release" });
    for (const night of [ordinary, offTheShelf]) {
        assert.deepEqual([night.lookups, night.terminations], [["12055550111"], ["didww-abc"]], "the carrier is asked, and told to let the number go");
        assert.deepEqual([night.archived, night.left], [["d-voice"], []]);
        assert.equal(about(night.lines, "VOICE_NUMBER_RELEASED number=+12055550111 carrier_id=didww-abc").length, 1);
        assert.equal(about(night.lines, "NUMBER_RELEASE_SUPERSEDED").length, 0, "it is NOT taken for a number in use again");
        assert.deepEqual(night.carrierLog.map((entry) => entry.response_payload), [{ terminated: true, did_id: "didww-abc" }]);
    }
    assert.deepEqual(exceptShelfLine(offTheShelf.lines), ordinary.lines, "line for line the same night");
    /* and the stock row no longer says sold: the carrier has given the number up */
    assert.equal(offTheShelf.shelf.status, "released");
    assert.match(offTheShelf.shelf.status_note, /^given back to the carrier \d{4}-\d\d-\d\d, after its 30 days released$/);
    assert.deepEqual(offTheShelf.writes.map((write) => [write.number, write.company, write.changed, write.inTransaction]), [["12055550111", COMPANY, 1, true]], "written with the archive, in its transaction");
    assert.equal(about(offTheShelf.lines, "NUMBER_SHELF_ROW_RELEASED number=+12055550111 rows=1").length, 1);
    /* a number that was never on the shelf has no stock row to mark, and none is made */
    assert.deepEqual([ordinary.shelf, ordinary.writes.map((write) => write.changed)], [undefined, [0]]);
});

test("NEGATIVE CONTROL report mode: a number bought off the platform's stock is KEPT, with its VOICE_NUMBER_RELEASE_REPORT line and counted as waiting - not archived unasked", async () => {
    for (const mode of [undefined, "report"]) {
        const { ordinary, offTheShelf } = await bothWays(() => { world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false }; }, { VOICE_NUMBER_RELEASE_MODE: mode });
        for (const night of [ordinary, offTheShelf]) {
            assert.deepEqual([night.lookups, night.terminations], [["12055550111"], []], "the carrier is asked - a read - and told nothing");
            assert.deepEqual([night.archived, night.left], [[], ["d-voice"]], "the row is kept: the carrier still rents the number");
            assert.equal(about(night.lines, "VOICE_NUMBER_RELEASE_REPORT number=+12055550111 carrier_id=didww-abc").length, 1);
            assert.equal(about(night.lines, "VOICE_NUMBER_RELEASE_PENDING count=1 - 1 call number is released more than 30 days ago").length, 1);
            assert.equal(about(night.lines, "NUMBER_RELEASE_SUPERSEDED").length, 0);
        }
        assert.deepEqual(offTheShelf.lines, ordinary.lines, "line for line the same night");
        assert.deepEqual([offTheShelf.shelf, offTheShelf.writes], [OWN_SALE(), []], "its stock row still says sold, to its company: that is still true");
    }
});

test("a number bought off the platform's stock that the carrier no longer has, or already has down as terminated: archived in either mode, and its stock row stops saying sold", async () => {
    for (const mode of ["release", undefined]) {
        for (const [carrierHas, note, line] of [
            [null, /^no longer on the carrier's account /, "VOICE_NUMBER_ALREADY_RELEASED"],
            [{ id: "didww-abc", terminated: true }, /^already terminated at the carrier /, "VOICE_NUMBER_ALREADY_RELEASED"],
        ]) {
            const { ordinary, offTheShelf } = await bothWays(() => { if (carrierHas) world.voice.numbers["12055550111"] = Object.assign({}, carrierHas); }, { VOICE_NUMBER_RELEASE_MODE: mode });
            for (const night of [ordinary, offTheShelf]) {
                assert.deepEqual([night.terminations, night.archived, night.left], [[], ["d-voice"], []]);
                assert.equal(about(night.lines, line).length, 1);
            }
            assert.deepEqual(exceptShelfLine(offTheShelf.lines), ordinary.lines);
            assert.equal(offTheShelf.shelf.status, "released", "never put back on sale: the carrier no longer has it");
            assert.match(offTheShelf.shelf.status_note, note);
        }
    }
});

test("NEGATIVE CONTROL: only the stock row sold to the released row's own company is marked - and never as free", async () => {
    /* sold to this company: marked. The statement itself names the company and the status it changes. */
    start([voiceRow()]);
    world.inventory["12055550111"] = OWN_SALE();
    await nightly();
    assert.equal(world.inventory["12055550111"].status, "released");
    assert.notEqual(world.inventory["12055550111"].status, "free");
    /* a stock row with nothing to say (a failed order, one already given up) is not reuse, and is not rewritten */
    for (const status of ["failed", "released"]) {
        start([voiceRow()]);
        world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
        world.inventory["12055550111"] = { status, company_uuid: COMPANY, status_note: "as it was" };
        await nightly();
        assert.deepEqual(world.voice.terminations, ["didww-abc"], status);
        assert.deepEqual(world.inventory["12055550111"], { status, company_uuid: COMPANY, status_note: "as it was" }, status);
        assert.deepEqual(world.inventoryWrites.map((write) => write.changed), [0], status);
    }
});

test("NEGATIVE CONTROL: if the stock row cannot be written the archive is taken back with it - the row is kept, and the next night finishes both", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    world.inventory["12055550111"] = OWN_SALE();
    world.inventoryWriteFails = new Error("Lock wait timeout exceeded");
    const lines = await nightly();
    assert.deepEqual(world.voice.terminations, ["didww-abc"], "the carrier had been told");
    kept();
    assert.equal(world.inventory["12055550111"].status, "sold");
    assert.equal(about(lines, "failed to archive/purge DID +12055550111").length, 1);
    /* the next night: the carrier has it down as terminated, so it is not told again; the row is archived and the stock row marked */
    world.inventoryWriteFails = null;
    await nightly();
    assert.deepEqual(world.voice.terminations, ["didww-abc"], "told once");
    assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"]);
    assert.equal(world.inventory["12055550111"].status, "released");
    assert.match(world.inventory["12055550111"].status_note, /^already terminated at the carrier /);
});

/* =============================================================================
 * The line that ends every run: how many numbers are waiting on a person
 * ========================================================================== */

test("the run ends with ONE line counting the call numbers it would have released - which are not failures", async () => {
    const rows = () => [
        voiceRow(), voiceRow({ uuid: "d-voice-2", did_number: "+12055550122" }), voiceRow({ uuid: "d-voice-3", did_number: "+12055550133" }),
        voiceRow({ uuid: "d-gone", did_number: "+12055550144" }),
    ];
    start(rows());
    for (const digits of ["12055550111", "12055550122", "12055550133"]) world.voice.numbers[digits] = { id: `didww-${digits.slice(-3)}`, terminated: false };
    const lines = await nightly({ VOICE_NUMBER_RELEASE_MODE: undefined });
    assert.equal(about(lines, "VOICE_NUMBER_RELEASE_REPORT number=").length, 3, "a line for each");
    const summary = about(lines, "VOICE_NUMBER_RELEASE_PENDING");
    assert.deepEqual(summary, ["CRON:- cleanupDeletedDIDNumbersCron VOICE_NUMBER_RELEASE_PENDING count=3 - 3 call numbers are released more than 30 days ago, still held by the voice carrier and still being paid for. NOT released: VOICE_NUMBER_RELEASE_MODE is not `release`. Each has a VOICE_NUMBER_RELEASE_REPORT line above."]);
    assert.equal(lines.indexOf(summary[0]), lines.length - 2, "after the last number, just before the run's own last line");
    assert.equal(lines[lines.length - 1], "CRON:- cleanupDeletedDIDNumbersCron completed. Processed=1, Failed=0, HeldNotReleased=3.");
    assert.equal(about(lines, "failed to archive/purge").length, 0, "a number that is waiting is not a failure");
    /* NEGATIVE CONTROL: a real failure is still a failure, and is not counted as waiting */
    start(rows());
    for (const digits of ["12055550111", "12055550122", "12055550133"]) world.voice.numbers[digits] = { id: `didww-${digits.slice(-3)}`, terminated: false };
    world.voice.lookupFails = new Error("connect ETIMEDOUT");
    const failing = await nightly({ VOICE_NUMBER_RELEASE_MODE: undefined });
    assert.equal(failing[failing.length - 1], "CRON:- cleanupDeletedDIDNumbersCron completed. Processed=0, Failed=4, HeldNotReleased=0.");
    assert.equal(about(failing, "VOICE_NUMBER_RELEASE_PENDING count=0").length, 1);
    /* switched on, nothing waits */
    start(rows());
    for (const digits of ["12055550111", "12055550122", "12055550133"]) world.voice.numbers[digits] = { id: `didww-${digits.slice(-3)}`, terminated: false };
    const released = await nightly({ VOICE_NUMBER_RELEASE_MODE: "release" });
    assert.equal(released[released.length - 1], "CRON:- cleanupDeletedDIDNumbersCron completed. Processed=4, Failed=0, HeldNotReleased=0.");
    assert.equal(about(released, "VOICE_NUMBER_RELEASE_PENDING count=0 - no released call number is waiting").length, 1);
});

test("NEGATIVE CONTROL: a number released a second time since is given back by the LATER release, not by this old row", async () => {
    const recent = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    start([voiceRow(), voiceRow({ uuid: "d-voice-later", deleted_at: recent })]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    const lines = await nightly();
    assert.deepEqual(world.voice.terminations, [], "the later holder's 30 days are still running");
    assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"]);
    assert.deepEqual(world.numbers.map((row) => row.uuid), ["d-voice-later"]);
    assert.equal(about(lines, "NUMBER_RELEASE_SUPERSEDED").length, 1);
    /* and when the later release's own time comes, it is the one that gives the number back */
    world.numbers[0].deleted_at = LONG_AGO();
    await nightly();
    assert.deepEqual(world.voice.terminations, ["didww-abc"]);
});

test("NEGATIVE CONTROL: if it cannot be found out whether the number is in use again, nothing is released and the row is kept", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    world.inventoryFails = new Error("Table 'did_inventory' doesn't exist");
    const lines = await nightly();
    kept();
    assert.deepEqual([world.voice.lookups, world.voice.terminations], [[], []]);
    assert.equal(about(lines, "failed to archive/purge DID +12055550111").length, 1);
});

test("NEGATIVE CONTROL: a FAX number that is on an account again is not given back to Telnyx on account of an old row either", async () => {
    start([faxRow(), numberRow({ uuid: "d-fax-live", did_number: FAX, is_fax_enabled: true, deleted_at: null, user_uuid: ADMIN })]);
    world.telnyx.held = [{ id: "3061122464919586658", phone_number: FAX, status: "active", connection_id: "conn-1" }];
    const lines = await nightly();
    assert.deepEqual([world.telnyx.lookups, world.telnyx.deletes], [[], []]);
    assert.deepEqual(world.archived.map((row) => row.uuid), ["d-fax"]);
    assert.deepEqual(world.numbers.map((row) => [row.uuid, row.deleted_at, row.user_uuid]), [["d-fax-live", null, ADMIN]]);
    assert.equal(about(lines, "NUMBER_RELEASE_SUPERSEDED number=+16145550100").length, 1);
});

test("one refused number does not hold up the others in the same night", async () => {
    start([voiceRow(), voiceRow({ uuid: "d-voice-2", did_number: "+12055550122" })]);
    world.voice.numbers["12055550122"] = { id: "didww-def", terminated: false };
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    const real = require(at("helpers/voiceCarrier.js")).terminateNumber;
    require(at("helpers/voiceCarrier.js")).terminateNumber = async (id) => { if (id === "didww-abc") { world.voice.terminations.push(id); throw new Error("socket hang up"); } return real(id); };
    try {
        await nightly();
    } finally {
        require(at("helpers/voiceCarrier.js")).terminateNumber = real;
    }
    assert.deepEqual(world.archived.map((row) => row.did_number), ["+12055550122"]);
    assert.deepEqual(world.numbers.map((row) => row.uuid), ["d-voice"]);
});

/* =============================================================================
 * A company whose database name cannot be found
 * ========================================================================== */

test("NEGATIVE CONTROL: a fax number is no longer skipped when its company's database name is missing - it is given back to Telnyx", async () => {
    start([faxRow()]);
    world.company.db_name = null;
    world.telnyx.held = [{ id: "3061122464919586658", phone_number: FAX, status: "active", connection_id: "conn-1" }];
    const lines = await nightly();
    assert.deepEqual(world.telnyx.deletes, ["3061122464919586658"], "found at Telnyx by its number and released by the id Telnyx gave");
    assert.deepEqual(world.archived.map((row) => row.did_number), [FAX]);
    assert.equal(about(lines, "NUMBER_RELEASE_NO_COMPANY_DATABASE number=+16145550100").length, 1, "and the missing name is said, once");
    assert.equal(about(lines, "skipping DID").length, 0);
    assert.deepEqual(world.voice.lookups, [], "the voice carrier does not hold a fax number");
});

test("a fax number whose company row is not there at all: Telnyx cannot be asked, the row is kept, and the line is the fax one", async () => {
    start([faxRow({ company_uuid: OTHER_COMPANY })]);
    world.telnyxDetails = { telnyx_api_key: "", telnyx_fax_connection_id: "" };
    const lines = await nightly();
    kept("d-fax");
    assert.equal(about(lines, "FAX_NUMBER_RELEASE_REFUSED number=+16145550100").length, 1);
});

test("a call number with no company database: archived if the carrier no longer has it", async () => {
    /* the row that has failed every night since 28 Sep 2026 */
    start([voiceRow({ did_number: "+12057321111" })]);
    world.company.db_name = null;
    const lines = await nightly();
    assert.deepEqual(world.archived.map((row) => row.did_number), ["+12057321111"]);
    assert.deepEqual(world.voice.terminations, []);
    assert.equal(about(lines, "NUMBER_RELEASE_NO_COMPANY_DATABASE number=+12057321111").length, 1);
});

test("NEGATIVE CONTROL: a call number with no company database that the carrier STILL holds is kept - it is not given up on missing information", async () => {
    start([voiceRow()]);
    world.company.db_name = null;
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    const lines = await nightly();
    kept();
    assert.deepEqual(world.voice.terminations, []);
    assert.match(about(lines, "VOICE_NUMBER_RELEASE_REFUSED")[0], /carrier_id=didww-abc reason=the company's database could not be found and the carrier still holds the number, so it was not given back/);
});

test("a record that cannot be written does not make a release that happened look as if it failed", async () => {
    start([voiceRow()]);
    world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
    world.carrierLogFails = new Error("Table 'wholesale_api_logs' is full");
    const lines = await nightly();
    assert.deepEqual(world.archived.map((row) => row.did_number), [VOICE]);
    assert.equal(about(lines, "VOICE_NUMBER_RELEASE_NOT_RECORDED number=12055550111").length, 1);
});

/* =============================================================================
 * A number routed to a call menu, and the row whose routing is cleared
 * ========================================================================== */

const MENU = JSON.stringify({ call_handling: { business_hours: { type: "IVR", value: "5000" }, closed_hours: { type: "IVR", value: "5001" } } });

test("NEGATIVE CONTROL: a number removed for a lapsed renewal, still routed to a call menu, whose company has no database is archived - it is not kept for ever on a statement that cannot run", async () => {
    /* a renewal lapse marks the row and leaves its routing and its person on it */
    start([voiceRow({ forward_call_actions: MENU, user_uuid: W.COLLEAGUE })]);
    world.company.db_name = null;
    const lines = await nightly();
    assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"], lines.join("\n"));
    assert.equal(world.numbers.length, 0);
    assert.deepEqual(world.menuUpdates, [], "no statement was sent to a database that is not there");
    assert.equal(about(lines, "NUMBER_RELEASE_MENU_NOT_UNLINKED number=+12055550111").length, 1);
    assert.equal(about(lines, "failed to archive/purge").length, 0);
    /* a fax line in the same state is given back to Telnyx and archived too */
    start([faxRow({ forward_call_actions: MENU })]);
    world.company.db_name = null;
    world.telnyx.held = [{ id: "3061122464919586658", phone_number: FAX, status: "active", connection_id: "conn-1" }];
    await nightly();
    assert.deepEqual([world.telnyx.deletes, world.archived.map((row) => row.uuid)], [["3061122464919586658"], ["d-fax"]]);
});

test("with the company's database there, the call menu is let go of the number as before", async () => {
    start([voiceRow({ forward_call_actions: MENU })]);
    const lines = await nightly();
    assert.deepEqual(world.menuUpdates, [{ database: world.company.db_name, menus: ["5000", "5001"] }]);
    assert.equal(about(lines, "NUMBER_RELEASE_MENU_NOT_UNLINKED").length, 0);
    assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"]);
});

test("the routing that is cleared is the routing of the row being released - found by its id, not by its number", async () => {
    const DIDNumber = require(at("models/DIDNumber.js")).default;
    const real = DIDNumber.findOne;
    const asked = [];
    DIDNumber.findOne = async (options) => { asked.push(options.where); return real(options); };
    try {
        start([voiceRow({ forward_call_actions: MENU }), faxRow({ forward_call_actions: MENU })]);
        world.telnyx.held = [{ id: "3061122464919586658", phone_number: FAX, status: "active", connection_id: "conn-1" }];
        await nightly();
        assert.deepEqual(asked, [{ uuid: "d-voice" }, { uuid: "d-fax" }]);
        assert.deepEqual(world.did.saved, ["d-voice", "d-fax"]);
    } finally {
        DIDNumber.findOne = real;
    }
});

/* =============================================================================
 * Numbers taken off a company whose plan lapsed long ago (releaseInactiveDID)
 * ========================================================================== */

test("NEGATIVE CONTROL: a lapsed company's numbers are taken off ITS account, row by row - another company's row of the same number is not touched", async () => {
    start([
        numberRow({ uuid: "theirs-same", did_number: VOICE, company_uuid: OTHER_COMPANY, deleted_at: null, user_uuid: W.STRANGER }),
        voiceRow({ uuid: "ours-live", deleted_at: null, user_uuid: ADMIN }),
    ]);
    const Company = require(at("models/Company.js")).default;
    const real = Company.findAll;
    Company.findAll = async () => [{ uuid: COMPANY, db_name: "mcm_test" }];
    try {
        assert.equal(await cron.releaseInactiveDID(), "Success");
    } finally {
        Company.findAll = real;
    }
    assert.deepEqual(world.forwardingReleases, [["mcm_test", VOICE, { uuid: "ours-live", company_uuid: COMPANY }]]);
    assert.ok(world.numbers.find((row) => row.uuid === "ours-live").deleted_at instanceof Date);
    assert.deepEqual([world.numbers.find((row) => row.uuid === "theirs-same").deleted_at, world.numbers.find((row) => row.uuid === "theirs-same").user_uuid], [null, W.STRANGER]);
});

/* =============================================================================
 * helpers/voiceCarrier itself: the two requests it makes
 * ========================================================================== */

const carrierWith = (http) => {
    /* The real helper, with a stand-in for the HTTP library and the carrier's
       address and headers as default-api holds them. */
    const axiosFile = require.resolve("axios", { paths: [W.DIST] });
    const saved = { axios: require.cache[axiosFile], helper: require.cache[realVoiceCarrierFile] };
    const mod = new Module(axiosFile);
    mod.filename = axiosFile; mod.loaded = true; mod.exports = Object.assign({}, http, { default: http });
    require.cache[axiosFile] = mod;
    stub("config/wwConfig.js", { DID_WW_URL: "https://carrier.invalid/v3/", DID_WW_KEY: "made-up-carrier-key-0123456789" });
    stub("helpers/didHelper.js", { WW_HEADER: { Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json", "Api-Key": "made-up-carrier-key-0123456789" } });
    delete require.cache[realVoiceCarrierFile];
    const carrier = require(realVoiceCarrierFile);
    return { carrier, restore: () => { require.cache[axiosFile] = saved.axios; require.cache[realVoiceCarrierFile] = saved.helper; } };
};

test("voiceCarrier.findNumber asks the carrier's list for the digits, and reads the answer the carrier really gives", async () => {
    const asked = [];
    /* the shape of the carrier's answer, as read from it on 2 Oct 2026 */
    const listed = { data: [{ id: "8a5f8b7e-0000-4000-8000-000000000001", type: "dids", attributes: { blocked: false, capacity_limit: 5, description: "x", terminated: false, awaiting_registration: false, created_at: "2026-09-11T10:54:44.000Z", billing_cycles_count: null, number: "12139953029", expires_at: "2026-10-11T10:55:00.372Z", channels_included_count: 0, dedicated_channels_count: 0 } }], meta: { total_records: 1, api_version: "2022-05-10" } };
    const { carrier, restore } = carrierWith({ get: async (url, options) => { asked.push([url, options.params, Object.keys(options.headers)]); return { status: 200, data: url.endsWith("dids") && options.params["filter[number]"] === "12139953029" ? listed : { data: [], meta: { total_records: 0 } } }; } });
    try {
        assert.deepEqual(await carrier.findNumber("+12139953029"), { listed: true, id: "8a5f8b7e-0000-4000-8000-000000000001", terminated: false, expiresAt: "2026-10-11T10:55:00.372Z" });
        assert.deepEqual(await carrier.findNumber("+12057321111"), { listed: false });
        assert.deepEqual(asked[0], ["https://carrier.invalid/v3/dids", { "filter[number]": "12139953029" }, ["Accept", "Content-Type", "Api-Key"]]);
        await assert.rejects(carrier.findNumber(""), /no number to look up/);
    } finally { restore(); }
});

test("voiceCarrier.terminateNumber sends the carrier's own request, for that one id", async () => {
    const sent = [];
    const { carrier, restore } = carrierWith({ patch: async (url, body, options) => { sent.push([url, body, Object.keys(options.headers)]); return { status: 200, data: {} }; } });
    try {
        await carrier.terminateNumber("8a5f8b7e-0000-4000-8000-000000000001");
        assert.deepEqual(sent, [["https://carrier.invalid/v3/dids/8a5f8b7e-0000-4000-8000-000000000001", { data: { type: "dids", id: "8a5f8b7e-0000-4000-8000-000000000001", attributes: { terminated: true } } }, ["Accept", "Content-Type", "Api-Key"]]]);
        await assert.rejects(carrier.terminateNumber(""), /no carrier id to release by/);
        await assert.rejects(carrier.terminateNumber(undefined), /no carrier id to release by/);
        assert.equal(sent.length, 1, "nothing is sent without an id");
    } finally { restore(); }
});

test("NEGATIVE CONTROL voiceCarrier: an error, an unreadable answer and a missing address are thrown - never 'not listed'", async () => {
    for (const answer of [{ status: 200, data: "<html>busy</html>" }, { status: 200, data: {} }, { status: 200, data: { data: null } }, { status: 200 }]) {
        const { carrier, restore } = carrierWith({ get: async () => answer });
        try { await assert.rejects(carrier.findNumber("+12139953029"), /could not be read/); } finally { restore(); }
    }
    const failing = carrierWith({ get: async () => { throw new Error("connect ECONNREFUSED"); } });
    try { await assert.rejects(failing.carrier.findNumber("+12139953029"), /ECONNREFUSED/); } finally { failing.restore(); }
    const { carrier, restore } = carrierWith({ get: async () => ({ status: 200, data: { data: [] } }), patch: async () => ({}) });
    try {
        stub("config/wwConfig.js", { DID_WW_URL: undefined });
        await assert.rejects(carrier.findNumber("+12139953029"), /address is not set/);
        await assert.rejects(carrier.terminateNumber("abc"), /address is not set/);
    } finally { restore(); }
});

/* =============================================================================
 * THE RULE (the product owner, 2 October 2026): a number that has been
 * released, or has expired, never goes back on sale.
 *
 * The platform's stock is the table did_inventory; "on sale" is a row there
 * that says `free` (or `held`, which becomes free again). A number a company
 * bought off the stock and then released stays `sold` to that company through
 * its 30 days, and when the carrier has let it go - tonight, or already, or
 * because it expired there - its row becomes `released`, for good.
 * ========================================================================== */

test("a number that has been released, or has expired, never goes back on sale", async () => {
    const ON_SALE = ["free", "held", "ordering"];
    const endings = [
        ["its 30 days are up and the carrier is told to let it go", () => { world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false }; }, "release", "released"],
        ["the carrier already has it down as terminated", () => { world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: true }; }, "release", "released"],
        ["it has expired: the carrier's account no longer has it", () => {}, "release", "released"],
        ["already terminated, with the release switched off", () => { world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: true }; }, undefined, "released"],
        ["expired, with the release switched off", () => {}, undefined, "released"],
        /* the carrier still rents it and the release is switched off: it waits, still sold to the company that released it */
        ["its 30 days are up and the release is switched off", () => { world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false }; }, undefined, "sold"],
    ];
    for (const [what, prepare, mode, status] of endings) {
        start([voiceRow()]);
        world.inventory["12055550111"] = OWN_SALE();
        prepare();
        await nightly({ VOICE_NUMBER_RELEASE_MODE: mode });
        const shelf = world.inventory["12055550111"];
        assert.equal(shelf.status, status, what);
        assert.equal(ON_SALE.includes(shelf.status), false, `${what}: not on sale`);
        if (status === "sold") assert.equal(shelf.company_uuid, COMPANY, `${what}: and to nobody else`);
    }
    /* released, and still inside its 30 days: nothing is written, it stays sold to the company that released it */
    start([voiceRow({ deleted_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000) })]);
    world.inventory["12055550111"] = OWN_SALE();
    await nightly();
    assert.deepEqual([world.inventory["12055550111"], world.inventoryWrites], [OWN_SALE(), []]);
    /* a second night changes nothing: `released` is where a row ends */
    start([voiceRow()]);
    world.inventory["12055550111"] = { status: "released", company_uuid: COMPANY, status_note: "given back to the carrier 2026-10-01, after its 30 days released" };
    await nightly();
    assert.equal(world.inventory["12055550111"].status, "released");

    /* THE WHOLE TREE: every statement that can put a stock row on sale. There
       are three, and none of them is reached by a release or by an expiry:
       two let go of a HOLD that was never a sale (somebody choosing a number
       who went away), and one puts back a number an order took a moment ago
       and then went on without - only for the company whose order it was,
       only when the claim itself took it, and only when no number row holds
       it (helpers/numbersRound3Store: putBackOnShelf; test/patched-stock).
       It used to be in helpers/didInventory, by the number alone - which put
       a number its company already HAD back on sale. A fourth statement would
       be a way back on sale, and fails this test. */
    const fs = require("node:fs");
    const path = require("node:path");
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
        "helpers/numbersRound3Store.js: to free where did_number = :number AND status = 'sold' AND company_uuid <=> :company AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus))",
    ]);
    assert.equal(/UPDATE did_inventory/.test(fs.readFileSync(at("helpers/didInventory.js"), "utf8").split("const returnToInventory")[1]), false, "the put-back no longer writes the stock by the number alone");
    /* and what the release itself writes is `released`, to the one row sold to the releasing company */
    const store = fs.readFileSync(at("helpers/numbersRound3Store.js"), "utf8");
    /* the store's three statements on the stock, in the order they are written in the file: a release, the
       put-back of what an order took, and a number row being written (which takes the number - to sold, never to on sale) */
    assert.deepEqual((store.match(/UPDATE did_inventory SET status = '\w+'/g) || []), ["UPDATE did_inventory SET status = 'released'", "UPDATE did_inventory SET status = 'free'", "UPDATE did_inventory SET status = 'sold'"]);
    assert.match(store, /WHERE did_number = :number AND status = 'sold' AND company_uuid = :company/);
});
