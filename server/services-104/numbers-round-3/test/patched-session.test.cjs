/* A plan-renewal session may sign out - itself. On the patched default-api
 * files, loaded from a dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-session.test.cjs
 *
 * middlewares/AuthMiddleware is the real one, and so is the token it checks
 * (signed here with a made-up secret). The session table, the person and the
 * company are stand-ins.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const DIST = process.env.NUMBERS_ROUND3_DIST;
assert.ok(DIST, "set NUMBERS_ROUND3_DIST to a patched dist directory");
const at = (rel) => path.join(DIST, rel);
const stub = (rel, exports) => {
    const filename = require.resolve(at(rel));
    const mod = new Module(filename);
    mod.filename = filename; mod.loaded = true; mod.exports = exports;
    require.cache[filename] = mod;
};
const asDefault = (value) => ({ __esModule: true, default: value });

process.env.JWT_SECRET = "made-up-secret-for-this-test-only";
delete process.env.IP_ALLOWLIST_ENFORCEMENT_ENABLED;
const jwt = require(require.resolve("jsonwebtoken", { paths: [DIST] }));

const PERSON = "u0000000-0000-4000-8000-00000000000a";
const OTHER = "u0000000-0000-4000-8000-00000000000b";
const world = {};
const start = ({ role = "ADMIN", planStatus = "EXPIRED", status = "ACTIVE" } = {}) => {
    world.destroyed = [];
    world.person = { uuid: PERSON, role, status, company_uuid: "c-1", company: { plan_status: planStatus, db_name: "mcm_test", plan_uuid: "p-1", plan_features: {} } };
};
const session = (token) => ({
    uuid: "session-1", user_uuid: PERSON, token, created_at: new Date(), updated_at: new Date(),
    update: async () => {},
    user_detail: Object.assign({ toJSON: () => JSON.parse(JSON.stringify(world.person)) }, world.person),
});
stub("models/DeviceSecurityModel.js", asDefault({
    findAll: async () => (world.token ? [session(world.token)] : []),
    findOne: async () => null,
    update: async () => [1],
    destroy: async (options) => { world.destroyed.push(options.where); return 1; },
}));
stub("models/User.js", asDefault({ update: async () => [1] }));
stub("models/Company.js", asDefault({}));
stub("helpers/CommonHelper.js", asDefault({ encrypt: async (text) => `enc:${text}`, decrypt: async (text) => String(text).replace(/^enc:/, ""), getClientIp: async () => "203.0.113.5" }));
stub("services/IpAllowlistService.js", { checkIpAllowlist: async () => ({ allowed: true }) });
stub("services/ScimService.js", { idleSecondsFor: async () => 0 });
stub("helpers/PlanEntitlementGuard.js", { planEntitlementCheck: async () => null });

const auth = require(at("middlewares/AuthMiddleware.js")).default;
const through = async ({ method = "POST", url = "/api/logout", body = { type: "single" }, scope = "PLAN_RENEW" } = {}) => {
    world.token = jwt.sign(Object.assign({ uuid: PERSON }, scope ? { access_scope: scope } : {}), process.env.JWT_SECRET);
    const out = { statusCode: 200, body: null };
    out.status = (code) => { out.statusCode = code; return out; };
    out.json = (answer) => { out.body = answer; return out; };
    const req = { headers: { authorization: `Bearer ${world.token}` }, method, originalUrl: url, body };
    let passed = false;
    const { warn, error } = console;
    console.warn = () => {}; console.error = () => {};
    try { await auth(req, out, () => { passed = true; }); } finally { console.warn = warn; console.error = error; }
    return { passed, out, req };
};

test("a plan-renewal session may call POST /api/logout - it could not before", async () => {
    start();
    const out = await through();
    assert.equal(out.passed, true, JSON.stringify(out.out.body));
    assert.deepEqual([out.req.auth.uuid, out.req.auth.access_scope], [PERSON, "PLAN_RENEW"], "and the handler is given the session's own person");
    /* naming itself is the same thing */
    assert.equal((await through({ body: { type: "all", user_uuid: PERSON } })).passed, true);
    /* with a query string on the address */
    assert.equal((await through({ url: "/api/logout?from=renewal" })).passed, true);
});

test("it may sign out once the plan has been paid for - the session that renewed must be able to end itself", async () => {
    start({ planStatus: "ACTIVE" });
    assert.equal((await through()).passed, true);
    /* and a person who is no longer the account owner can still end their own renewal session */
    start({ role: "MANAGER" });
    assert.equal((await through()).passed, true);
});

test("NEGATIVE CONTROL: a plan-renewal session cannot sign anybody else out", async () => {
    start();
    for (const body of [{ type: "all", user_uuid: OTHER }, { type: "single", user_uuid: OTHER, device_securities: ["x"] }, { type: "all", user_uuid: [PERSON] }, { type: "all", user_uuid: { $ne: null } }]) {
        const out = await through({ body });
        assert.deepEqual([out.passed, out.out.statusCode, out.out.body], [false, 403, { message: "A plan renewal session can only sign itself out." }], JSON.stringify(body));
    }
});

test("NEGATIVE CONTROL: a plan-renewal session gains no other route by this", async () => {
    start();
    for (const [method, url] of [["POST", "/api/company-addon/buy"], ["DELETE", "/api/did/delete-did/12125550100"], ["POST", "/api/fax/send"], ["GET", "/api/logout"], ["POST", "/api/logout/all"], ["POST", "/api/user/list"]]) {
        const out = await through({ method, url });
        assert.deepEqual([out.passed, out.out.statusCode, out.out.body], [false, 403, { message: "This endpoint is not available for plan renewal token." }], `${method} ${url}`);
    }
    /* the routes it always had are still there */
    assert.equal((await through({ method: "GET", url: "/api/user/info" })).passed, true);
    assert.equal((await through({ method: "POST", url: "/api/payment/plan-renew" })).passed, true);
    /* and once the plan is active, everything but signing out is refused, as before */
    start({ planStatus: "ACTIVE" });
    const paid = await through({ method: "POST", url: "/api/payment/plan-renew" });
    assert.deepEqual([paid.passed, paid.out.statusCode, paid.out.body], [false, 403, { message: "Your account is currently restricted. Please try again later." }]);
    start({ role: "AGENT" });
    assert.equal((await through({ method: "GET", url: "/api/user/info" })).passed, false);
});

test("an ordinary session is exactly as it was: signing out, and a lapsed plan ending the session", async () => {
    start({ planStatus: "ACTIVE" });
    const out = await through({ scope: null, body: { type: "all", user_uuid: OTHER } });
    assert.equal(out.passed, true, "the renewal rule is not asked of an ordinary session");
    start({ planStatus: "EXPIRED" });
    const lapsed = await through({ scope: null });
    assert.deepEqual([lapsed.passed, lapsed.out.statusCode], [false, 401]);
    assert.deepEqual(world.destroyed, [{ user_uuid: PERSON }]);
});
