/* The fax (Telnyx) settings patch, on a PATCHED dist/ tree:
 *
 *   ORG_TELNYX_DIST=/path/to/patched/dist node --test test/org-telnyx.test.cjs
 *
 * Real, from the tree under test: helpers/orgTelnyx.js, validators/
 * OrganisationValidator.js, routers/Admin/organisationRoute.js,
 * middlewares/AdminMiddleware.js, middlewares/validator.js,
 * middlewares/TelnyxWebhookAuth.js, helpers/TelnyxWebhookVerifier.js and
 * controllers/Admin/OrgTelnyxController.js - driven through express over HTTP
 * on this machine.
 *
 * Stand-ins: the organisation and admin tables (an in-memory row), the old
 * OrganisationController (never reached for Telnyx), encryption (reversible
 * and visible), and Telnyx itself (global fetch). No database, no network.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const crypto = require("node:crypto");
const Module = require("node:module");

const DIST = path.resolve(process.env.ORG_TELNYX_DIST || "");
const at = (rel) => path.join(DIST, rel);
const express = require(require.resolve("express", { paths: [DIST] }));
const jwt = require(require.resolve("jsonwebtoken", { paths: [DIST] }));

process.env.JWT_SECRET = "made-up-signing-secret-for-this-test";
process.env.TELNYX_WEBHOOK_MODE = "enforce";
delete process.env.TELNYX_PUBLIC_KEY;

/* --- the world ---------------------------------------------------------------------------- */
const ORG = "11111111-2222-3333-4444-555555555555";
const ADMIN = { uuid: "admin-1", email: "admin@test.invalid" };
const world = { org: null, fetches: [], telnyx: null };
const reset = () => {
    world.org = {
        uuid: ORG,
        api_url: "https://api.example.test",
        telnyx_details: { telnyx_api_key: "enc:KEY0STOREDKEYSTOREDKEYSTOREDKEYSTORED1234", telnyx_fax_connection_id: "1293384261075731499" },
    };
    world.fetches = [];
    world.telnyx = null;
};
reset();
const orgRow = () => world.org && Object.assign({}, world.org, {
    update: async (values) => { Object.assign(world.org, JSON.parse(JSON.stringify(values))); },
});
const OrganisationModel = {
    findOne: async ({ where }) => (world.org && where.uuid === world.org.uuid ? orgRow() : null),
    findAll: async () => (world.org ? [orgRow()] : []),
};
const AdminModel = { findOne: async ({ where }) => (where.uuid === ADMIN.uuid ? Object.assign({ toJSON: () => ADMIN }, ADMIN) : null) };
const CommonHelperStub = {
    encrypt: async (plain) => `enc:${plain}`,
    decrypt: async (value) => {
        if (!String(value).startsWith("enc:"))
            throw new Error("bad cipher");
        return String(value).slice(4);
    },
};
class OldOrganisationController {
    constructor() {
        return new Proxy(this, { get: () => (req, res) => res.status(299).json({ old: true }) });
    }
}
const asDefault = (value) => ({ __esModule: true, default: value });
const STUBS = {
    [at("models/Admin/Organisation.js")]: asDefault(OrganisationModel),
    [at("models/Admin/Admin.js")]: asDefault(AdminModel),
    [at("helpers/CommonHelper.js")]: asDefault(CommonHelperStub),
    [at("controllers/Admin/OrganisationController.js")]: asDefault(OldOrganisationController),
};
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (parent && parent.filename && parent.filename.startsWith(DIST)) {
        let resolved = null;
        try { resolved = Module._resolveFilename(request, parent, isMain); } catch (missing) { /* falls through */ }
        if (resolved && STUBS[resolved])
            return STUBS[resolved];
        if (resolved && resolved.startsWith(at("middlewares/RateLimit")))
            return new Proxy({}, { get: () => (req, res, next) => next() });
    }
    return realLoad.apply(this, arguments);
};
/* Telnyx */
global.fetch = async (url, options) => {
    world.fetches.push({ url: String(url), auth: options && options.headers && options.headers.Authorization });
    if (typeof world.telnyx === "function")
        return world.telnyx(url, options);
    throw new Error("connect ECONNREFUSED (test: no Telnyx here)");
};
const telnyxAnswers = (status, body) => { world.telnyx = async () => ({ status, json: async () => body }); };

const orgTelnyx = require(at("helpers/orgTelnyx.js"));
const organisationRoute = require(at("routers/Admin/organisationRoute.js")).default;
const webhookAuth = require(at("middlewares/TelnyxWebhookAuth.js"));

/* --- an application ----------------------------------------------------------------------- */
const app = express();
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use("/api/admin/organisation", organisationRoute);
app.post("/webhook", webhookAuth.default, (req, res) => res.status(200).json({ passed: true }));

let server;
let origin;
test.before(async () => {
    await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise((resolve) => server.close(resolve)); });

const TOKEN = `Bearer ${jwt.sign({ uuid: ADMIN.uuid }, process.env.JWT_SECRET)}`;
const http = require("node:http");
const call = (method, route, { token = TOKEN, body, headers = {}, raw } = {}) => new Promise((resolve, reject) => {
    const payload = raw !== undefined ? raw : JSON.stringify(body === undefined ? {} : body);
    const request = http.request(`${origin}${route}`, {
        method,
        headers: Object.assign({ "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }, token ? { Authorization: token } : {}, headers),
    }, (response) => {
        let text = "";
        response.on("data", (chunk) => { text += chunk; });
        response.on("end", () => { let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ } resolve({ status: response.statusCode, body: json }); });
    });
    request.on("error", reject);
    request.end(payload);
});
const save = (details, token) => call("POST", "/api/admin/organisation/add-telnyx-details", { token, body: { uuid: ORG, telnyx_details: details } });

const VALID_KEY = "KEY0" + "A1b2C3d4E5f6G7h8I9j0".repeat(2) + "_xYz-123456789012";
const { publicKey: PUB, privateKey: PRIV } = crypto.generateKeyPairSync("ed25519");
const PUB_B64 = PUB.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
const { publicKey: OTHER_PUB, privateKey: OTHER_PRIV } = crypto.generateKeyPairSync("ed25519");
const OTHER_B64 = OTHER_PUB.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");

/* --- the decisions ------------------------------------------------------------------------ */
test("decisions: what a key, an ID and a public key may look like", () => {
    assert.equal(orgTelnyx.apiKeyProblem(VALID_KEY), "");
    assert.match(orgTelnyx.apiKeyProblem("https://api.telnyx.com/v2"), /web address/);
    assert.match(orgTelnyx.apiKeyProblem("abc123"), /starts with KEY/);
    assert.equal(orgTelnyx.connectionIdProblem("1293384261075731499"), "");
    assert.match(orgTelnyx.connectionIdProblem("app-123"), /digits only/);
    assert.equal(orgTelnyx.publicKeyProblem(PUB_B64), "");
    assert.equal(orgTelnyx.publicKeyProblem(PUB.export({ format: "pem", type: "spki" })), "");
    assert.match(orgTelnyx.publicKeyProblem(VALID_KEY), /API key/);
    assert.match(orgTelnyx.publicKeyProblem("bm90IGEga2V5"), /not a Telnyx webhook public key/);
    const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey.export({ format: "pem", type: "spki" });
    assert.match(orgTelnyx.publicKeyProblem(rsa), /not a Telnyx webhook public key/);
});

test("decisions: a save keeps what is not sent, and refuses to leave fax half set", () => {
    const stored = { telnyx_api_key: "enc:x", telnyx_fax_connection_id: "123456789" };
    const onlyId = orgTelnyx.mergeSave(stored, { telnyx_fax_connection_id: "987654321" });
    assert.deepEqual(onlyId.problems, {});
    assert.equal(onlyId.apiKeyPlain, null);
    assert.equal(onlyId.next.telnyx_api_key, "enc:x");
    assert.deepEqual(onlyId.changed, ["telnyx_fax_connection_id"]);
    const fresh = orgTelnyx.mergeSave({}, { telnyx_fax_connection_id: "987654321" });
    assert.match(fresh.problems.telnyx_api_key, /needs the Telnyx API key/);
    const both = orgTelnyx.mergeSave({ telnyx_public_key: PUB_B64 }, { telnyx_public_key: OTHER_B64, clear_public_key: true });
    assert.match(both.problems.telnyx_public_key, /not both/);
    const cleared = orgTelnyx.mergeSave(Object.assign({ telnyx_public_key: PUB_B64 }, stored), { clear_public_key: true });
    assert.equal(cleared.next.telnyx_public_key, undefined);
    assert.deepEqual(cleared.changed, ["telnyx_public_key"]);
});

/* --- the routes --------------------------------------------------------------------------- */
test("routes: nobody signed in learns nothing, not even what the form wants", async () => {
    reset();
    for (const route of ["add-telnyx-details", "telnyx-status", "telnyx-check"]) {
        const answer = await call("POST", `/api/admin/organisation/${route}`, { token: null, body: { nonsense: true } });
        assert.equal(answer.status, 401, route);
        assert.doesNotMatch(JSON.stringify(answer.body), /uuid|telnyx/i, route);
    }
    assert.equal(world.org.telnyx_details.telnyx_fax_connection_id, "1293384261075731499");
});

test("routes: the Fax Application ID alone can be changed; the stored key stays", async () => {
    reset();
    const answer = await save({ telnyx_fax_connection_id: "2222222222222222222" });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual(answer.body.data.result.changed, ["telnyx_fax_connection_id"]);
    assert.equal(world.org.telnyx_details.telnyx_api_key, "enc:KEY0STOREDKEYSTOREDKEYSTOREDKEYSTORED1234");
    assert.equal(world.org.telnyx_details.telnyx_fax_connection_id, "2222222222222222222");
    assert.doesNotMatch(JSON.stringify(answer.body), /STOREDKEYSTORED/, "the answer never carries the key");
    assert.equal(answer.body.data.result.api_key.last4, "1234");
});

test("routes: a new API key is stored encrypted; a bad one is refused with the reason", async () => {
    reset();
    let answer = await save({ telnyx_api_key: "https://portal.telnyx.com/#/app/api-keys" });
    assert.equal(answer.status, 422);
    assert.match(answer.body.message, /web address/);
    assert.equal(world.org.telnyx_details.telnyx_api_key, "enc:KEY0STOREDKEYSTOREDKEYSTOREDKEYSTORED1234");
    answer = await save({ telnyx_api_key: VALID_KEY });
    assert.equal(answer.status, 200);
    assert.equal(world.org.telnyx_details.telnyx_api_key, `enc:${VALID_KEY}`);
});

test("routes: an organisation with nothing yet must be given both fax values", async () => {
    reset();
    world.org.telnyx_details = null;
    const answer = await save({ telnyx_fax_connection_id: "2222222222222222222" });
    assert.equal(answer.status, 422);
    assert.match(answer.body.message, /API key/);
    assert.equal(world.org.telnyx_details, null);
});

test("routes: status says what is set and where Telnyx must send events, never a secret", async () => {
    reset();
    const answer = await call("POST", "/api/admin/organisation/telnyx-status", { body: { uuid: ORG } });
    assert.equal(answer.status, 200);
    const result = answer.body.data.result;
    assert.equal(result.api_key.set, true);
    assert.equal(result.fax_connection_id, "1293384261075731499");
    assert.equal(result.webhook_urls.inbound, "https://api.example.test/api/fax/webhook/inbound");
    assert.equal(result.webhook_mode, "enforce");
    assert.deepEqual(result.missing, ["telnyx_public_key"]);
    assert.doesNotMatch(JSON.stringify(answer.body), /STOREDKEYSTORED/);
});

test("routes: check asks Telnyx with the stored key and says where the app sends events", async () => {
    reset();
    telnyxAnswers(200, { data: { application_name: "695 fax", active: true, webhook_event_url: "https://api.example.test/api/fax/webhook/inbound", webhook_event_failover_url: "" } });
    let answer = await call("POST", "/api/admin/organisation/telnyx-check", { body: { uuid: ORG } });
    assert.equal(answer.status, 200);
    assert.equal(answer.body.data.result.problem, "");
    assert.equal(answer.body.data.result.inbound_url_ok, true);
    assert.match(world.fetches[0].url, /\/fax_applications\/1293384261075731499$/);
    assert.equal(world.fetches[0].auth, "Bearer KEY0STOREDKEYSTOREDKEYSTOREDKEYSTORED1234");
    assert.doesNotMatch(JSON.stringify(answer.body), /STOREDKEYSTORED/);

    telnyxAnswers(200, { data: { application_name: "695 fax", active: true, webhook_event_url: "https://api.example.test/api/v1/webhook/fax" } });
    answer = await call("POST", "/api/admin/organisation/telnyx-check", { body: { uuid: ORG } });
    assert.match(answer.body.data.result.problem, /old address/);

    telnyxAnswers(401, { errors: [{ title: "Authentication failed" }] });
    answer = await call("POST", "/api/admin/organisation/telnyx-check", { body: { uuid: ORG } });
    assert.equal(answer.body.data.result.key_ok, false);

    telnyxAnswers(404, { errors: [] });
    answer = await call("POST", "/api/admin/organisation/telnyx-check", { body: { uuid: ORG } });
    assert.equal(answer.body.data.result.app_found, false);

    world.telnyx = null;
    answer = await call("POST", "/api/admin/organisation/telnyx-check", { body: { uuid: ORG } });
    assert.equal(answer.body.data.result.reached, false);
});

/* --- the webhook check -------------------------------------------------------------------- */
const signed = (privateKey, body) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = crypto.sign(null, Buffer.from(`${timestamp}|${body}`), privateKey).toString("base64");
    return { "telnyx-signature-ed25519": signature, "telnyx-timestamp": timestamp };
};
const webhook = (headers) => call("POST", "/webhook", { token: null, raw: '{"data":{"event_type":"fax.received"}}', headers });

test("webhook: a key saved on the organisation is used, at once; the server's key still works", async () => {
    reset();
    webhookAuth.forgetCachedKeys();
    const body = '{"data":{"event_type":"fax.received"}}';
    let answer = await webhook(signed(PRIV, body));
    assert.equal(answer.status, 401, "no key anywhere: refused (enforce)");

    assert.equal((await save({ telnyx_public_key: PUB_B64 })).status, 200);
    answer = await webhook(signed(PRIV, body));
    assert.equal(answer.status, 200, "the organisation's key, the moment it is saved");

    process.env.TELNYX_PUBLIC_KEY = OTHER_B64;
    answer = await webhook(signed(OTHER_PRIV, body));
    assert.equal(answer.status, 200, "the server's key");
    answer = await webhook(signed(PRIV, body));
    assert.equal(answer.status, 200, "the organisation's key, beside a different server key");

    const stranger = crypto.generateKeyPairSync("ed25519").privateKey;
    answer = await webhook(signed(stranger, body));
    assert.equal(answer.status, 401, "a key nobody saved");
    answer = await webhook({});
    assert.equal(answer.status, 401, "no signature");
    delete process.env.TELNYX_PUBLIC_KEY;
});
