/* Whose number it is, and what releasing one does - on the patched default-api
 * files, loaded from a dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-numbers.test.cjs
 *
 * Three real files are driven here:
 *   controllers/DID/DidController.js        assign, unassign, forwarding, Undo, a person's numbers
 *   controllers/DID/DidwwController.js      DELETE /api/did/delete-did   (the portal's Release)
 *   controllers/DID/DidwwControllerOwn.js   DELETE /api/didw/delete-did  (the 30-day release)
 *
 * The stand-ins are in ./world3.cjs. In every "another company" test the row
 * that must not be touched is THERE, and matches everything about the request
 * except the company: the test is that the company is what stops it.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const W = require("./world3.cjs");
const { world, reset, res, at, catchErrors, numberRow, stub, asDefault, allLines, COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER } = W;

for (const rel of [
    "models/Site.js", "models/Role.js", "models/Country.js", "models/OmniChannel.js", "models/DeletedDIDNumber.js", "models/DeviceSecurityModel.js",
    "controllers/AuthController.js",
]) stub(rel, asDefault({}));
world.tenantCalls = [];
stub("services/TenantApiService.js", { TenantApiService: { callTenantApi: async (...args) => { world.tenantCalls.push(args); return {}; } } });
/* The voice carrier's old helpers: nothing in this round may reach them from a release. */
world.oldCarrier = [];
stub("helpers/didHelper.js", {
    WW_HEADER: {}, WW_HEADER2: {}, HTTP_AGENT: {},
    findDidNumber: async (number) => { world.oldCarrier.push(["find", number]); return "didww-id-1"; },
    releaseDidNumber: async (id) => { world.oldCarrier.push(["terminate", id]); return true; },
});
for (const rel of ["helpers/authHelper.js", "helpers/stunHelper.js", "helpers/DidwwHelper.js", "helpers/didInventory.js", "utils/logger.js"]) stub(rel, {});

/* ./world.cjs puts a stand-in where the fax controller looks this file up. Here
   it is the thing under test, so the real one is loaded. */
delete require.cache[require.resolve(at("controllers/DID/DidController.js"))];
const DidController = require(at("controllers/DID/DidController.js")).default;
const Release = require(at("controllers/DID/DidwwController.js")).default;
const CoolingOff = require(at("controllers/DID/DidwwControllerOwn.js")).default;
const numbers = new DidController();
const { deleteDIDNumber: release } = new Release();
const { deleteDIDNumber: coolingOff } = new CoolingOff();

const OURS_FREE = "+12125550150";      // ours, unassigned, no call handling
const OURS_HELD = "+12125550151";      // ours, the colleague's, with call handling
const THEIRS_FREE = "+13125550160";    // another company's, unassigned, no call handling
const THEIRS_HELD = "+13125550161";    // another company's, somebody's, with call handling
const NOBODYS = "+19995550000";        // on no account at all
const HANDLING = JSON.stringify({ call_handling: { business_hours: { type: "EXTENSION", value: 2001 } } });

const start = () => {
    reset();
    world.oldCarrier = []; world.tenantCalls = [];
    world.numbers = [
        numberRow({ uuid: "ours-free", did_number: OURS_FREE }),
        numberRow({ uuid: "ours-held", did_number: OURS_HELD, user_uuid: COLLEAGUE, forward_call_actions: HANDLING, settings: '{"a":1}' }),
        numberRow({ uuid: "theirs-free", did_number: THEIRS_FREE, company_uuid: OTHER_COMPANY, created_by: STRANGER }),
        numberRow({ uuid: "theirs-held", did_number: THEIRS_HELD, company_uuid: OTHER_COMPANY, created_by: STRANGER, user_uuid: STRANGER, forward_call_actions: HANDLING, settings: '{"b":2}' }),
    ];
    world.users[COLLEAGUE].caller_id = OURS_HELD;
    world.users[STRANGER].caller_id = THEIRS_HELD;
    /* voice numbers are at the voice carrier */
    for (const number of [OURS_FREE, OURS_HELD, THEIRS_FREE, THEIRS_HELD]) world.voice.numbers[number.slice(1)] = { id: `didww-${number.slice(-4)}`, terminated: false };
};
const row = (uuid) => world.numbers.find((r) => r.uuid === uuid);
const theirs = () => JSON.stringify([row("theirs-free"), row("theirs-held"), world.users[STRANGER]]);
const everything = () => JSON.stringify([world.numbers, world.users]);
const call = async (handler, request, auth = {}) => {
    const out = res();
    await catchErrors(handler)(Object.assign({ auth: Object.assign({ company_uuid: COMPANY, uuid: ADMIN, db_name: "mcm_test" }, auth), params: {}, body: {}, headers: {}, query: {} }, request), out);
    return out;
};
const answer = (out) => [out.statusCode, out.body];

/* =============================================================================
 * A1. assign-did
 * ========================================================================== */

test("assign-did: the company's own free number is given to its person exactly as before", async () => {
    start();
    const out = await call(numbers.assignDid, { params: { uuid: COLLEAGUE }, body: { did_number: OURS_FREE } });
    assert.deepEqual(answer(out), [200, { success: true, data: { message: "DID assigned successfully." } }]);
    const mine = row("ours-free");
    assert.deepEqual([mine.user_uuid, mine.type], [COLLEAGUE, "F"]);
    assert.equal(JSON.parse(mine.forward_call_actions).call_handling.business_hours.value, 1002);
});

test("NEGATIVE CONTROL assign-did: another company's free number is answered as a number that is not there, and is not touched", async () => {
    start();
    const before = theirs();
    const out = await call(numbers.assignDid, { params: { uuid: COLLEAGUE }, body: { did_number: THEIRS_FREE } });
    const missing = await call(numbers.assignDid, { params: { uuid: COLLEAGUE }, body: { did_number: NOBODYS } });
    assert.deepEqual(answer(out), [422, { success: false, message: "DID number is already assigned." }]);
    assert.deepEqual(answer(out), answer(missing), "another company's number and a missing number are answered identically");
    assert.equal(theirs(), before);
    assert.equal(world.users[COLLEAGUE].caller_id, OURS_HELD, "the person's caller ID did not become somebody else's number");
    /* the control: the row was there, free and unrouted - only the company stopped it */
    assert.deepEqual([row("theirs-free").user_uuid, row("theirs-free").forward_call_actions, row("theirs-free").deleted_at], [null, null, null]);
});

test("NEGATIVE CONTROL assign-did 're-assign': another company's number is not taken from whoever has it", async () => {
    start();
    const before = theirs();
    const out = await call(numbers.assignDid, { params: { uuid: COLLEAGUE }, body: { did_number: THEIRS_HELD, type: "re-assign" } });
    const missing = await call(numbers.assignDid, { params: { uuid: COLLEAGUE }, body: { did_number: NOBODYS, type: "re-assign" } });
    assert.deepEqual(answer(out), [422, { success: false, message: "DID Number does not found." }]);
    assert.deepEqual(answer(out), answer(missing));
    assert.equal(theirs(), before, "their number is still theirs, still assigned, and their person still has it as a caller ID");
});

test("assign-did 're-assign': the company's own number moves from one of its people to another, as before", async () => {
    start();
    const out = await call(numbers.assignDid, { params: { uuid: ADMIN }, body: { did_number: OURS_HELD, type: "re-assign" } });
    /* as before: re-assign takes the number off its person and leaves its call handling, so the assignment that follows finds it still routed */
    assert.deepEqual(answer(out), [422, { success: false, message: "DID number is already assigned." }]);
    assert.equal(row("ours-held").user_uuid, null, "it was taken off the colleague - this company's own number");
    assert.equal(world.users[COLLEAGUE].caller_id, null);
    assert.equal(world.users[STRANGER].caller_id, THEIRS_HELD);
});

/* =============================================================================
 * A1. remove-assign-did
 * ========================================================================== */

test("remove-assign-did: the company's own number is unassigned as before; another company's is not there", async () => {
    start();
    const mine = await call(numbers.removeAssignedDid, { body: { did_number: OURS_HELD } });
    assert.deepEqual(answer(mine), [200, { success: true, data: { message: "DID Unassigned Successfully." } }]);
    assert.deepEqual([row("ours-held").user_uuid, row("ours-held").forward_call_actions], [null, HANDLING]);
    assert.equal(world.users[COLLEAGUE].caller_id, null);
    const before = theirs();
    const other = await call(numbers.removeAssignedDid, { body: { did_number: THEIRS_HELD } });
    const missing = await call(numbers.removeAssignedDid, { body: { did_number: NOBODYS } });
    assert.deepEqual(answer(other), [422, { success: false, message: "DID Number does not found." }]);
    assert.deepEqual(answer(other), answer(missing));
    assert.equal(theirs(), before);
});

test("NEGATIVE CONTROL remove-assign-did: somebody in another company with the same caller ID keeps it", async () => {
    start();
    /* the same number text as a caller ID on the other side, and on nobody on ours - it happens with a
       cloned or re-used number. The lookup by caller ID alone found THEIR person and cleared it. */
    world.users[COLLEAGUE].caller_id = null;
    world.users[STRANGER].caller_id = OURS_HELD;
    const out = await call(numbers.removeAssignedDid, { body: { did_number: OURS_HELD } });
    assert.equal(out.statusCode, 200);
    assert.equal(row("ours-held").user_uuid, null, "ours is unassigned");
    assert.equal(world.users[STRANGER].caller_id, OURS_HELD, "the other company's person was not read or changed");
    assert.deepEqual(world.userUpdates, [], "no person was written to at all");
});

/* =============================================================================
 * A1. remove-forward-call-actions and call-forwarding (a row id)
 * ========================================================================== */

test("remove-forward-call-actions: the company's own number loses its call handling, as before", async () => {
    start();
    const out = await call(numbers.removeForwardCallAction, { body: { uuid: "ours-held" } });
    assert.deepEqual(answer(out), [200, { success: true, data: { message: "Call forwarding action removed Successfully." } }]);
    assert.equal(row("ours-held").forward_call_actions, null);
    assert.equal(world.users[COLLEAGUE].caller_id, null);
});

test("NEGATIVE CONTROL remove-forward-call-actions: another company's number, named by its id, is not there and keeps its call handling", async () => {
    start();
    const before = theirs();
    const out = await call(numbers.removeForwardCallAction, { body: { uuid: "theirs-held" } });
    const missing = await call(numbers.removeForwardCallAction, { body: { uuid: "no-such-id" } });
    assert.deepEqual(answer(out), [422, { success: false, message: "DID number not found." }]);
    assert.deepEqual(answer(out), answer(missing));
    assert.equal(theirs(), before);
    assert.deepEqual(world.tenantCalls, []);
});

test("NEGATIVE CONTROL: clearing our number's call handling does not clear another company's caller IDs", async () => {
    start();
    world.users[STRANGER].caller_id = OURS_HELD;
    await call(numbers.removeForwardCallAction, { body: { uuid: "ours-held" } });
    await call(numbers.callForwarding, { body: { uuid: "ours-free", forward_call_actions: { call_handling: { business_hours: { type: "EXTENSION", value: 1001 } } } } });
    assert.equal(world.users[STRANGER].caller_id, OURS_HELD);
    for (const update of world.userUpdates) assert.equal(update.where.company_uuid, COMPANY, "every caller-ID statement names the caller's company");
});

test("call-forwarding: the company's own number takes the call handling, as before", async () => {
    start();
    const actions = { call_handling: { business_hours: { type: "EXTENSION", value: 1001 } }, did_info: { site: "site-1" } };
    const out = await call(numbers.callForwarding, { body: { uuid: "ours-held", forward_call_actions: actions } });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.message, "Call forwarding updated successfully");
    assert.deepEqual([JSON.parse(row("ours-held").forward_call_actions), row("ours-held").site_uuid], [actions, "site-1"]);
});

test("NEGATIVE CONTROL call-forwarding: another company's number, named by its id, is not there and is not rewritten", async () => {
    start();
    const before = theirs();
    const body = { uuid: "theirs-held", forward_call_actions: { call_handling: { business_hours: { type: "EXTENSION", value: 1001 } } } };
    const out = await call(numbers.callForwarding, { body });
    const missing = await call(numbers.callForwarding, { body: Object.assign({}, body, { uuid: "no-such-id" }) });
    assert.deepEqual(answer(out), [422, { success: false, message: "DID number not found." }]);
    assert.deepEqual(answer(out), answer(missing));
    assert.equal(theirs(), before);
    assert.deepEqual(world.did.bulkUpdates, [], "no statement was sent at all");
});

/* =============================================================================
 * A1. release-forwarding (which takes the number off its account)
 * ========================================================================== */

test("release-forwarding: the company's own number goes through exactly as before", async () => {
    start();
    const out = await call(numbers.releaseDid, { params: { did_number: OURS_HELD } });
    assert.deepEqual(answer(out), [200, { success: true, data: { message: "DID Released Successfully." } }]);
    assert.deepEqual(world.forwardingReleases, [["mcm_test", OURS_HELD]]);
});

test("NEGATIVE CONTROL release-forwarding: another company's number is not there, and is not taken off its account", async () => {
    start();
    const before = theirs();
    const out = await call(numbers.releaseDid, { params: { did_number: THEIRS_HELD } });
    const missing = await call(numbers.releaseDid, { params: { did_number: NOBODYS } });
    assert.deepEqual(answer(out), [422, { success: false, message: "DID number not found" }]);
    assert.deepEqual(answer(out), answer(missing));
    assert.equal(theirs(), before);
    assert.deepEqual(world.forwardingReleases, [], "the helper that finds a number by itself was never called");
    /* the company's own number written another way is answered as it always was: the helper matches the stored text */
    const digits = await call(numbers.releaseDid, { params: { did_number: OURS_HELD.slice(1) } });
    assert.deepEqual(answer(digits), [422, { success: false, message: "DID number not found" }]);
});

/* =============================================================================
 * A1. the handlers that were already inside the caller's company
 * ========================================================================== */

test("set-default-did, assign-to-ivr and rename were already the caller's own: another company's number is not there", async () => {
    start();
    assert.deepEqual(answer(await call(numbers.setDefaultDid, { body: { did_number: THEIRS_HELD } })), [422, { success: false, message: "DID number not found." }]);
    assert.deepEqual(answer(await call(numbers.assignToIvr, { body: { did_number: THEIRS_FREE, ivr_value: "5000", ivr_name: "Menu" } })), [422, { success: false, message: "DID Number is already assigned." }]);
    assert.deepEqual(answer(await call(numbers.update, { params: { uuid: "theirs-free" }, body: { did_name: "Mine now" } })), [422, { success: false, message: "Number not found." }]);
    assert.equal(row("theirs-free").did_name, "Main");
});

/* =============================================================================
 * A2. Release - both routes - leaves ONE state
 * ========================================================================== */

const RELEASED = "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.";

for (const [name, handler] of [["DELETE /api/did/delete-did (the portal's Release)", release], ["DELETE /api/didw/delete-did (the 30-day release)", coolingOff]]) {
    test(`${name}: a call number stored with a "+" is marked - asked for with or without the "+"`, async () => {
        for (const asked of [OURS_HELD, OURS_HELD.slice(1), "1 (212) 555-0151"]) {
            start();
            const out = await call(handler, { params: { did_number: asked } });
            assert.deepEqual(answer(out), [200, { success: true, data: { message: RELEASED } }], asked);
            const mine = row("ours-held");
            assert.ok(mine.deleted_at instanceof Date, `${asked}: the row is marked`);
            assert.deepEqual([mine.user_uuid, mine.forward_call_actions, mine.settings], [null, null, null], "out of service: nobody's, unrouted");
            assert.equal(world.users[COLLEAGUE].caller_id, null, "and nobody's caller ID");
            assert.deepEqual(world.did.bulkUpdates.map((update) => update.where), [{ uuid: "ours-held", company_uuid: COMPANY }], "one statement, by the row's id, on the caller's account");
        }
    });

    test(`${name}: a number stored WITHOUT a "+" is marked too`, async () => {
        start();
        row("ours-held").did_number = OURS_HELD.slice(1);
        world.users[COLLEAGUE].caller_id = OURS_HELD.slice(1);
        const out = await call(handler, { params: { did_number: OURS_HELD } });
        assert.equal(out.statusCode, 200);
        assert.ok(row("ours-held").deleted_at instanceof Date);
        assert.equal(world.users[COLLEAGUE].caller_id, null);
    });

    test(`${name}: no carrier is called at Release - the nightly job is the one place a number leaves its carrier`, async () => {
        start();
        await call(handler, { params: { did_number: OURS_HELD } });
        assert.deepEqual(world.oldCarrier, [], "the voice carrier's terminate-at-once helpers were not reached");
        assert.deepEqual([world.voice.lookups, world.voice.terminations, world.telnyx.lookups, world.telnyx.deletes], [[], [], [], []]);
    });

    test(`NEGATIVE CONTROL ${name}: another company's number is 404, and nothing at all changes`, async () => {
        start();
        const before = everything();
        const out = await call(handler, { params: { did_number: THEIRS_HELD } });
        const missing = await call(handler, { params: { did_number: NOBODYS } });
        assert.deepEqual(answer(out), [404, { success: false, message: "That number is not on this account." }]);
        assert.deepEqual(answer(out), answer(missing));
        assert.equal(everything(), before);
        assert.deepEqual([world.did.bulkUpdates, world.userUpdates, world.oldCarrier], [[], [], []]);
    });

    test(`NEGATIVE CONTROL ${name}: releasing ours does not mark another company's row that holds the same digits, nor clear its caller IDs`, async () => {
        start();
        /* the same number as bare digits on another account: what the old statement (where did_number = digits) would have marked */
        world.numbers.push(numberRow({ uuid: "theirs-same-digits", did_number: OURS_HELD.slice(1), company_uuid: OTHER_COMPANY, user_uuid: STRANGER, forward_call_actions: HANDLING }));
        world.users[STRANGER].caller_id = OURS_HELD.slice(1);
        const out = await call(handler, { params: { did_number: OURS_HELD.slice(1) } });
        assert.equal(out.statusCode, 200);
        assert.ok(row("ours-held").deleted_at instanceof Date, "ours is released");
        assert.deepEqual([row("theirs-same-digits").deleted_at, row("theirs-same-digits").user_uuid, row("theirs-same-digits").forward_call_actions], [null, STRANGER, HANDLING]);
        assert.equal(world.users[STRANGER].caller_id, OURS_HELD.slice(1));
    });

    test(`${name}: a number already released answers 404 the second time`, async () => {
        start();
        assert.equal((await call(handler, { params: { did_number: OURS_HELD } })).statusCode, 200);
        assert.equal((await call(handler, { params: { did_number: OURS_HELD } })).statusCode, 404);
    });
}

test("a released call number shows in Numbers > Released with its 30 days", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    const out = await call(numbers.pendingRelease, {});
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body.data.result.rows.map((r) => [r.uuid, r.did_number, r.days_left]), [["ours-held", OURS_HELD, 30]]);
    assert.equal(out.body.data.result.cooling_off_days, 30);
});

/* =============================================================================
 * A2. Undo never brings back a number its carrier no longer has
 * ========================================================================== */

const undo = (uuid, auth) => call(numbers.undoRelease, { params: { uuid } }, auth);

test("Undo: a call number the voice carrier still has comes back, unassigned and unrouted", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    const out = await undo("ours-held");
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.match(out.body.data.message, /^\+12125550151 is back on the account\./);
    assert.deepEqual([row("ours-held").deleted_at, row("ours-held").user_uuid, row("ours-held").forward_call_actions], [null, null, null]);
    assert.deepEqual(world.voice.lookups, ["12125550151"], "the carrier was asked - a read");
    assert.deepEqual(world.voice.terminations, []);
});

test("NEGATIVE CONTROL Undo: a number the voice carrier no longer lists is NOT brought back", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    delete world.voice.numbers["12125550151"];
    const out = await undo("ours-held");
    assert.deepEqual(answer(out), [409, { success: false, message: "The carrier no longer has this number, so it cannot be brought back." }]);
    assert.ok(row("ours-held").deleted_at instanceof Date, "the row stays released");
});

test("NEGATIVE CONTROL Undo: a number the carrier has been told to let go is NOT brought back, though it is still listed", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    world.voice.numbers["12125550151"].terminated = true;
    const out = await undo("ours-held");
    assert.equal(out.statusCode, 409);
    assert.ok(row("ours-held").deleted_at instanceof Date);
});

test("NEGATIVE CONTROL Undo: if the carrier cannot be asked, nothing is changed and the person is told to try again", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    world.voice.lookupFails = Object.assign(new Error("connect ETIMEDOUT 46.19.209.14:443"), { config: { headers: { "Api-Key": "made-up-carrier-key-0123456789" } } });
    let out;
    const lines = await allLines(async () => { out = await undo("ours-held"); });
    assert.deepEqual(answer(out), [503, { success: false, message: "This number could not be checked with the carrier just now, so it was not brought back. Nothing was changed. Please try again in a moment." }]);
    assert.ok(row("ours-held").deleted_at instanceof Date);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^NUMBER_UNDO_UNCHECKED number=\+12125550151 company=c0000000-0000-4000-8000-000000000001 reason=connect ETIMEDOUT/);
    assert.equal(lines[0].includes("made-up-carrier-key"), false, "the carrier's key is not in the line");
});

test("Undo: a fax line is asked of Telnyx - listed comes back, not listed does not", async () => {
    start();
    world.numbers.push(numberRow({ uuid: "ours-fax", did_number: "+16145550100", is_fax_enabled: true, user_uuid: ADMIN, did_id: "order-line-id" }));
    world.telnyx.held = [{ id: "3061122464919586658", phone_number: "+16145550100", status: "active", connection_id: "conn-1" }];
    await call(release, { params: { did_number: "+16145550100" } });
    assert.equal((await undo("ours-fax")).statusCode, 200);
    assert.deepEqual([row("ours-fax").deleted_at, row("ours-fax").is_fax_enabled, row("ours-fax").user_uuid], [null, true, null]);
    assert.deepEqual(world.voice.lookups, [], "a fax line is not asked of the voice carrier");
    /* released again, and this time Telnyx no longer has it */
    await call(release, { params: { did_number: "+16145550100" } });
    world.telnyx.held = [];
    const out = await undo("ours-fax");
    assert.equal(out.statusCode, 409);
    assert.ok(row("ours-fax").deleted_at instanceof Date);
    assert.deepEqual(world.telnyx.deletes, [], "asking is all that was done at Telnyx");
});

test("Undo: another company's release, an id that is not there, and one whose 30 days are over are 404 - and no carrier is asked", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    assert.equal((await undo("ours-held", { company_uuid: OTHER_COMPANY, uuid: STRANGER })).statusCode, 404);
    assert.equal((await undo("no-such-id")).statusCode, 404);
    row("ours-held").deleted_at = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    assert.equal((await undo("ours-held")).statusCode, 404);
    assert.deepEqual(world.voice.lookups, []);
    assert.ok(row("ours-held").deleted_at instanceof Date);
});

const REUSED = [409, { success: false, message: "This number has been given out again, or returned to stock, since it was released, so it cannot be brought back." }];

test("NEGATIVE CONTROL Undo: a number that is on an account again is not brought back - in so many words, and the carrier is not asked", async () => {
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    /* given to somebody since: ours again, or another company's, stored either way */
    for (const again of [{ company_uuid: COMPANY, did_number: OURS_HELD }, { company_uuid: OTHER_COMPANY, did_number: OURS_HELD.slice(1) }]) {
        world.numbers = world.numbers.filter((r) => r.uuid !== "again");
        world.numbers.push(numberRow(Object.assign({ uuid: "again", user_uuid: STRANGER }, again)));
        world.voice.lookups = [];
        assert.deepEqual(answer(await undo("ours-held")), REUSED);
        assert.ok(row("ours-held").deleted_at instanceof Date, "the row stays released");
        assert.deepEqual(world.voice.lookups, []);
        assert.equal(row("again").deleted_at, null, "and the row in use is not touched");
    }
});

test("NEGATIVE CONTROL Undo: a number that has gone back into the platform's stock is not brought back - it could be sold twice", async () => {
    for (const status of ["free", "held", "sold"]) {
        start();
        await call(release, { params: { did_number: OURS_HELD } });
        world.inventory["12125550151"] = status;
        assert.deepEqual(answer(await undo("ours-held")), REUSED, status);
        assert.ok(row("ours-held").deleted_at instanceof Date);
    }
    /* and if the stock cannot be read, nothing is brought back either */
    start();
    await call(release, { params: { did_number: OURS_HELD } });
    world.inventoryFails = new Error("Lost connection to MySQL server");
    let out;
    await allLines(async () => { out = await undo("ours-held"); });
    assert.equal(out.statusCode, 503);
    assert.ok(row("ours-held").deleted_at instanceof Date);
});

test("Undo of the LATEST release of a number is not held back by an older release of the same number", async () => {
    start();
    world.numbers.push(numberRow({ uuid: "older-release", did_number: OURS_HELD, deleted_at: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000) }));
    await call(release, { params: { did_number: OURS_HELD } });
    assert.equal((await undo("ours-held")).statusCode, 200);
    /* but the older one cannot come back once a later holder exists */
    assert.deepEqual(answer(await undo("older-release")), REUSED);
});

/* =============================================================================
 * F1. A person's numbers say which are fax lines
 * ========================================================================== */

test("user-assigned: each number says whether it is a fax line, and only the caller's company's are listed", async () => {
    start();
    const model = require(at("models/DIDNumber.js")).default;
    const real = model.findAndCountAll;
    const asked = [];
    model.findAndCountAll = async (options) => { asked.push(options); return real(options); };
    try {
        await call(numbers.getUserAssignedDid, { body: { user_uuid: COLLEAGUE } });
    } finally {
        model.findAndCountAll = real;
    }
    assert.deepEqual(asked[0].attributes, ["uuid", "did_number", "did_country", "is_fax_enabled"]);
    assert.deepEqual(asked[0].where, { company_uuid: COMPANY, user_uuid: COLLEAGUE });
});

test("the people screens' numbers carry is_fax_enabled as well", () => {
    const src = require("node:fs").readFileSync(at("controllers/UserController.js"), "utf8");
    assert.equal((src.match(/"forward_call_actions",\n(?:\s*\/\*[\s\S]*?\*\/\n)*\s*"is_fax_enabled",/g) || []).length, 2, "the person's own numbers, and the people list");
});
