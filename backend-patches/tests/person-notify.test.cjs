/* The pure rules behind My Account > Notifications delivery.
 *
 * Run:  node --test backend-patches/tests/
 * Covers backend-patches/default-api/personNotify.js (the file installed as
 * default-api dist/helpers/personNotify.js) and the dedupe guard exported by
 * backend-patches/default-api/MissedCallProcess.js. No network, no database.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const Module = require("module");

/* The website's package.json says "type": "module", so a plain require() of a
   .js file under backend-patches is refused as ESM. The two files ARE CommonJS
   (they are dist files for default-api), so they are compiled here by hand,
   with the dist-relative requires MissedCallProcess makes stubbed out. */
const fs = require("fs");
const loadCommonJs = (file, stubs) => {
    const fake = file.replace(/\.js$/, ".cjs");
    const m = new Module(fake, module);
    m.filename = fake;
    m.paths = Module._nodeModulePaths(path.dirname(file));
    m.require = (request) => (stubs && stubs[request]) || require(request);
    m._compile(fs.readFileSync(file, "utf8"), fake);
    return m.exports;
};

const notify = loadCommonJs(path.join(__dirname, "..", "default-api", "personNotify.js"));

/* MissedCallProcess requires config/database, models/Company and the helper by
   dist-relative paths; stub them so the dedupe rule can be loaded. */
const loadMissedCallProcess = () => loadCommonJs(path.join(__dirname, "..", "default-api", "MissedCallProcess.js"), {
    "../../config/database": { sequelize: { query: async () => [[]] } },
    "../../models/Company": { default: { findOne: async () => null } },
    "../../helpers/personNotify": notify,
});

/* ---- personChoice: the column in every shape it has had ---------------------- */

test("flat column: the person's own choice, every channel a boolean", () => {
    const c = notify.personChoice({ voicemail: { email: true, socket: false, sms: "true", push: 0, phone: " 1555 " }, missed: { email: false } }, "voicemail");
    assert.deepEqual(c, { email: true, socket: false, sms: true, push: false, phone: "1555", saved: true });
});

test("wrapped (pre-3-Sep) column is read through the wrapper", () => {
    const c = notify.personChoice({ notification_settings: { missed: { email: false, socket: true, sms: false, push: false } } }, "missed");
    assert.equal(c.saved, true);
    assert.equal(c.email, false);
    assert.equal(c.socket, true);
});

test("a JSON string column (driver did not parse it) still reads", () => {
    const c = notify.personChoice(JSON.stringify({ sms: { email: true, socket: true } }), "sms");
    assert.equal(c.saved, true);
    assert.equal(c.email, true);
});

test("never saved -> the platform default: e-mail + in-app on, text + mobile off", () => {
    for (const raw of [null, undefined, "", {}, { forgot_password: { email: true } }, "not json", 42]) {
        const c = notify.personChoice(raw, "voicemail");
        assert.deepEqual(c, { email: true, socket: true, sms: false, push: false, phone: "", saved: false }, `raw=${JSON.stringify(raw)}`);
    }
});

test("an event with every channel off is a SAVED choice of silence, not the default", () => {
    const c = notify.personChoice({ missed: { email: false, socket: false, sms: false, push: false } }, "missed");
    assert.equal(c.saved, true);
    assert.equal(c.email, false);
    assert.equal(c.socket, false);
});

test("YES / Y / 1 / true count as on; anything else is off", () => {
    for (const v of [true, "true", "TRUE", "YES", "y", "1", 1]) assert.equal(notify.asFlag(v), true, String(v));
    for (const v of [false, "false", "NO", "", 0, null, undefined, "on"]) assert.equal(notify.asFlag(v), false, String(v));
});

/* ---- deliveryPlan: chosen AND deliverable ----------------------------------- */

const allOn = { email: true, socket: true, sms: true, push: true, phone: "", saved: true };

test("every channel chosen and deliverable -> every channel asked for", () => {
    const p = notify.deliveryPlan({ ...allOn, phone: "+1 (555) 010-0000" }, { email: "a@b.c", extension: "1000", hasDevice: true });
    assert.deepEqual({ email: p.email, socket: p.socket, sms: p.sms, push: p.push }, { email: true, socket: true, sms: true, push: true });
    assert.equal(p.phone, "15550100000");
    assert.deepEqual(p.why, []);
});

test("sms falls back to the account phone when the page has no number, and is dropped when neither exists", () => {
    const withAccount = notify.deliveryPlan(allOn, { email: "a@b.c", extension: "1000", accountPhone: "+44 7700 900000" });
    assert.equal(withAccount.sms, true);
    assert.equal(withAccount.phone, "447700900000");
    const none = notify.deliveryPlan(allOn, { email: "a@b.c", extension: "1000" });
    assert.equal(none.sms, false);
    assert.ok(none.why.some((w) => /no number to text/.test(w)));
});

test("push needs a registered device; e-mail needs an address; in-app needs an extension", () => {
    const p = notify.deliveryPlan(allOn, { email: "", extension: "", hasDevice: false });
    assert.deepEqual({ email: p.email, socket: p.socket, push: p.push }, { email: false, socket: false, push: false });
    assert.equal(p.why.length, 4);
});

test("a channel the person switched off is never asked for, however deliverable", () => {
    const p = notify.deliveryPlan({ email: false, socket: false, sms: false, push: false, phone: "1555" }, { email: "a@b.c", extension: "1000", hasDevice: true });
    assert.deepEqual({ email: p.email, socket: p.socket, sms: p.sms, push: p.push }, { email: false, socket: false, sms: false, push: false });
    assert.deepEqual(p.why, []);
});

test("a short number (fewer than 8 digits) is not a number to text", () => {
    assert.equal(notify.cleanPhone("1000"), "");
    assert.equal(notify.cleanPhone("+1 555 010 0000"), "15550100000");
});

/* ---- the socket session key and the payload -------------------------------- */

test("tenantDomain matches the login response and the ingester's room key", () => {
    assert.equal(notify.tenantDomain("mcm_1785223442786", "@mycountrymobile.com"), "1785223442786.mycountrymobile.com");
    assert.equal(notify.tenantDomain("mcm_1785223442786", ".mycountrymobile.com"), "1785223442786.mycountrymobile.com");
    assert.equal(notify.tenantDomain("", "@mycountrymobile.com"), "");
});

test("socketData carries the five fields socket-presence refuses without", () => {
    const d = notify.socketData({ type: "missedcall", domain: "1.mycountrymobile.com", extension: "1000", from: " +1555 ", time: "2026-09-15T07:20:21Z", userUuid: "u", companyUuid: "c", callId: "x" });
    for (const k of ["extension", "type", "domain", "from", "time"]) assert.ok(d[k], k);
    assert.equal(d.from, "+1555");
    assert.equal(d.persist, true);
    assert.equal(d.accountCode, "u");
});

test("preview keeps the first 160 characters on one line", () => {
    const long = "a".repeat(200);
    assert.equal(notify.preview(long).length, 160);
    assert.equal(notify.preview("  two\n lines  "), "two lines");
});

/* ---- sendPersonNotification never rejects and sends nothing when nothing is on */

test("nothing chosen -> nothing posted, and it says so", async () => {
    const out = await notify.sendPersonNotification({ type: "missed", plan: { email: false, socket: false, sms: false, push: false }, email: { to: "a@b.c" } });
    assert.match(out, /nothing to send/);
});

/* ---- missed-call dedupe guard ---------------------------------------------- */

test("a call uuid is alerted once inside the window, again after it", () => {
    const { dedupe } = loadMissedCallProcess();
    const guard = dedupe(1000, 100);
    assert.equal(guard.first("call-1", 0), true);
    assert.equal(guard.first("call-1", 500), false);
    assert.equal(guard.first("call-2", 500), true);
    assert.equal(guard.first("call-1", 1501), true, "outside the window it is new again");
    assert.equal(guard.first("", 0), false, "no uuid is never 'first'");
});

test("the guard forgets the oldest entries past its size cap", () => {
    const { dedupe } = loadMissedCallProcess();
    const guard = dedupe(60000, 3);
    for (let i = 0; i < 5; i += 1) guard.first("c" + i, i);
    assert.ok(guard.size() <= 3);
    assert.equal(guard.first("c0", 10), true, "evicted, so new again");
});
