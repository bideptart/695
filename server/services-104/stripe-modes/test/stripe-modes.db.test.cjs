/* Stripe test / live per company, on a PATCHED dist/ tree and a REAL MySQL:
 *
 *   STRIPE_MODES_DIST=/path/to/patched/dist DB_HOST=127.0.0.1 DB_PORT=... DB_USER=root \
 *   DB_PASSWORD=... DB_NAME=... node --test test/stripe-modes.db.test.cjs
 *
 * The database is a throwaway one (apply-stripe-modes.sh starts a mysql:8.0
 * container for it); test/fixture.sql makes the tables as the live database has
 * them, and schema.cjs --apply adds the patch's own - the same script the
 * install runs.
 *
 * Real, from the tree under test: helpers/stripeModes, stripeModeContext,
 * stripeModeStore, middlewares/stripeWebhookMode (with models/Company and its
 * guard), controllers/Admin/StripeModesController and routers/Admin/
 * stripeModesRoute, driven over HTTP through express.
 *
 * Stand-ins: encryption (reversible and visible, "enc:"), the admin table
 * behind AdminMiddleware, and Stripe itself (global fetch). No network.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const Module = require("node:module");
const { execFileSync } = require("node:child_process");

const DIST = path.resolve(process.env.STRIPE_MODES_DIST || "");
const at = (rel) => path.join(DIST, rel);
const fromDist = (name) => require(require.resolve(name, { paths: [DIST] }));
const express = fromDist("express");
const jwt = fromDist("jsonwebtoken");
const bcrypt = fromDist("bcryptjs");
process.env.JWT_SECRET = "made-up-signing-secret-for-this-test";

/* --- stand-ins ------------------------------------------------------------------------------ */
const ADMIN = { uuid: "admin-1", email: "admin@test.invalid", password: bcrypt.hashSync("right password", 4) };
const CommonHelperStub = {
    encrypt: async (plain) => `enc:${plain}`,
    decrypt: async (value) => {
        if (!String(value).startsWith("enc:"))
            throw new Error("bad cipher");
        return String(value).slice(4);
    },
    getStripeDetails: async (company_uuid, website_uuid) => {
        const found = await require(at("helpers/stripeModeStore.js")).detailsFor(company_uuid, website_uuid);
        return found || { stripe_secret_key: "" };
    },
};
const AdminModel = { findOne: async ({ where }) => (where.uuid === ADMIN.uuid ? Object.assign({ toJSON: () => ADMIN }, ADMIN) : null) };
const asDefault = (value) => ({ __esModule: true, default: value });
const STUBS = {
    [at("helpers/CommonHelper.js")]: asDefault(CommonHelperStub),
    [at("models/Admin/Admin.js")]: asDefault(AdminModel),
};
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (parent && parent.filename && parent.filename.startsWith(DIST)) {
        let resolved = null;
        try { resolved = Module._resolveFilename(request, parent, isMain); } catch (missing) { /* falls through */ }
        if (resolved && STUBS[resolved])
            return STUBS[resolved];
    }
    return realLoad.apply(this, arguments);
};

/* Stripe: answers by path, recorded. */
const stripe = { calls: [], accountFor: {}, intents: [], sessions: [], endpoints: [] };
global.fetch = async (url, options) => {
    const u = new URL(String(url));
    const key = String((options.headers || {}).Authorization || "").replace(/^Bearer /, "");
    stripe.calls.push({ path: u.pathname + u.search, key });
    const reply = (status, body) => ({ status, json: async () => body });
    if (u.pathname.endsWith("/account"))
        return stripe.accountFor[key] ? reply(200, { id: stripe.accountFor[key], settings: { dashboard: { display_name: "Made-up Ltd" } } }) : reply(401, { error: { type: "invalid_request_error" } });
    if (u.pathname.endsWith("/tokens"))
        return key.startsWith("pk_") && !key.includes("BAD") ? reply(400, { error: { code: "parameter_missing" } }) : reply(401, {});
    if (u.pathname.endsWith("/webhook_endpoints"))
        return reply(200, { data: stripe.endpoints });
    if (u.pathname.endsWith("/payment_intents"))
        return reply(200, { data: stripe.intents });
    if (u.pathname.endsWith("/checkout/sessions"))
        return reply(200, { data: stripe.sessions });
    return reply(404, {});
};

/* --- the database --------------------------------------------------------------------------- */
const { sequelize } = require(at("config/database.js"));
const q = async (sql, replacements) => (await sequelize.query(sql, { replacements }))[0];
const one = async (sql, replacements) => (await q(sql, replacements))[0];

/* Account part "51AAAAAAAAAAAAAAA" = acct_1AAAAAAAAAAAAAA... */
const TEST = { pk: "pk_test_51AAAAAAAAAAAAAAAtestpublishable", sk: "sk_test_51AAAAAAAAAAAAAAAtestsecretkey", wh: "whsec_testsecret", acct: "acct_1AAAAAAAAAAAAAAzz" };
const LIVE = { pk: "pk_live_51BBBBBBBBBBBBBBBlivepublishable", sk: "sk_live_51BBBBBBBBBBBBBBBlivesecretkey", wh: "whsec_livesecret", acct: "acct_1BBBBBBBBBBBBBBzz" };
const OTHER = { sk: "sk_live_51CCCCCCCCCCCCCCClivesecretkey", acct: "acct_1CCCCCCCCCCCCCCzz" };
stripe.accountFor[TEST.sk] = TEST.acct;
stripe.accountFor[LIVE.sk] = LIVE.acct;
stripe.accountFor[OTHER.sk] = OTHER.acct;

const ORG = "org-1";

test.before(async () => {
    for (const statement of fs.readFileSync(path.join(__dirname, "fixture.sql"), "utf8").split(/;\s*\n/).map((s) => s.trim()).filter((s) => /CREATE TABLE/.test(s)))
        await sequelize.query(statement);
    await q("INSERT INTO website_settings (uuid, api_url, sub_domain, stripe_account_name, stripe_publish_key, stripe_secret_key, stripe_webhook_secret) VALUES (?, 'https://api.example.test', 'site.example.test', 'Test acct', ?, ?, ?)",
        [ORG, TEST.pk, `enc:${TEST.sk}`, `enc:${TEST.wh}`]);
    await q("INSERT INTO companies (uuid, name, website_uuid, stripe_token, extra_storage_space) VALUES ('c1','One',?,'cus_test_one',0),('c2','Two',?,NULL,10),('c3','Three',?,NULL,0)", [ORG, ORG, ORG]);
    await q("INSERT INTO users (uuid, email, company_uuid, auto_recharge_setting) VALUES ('u1','one@test.invalid','c1','{\"enabled\": true}'),('u2','two@test.invalid','c2',NULL)");
    await q("INSERT INTO cards (uuid, user_uuid, company_uuid, card_id, payment_method_id, last4, brand, is_primary) VALUES ('k1','u1','c1','enc:pm_1','pm_test_1',4242,'visa',1),('k2','u1','c1','enc:pm_2','pm_test_2',4444,'mastercard',0)");
});
test.after(async () => { await sequelize.close(); });

/* --- the application ------------------------------------------------------------------------ */
let store;
let context;
let server;
let origin;
const TOKEN = `Bearer ${jwt.sign({ uuid: ADMIN.uuid }, process.env.JWT_SECRET)}`;
const call = (route, body) => new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const request = http.request(`${origin}/api/admin/stripe-modes${route}`, { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload), Authorization: TOKEN } }, (response) => {
        let text = "";
        response.on("data", (chunk) => { text += chunk; });
        response.on("end", () => { let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ } resolve({ status: response.statusCode, body: json }); });
    });
    request.on("error", reject);
    request.end(payload);
});

test("before the schema: getStripeDetails falls back to what it always did", async () => {
    store = require(at("helpers/stripeModeStore.js"));
    context = require(at("helpers/stripeModeContext.js"));
    assert.equal(await store.detailsFor("c1", null), null);
});

test("schema.cjs adds the columns and tables, and a second run adds nothing", async () => {
    const env = Object.assign({}, process.env);
    const script = path.join(__dirname, "..", "schema.cjs");
    const fake = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "stripe-modes-api-"));
    fs.symlinkSync(DIST, path.join(fake, "dist"));
    fs.symlinkSync(path.join(DIST, "..", "node_modules"), path.join(fake, "node_modules"));
    fs.writeFileSync(path.join(fake, ".env"), "");
    const first = execFileSync("node", [script, fake, "--apply"], { env, encoding: "utf8" });
    assert.match(first, /added: table stripe_parked_cards/);
    assert.match(first, /added: companies.stripe_mode/);
    const second = execFileSync("node", [script, fake, "--apply"], { env, encoding: "utf8" });
    assert.match(second, /nothing to add/);
    fs.rmSync(fake, { recursive: true, force: true });

    const app = express();
    app.use(express.json());
    app.use("/api/admin/stripe-modes", require(at("routers/Admin/stripeModesRoute.js")).default);
    await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (server) await new Promise((resolve) => server.close(resolve)); });

test("an organisation that has not used the screen still works exactly as before", async () => {
    assert.equal(await store.detailsFor("c1", null), null, "no default, no sets, no company mode: the old code runs");
    const org = (await call("/organisation", { uuid: ORG })).body.data.result;
    assert.equal(org.default_mode, "test", "read from the active publishable key");
    assert.equal(org.sets.test.complete, true);
    assert.equal(org.sets.test.from_active, true);
    assert.equal(org.sets.live.complete, false);
    assert.equal(org.webhook_url, "https://api.example.test/api/payment/webhook/payment-status");
    assert.doesNotMatch(JSON.stringify(org), /testsecretkey|whsec_testsecret/, "never a secret");
});

test("keys: a mixed or foreign pair, or a web address, is refused and nothing is written", async () => {
    let answer = await call("/keys", { uuid: ORG, mode: "live", publish_key: TEST.pk, secret_key: LIVE.sk, webhook_secret: LIVE.wh });
    assert.equal(answer.status, 422);
    assert.match(answer.body.message, /test key/);
    answer = await call("/keys", { uuid: ORG, mode: "live", publish_key: LIVE.pk, secret_key: OTHER.sk, webhook_secret: LIVE.wh });
    assert.equal(answer.status, 422);
    assert.match(answer.body.message, /different Stripe accounts/);
    answer = await call("/keys", { uuid: ORG, mode: "live", publish_key: LIVE.pk, secret_key: LIVE.sk, webhook_secret: "https://api.example.test/api/payment/webhook/payment-status" });
    assert.equal(answer.status, 422);
    assert.match(answer.body.message, /web address/);
    answer = await call("/keys", { uuid: ORG, mode: "live", publish_key: LIVE.pk, secret_key: "sk_live_51BBBBBBBBBBBBBBBrevokedkey", webhook_secret: LIVE.wh });
    assert.equal(answer.status, 422, "Stripe refuses the key");
    assert.match(answer.body.message, /refused the secret key/);
    const row = await one("SELECT stripe_live_keys, stripe_publish_key FROM website_settings WHERE uuid = ?", [ORG]);
    assert.equal(row.stripe_live_keys, null);
    assert.equal(row.stripe_publish_key, TEST.pk);
});

test("keys: a good live set is checked with Stripe and kept encrypted; the active (test) keys are not touched", async () => {
    stripe.endpoints = [];
    const answer = await call("/keys", { uuid: ORG, mode: "live", publish_key: LIVE.pk, secret_key: LIVE.sk, webhook_secret: LIVE.wh });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(answer.body.data.result.organisation.sets.live.complete, true);
    assert.equal(answer.body.data.result.organisation.sets.live.account_id, LIVE.acct);
    assert.ok(answer.body.data.result.warnings.some((w) => w.code === "webhook_missing"), "no webhook for this platform in that account: said");
    const row = await one("SELECT stripe_live_keys, stripe_publish_key, stripe_default_mode FROM website_settings WHERE uuid = ?", [ORG]);
    assert.match(row.stripe_live_keys, /^enc:\{/);
    assert.equal(row.stripe_publish_key, TEST.pk);
    assert.equal(row.stripe_default_mode, "test", "the first save makes the default explicit");
    assert.doesNotMatch(JSON.stringify(answer.body), /livesecretkey|whsec_livesecret/);
});

test("which keys a request gets: the company's mode, else the default; a webhook event's own mode wins", async () => {
    assert.equal((await store.detailsFor("c1", null)).stripe_secret_key, TEST.sk);
    await q("UPDATE companies SET stripe_mode = 'live' WHERE uuid = 'c3'");
    assert.equal((await store.detailsFor("c3", null)).stripe_secret_key, LIVE.sk);
    assert.equal((await store.detailsFor("c3", ORG)).stripe_secret_key, LIVE.sk, "a company uuid wins over a website uuid");
    assert.equal((await store.detailsFor(null, ORG)).stripe_secret_key, TEST.sk, "no company: the default");
    await context.run("test", async () => {
        assert.equal((await store.detailsFor("c3", null)).stripe_secret_key, TEST.sk, "a test event for a live company gets test keys");
    });
    await q("UPDATE companies SET stripe_mode = NULL WHERE uuid = 'c3'");
});

test("switch: refused without the confirmation, a reason, or (for live) the password", async () => {
    let answer = await call("/switch", { company_uuids: ["c1"], mode: "live", confirm: "live", reason: "short" });
    assert.match(answer.body.message, /at least 10 characters/);
    answer = await call("/switch", { company_uuids: ["c1"], mode: "live", confirm: "yes", reason: "Going live for this customer" });
    assert.match(answer.body.message, /Type LIVE/);
    answer = await call("/switch", { company_uuids: ["c1"], mode: "live", confirm: "LIVE", reason: "Going live for this customer", password: "wrong" });
    assert.match(answer.body.message, /password/);
    assert.equal((await one("SELECT stripe_mode FROM companies WHERE uuid = 'c1'")).stripe_mode, null);
});

test("switch: refused while Stripe reports money moving for the company's customer", async () => {
    stripe.intents = [{ id: "pi_1", status: "requires_capture", amount: 500, currency: "usd" }];
    const answer = await call("/switch", { company_uuids: ["c1"], mode: "live", confirm: "LIVE", reason: "Going live for this customer", password: "right password" });
    assert.equal(answer.status, 200);
    assert.equal(answer.body.data.result.results[0].done, false);
    assert.match(answer.body.data.result.results[0].problem, /authorised and not yet captured/);
    const asked = stripe.calls.filter((c) => c.path.startsWith("/v1/payment_intents?customer=cus_test_one"));
    assert.ok(asked.length && asked.every((c) => c.key === TEST.sk), "asked with the company's CURRENT (test) keys");
    assert.equal((await one("SELECT COUNT(*) AS n FROM cards WHERE company_uuid = 'c1'")).n, 2);
    stripe.intents = [{ id: "pi_2", status: "succeeded" }];
});

test("switch to live and back: the customer and the cards come back exactly", async () => {
    const before = await q("SELECT * FROM cards WHERE company_uuid = 'c1' ORDER BY id");
    const preview = (await call("/preview", { company_uuids: ["c1"], mode: "live" })).body.data.result.rows[0];
    assert.equal(preview.from, "test");
    assert.equal(preview.cards_after, 0);
    assert.ok(preview.warnings.some((w) => w.code === "auto_recharge_without_card"), "automatic top-up on, no live card: warned");

    let answer = await call("/switch", { company_uuids: ["c1"], mode: "live", confirm: "LIVE", reason: "Going live for this customer", password: "right password" });
    const done = answer.body.data.result.results[0];
    assert.equal(done.done, true, JSON.stringify(done));
    assert.equal(done.cards_parked, 2);
    let company = await one("SELECT stripe_mode, stripe_token, stripe_customer_test, stripe_customer_live FROM companies WHERE uuid = 'c1'");
    assert.deepEqual(company, { stripe_mode: "live", stripe_token: null, stripe_customer_test: "cus_test_one", stripe_customer_live: null });
    assert.equal((await one("SELECT COUNT(*) AS n FROM cards WHERE company_uuid = 'c1'")).n, 0);
    assert.equal((await store.detailsFor("c1", null)).stripe_secret_key, LIVE.sk);

    /* A live customer is made, as the payment code does on first use. */
    await q("UPDATE companies SET stripe_token = 'cus_live_one' WHERE uuid = 'c1'");
    await q("INSERT INTO cards (uuid, user_uuid, company_uuid, card_id, payment_method_id, last4, brand, is_primary) VALUES ('k3','u1','c1','enc:pm_3','pm_live_3',1111,'visa',1)");

    answer = await call("/switch", { company_uuids: ["c1"], mode: "test", confirm: "TEST", reason: "Back to test for a demo" });
    assert.equal(answer.body.data.result.results[0].done, true, JSON.stringify(answer.body));
    company = await one("SELECT stripe_mode, stripe_token, stripe_customer_test, stripe_customer_live FROM companies WHERE uuid = 'c1'");
    assert.deepEqual(company, { stripe_mode: "test", stripe_token: "cus_test_one", stripe_customer_test: null, stripe_customer_live: "cus_live_one" });
    const after = await q("SELECT * FROM cards WHERE company_uuid = 'c1' ORDER BY id");
    assert.deepEqual(after, before, "the test cards, row for row, byte for byte");
    assert.equal((await one("SELECT COUNT(*) AS n FROM stripe_parked_cards WHERE company_uuid = 'c1' AND parked_mode = 'live'")).n, 1, "the live card is kept");
});

test("switch: extra storage with no card in the target mode needs consent", async () => {
    let answer = await call("/switch", { company_uuids: ["c2"], mode: "live", confirm: "LIVE", reason: "Going live for this customer", password: "right password" });
    assert.equal(answer.body.data.result.results[0].done, false);
    assert.equal(answer.body.data.result.results[0].needs_consent, true);
    assert.match(answer.body.data.result.results[0].problem, /extra storage/);
    answer = await call("/switch", { company_uuids: ["c2"], mode: "live", confirm: "LIVE", reason: "Going live for this customer", password: "right password", accept_warnings: true });
    assert.equal(answer.body.data.result.results[0].done, true);
});

test("the webhook guard: a late test event cannot put its customer onto a company now in live", async () => {
    require(at("middlewares/stripeWebhookMode.js"));
    const Company = require(at("models/Company.js")).default;
    await context.run("test", async () => {
        await Company.update({ stripe_token: "cus_test_late" }, { where: { uuid: "c2" } });
    });
    const company = await one("SELECT stripe_mode, stripe_token, stripe_customer_test FROM companies WHERE uuid = 'c2'");
    assert.equal(company.stripe_mode, "live");
    assert.equal(company.stripe_token, null, "the live customer slot is untouched");
    assert.equal(company.stripe_customer_test, "cus_test_late", "the test customer is kept for test");
    await context.run("live", async () => {
        await Company.update({ stripe_token: "cus_live_two" }, { where: { uuid: "c2" } });
    });
    assert.equal((await one("SELECT stripe_token FROM companies WHERE uuid = 'c2'")).stripe_token, "cus_live_two", "an event of the company's own mode writes as before");
    /* The full model selects every column of the live table; a stand-in with the same findOne. */
    const Lean = { findOne: async ({ where }) => (await q(`SELECT uuid FROM companies WHERE ${where.stripe_token ? "stripe_token" : "uuid"} = ? LIMIT 1`, [where.stripe_token || where.uuid]))[0] || null };
    const found = await store.findCompanyByCustomer(Lean, "cus_test_late");
    assert.equal(found && found.uuid, "c2", "the webhook's lookups find a company by its kept customer");
});

test("the webhook step reads livemode from the raw body", async () => {
    const step = require(at("middlewares/stripeWebhookMode.js")).default;
    const seen = [];
    for (const body of [Buffer.from('{"livemode":true}'), Buffer.from('{"livemode":false}'), Buffer.from("not json")]) {
        await new Promise((resolve) => step({ rawBody: body }, {}, () => { seen.push(context.current()); resolve(); }));
    }
    assert.deepEqual(seen, ["live", "test", null]);
});

test("default: new companies start in live; existing ones following the old default are pinned to it", async () => {
    let answer = await call("/default", { uuid: ORG, mode: "live", scope: "new", confirm: "LIVE", reason: "Launch day for new sign-ups", password: "wrong" });
    assert.equal(answer.status, 422);
    answer = await call("/default", { uuid: ORG, mode: "live", scope: "new", confirm: "LIVE", reason: "Launch day for new sign-ups", password: "right password" });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(answer.body.data.result.from, "test");
    assert.equal(answer.body.data.result.pinned, 1, "c3 followed the default, and stays in test");
    assert.equal((await one("SELECT stripe_mode FROM companies WHERE uuid = 'c3'")).stripe_mode, "test");
    const row = await one("SELECT stripe_default_mode, stripe_publish_key, stripe_secret_key FROM website_settings WHERE uuid = ?", [ORG]);
    assert.deepEqual(row, { stripe_default_mode: "live", stripe_publish_key: LIVE.pk, stripe_secret_key: `enc:${LIVE.sk}` }, "the active columns are the default's set (sign-up page, older code)");
    await q("INSERT INTO companies (uuid, name, website_uuid) VALUES ('c4','Four',?)", [ORG]);
    assert.equal((await store.detailsFor("c4", null)).stripe_secret_key, LIVE.sk, "a new company starts in live");
    assert.equal((await store.paymentFor("c4")).publish_key, LIVE.pk);
    assert.deepEqual(await store.paymentFor("c3"), { mode: "test", publish_key: TEST.pk }, "the portal gets the company's own key, never a secret");
    assert.equal((await store.detailsFor("c3", null)).stripe_secret_key, TEST.sk, "the test keys, which were only in the active columns, are kept for the companies that stay in test");
    assert.match((await one("SELECT stripe_test_keys FROM website_settings WHERE uuid = ?", [ORG])).stripe_test_keys, /^enc:\{/);
});

test("the Settings tab: companies with their mode, filters and counts; the history says who did what", async () => {
    const list = (await call("/companies", { uuid: ORG })).body.data.result;
    const byUuid = Object.fromEntries(list.rows.map((r) => [r.uuid, r]));
    assert.equal(byUuid.c1.mode, "test");
    assert.equal(byUuid.c2.mode, "live");
    assert.equal(byUuid.c4.mode, "live");
    assert.equal(byUuid.c4.follows_default, true);
    assert.equal(byUuid.c1.auto_recharge_users, 1);
    assert.equal(byUuid.c1.parked_cards, 1);
    const live = (await call("/companies", { uuid: ORG, mode: "live" })).body.data.result;
    assert.deepEqual(live.rows.map((r) => r.uuid).sort(), ["c2", "c4"]);
    const found = (await call("/companies", { uuid: ORG, search: "one@test" })).body.data.result;
    assert.deepEqual(found.rows.map((r) => r.uuid), ["c1"]);
    const org = (await call("/organisation", { uuid: ORG })).body.data.result;
    assert.deepEqual(org.companies, { test: 2, live: 2, unset: 0 });
    const history = (await call("/audit", { uuid: ORG })).body.data.result.rows;
    for (const action of ["keys.saved", "keys.refused", "company.switched", "switch.refused", "default.changed"])
        assert.ok(history.some((h) => h.action === action), action);
    assert.ok(history.every((h) => h.by === ADMIN.email || h.action === "keys.refused"));
    assert.doesNotMatch(JSON.stringify(history), /secretkey|whsec_/, "no key in the history");
});

test("the old add-stripe-details goes through the same checks", async () => {
    const legacy = require(at("controllers/Admin/StripeModesController.js")).StripeModesController;
    const handler = new legacy();
    const answer = await new Promise((resolve) => {
        const res = { status(code) { this.code = code; return this; }, json(body) { resolve({ status: this.code, body }); } };
        handler.legacyStripeDetails({ auth: ADMIN, headers: {}, body: { uuid: ORG, stripe_publish_key: TEST.pk, stripe_secret_key: LIVE.sk, stripe_webhook_secret: LIVE.wh } }, res);
    });
    assert.equal(answer.status, 422);
    assert.match(answer.body.message, /live key/);
});
