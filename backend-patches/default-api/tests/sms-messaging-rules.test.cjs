#!/usr/bin/env node
/* Drives the PATCHED dist copy of SmsController.js (patch_sms_messaging_rules.py)
   with every dependency stubbed and mongoose replaced by an in-memory fake, so
   the rules in lib/smsMessagingRules.js run for real:

     send: texting off -> 403; opted-out person -> 403; STOP confirmation passes;
           unregistered US: brand unverified -> 403, toggle on -> sent,
           lookup failure -> sent, non-US from-number -> untouched
     inbound: STOP recorded + confirmation sent via the ordinary send path;
              later send to that person refused; START clears it;
              HELP -> saved text sent once, second HELP inside the hour silent,
              no saved text -> nothing sent; texting off -> dropped, not
              forwarded, no reply, STOP still recorded

   Usage:  node sms-messaging-rules.test.cjs <dir with controllers/ and lib/>
   (run with NODE_PATH pointing at a default-api node_modules for google-libphonenumber) */
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ROOT = path.resolve(process.argv[2] || ".");

/* ---- an in-memory mongoose ---------------------------------------------- */
const collections = {};
const matches = (doc, q) =>
    Object.keys(q || {}).every((k) => {
        const v = q[k];
        if (v && typeof v === "object" && "$gte" in v) return doc[k] >= v.$gte;
        return String(doc[k]) === String(v);
    });
const fakeMongoose = {
    Schema: class { constructor(def, opts) { this.def = def; this.opts = opts || {}; } index() {} },
    models: {},
    model(name, schema) {
        const rows = (collections[schema.opts.collection || name] = []);
        const model = {
            findOne: (q) => ({ lean: async () => rows.find((r) => matches(r, q)) || null }),
            findOneAndUpdate: async (q, set) => {
                let row = rows.find((r) => matches(r, q));
                if (!row) { row = {}; rows.push(row); }
                Object.assign(row, set);
                return row;
            },
            create: async (doc) => { rows.push({ ...doc }); return doc; },
        };
        fakeMongoose.models[name] = model;
        return model;
    },
};
fakeMongoose.default = fakeMongoose;

/* ---- the world the controller sees ------------------------------------- */
const world = {
    policy: { source: "company_settings", settings: {} },
    company: { uuid: "co-1", db_name: "mcm_test", plan_uuid: "plan-1", credits: 100, amount: 100, allow_sms_countries: [{ country_code_iso2: "US" }, { country_code_iso2: "GB" }] },
    owner: { uuid: "u-1", company_uuid: "co-1", role: "ADMIN", extension: "1000", caller_id: "+12568081010" },
    brandVerified: false,      // what ten-dlc/brand-verified answers; "throw" = lookup fails
    smsCalls: [],              // every SmsApiService.callSmsApi
    log: [],
};
const stubs = {
    "../models/Company": { default: { findOne: async () => world.company } },
    "../models/Plan": { default: { findOne: async () => ({ sms_rate_card_uuid: "rc-sms", mms_rate_card_uuid: "rc-mms" }) } },
    "../models/Admin/SmsRate": { default: { findOne: async () => ({ rate: 0.01, alpha2code: null }) } },
    "../services/CompanyPolicyService": { default: { readPolicy: async () => world.policy } },
    "../helpers/CommonHelper": { default: {
        sanitizePhoneNumber: (n) => (n ? "+" + String(n).replace(/[^0-9]/g, "") : n),
        generateUniqueTimeString: async () => "msg-" + Date.now(),
        calculateSegments: () => ({ segments: 1 }),
        advanceNumberFilter: async () => [],
    } },
    "../helpers/CompanyUsageBillingHelper": { default: { normalizeCharge: (n) => n } },
    "../services/ContactApiService": { ContactApiService: { callContactApi: async () => ({ data: { data: null } }) } },
    "../services/SmsApiService": {
        SmsApiError: class SmsApiError extends Error { constructor(m, s) { super(m); this.statusCode = s; } },
        SmsApiService: { callSmsApi: async (endpoint, method, data, user) => {
            world.smsCalls.push({ endpoint, data, user });
            if (endpoint === "ten-dlc/brand-verified") {
                if (world.brandVerified === "throw") throw new Error("sms-api down");
                return { data: { data: { result: { verified: world.brandVerified } } } };
            }
            return { data: { success: true, data: { endpoint } } };
        } },
    },
    "./AuthController": { default: { getInboundSmsData: async (d) => ({ getUser: world.owner, getUsersByExtensions: [{ uuid: world.owner.uuid, extension: "1000" }] }) } },
    "./DID/DidController": { default: { getToNumberData: async () => ({ tenant_uuid: "", user_uuid: "" }) } },
    "../base/ResponseModel": { ResponseModel: class { constructor(o) { Object.assign(this, o); } } },
    "../base/BaseController": { BaseController: class {} },
    mongoose: fakeMongoose,
};
Object.values(stubs).forEach((m) => Object.defineProperty(m, "__esModule", { value: true }));
const anything = new Proxy(function () {}, { get: (t, k) => (k === "__esModule" ? true : anything), apply: () => anything, construct: () => ({}) });
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (stubs[request]) return stubs[request];
    if (request === "../lib/companySection") return origLoad(path.join(ROOT, "lib/companySection.js"), parent, ...rest);
    if (request === "../lib/smsMessagingRules") return origLoad(path.join(ROOT, "lib/smsMessagingRules.js"), parent, ...rest);
    if (request === "google-libphonenumber" || request === "sequelize") return origLoad(request, parent, ...rest);
    try { return origLoad(request, parent, ...rest); } catch (e) { return anything; }
};
console.warn = (...a) => world.log.push(a.join(" "));
console.error = (...a) => world.log.push(a.join(" "));
const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; } }; return r; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    let passed = 0;
    const test = async (name, fn) => { world.smsCalls = []; world.log = []; await fn(); passed++; console.log("  ok  " + name); };
    const { SmsController } = require(path.join(ROOT, "controllers/SmsController.js"));
    const ctl = new SmsController();
    const rules = require(path.join(ROOT, "lib/smsMessagingRules.js"));
    const setMessaging = (m) => { world.policy = { source: "company_settings", settings: m ? { company_messaging: m } : {} }; };
    const send = async (over = {}, reqOver = {}) => { const r = res(); await ctl.sendSms({ auth: { ...world.owner, db_name: "mcm_test" }, body: { from: "+12568081010", to: "+447400123123", text: "hi", ...over }, headers: {}, ...reqOver }, r); return r; };
    const inbound = async (text, from = "+447400123123", to = "+12568081010") => { const r = res(); await ctl.getInboundSms({ body: { SMS_SRC_ADDR: from, SMS_DST_ADDR: to, SMS_TEXT: text } }, r); await sleep(5); return r; };
    const sentTexts = () => world.smsCalls.filter((c) => c.endpoint === "sms/send-didww");

    await test("keywords: whole message only, case and punctuation ignored", () => {
        assert.equal(rules.classifyKeyword(" STOP. "), "stop"); assert.equal(rules.classifyKeyword("Unsubscribe"), "stop"); assert.equal(rules.classifyKeyword("start"), "start");
        assert.equal(rules.classifyKeyword("HELP"), "help"); assert.equal(rules.classifyKeyword("info!"), "help"); assert.equal(rules.classifyKeyword("please stop"), null); assert.equal(rules.classifyKeyword(""), null);
    });
    await test("regionOf: US vs not", () => { assert.equal(rules.regionOf("+12568081010"), "US"); assert.equal(rules.regionOf("+447400123123"), "GB"); assert.equal(rules.regionOf("nope"), null); });
    await test("unregistered US rule: only an explicit true allows", () => { assert.ok(!rules.unregisteredUsAllowedFrom(null)); assert.ok(!rules.unregisteredUsAllowedFrom({ unregistered_us_numbers: { outbound_allowed: false } })); assert.ok(rules.unregisteredUsAllowedFrom({ unregistered_us_numbers: { outbound_allowed: true } })); });

    /* ---- outbound ------------------------------------------------------- */
    setMessaging(null);
    await test("send: no rule saved, brand verified -> the text goes out as before", async () => {
        world.brandVerified = true;
        const r = await send();
        assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(sentTexts().length, 1);
    });
    await test("send: texting off -> 403, nothing sent", async () => {
        setMessaging({ sms_mms: { enabled: false } });
        const r = await send();
        assert.equal(r.code, 403); assert.match(r.body.error.message, /switched off/); assert.equal(sentTexts().length, 0);
    });
    await test("send: from a US number, brand not verified, toggle off -> 403 with the 10DLC reason", async () => {
        setMessaging({ sms_mms: { enabled: true }, unregistered_us_numbers: { outbound_allowed: false } });
        world.brandVerified = false;
        const r = await send();
        assert.equal(r.code, 403); assert.match(r.body.error.message, /10DLC/); assert.equal(sentTexts().length, 0);
        assert.ok(world.smsCalls.some((c) => c.endpoint === "ten-dlc/brand-verified"));
    });
    await test("send: same, toggle ON -> sent and the brand is not even looked up", async () => {
        setMessaging({ sms_mms: { enabled: true }, unregistered_us_numbers: { outbound_allowed: true } });
        const r = await send();
        assert.equal(r.code, 200); assert.equal(sentTexts().length, 1); assert.ok(!world.smsCalls.some((c) => c.endpoint === "ten-dlc/brand-verified"));
    });
    await test("send: brand lookup fails -> sent, [SMS_10DLC] logged", async () => {
        setMessaging({ sms_mms: { enabled: true } }); world.brandVerified = "throw";
        const r = await send();
        assert.equal(r.code, 200); assert.equal(sentTexts().length, 1); assert.ok(world.log.some((l) => l.includes("[SMS_10DLC]")));
    });
    await test("send: from a non-US number -> the 10DLC rule does not apply", async () => {
        world.brandVerified = false;
        const r = await send({ from: "+447400123999" });
        assert.equal(r.code, 200); assert.equal(sentTexts().length, 1); assert.ok(!world.smsCalls.some((c) => c.endpoint === "ten-dlc/brand-verified"));
    });

    /* ---- inbound keywords ------------------------------------------------ */
    world.brandVerified = true;
    setMessaging({ sms_mms: { enabled: true }, help_message: { text: "Acme support: reply STOP to opt out." } });
    await test("inbound STOP: recorded, forwarded to the inbox, confirmation sent through the send path", async () => {
        const r = await inbound("STOP");
        assert.equal(r.code, 200);
        assert.ok(await rules.isOptedOut("co-1", "+447400123123"));
        assert.ok(world.smsCalls.some((c) => c.endpoint === "webhook/sms/inbound-sms-didww"));
        const t = sentTexts(); assert.equal(t.length, 1); assert.equal(t[0].data.text, rules.STOP_REPLY); assert.equal(t[0].data.to, "+447400123123"); assert.equal(t[0].data.from, "+12568081010");
    });
    await test("send to somebody who said STOP -> 403", async () => {
        const r = await send({ to: "+447400123123" });
        assert.equal(r.code, 403); assert.match(r.body.error.message, /texted STOP/); assert.equal(sentTexts().length, 0);
    });
    await test("inbound STOP again within the hour: still recorded, confirmation NOT repeated", async () => {
        await inbound("stop");
        assert.equal(sentTexts().length, 0); assert.ok(world.log.some((l) => l.includes("already answered within the hour")));
    });
    await test("inbound START: opt-out cleared, confirmation sent, later send allowed", async () => {
        await inbound("START");
        assert.ok(!(await rules.isOptedOut("co-1", "+447400123123")));
        assert.equal(sentTexts().length, 1); assert.equal(sentTexts()[0].data.text, rules.START_REPLY);
        const r = await send({ to: "+447400123123" }); assert.equal(r.code, 200);
    });
    await test("inbound HELP: the saved text goes back once; a second HELP inside the hour is silent", async () => {
        await inbound("Help", "+447400123555");
        assert.equal(sentTexts().length, 1); assert.equal(sentTexts()[0].data.text, "Acme support: reply STOP to opt out.");
        world.smsCalls = [];
        await inbound("HELP", "+447400123555");
        assert.equal(sentTexts().length, 0);
    });
    await test("inbound HELP with no saved text: delivered to the inbox, nothing sent back, logged", async () => {
        setMessaging({ sms_mms: { enabled: true }, help_message: { text: "" } });
        await inbound("help", "+447400123777");
        assert.ok(world.smsCalls.some((c) => c.endpoint === "webhook/sms/inbound-sms-didww"));
        assert.equal(sentTexts().length, 0); assert.ok(world.log.some((l) => l.includes("no HELP reply saved")));
    });
    await test("inbound ordinary text: forwarded, no reply", async () => {
        await inbound("hello there", "+447400123777");
        assert.ok(world.smsCalls.some((c) => c.endpoint === "webhook/sms/inbound-sms-didww")); assert.equal(sentTexts().length, 0);
    });
    await test("inbound while texting is OFF: carrier gets 200, nothing forwarded, nothing sent, [SMS_OFF] logged, STOP still recorded", async () => {
        setMessaging({ sms_mms: { enabled: false } });
        const r = await inbound("STOP", "+447400123888");
        assert.equal(r.code, 200); assert.equal(r.body.dropped, true);
        assert.equal(world.smsCalls.length, 0);
        assert.ok(world.log.some((l) => l.includes("[SMS_OFF] inbound dropped")));
        assert.ok(await rules.isOptedOut("co-1", "+447400123888"));
    });
    await test("opt-out list fails closed: a broken lookup counts as opted out", async () => {
        const model = fakeMongoose.models.SmsOptout; const orig = model.findOne;
        model.findOne = () => ({ lean: async () => { throw new Error("mongo down"); } });
        assert.equal(await rules.isOptedOut("co-1", "+447400123001"), true);
        model.findOne = orig;
    });
    console.log(`\n${passed} passed`);
})().catch((e) => { console.log("FAILED:", e && e.stack || e); console.log("log:", world.log.slice(-5)); process.exit(1); });
