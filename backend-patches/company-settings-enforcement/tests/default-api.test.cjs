#!/usr/bin/env node
/* Loads the PATCHED dist copies with every dependency stubbed and drives the
   four rules end to end: MFA required, texting switch + HELP reply, PIN
   length, desk phone self setup.  Usage:
       node default-api.test.cjs <dir with patched controllers/ routers/ lib/ middlewares/>
*/
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ROOT = path.resolve(process.argv[2] || ".");

/* ---- the world the code sees ------------------------------------------- */
const world = {
    policy: { source: "company_settings", settings: {} },
    users: [],            // rows User.findOne answers with (matched on where)
    company: { uuid: "co-1", db_name: "mcm_test" },
    added: [],            // SipDeviceService.add calls
    log: [],
};
const matches = (row, where) => Object.keys(where || {}).every((k) => String(row[k]) === String(where[k]));
const stubs = {
    "../models/Company": { default: { findOne: async ({ where }) => (matches(world.company, where) ? world.company : null) } },
    "../models/User": { default: { findOne: async ({ where }) => world.users.find((u) => matches(u, where)) || null, unscoped() { return this; } } },
    "../services/CompanyPolicyService": { default: { readPolicy: async () => world.policy } },
    "../services/SipDeviceService": { default: { listMine: async () => [], add: async (co, input, actor) => { world.added.push({ co, input, actor }); return { uuid: "dev-1", ...input }; } }, SipDeviceError: class extends Error {} },
    "../helpers/responseHelper": { sendSuccess: (res, message, data, code = 200) => res.status(code).json({ success: true, message, data }), catchErrors: (f) => f },
    "../base/ResponseModel": { ResponseModel: class { constructor(o) { Object.assign(this, o); } } },
    "./BaseController": { default: class { sendError(res, message, _d, code = 400) { return res.status(code).json({ success: false, message }); } fail(res, e) { return res.status(e.status || 500).json({ success: false, message: e.message }); } } },
};
stubs["../base/BaseController"] = { BaseController: stubs["./BaseController"].default };
Object.values(stubs).forEach((m) => Object.defineProperty(m, "__esModule", { value: true }));
const anything = new Proxy(function () {}, { get: (t, k) => (k === "__esModule" ? true : k === "default" ? anything : anything), apply: () => anything, construct: () => ({}) });
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (stubs[request]) return stubs[request];
    if (request === "../lib/companySection") return origLoad(path.join(ROOT, "lib/companySection.js"), parent, ...rest);
    if (request.startsWith(".") || request.startsWith("@/")) {
        try { return origLoad(request, parent, ...rest); } catch (e) { return anything; }
    }
    try { return origLoad(request, parent, ...rest); } catch (e) { return anything; }
};
const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; } }; return r; };
const warn = console.warn, error = console.error;
console.warn = (...a) => world.log.push(a.join(" "));
console.error = (...a) => world.log.push(a.join(" "));

(async () => {
    let passed = 0;
    const test = async (name, fn) => { await fn(); passed++; console.log("  ok  " + name); };

    const cs = require(path.join(ROOT, "lib/companySection.js"));
    await test("MFA rule: unset means the device trust may be used", () => assert.equal(cs.trustedDeviceSkipAllowed(null, "u1"), true));
    await test("MFA rule: required refuses the trust", () => assert.equal(cs.trustedDeviceSkipAllowed({ mfa: { required: true, exempt_user_uuids: [] } }, "u1"), false));
    await test("MFA rule: exception list lets that person keep it", () => assert.equal(cs.trustedDeviceSkipAllowed({ mfa: { required: true, exempt_user_uuids: ["u1"] } }, "u1"), true));
    await test("MFA rule: an unreadable rule fails closed", () => assert.equal(cs.trustedDeviceSkipAllowed(null, "u1", true), false));
    await test("HELP keyword: whole-message match only", () => { assert.ok(cs.isHelpKeyword("HELP")); assert.ok(cs.isHelpKeyword(" help. ")); assert.ok(cs.isHelpKeyword("Info")); assert.ok(!cs.isHelpKeyword("help me")); assert.ok(!cs.isHelpKeyword("")); });
    await test("texting switch: only an explicit false turns it off", () => { assert.ok(cs.smsAllowedFrom(null)); assert.ok(cs.smsAllowedFrom({ sms_mms: { enabled: true } })); assert.ok(!cs.smsAllowedFrom({ sms_mms: { enabled: false } })); });
    await test("PIN length clamps to 4..10", () => { assert.equal(cs.minPinLengthFrom({ voicemail: { min_pin_length: 6 } }), 6); assert.equal(cs.minPinLengthFrom({ voicemail: { min_pin_length: 99 } }), 10); assert.equal(cs.minPinLengthFrom({}), null); });
    await test("readCompanySection reads the folded policy by section", async () => {
        world.policy = { source: "company_settings", settings: { company_messaging: JSON.stringify({ sms_mms: { enabled: false } }) } };
        assert.deepEqual(await cs.readCompanySection("mcm_test", "co-1", "company_messaging"), { sms_mms: { enabled: false } });
        assert.equal(await cs.readCompanySection("mcm_test", "co-1", "desk_phones"), null);
        world.policy = { source: "none", settings: null };
        assert.equal(await cs.readCompanySection("mcm_test", "co-1", "company_messaging"), null);
    });

    /* ---- MFA in the patched AuthController -------------------------------- */
    const auth = require(path.join(ROOT, "controllers/AuthController.js"));
    assert.equal(typeof auth.mfaTrustedDeviceAllowed, "function", "patched AuthController exports mfaTrustedDeviceAllowed");
    world.users = [{ uuid: "u1", email: "a@x.test", company_uuid: "co-1" }];
    await test("sendOtp helper: company requires MFA -> trust refused", async () => {
        world.policy = { source: "company_settings", settings: { company_security: { mfa: { required: true, exempt_user_uuids: [] } } } };
        assert.equal(await auth.mfaTrustedDeviceAllowed("a@x.test"), false);
    });
    await test("sendOtp helper: exception list -> trust kept", async () => {
        world.policy = { source: "company_settings", settings: { company_security: { mfa: { required: true, exempt_user_uuids: ["u1"] } } } };
        assert.equal(await auth.mfaTrustedDeviceAllowed("a@x.test"), true);
    });
    await test("sendOtp helper: no rule -> trust kept (today's behaviour)", async () => {
        world.policy = { source: "none", settings: null };
        assert.equal(await auth.mfaTrustedDeviceAllowed("a@x.test"), true);
    });
    await test("sendOtp helper: unknown email -> OTP path answers as today", async () => assert.equal(await auth.mfaTrustedDeviceAllowed("nobody@x.test"), true));
    await test("sendOtp helper: company row missing -> fails closed", async () => {
        world.users = [{ uuid: "u2", email: "b@x.test", company_uuid: "co-none" }];
        assert.equal(await auth.mfaTrustedDeviceAllowed("b@x.test"), false);
    });
    const authSrc = require("fs").readFileSync(path.join(ROOT, "controllers/AuthController.js"), "utf8");
    await test("sendOtp body consults the helper before the trusted-device query", () => {
        const i = authSrc.indexOf("rememberDevice = yield mfaTrustedDeviceAllowed(normalizedEmail)");
        const j = authSrc.indexOf("select created_at from otp where otp_receiver");
        assert.ok(i > 0 && j > i);
    });

    /* ---- SMS gateway --------------------------------------------------------- */
    const SmsController = require(path.join(ROOT, "controllers/SmsController.js")).SmsController;
    const sms = new SmsController();
    const sent = [];
    sms.sendSms = async (req, r) => { sent.push(req); return r.status(200).json({ success: true }); };
    const inbound = (text) => ({ SMS_TEXT: text, SMS_SRC_ADDR: "+15550001111", SMS_DST_ADDR: "+15559998888", customData: { getUser: { uuid: "u1", company_uuid: "co-1", role: "ADMIN", extension: "1000" } } });
    await test("HELP reply: sent from the texted number to the texter with the saved wording", async () => {
        world.policy = { source: "company_settings", settings: { company_messaging: { sms_mms: { enabled: true }, help_message: { text: "Acme support: reply STOP to opt out." } } } };
        await sms.helpAutoReply(inbound("HELP"));
        assert.equal(sent.length, 1);
        assert.deepEqual(sent[0].body, { from: "+15559998888", to: "+15550001111", text: "Acme support: reply STOP to opt out.", direction: "Outbound" });
        assert.equal(sent[0].auth.db_name, "mcm_test");
        assert.ok(world.log.some((l) => l.includes("[SMS_HELP] replied")));
    });
    await test("HELP reply: an ordinary message gets no reply", async () => { await sms.helpAutoReply(inbound("hello there")); assert.equal(sent.length, 1); });
    await test("HELP reply: nothing when no wording is saved", async () => {
        world.policy = { source: "company_settings", settings: { company_messaging: { sms_mms: { enabled: true }, help_message: { text: "" } } } };
        await sms.helpAutoReply(inbound("help")); assert.equal(sent.length, 1);
    });
    await test("HELP reply: nothing when texting is switched off", async () => {
        world.policy = { source: "company_settings", settings: { company_messaging: { sms_mms: { enabled: false }, help_message: { text: "x" } } } };
        await sms.helpAutoReply(inbound("INFO")); assert.equal(sent.length, 1);
    });
    const smsSrc = require("fs").readFileSync(path.join(ROOT, "controllers/SmsController.js"), "utf8");
    await test("sendSms refuses with 403 when texting is off, before the rate card", () => {
        const a = smsSrc.indexOf('"company_messaging", req === null'); const b = smsSrc.indexOf("Texting is switched off for your company"); const c = smsSrc.indexOf("const planRateCards = yield Plan_1.default.findOne(");
        assert.ok(a > 0 && b > a && c > b);
        assert.ok(smsSrc.indexOf("this.helpAutoReply(decodedData)") > smsSrc.indexOf('callSmsApi("webhook/sms/inbound-sms-didww"'));
    });

    /* ---- PIN policy ---------------------------------------------------------- */
    const { VoicemailPinPolicy } = require(path.join(ROOT, "middlewares/VoicemailPinPolicy.js"));
    world.users = [{ uuid: "u1", company_uuid: "co-1", settings: JSON.stringify({ voicemail_pin: { value: "1234" } }) }];
    const pinReq = (pin, uuid = "u1") => ({ auth: { uuid: "u1", company_uuid: "co-1", role: "AGENT", db_name: "mcm_test" }, params: { uuid }, body: { settings: { voicemail_pin: { value: pin, voicemail_to_text: "NO" } } } });
    const runMw = async (req) => { const r = res(); let nexted = false; await VoicemailPinPolicy(req, r, () => { nexted = true; }); return { nexted, r }; };
    await test("PIN: shorter than the rule is refused with 422 and the field", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: { voicemail: { min_pin_length: 6 } } } };
        const { nexted, r } = await runMw(pinReq("12345"));
        assert.equal(nexted, false); assert.equal(r.code, 422); assert.equal(r.body.field, "settings.voicemail_pin.value"); assert.equal(r.body.min_pin_length, 6);
    });
    await test("PIN: long enough passes", async () => assert.equal((await runMw(pinReq("123456"))).nexted, true));
    await test("PIN: the stored PIN sent back unchanged passes even if short", async () => assert.equal((await runMw(pinReq("1234"))).nexted, true));
    await test("PIN: empty PIN is not this middleware's business", async () => assert.equal((await runMw(pinReq(""))).nexted, true));
    await test("PIN: no rule -> passes", async () => { world.policy = { source: "none", settings: null }; assert.equal((await runMw(pinReq("1"))).nexted, true); });
    await test("PIN: admins are held to the rule too", async () => {
        world.policy = { source: "company_settings", settings: { company_policies: { voicemail: { min_pin_length: 8 } } } };
        const req = pinReq("1234567"); req.auth.role = "ADMIN"; assert.equal((await runMw(req)).r.code, 422);
    });
    const routeSrc = require("fs").readFileSync(path.join(ROOT, "routers/userRoute.js"), "utf8");
    await test("update route carries the middleware after CompanyPolicyLock", () => assert.ok(routeSrc.includes("CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(Main.update)")));

    /* ---- Desk phone self setup ---------------------------------------------- */
    const SipDeviceController = require(path.join(ROOT, "controllers/SipDeviceController.js")).default;
    const sip = new SipDeviceController();
    const me = { uuid: "u1", company_uuid: "co-1", db_name: "mcm_test", email: "a@x.test", role: "AGENT" };
    await test("mine says whether self setup is allowed", async () => {
        world.policy = { source: "company_settings", settings: { desk_phones: { admin_password: "", allow_self_setup: true } } };
        const r = res(); await sip.mine({ auth: me }, r); assert.equal(r.body.data.self_setup_allowed, true);
        world.policy = { source: "company_settings", settings: { desk_phones: { allow_self_setup: false } } };
        const r2 = res(); await sip.mine({ auth: me }, r2); assert.equal(r2.body.data.self_setup_allowed, false);
    });
    await test("mineAdd refuses with 403 when the switch is off", async () => {
        const r = res(); await sip.mineAdd({ auth: me, body: { mac_address: "00:15:65:aa:bb:cc", vendor: "yealink", model: "T46U" } }, r);
        assert.equal(r.code, 403); assert.equal(world.added.length, 0);
    });
    await test("mineAdd adds the phone as the caller's own, ignoring any owner or room in the body", async () => {
        world.policy = { source: "company_settings", settings: { desk_phones: { allow_self_setup: true } } };
        const r = res(); await sip.mineAdd({ auth: me, body: { mac_address: "00:15:65:aa:bb:cc", vendor: "yealink", model: "T46U", owner: "boss@x.test", room_extension: "9000" } }, r);
        assert.equal(r.code, 201); assert.equal(world.added.length, 1);
        assert.equal(world.added[0].input.owner, "a@x.test"); assert.equal(world.added[0].input.room_extension, undefined); assert.equal(world.added[0].actor, "u1");
    });
    const sipRoute = require("fs").readFileSync(path.join(ROOT, "routers/sipDeviceRoute.js"), "utf8");
    await test("route: /mine/add is signed-in only, no admin role", () => assert.ok(sipRoute.includes('sipDeviceRoute.post("/mine/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mineAdd));')));

    console.log(`\n${passed} passed`);
})().catch((e) => { console.warn = warn; console.error = error; console.error("FAILED:", e); console.error(world.log.slice(-5).join("\n")); process.exit(1); });
