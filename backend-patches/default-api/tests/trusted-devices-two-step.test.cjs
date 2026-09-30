/* Unit tests for patch_trusted_devices_two_step.py: the exact JavaScript the
 * patch writes into production is lifted out of the script (AUTH_HELPER and
 * LOGIC_NEW) and evaluated with the sign-in helpers stubbed, so the four
 * states the Security page can show are proven against the text that ships.
 *
 *   node backend-patches/default-api/tests/trusted-devices-two-step.test.cjs
 */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const py = fs.readFileSync(path.join(__dirname, "..", "patch_trusted_devices_two_step.py"), "utf8");

const lift = (name, endMarker) => {
    const start = py.indexOf(name + " = MARKER + r'''");
    const from = start >= 0 ? start + (name + " = MARKER + r'''").length : py.indexOf(name + " = MARKER + '''") + (name + " = MARKER + '''").length;
    assert.ok(from > 20, "block " + name + " not found in the patch script");
    const to = py.indexOf("'''", from);
    return py.slice(from, to);
};
const AUTH_HELPER = lift("AUTH_HELPER");
const LOGIC_NEW = lift("LOGIC_NEW");

const __awaiter = function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};

/* One sandbox per scenario. `world` stubs what sign-in's helpers would answer:
   skipByEmail (mfaSkipAllowedForEmail), skipByUser (mfaSecondFactorSkipAllowed),
   the company row and the loaded security section. */
function load(world) {
    const logs = [];
    const calls = { byEmail: [], byUser: [], loads: [] };
    const ctx = {
        console: { warn: (m) => logs.push(m), error: (m) => logs.push(m), log: () => {} },
        __awaiter,
        exports: {},
        Company_1: {
            default: {
                findOne: async ({ where }) => {
                    if (world.companyThrows) throw new Error(world.companyThrows);
                    return world.companies && world.companies[where.uuid] ? { uuid: where.uuid, db_name: world.companies[where.uuid] } : null;
                },
            },
        },
        mfaSkipAllowedForEmail: async (email) => { calls.byEmail.push(email); return world.skipByEmail; },
        mfaSecondFactorSkipAllowed: async (user, where) => { calls.byUser.push(where); return world.skipByUser; },
        mfaLoadCompanySecurity: async (db) => { calls.loads.push(db); return world.load; },
    };
    vm.createContext(ctx);
    vm.runInContext(AUTH_HELPER, ctx);
    vm.runInContext(LOGIC_NEW + "\nexports.describeTwoStep = describeTwoStep;", ctx);
    return { two: ctx.exports.mfaTwoStepForUser, describe: ctx.exports.describeTwoStep, logs, calls };
}

const auth = { uuid: "u-1", email: "A@B.co", company_uuid: "c-1", role: "USER" };
const OFF = { security: { mfa: { required: false, exempt_user_uuids: [] } }, failed: false };
const ON = { security: { mfa: { required: true, exempt_user_uuids: [] } }, failed: false };
const ON_EXEMPT = { security: { mfa: { required: true, exempt_user_uuids: ["u-1"] } }, failed: false };

test("off: sign-in would skip the code and the company rule is not required", async () => {
    const w = load({ skipByEmail: true, companies: { "c-1": "mcm_1787400463485" }, load: OFF });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: false, required: false, exempt: false, unreadable: false });
    /* The decision is by email, lower-cased, exactly as /send-otp asks it. */
    assert.deepEqual(w.calls.byEmail, ["a@b.co"]);
    assert.deepEqual(w.calls.byUser, []);
    assert.deepEqual(w.calls.loads, ["mcm_1787400463485"]);
    const d = w.describe(30, auth.email, s);
    assert.equal(d.enforced, false);
    assert.equal(d.exempt, false);
    assert.equal(d.reason, "Sign-in needs only your password. An administrator can turn on Require MFA under Company > Security.");
    assert.equal(d.method, "email_code");
    assert.equal(d.trust_days, 30);
});

test("no rule row at all (34 of 37 tenant dbs) is off", async () => {
    const w = load({ skipByEmail: true, companies: { "c-1": "mcm_x" }, load: { security: null, failed: false } });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: false, required: false, exempt: false, unreadable: false });
});

test("on: the code is emailed every time and no sentence promises a trusted-device skip", async () => {
    const w = load({ skipByEmail: false, companies: { "c-1": "mcm_1787817157170" }, load: ON });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: true, required: true, exempt: false, unreadable: false });
    const d = w.describe(30, auth.email, s);
    assert.equal(d.enforced, true);
    assert.equal(d.reason, "Every sign-in needs your password and a code emailed to A@B.co. Your company requires the code at every sign-in, so a trusted device does not skip it.");
    assert.doesNotMatch(d.reason, /unless|Trust lasts/);
});

test("on but exempt: no code for this person, and the reason says why", async () => {
    const w = load({ skipByEmail: true, companies: { "c-1": "mcm_1785312032037" }, load: ON_EXEMPT });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: false, required: true, exempt: true, unreadable: false });
    const d = w.describe(30, auth.email, s);
    assert.equal(d.enforced, false);
    assert.equal(d.exempt, true);
    assert.equal(d.reason, "Your company requires a code at sign-in, but you are on its exception list, so you sign in with your password only.");
});

test("another account under the same email requires the code: on, even though this company is off", async () => {
    /* /send-otp asks every account with the address; if any requires it, the
       code is emailed - so the card must say on. */
    const w = load({ skipByEmail: false, companies: { "c-1": "mcm_off" }, load: OFF });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: true, required: false, exempt: false, unreadable: false });
    assert.equal(w.describe(30, auth.email, s).enforced, true);
});

test("rule unreadable: enforced, like sign-in, and the sentence says so", async () => {
    const w = load({ skipByEmail: false, companies: { "c-1": "mcm_broken" }, load: { security: null, failed: true } });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: true, required: true, exempt: false, unreadable: true });
    const d = w.describe(30, auth.email, s);
    assert.equal(d.enforced, true);
    assert.match(d.reason, /Your company's rule could not be read just now, so the code is asked for\.$/);
});

test("no company database: off is only what sign-in says; nothing can hold a rule", async () => {
    const w = load({ skipByEmail: true, companies: {}, load: OFF });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: false, required: false, exempt: false, unreadable: false });
    assert.deepEqual(w.calls.loads, []);
});

test("a session without an email falls back to the per-user helper", async () => {
    const w = load({ skipByUser: true, companies: { "c-1": "mcm_x" }, load: OFF });
    const s = await w.two({ uuid: "u-1", company_uuid: "c-1" });
    assert.equal(s.enforced, false);
    assert.deepEqual(w.calls.byUser, ["security-page"]);
});

test("a thrown error reports the code as required and is logged, never thrown", async () => {
    const w = load({ skipByEmail: true, companyThrows: "ECONNRESET", load: OFF });
    const s = await w.two(auth);
    assert.deepEqual({ ...s }, { enforced: true, required: true, exempt: false, unreadable: true });
    assert.match(w.logs.join("\n"), /security-page check failed/);
});

test("describeTwoStep with no decision is enforced, and a stray exempt flag on an enforced answer is ignored", () => {
    const w = load({ skipByEmail: true, companies: {}, load: OFF });
    assert.equal(w.describe(30, "a@b.co").enforced, true);
    assert.equal(w.describe(30, "a@b.co", null).enforced, true);
    assert.equal(w.describe(30, "a@b.co", undefined).exempt, false);
    assert.equal(w.describe(30, "a@b.co", { enforced: true, exempt: true }).exempt, false);
    assert.match(w.describe(7).reason, /code emailed\. Your company/);
});
