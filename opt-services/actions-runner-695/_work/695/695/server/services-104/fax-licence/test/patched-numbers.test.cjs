/* The patched number controller, loaded from a dist/ tree: the general "assign
 * this number to a person" action (POST /api/did/assign-did/:uuid) refuses a
 * fax line, before anything is changed.
 *
 *   FAX_LICENCE_DIST=/path/to/dist node --test test/patched-numbers.test.cjs
 *
 * The stand-ins are in ./world.cjs. The controller pulls in most of the
 * application; what the two handlers under test do not use is an empty
 * stand-in.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const W = require("./world.cjs");
const { world, reset, res, at, catchErrors, lineRowOf, stub, asDefault, COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER, FAX_LINE } = W;

for (const rel of [
    "models/Site.js", "models/Role.js", "models/Country.js", "models/OmniChannel.js", "models/DeletedDIDNumber.js", "models/DeviceSecurityModel.js",
    "controllers/AuthController.js", "controllers/DID/DidwwControllerOwn.js",
]) stub(rel, asDefault({}));
for (const rel of [
    "helpers/didHelper.js", "helpers/authHelper.js", "helpers/stunHelper.js", "helpers/DidwwHelper.js",
    "controllers/SmsController.js", "services/TenantApiService.js", "validators/DIDValidator.js",
]) stub(rel, {});

/* ./world.cjs puts a stand-in where the fax controller looks this file up.
   Here it is the thing under test, so the real one is loaded. */
delete require.cache[require.resolve(at("controllers/DID/DidController.js"))];
const DidController = require(at("controllers/DID/DidController.js")).default;
const numbers = new DidController();

const VOICE = "+12125550150";
const assignDid = async (personUuid, body, auth = {}) => {
    const out = res();
    await catchErrors(numbers.assignDid)({ auth: Object.assign({ company_uuid: COMPANY, uuid: ADMIN }, auth), params: { uuid: personUuid }, body, headers: {} }, out);
    return out;
};
const numbersWorld = () => {
    reset();
    world.users[COLLEAGUE].extension = "1002";
    world.numbers = [
        lineRowOf({ uuid: "did-fax", did_number: FAX_LINE, user_uuid: ADMIN, owner_type: "person", owner_uuid: ADMIN }),
        lineRowOf({ uuid: "did-fax-free", did_number: "+12125550160", user_uuid: null }),          // e.g. restored from Undo
        lineRowOf({ uuid: "did-voice", did_number: VOICE, is_fax_enabled: false, user_uuid: null, type: "P" }),
        lineRowOf({ uuid: "did-their-fax", did_number: "+12125550170", company_uuid: OTHER_COMPANY, user_uuid: null }),
    ];
};
const untouched = (row, was) => assert.deepEqual(
    [row.user_uuid, row.forward_call_actions, row.type, row.owner_type, row.owner_uuid],
    [was.user_uuid, was.forward_call_actions, was.type, was.owner_type, was.owner_uuid]);

test("assign-did: a fax line is refused with the sentence that says where it IS assigned, and nothing is changed", async () => {
    for (const [number, index] of [[FAX_LINE, 0], ["+12125550160", 1]]) {
        numbersWorld();
        const was = Object.assign({}, world.numbers[index]);
        const out = await assignDid(COLLEAGUE, { did_number: number });
        assert.deepEqual([out.statusCode, out.body], [422, { success: false, message: "A fax line is assigned from its own action, not as a call number." }], number);
        untouched(world.numbers[index], was);
        assert.deepEqual(world.did.bulkUpdates, [], "no number row was written");
        assert.equal(world.users[COLLEAGUE].caller_id, undefined, "nobody's outgoing caller ID became a fax number");
    }
});

test("assign-did: 're-assign' on a fax line is refused BEFORE it takes the line from whoever has it", async () => {
    numbersWorld();
    world.users[ADMIN].caller_id = FAX_LINE;        // what the old damage looked like
    const was = Object.assign({}, world.numbers[0]);
    const out = await assignDid(COLLEAGUE, { did_number: FAX_LINE, type: "re-assign" });
    assert.deepEqual([out.statusCode, out.body.message], [422, "A fax line is assigned from its own action, not as a call number."]);
    untouched(world.numbers[0], was);
    assert.deepEqual(world.did.bulkUpdates, []);
    assert.equal(world.users[ADMIN].caller_id, FAX_LINE, "and nobody's caller ID was rewritten on the way");
});

test("assign-did: what it does to a number that is NOT a fax line - the reason a fax line must not go through it", async () => {
    numbersWorld();
    const out = await assignDid(COLLEAGUE, { did_number: VOICE });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.message, "DID assigned successfully.");
    const voice = world.numbers[2];
    assert.equal(voice.user_uuid, COLLEAGUE);
    assert.equal(voice.type, "F", "marked as included with the plan");
    assert.equal(JSON.parse(voice.forward_call_actions).call_handling.business_hours.value, "1002", "call handling that rings the person's extension");
    assert.equal(world.users[COLLEAGUE].caller_id, VOICE, "and it became their outgoing caller ID");
    /* a voice number goes on exactly as before: this patch changed nothing for it */
    assert.equal(world.did.bulkUpdates.length, 1);
});

test("assign-did: another company's fax line is answered as a number that is not there, and is not touched", async () => {
    numbersWorld();
    const was = Object.assign({}, world.numbers[3]);
    const out = await assignDid(COLLEAGUE, { did_number: "+12125550170" });
    assert.deepEqual([out.statusCode, out.body.message], [422, "DID number is already assigned."], "what a number that does not exist is answered");
    const missing = await assignDid(COLLEAGUE, { did_number: "+12125550199" });
    assert.deepEqual([missing.statusCode, missing.body.message], [out.statusCode, out.body.message]);
    untouched(world.numbers[3], was);
    /* and with re-assign, as a number that is not there is answered with re-assign */
    numbersWorld();
    const forced = await assignDid(COLLEAGUE, { did_number: "+12125550170", type: "re-assign" });
    const forcedMissing = await assignDid(COLLEAGUE, { did_number: "+12125550199", type: "re-assign" });
    assert.deepEqual([forced.statusCode, forced.body.message], [forcedMissing.statusCode, forcedMissing.body.message]);
    assert.equal(forced.body.message, "DID Number does not found.");
    untouched(world.numbers[3], was);
    assert.deepEqual(world.did.bulkUpdates, []);
});

test("assign-did: the checks that came first still come first", async () => {
    numbersWorld();
    const nobody = await assignDid("u-nobody", { did_number: FAX_LINE });
    assert.equal(nobody.body.message, "User not found.");
    const outsider = await assignDid(STRANGER, { did_number: FAX_LINE });
    assert.equal(outsider.body.message, "User not found.");
    assert.deepEqual(world.did.bulkUpdates, []);
});

test("remove-assign-did is left as it was: on a fax line it clears who the line is for, and nothing else", async () => {
    /* It does not share assign-did's damage - no call handling, no type, no
       caller ID given - so it is not refused. It is the same end state as
       POST /api/fax/reassign-line with null. */
    numbersWorld();
    const out = res();
    await catchErrors(numbers.removeAssignedDid)({ auth: { company_uuid: COMPANY, uuid: ADMIN }, body: { did_number: FAX_LINE }, headers: {} }, out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.deepEqual(world.did.bulkUpdates.map((entry) => entry.values), [{ user_uuid: null }]);
    assert.deepEqual([world.numbers[0].user_uuid, world.numbers[0].forward_call_actions, world.numbers[0].type], [null, null, "P"]);
    const src = require("node:fs").readFileSync(at("controllers/DID/DidController.js"), "utf8");
    const handler = src.slice(src.indexOf("    removeAssignedDid(req, res) {"), src.indexOf("    removeForwardCallAction(req, res) {"));
    assert.equal(handler.includes("MCM_FAX_LICENCE_V1"), false);
});
