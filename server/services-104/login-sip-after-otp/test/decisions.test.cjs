/* The decisions, without a database: node --test test/decisions.test.cjs
 * LOGINOTP_DIST=<patched dist> also checks the patched files themselves. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const DIST = process.env.LOGINOTP_DIST || "";
const helperPath = DIST ? path.join(DIST, "helpers/loginSipAfterOtp695.js") : path.join(__dirname, "..", "loginSipAfterOtp695.js");
const H = require(helperPath);

const HASH = "$2a$10$" + "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0";
const sip = () => ({ extension: 7990, password: HASH, domain: "x.mycountrymobile.com", caller_id: "", wss_url: "wss://s", turn_username: "u", turn_password: "t", turn_url: "turn:x", turn_urls: ["turn:x"], stun_url: "stun:x" });
const step1 = () => ({ auth: { uuid: "u-1", email: "a@example.com", password: HASH, rbac: { a: 1 } }, sip_credentials: sip() });
const hashesIn = (v) => (JSON.stringify(v).match(/\$2[aby]\$/g) || []).length;

test("step 1 with no session: no sip_credentials, no auth.password, auth otherwise kept", () => {
    const out = H.loginStepPayload(step1());
    assert.equal(out.sip_credentials, undefined);
    assert.equal(out.auth.password, undefined);
    assert.equal(out.auth.email, "a@example.com");
    assert.deepEqual(out.auth.rbac, { a: 1 });
    assert.equal(hashesIn(out), 0);
});

test("step 1 with an empty or blank token counts as no session", () => {
    for (const token of ["", "   ", null, undefined, 0]) {
        const p = step1(); p.token = token;
        assert.equal(H.loginStepPayload(p).sip_credentials, undefined, `token=${JSON.stringify(token)}`);
    }
});

test("step 1 that issued a session (a device that passed the code): sip kept, auth.password gone", () => {
    const p = step1(); p.token = "jwt.session.token";
    const out = H.loginStepPayload(p);
    assert.equal(out.sip_credentials.password, HASH);
    assert.equal(out.sip_credentials.extension, 7990);
    assert.equal(out.auth.password, undefined);
    assert.equal(out.token, "jwt.session.token");
});

test("after the code: every password key except the SIP secret is removed, at any depth", () => {
    const p = step1(); p.token = "t";
    p.auth.company = { websiteSettings: { password: "smtp" } };
    p.list = [{ password: "x", ok: 1 }];
    const out = H.withoutPasswordHashes(p);
    assert.equal(out.sip_credentials.password, HASH);
    assert.equal(out.auth.password, undefined);
    assert.equal(out.auth.company.websiteSettings.password, undefined);
    assert.deepEqual(out.list, [{ ok: 1 }]);
    assert.equal(hashesIn(out), 1);
});

test("Sequelize-like rows are read through toJSON and the input is not changed", () => {
    const row = { dataValues: {}, toJSON() { return { uuid: "u", password: HASH }; } };
    const input = { auth: row, sip_credentials: sip() };
    const out = H.withoutPasswordHashes(input);
    assert.deepEqual(out.auth, { uuid: "u" });
    assert.equal(input.sip_credentials.password, HASH);
    assert.equal(H.withoutPasswordHashes(undefined), undefined);
    assert.equal(H.withoutPasswordHashes(null), null);
});

function fakeRes() {
    const res = { code: 200, body: undefined };
    res.status = (c) => { res.code = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    return res;
}

test("retired routes answer 410 with a code", () => {
    const res = fakeRes();
    H.retiredRoute({}, res);
    assert.equal(res.code, 410);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, "ROUTE_RETIRED");
});

test("user/info for a PLAN_RENEW session loses sip_credentials (any depth), keeps the account", () => {
    const res = fakeRes();
    let called = false;
    H.noSipForRestrictedSession({ auth: { access_scope: "PLAN_RENEW" } }, res, () => { called = true; });
    assert.ok(called);
    res.status(200).json({ success: true, data: { result: { user_info: { uuid: "u" }, sip_credentials: sip(), nested: { sip_credentials: sip() } } } });
    assert.equal(res.body.data.result.sip_credentials, undefined);
    assert.equal(res.body.data.result.nested.sip_credentials, undefined);
    assert.deepEqual(res.body.data.result.user_info, { uuid: "u" });
    assert.equal(hashesIn(res.body), 0);
});

test("user/info for a normal session is not touched (same res.json)", () => {
    for (const auth of [{ access_scope: undefined }, {}, undefined]) {
        const res = fakeRes();
        const original = res.json;
        H.noSipForRestrictedSession({ auth }, res, () => {});
        assert.equal(res.json, original);
    }
});

if (DIST) {
    const read = (rel) => fs.readFileSync(path.join(DIST, rel), "utf8");
    test("patched AuthController: the three answers go through the helper", () => {
        const src = read("controllers/AuthController.js");
        assert.match(src, /require\("\.\.\/helpers\/loginSipAfterOtp695"\)/);
        assert.match(src, /LOGGED_IN, loginSipAfterOtp695_1\.loginStepPayload\(responsePayload\)\);/);
        assert.match(src, /result: loginSipAfterOtp695_1\.withoutPasswordHashes\(responsePayload\),/);
        assert.match(src, /responseHelper_1\.sendSuccess\(res, authResponse_1\.default\.LOGGED_IN, loginSipAfterOtp695_1\.withoutPasswordHashes\(responsePayload\)\);/);
        assert.equal((src.match(/MCM_LOGIN_SIP_AFTER_OTP_CUT /g) || []).length, 1);
    });
    test("patched authRoute: /login/crm and /registeration retired, /login unchanged", () => {
        const src = read("routers/authRoute.js");
        assert.match(src, /authRoute\.post\("\/login\/crm", loginSipAfterOtp695_1\.retiredRoute\);/);
        assert.match(src, /authRoute\.post\("\/registeration", loginSipAfterOtp695_1\.retiredRoute\);/);
        assert.doesNotMatch(src, /catchErrors\)\(loginCRM\)/);
        assert.doesNotMatch(src, /catchErrors\)\(Registeration\)/);
        assert.match(src, /authRoute\.post\("\/login", RateLimit_1\.RateLimit, \(0, validator_1\.validate\)\(AuthValidator_1\.loginValidation\), \(0, responseHelper_1\.catchErrors\)\(login\)\);/);
        assert.match(src, /authRoute\.post\("\/verify-otp", /);
    });
    test("patched userRoute: GET /info has the restricted-session filter after AuthMiddleware", () => {
        const src = read("routers/userRoute.js");
        assert.match(src, /userRoute\.get\("\/info", AuthMiddleware_1\.default, loginSipAfterOtp695_1\.noSipForRestrictedSession, \(0, responseHelper_1\.catchErrors\)\(Main\.info\)\);/);
    });
    test("UserController.js is not touched by this patch", () => {
        assert.doesNotMatch(read("controllers/UserController.js"), /MCM_LOGIN_SIP_AFTER_OTP/);
    });
}
