/* Releasing a number, on the patched default-api files, loaded from a dist/ tree.
 *
 *   FAX_SETTLEMENT_DIST=/path/to/dist node --test test/patched-release.test.cjs
 *
 * Three real files from the tree are driven here:
 *   controllers/DID/DidwwController.js      DELETE /api/did/delete-did   (the portal's Release)
 *   controllers/DID/DidwwControllerOwn.js   DELETE /api/didw/delete-did  (the 30-day release)
 *   controllers/DID/DidController.js        pending-release and undo-release, unpatched -
 *                                           so that what Release leaves behind is checked
 *                                           against the code that lists and restores it
 *
 * did_numbers is a small table in memory that answers the handful of `where`
 * shapes those files use. It also does the two things the real table does on
 * its own: the owner columns (the model's hook, using the tree's own
 * lib/numberOwner) and one live row per number (uq_did_numbers_active_number).
 * The voice carrier and Telnyx are stand-ins that only record being called.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");

const DIST = process.env.FAX_SETTLEMENT_DIST;
assert.ok(DIST, "set FAX_SETTLEMENT_DIST to a patched dist directory");
const at = (rel) => path.join(DIST, rel);

const stub = (rel, exports) => {
    const filename = require.resolve(at(rel));
    const mod = new Module(filename);
    mod.filename = filename;
    mod.loaded = true;
    mod.exports = exports;
    require.cache[filename] = mod;
};
const asDefault = (value) => ({ __esModule: true, default: value });
const { Op } = require(require.resolve("sequelize", { paths: [DIST] }));
const { ownerForUpdate } = require(at("lib/numberOwner.js"));

/* --- the world ---------------------------------------------------------------- */
const OURS = "c0000000-0000-4000-8000-000000000001";
const THEIRS = "c0000000-0000-4000-8000-000000000002";
const ADMIN = "u0000000-0000-4000-8000-00000000000a";
const FAX_USER = "u0000000-0000-4000-8000-00000000000b";

const world = {};
const reset = () => {
    world.rows = [
        { uuid: "d-fax", company_uuid: OURS, did_number: "+16145550100", did_name: "Fax DID", did_type: "L", did_country: "United States", is_fax_enabled: true, did_id: "1293384261075731499", user_uuid: FAX_USER, forward_call_actions: null, settings: '{"a":1}', owner_type: "person", owner_uuid: FAX_USER, deleted_at: null },
        { uuid: "d-voice", company_uuid: OURS, did_number: "12055550111", did_name: "Main", did_type: "L", did_country: "US", is_fax_enabled: false, did_id: null, user_uuid: ADMIN, forward_call_actions: '{"call_handling":{}}', settings: '{"b":2}', owner_type: "person", owner_uuid: ADMIN, deleted_at: null },
        { uuid: "d-voice-plus", company_uuid: OURS, did_number: "+12055550122", did_name: "Second", did_type: "L", did_country: "US", is_fax_enabled: false, did_id: null, user_uuid: null, forward_call_actions: null, settings: null, owner_type: "none", owner_uuid: null, deleted_at: null },
        { uuid: "d-theirs", company_uuid: THEIRS, did_number: "+13125550133", did_name: "Theirs", did_type: "L", did_country: "US", is_fax_enabled: false, did_id: null, user_uuid: "u-theirs", forward_call_actions: '{"call_handling":{}}', settings: null, owner_type: "person", owner_uuid: "u-theirs", deleted_at: null },
        { uuid: "d-theirs-fax", company_uuid: THEIRS, did_number: "+13125550144", did_name: "Their fax", did_type: "L", did_country: "US", is_fax_enabled: true, did_id: "tel-theirs", user_uuid: "u-theirs", forward_call_actions: null, settings: null, owner_type: "person", owner_uuid: "u-theirs", deleted_at: null },
    ];
    world.users = [
        { uuid: ADMIN, company_uuid: OURS, caller_id: "12055550111" },
        { uuid: FAX_USER, company_uuid: OURS, caller_id: "+16145550100" },
        { uuid: "u-theirs", company_uuid: THEIRS, caller_id: "+16145550100" },
    ];
    world.numberUpdates = []; world.userUpdates = [];
    world.voice = { lookups: [], terminated: [], id: "didww-id-1", refuses: null };
    world.telnyx = [];
};
const row = (uuid) => world.rows.find((r) => r.uuid === uuid);
const snapshot = () => JSON.stringify([world.rows, world.users]);

/* The `where` shapes the files under test use: a value, a list (IN), null, and
   for deleted_at { [Op.not]: null, [Op.gt]: date }. Anything else is a mistake
   in this stand-in and says so. */
const fits = (value, wanted) => {
    if (wanted === null) return value === null || value === undefined;
    if (Array.isArray(wanted)) return wanted.includes(value);
    if (wanted instanceof Date) return value instanceof Date && value.getTime() === wanted.getTime();
    if (typeof wanted === "object") {
        return Reflect.ownKeys(wanted).every((op) => {
            if (op === Op.not) return wanted[op] === null ? value !== null && value !== undefined : value !== wanted[op];
            if (op === Op.gt) return value !== null && value !== undefined && new Date(value) > wanted[op];
            throw new Error(`the did_numbers stand-in does not know the operator ${String(op)}`);
        });
    }
    return value === wanted;
};
const select = (rows, { where = {}, paranoid } = {}, deletedColumn = "deleted_at") => rows.filter((r) => {
    if (paranoid !== false && deletedColumn && r[deletedColumn] !== null && r[deletedColumn] !== undefined) return false;
    return Reflect.ownKeys(where).every((column) => {
        if (typeof column === "symbol") throw new Error("the did_numbers stand-in does not know a top-level operator");
        return fits(r[column], where[column]);
    });
});

stub("models/DIDNumber.js", asDefault({
    findOne: async (options) => select(world.rows, options)[0] || null,
    findAll: async (options) => select(world.rows, options),
    update: async (values, options) => {
        world.numberUpdates.push({ values: { ...values }, where: options.where });
        /* the model's beforeBulkUpdate hook */
        const written = { ...values, ...(ownerForUpdate(values) || {}) };
        const hit = select(world.rows, options);
        for (const r of hit) {
            const live = (Object.prototype.hasOwnProperty.call(written, "deleted_at") ? written.deleted_at : r.deleted_at) === null;
            /* uq_did_numbers_active_number: one live row per number */
            if (live && world.rows.some((other) => other !== r && other.deleted_at === null && other.did_number === r.did_number)) {
                throw Object.assign(new Error("Validation error"), { name: "SequelizeUniqueConstraintError" });
            }
            Object.assign(r, written);
        }
        return [hit.length];
    },
}));
stub("models/User.js", asDefault({
    update: async (values, options) => {
        world.userUpdates.push({ values: { ...values }, where: options.where });
        const hit = select(world.users, options, null);
        for (const u of hit) Object.assign(u, values);
        return [hit.length];
    },
    findOne: async () => null,
}));
stub("helpers/didHelper.js", {
    WW_HEADER: {}, WW_HEADER2: {}, HTTP_AGENT: {},
    findDidNumber: async (number) => { world.voice.lookups.push(number); return world.voice.id; },
    releaseDidNumber: async (id) => {
        world.voice.terminated.push(id);
        if (world.voice.refuses) return Promise.reject(world.voice.refuses);
        return true;
    },
});
stub("services/TelnyxService.js", {
    TelnyxService: new Proxy({}, { get: (_target, name) => async (...args) => { world.telnyx.push([String(name), ...args]); } }),
});
stub("controllers/BaseController.js", asDefault(class BaseController {
    /* the same two answers as the real one */
    sendSuccess(res, message = "Success", data = null, statusCode = 200) {
        const body = { success: true, data: { message } };
        if (data) body.data.result = data;
        return res.status(statusCode).json(body);
    }
    sendError(res, message, data = null, statusCode = 422) {
        const body = { success: false, message };
        if (data) body.data = data;
        return res.status(statusCode).json(body);
    }
}));
stub("config/database.js", { sequelize: { transaction: async (work) => (typeof work === "function" ? work({}) : {}), query: async () => [[], 0] } });
for (const rel of [
    "models/Company.js", "models/Country.js", "models/WholesaleApiLog.js", "models/Admin/DidCountryModel.js", "models/Site.js",
    "models/Plan.js", "models/Role.js", "models/Billing.js", "models/OmniChannel.js", "models/DeletedDIDNumber.js",
    "models/DeviceSecurityModel.js", "helpers/CommonHelper.js", "controllers/AuthController.js",
]) stub(rel, asDefault({}));
for (const rel of [
    "helpers/stripeHelper.js", "helpers/didInventory.js", "helpers/authHelper.js", "helpers/stunHelper.js", "helpers/DidwwHelper.js",
    "utils/commonUtils.js", "utils/logger.js", "utils/index.js", "utils/paginate.js", "validators/DIDValidator.js",
    "controllers/SmsController.js", "services/TenantApiService.js",
]) stub(rel, {});

/* THE THIRD ROUND (apply-numbers-round-3.sh) changes three things these tests
   pinned, on a tree that carries it:

     * Release on a call number no longer terminates it at the voice carrier
       at once: every number gets what a fax number gets here - out of service
       now, 30 days to bring it back, then given back by the nightly job
     * both handlers mark the row they found on the caller's account, by its
       id, instead of by its bare digits
     * Undo asks the number's carrier whether it still has the number first,
       and brings a fax line back only if a fax licence is spare for it
     * a call number's owner is told only what is true whichever way the
       nightly job is set: 30 days, and after that it cannot be brought back

   So on such a tree the three tests of the immediate voice release are
   skipped (what replaced them is tested in ../../numbers-round-3/test/), the
   30-day test checks the new statement, and the carriers Undo asks are
   stand-ins that answer "still here". On a tree without it nothing below is
   different from before. */
const ROUND3 = fs.existsSync(at("helpers/numbersRound3.js"));
const SUPERSEDED = ROUND3 ? "superseded by the third round: a call number is no longer terminated at Release (numbers-round-3/test/)" : false;
if (ROUND3) {
    stub("helpers/voiceCarrier.js", { settings: {}, findNumber: async () => ({ listed: true, id: "didww-id-1", terminated: false }), terminateNumber: async () => { throw new Error("nothing here releases at the voice carrier"); } });
    stub("helpers/faxCarrier.js", { settings: {}, findNumber: async () => ({ listed: true, id: "telnyx-number-id" }), deleteNumber: async () => { throw new Error("nothing here releases at Telnyx"); } });
    /* A licence is spare here; when one is not is tested where the rule is (numbers-round-3/test/patched-numbers). */
    stub("helpers/faxLicenceStore.js", { withLineLock: async (_company, work) => work(), capacityFor: async () => ({ held: 1, consumed: 0, spare: 1, continuing: 1 }) });
}
const Release = require(at("controllers/DID/DidwwController.js")).default;
const CoolingOff = require(at("controllers/DID/DidwwControllerOwn.js")).default;
const Numbers = require(at("controllers/DID/DidController.js")).default;
/* Taken off the instance, as the routers take them. */
const { deleteDIDNumber: release } = new Release();
const { deleteDIDNumber: coolingOff } = new CoolingOff();
const { pendingRelease, undoRelease } = new Numbers();

const res = () => {
    const out = { statusCode: 200, body: null };
    out.status = (code) => { out.statusCode = code; return out; };
    out.json = (body) => { out.body = body; return out; };
    out.send = out.json;
    return out;
};
const call = async (handler, didNumber, company = OURS) => {
    const out = res();
    /* null: a session that names no company */
    await handler({ params: { did_number: didNumber }, auth: company === null ? { uuid: ADMIN } : { company_uuid: company, uuid: ADMIN } }, out);
    return out;
};
const NOT_OURS = { success: false, message: "That number is not on this account." };
const RELEASED = "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.";
/* What a CALL number's owner is told from the third round on. */
const CALL_RELEASED = ROUND3 ? "Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back." : RELEASED;

/* =============================================================================
 * 1a. The Release route asks whose number it is, before any carrier
 * ========================================================================== */

test("another company's number: 404, the carrier is never asked, and nothing at all changes", async () => {
    for (const asked of ["+13125550133", "13125550133", "+13125550144"]) {
        reset();
        const before = snapshot();
        const out = await call(release, asked);
        assert.equal(out.statusCode, 404, asked);
        assert.deepEqual(out.body, NOT_OURS);
        assert.deepEqual([world.voice.lookups, world.voice.terminated, world.telnyx], [[], [], []], "no carrier is called");
        assert.deepEqual([world.numberUpdates, world.userUpdates], [[], []]);
        assert.equal(snapshot(), before);
    }
});

test("a number nobody has, no digits at all, and a session with no company are answered the same way", async () => {
    for (const [asked, company] of [["+19995550000", OURS], ["abc", OURS], ["+", OURS], ["12055550111", null], ["12055550111", ""], ["12055550111", "   "]]) {
        reset();
        const before = snapshot();
        const out = await call(release, asked, company);
        assert.equal(out.statusCode, 404, `${asked} / ${String(company)}`);
        assert.deepEqual(out.body, NOT_OURS);
        assert.deepEqual([world.voice.lookups, world.voice.terminated], [[], []]);
        assert.equal(snapshot(), before);
    }
});

test("a number this company has already released cannot be released a second time", async () => {
    reset();
    row("d-voice").deleted_at = new Date();
    const out = await call(release, "12055550111");
    assert.equal(out.statusCode, 404);
    assert.deepEqual([world.voice.lookups, world.voice.terminated], [[], []]);
});

test("the company's own voice number is released exactly as before: carrier first, then the same two updates", { skip: SUPERSEDED }, async () => {
    reset();
    const out = await call(release, "12055550111");
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body, { success: true, data: { message: "DID released successfully." } });
    assert.deepEqual(world.voice.lookups, ["12055550111"]);
    assert.deepEqual(world.voice.terminated, ["didww-id-1"]);
    assert.equal(world.numberUpdates.length, 1);
    assert.deepEqual(Object.keys(world.numberUpdates[0].values), ["deleted_at", "forward_call_actions", "settings"]);
    assert.deepEqual(world.numberUpdates[0].where, { did_number: "12055550111" });
    assert.deepEqual(world.userUpdates, [{ values: { caller_id: null }, where: { caller_id: "12055550111" } }]);
    assert.ok(row("d-voice").deleted_at instanceof Date);
    assert.equal(world.users.find((u) => u.uuid === ADMIN).caller_id, null);
    assert.deepEqual(world.telnyx, []);
});

test("the company's own voice number stored with a + is found, and still goes to the voice carrier as before", { skip: SUPERSEDED }, async () => {
    reset();
    const out = await call(release, "+12055550122");
    assert.equal(out.statusCode, 200);
    assert.deepEqual(world.voice.lookups, ["12055550122"]);
    assert.deepEqual(world.voice.terminated, ["didww-id-1"]);
    assert.deepEqual(world.numberUpdates[0].where, { did_number: "12055550122" }, "the statement after the carrier call is the original one");
});

test("the voice carrier refusing still stops the release, as before", { skip: SUPERSEDED }, async () => {
    reset();
    world.voice.refuses = "HTTP 404: Request failed with status code 404";
    await assert.rejects(call(release, "12055550111"), (error) => error === "HTTP 404: Request failed with status code 404");
    assert.equal(row("d-voice").deleted_at, null);
    assert.deepEqual(world.numberUpdates, []);
});

/* =============================================================================
 * 1b. Release on a fax number starts the 30 days; no carrier is called
 * ========================================================================== */

test("a fax number is released without the voice carrier or Telnyx being called, and says what the portal shows", async () => {
    for (const asked of ["+16145550100", "16145550100"]) {
        reset();
        const out = await call(release, asked);
        assert.equal(out.statusCode, 200, asked);
        assert.deepEqual(out.body, { success: true, data: { message: RELEASED } });
        assert.deepEqual([world.voice.lookups, world.voice.terminated], [[], []], "the voice carrier does not hold a fax number");
        assert.deepEqual(world.telnyx, [], "Telnyx is asked by the nightly job, 30 days on - not here");
    }
});

test("the released fax row is out of service and unassigned, but still knows it is a fax number and its carrier id", async () => {
    reset();
    await call(release, "+16145550100");
    const released = row("d-fax");
    assert.ok(released.deleted_at instanceof Date);
    assert.ok(Math.abs(released.deleted_at.getTime() - Date.now()) < 5000);
    assert.deepEqual(
        { user_uuid: released.user_uuid, forward_call_actions: released.forward_call_actions, settings: released.settings, owner_type: released.owner_type, owner_uuid: released.owner_uuid },
        { user_uuid: null, forward_call_actions: null, settings: null, owner_type: "none", owner_uuid: null });
    assert.deepEqual(
        { company_uuid: released.company_uuid, did_number: released.did_number, is_fax_enabled: released.is_fax_enabled, did_id: released.did_id },
        { company_uuid: OURS, did_number: "+16145550100", is_fax_enabled: true, did_id: "1293384261075731499" });
});

test("only that one row is touched, and only this company's caller IDs", async () => {
    reset();
    const others = JSON.stringify(world.rows.filter((r) => r.uuid !== "d-fax"));
    await call(release, "+16145550100");
    assert.equal(JSON.stringify(world.rows.filter((r) => r.uuid !== "d-fax")), others);
    assert.deepEqual(world.numberUpdates.map((u) => u.where), [{ uuid: "d-fax", company_uuid: OURS }]);
    assert.equal(world.users.find((u) => u.uuid === FAX_USER).caller_id, null);
    assert.equal(world.users.find((u) => u.uuid === "u-theirs").caller_id, "+16145550100", "another company's user is not touched");
    assert.equal(world.users.find((u) => u.uuid === ADMIN).caller_id, "12055550111");
});

test("a released fax number shows in the Undo panel with its 30 days", async () => {
    reset();
    await call(release, "+16145550100");
    const out = res();
    await pendingRelease({ auth: { company_uuid: OURS } }, out);
    assert.equal(out.statusCode, 200);
    const listed = out.body.data.result.rows;
    assert.deepEqual(listed.map((r) => r.uuid), ["d-fax"]);
    assert.equal(listed[0].did_number, "+16145550100");
    assert.equal(listed[0].days_left, 30);
    assert.equal(out.body.data.result.cooling_off_days, 30);
    /* ... and not in anybody else's. */
    const theirs = res();
    await pendingRelease({ auth: { company_uuid: THEIRS } }, theirs);
    assert.deepEqual(theirs.body.data.result.rows, []);
});

test("Undo brings a released fax number back as a fax number, unassigned", async () => {
    reset();
    await call(release, "+16145550100");
    const out = res();
    await undoRelease({ auth: { company_uuid: OURS }, params: { uuid: "d-fax" } }, out);
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.match(out.body.data.message, /^\+16145550100 is back on the account\./);
    const back = row("d-fax");
    assert.deepEqual(
        { deleted_at: back.deleted_at, is_fax_enabled: back.is_fax_enabled, did_id: back.did_id, user_uuid: back.user_uuid, company_uuid: back.company_uuid },
        { deleted_at: null, is_fax_enabled: true, did_id: "1293384261075731499", user_uuid: null, company_uuid: OURS });
    assert.deepEqual([world.voice.lookups, world.telnyx], [[], []]);
    /* It can then be released again. */
    assert.equal((await call(release, "+16145550100")).statusCode, 200);
});

test("another company cannot undo this company's release", async () => {
    reset();
    await call(release, "+16145550100");
    const out = res();
    await undoRelease({ auth: { company_uuid: THEIRS }, params: { uuid: "d-fax" } }, out);
    assert.equal(out.statusCode, 404);
    assert.ok(row("d-fax").deleted_at instanceof Date);
});

test("Undo cannot make a second live row for a number: the table refuses and the row stays released", async () => {
    reset();
    await call(release, "+16145550100");
    world.rows.push({ ...row("d-fax"), uuid: "d-fax-again", deleted_at: null, user_uuid: FAX_USER });
    if (ROUND3) {
        /* the third round says so in words before the table has to: the number is in use again */
        const out = res();
        await undoRelease({ auth: { company_uuid: OURS }, params: { uuid: "d-fax" } }, out);
        assert.equal(out.statusCode, 409, JSON.stringify(out.body));
    } else {
        await assert.rejects(undoRelease({ auth: { company_uuid: OURS }, params: { uuid: "d-fax" } }, res()), /Validation error/);
    }
    assert.ok(row("d-fax").deleted_at instanceof Date);
    assert.equal(row("d-fax-again").deleted_at, null);
});

test("a fax number already released answers 404 the second time, and is not released twice", async () => {
    reset();
    await call(release, "+16145550100");
    const first = row("d-fax").deleted_at;
    const out = await call(release, "+16145550100");
    assert.equal(out.statusCode, 404);
    assert.equal(row("d-fax").deleted_at, first);
});

/* =============================================================================
 * 1c. The 30-day release route asks whose number it is too
 * ========================================================================== */

test("30-day release: another company's number is 404 and is not marked", async () => {
    for (const asked of ["+13125550133", "13125550133", "+19995550000", "abc"]) {
        reset();
        const before = snapshot();
        const out = await call(coolingOff, asked);
        assert.equal(out.statusCode, 404, asked);
        assert.deepEqual(out.body, NOT_OURS);
        assert.equal(snapshot(), before);
        assert.deepEqual([world.numberUpdates, world.userUpdates], [[], []]);
    }
    reset();
    assert.equal((await call(coolingOff, "12055550111", null)).statusCode, 404);
});

test("30-day release: the company's own number is marked exactly as before, and no carrier is called", async () => {
    reset();
    const out = await call(coolingOff, "12055550111");
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body, { success: true, data: { message: CALL_RELEASED } });
    assert.equal(world.numberUpdates.length, 1);
    assert.deepEqual(Object.keys(world.numberUpdates[0].values), ["deleted_at", "forward_call_actions", "settings", "user_uuid"]);
    if (ROUND3) {
        /* the row that was found, on the caller's account - and this company's caller IDs, in both forms */
        assert.deepEqual(world.numberUpdates[0].where, { uuid: "d-voice", company_uuid: OURS });
        assert.deepEqual(world.userUpdates, [{ values: { caller_id: null }, where: { company_uuid: OURS, caller_id: ["12055550111", "+12055550111"] } }]);
    } else {
        assert.deepEqual(world.numberUpdates[0].where, { did_number: "12055550111" }, "the original statement, untouched");
        assert.deepEqual(world.userUpdates, [{ values: { caller_id: null }, where: { caller_id: "12055550111" } }]);
    }
    assert.ok(row("d-voice").deleted_at instanceof Date);
    assert.deepEqual([world.voice.lookups, world.voice.terminated, world.telnyx], [[], [], []]);
});

/* =============================================================================
 * What the two handlers may reach
 * ========================================================================== */

test("neither release handler can reach Telnyx: the nightly job is the one place a fax number leaves the carrier", () => {
    for (const rel of ["controllers/DID/DidwwController.js", "controllers/DID/DidwwControllerOwn.js"]) {
        const src = fs.readFileSync(at(rel), "utf8");
        assert.equal(/TelnyxService|faxCarrier|require\("telnyx"\)/.test(src), false, rel);
        assert.equal((src.match(/MCM_FAX_RELEASE_V1/g) || []).length, 2, `${rel}: the import and the check`);
    }
    const cron = fs.readFileSync(at("controllers/CronController.js"), "utf8");
    /* ... and there it is found by its number and released by the id the
       carrier answers with - never by the id kept on the row. */
    assert.equal((cron.match(/TelnyxService_1\.TelnyxService\.releaseFaxDidNumber\(/g) || []).length, 0, "the release by a stored id is gone");
    assert.equal((cron.match(/faxCarrier\.findNumber\(didNumber, did\.company_uuid\)/g) || []).length, 1);
    assert.equal((cron.match(/faxCarrier\.deleteNumber\(held\.id, did\.company_uuid\)/g) || []).length, 1);
    assert.equal(/isCarrierNotFound/.test(cron), false, "a 404 from a release no longer means released");
});
