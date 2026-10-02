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
stub("models/DeletedDIDNumber.js", asDefault({ findOne: async () => null, create: async (row) => { world.archived.push(row); return row; } }));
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

test("NEGATIVE CONTROL: a number back in the platform's own stock is NOT terminated, whatever its state there", async () => {
    for (const status of ["free", "sold", "held", "ordering"]) {
        start([voiceRow()]);
        world.voice.numbers["12055550111"] = { id: "didww-abc", terminated: false };
        world.inventory["12055550111"] = status;
        const lines = await nightly();
        assert.deepEqual([world.voice.lookups, world.voice.terminations], [[], []], status);
        assert.deepEqual(world.archived.map((row) => row.uuid), ["d-voice"], status);
        assert.match(about(lines, "NUMBER_RELEASE_SUPERSEDED")[0], new RegExp(`in the platform's own stock \\(${status}\\)`));
    }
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
