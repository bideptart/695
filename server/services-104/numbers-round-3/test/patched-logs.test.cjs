/* What the other logs may hold, and where the carrier's key travels - on the
 * patched default-api files, loaded from a dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-logs.test.cjs
 *
 * services/SmsApiService and helpers/responseHelper are the real ones, with
 * their real loggers: what they write goes to logs/ BESIDE the dist under test
 * (a scratch copy), and is read back from those files. Only the HTTP library is
 * a stand-in. Every "secret" below is made up for this file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const DIST = process.env.NUMBERS_ROUND3_DIST;
assert.ok(DIST, "set NUMBERS_ROUND3_DIST to a patched dist directory");
assert.ok(!DIST.startsWith("/var/www/"), "this test writes log files beside the dist: give it a copy, never the live tree");
const at = (rel) => path.join(DIST, rel);

const FAKE_KEY = "KEY0199A1B2C3D4E5F60718293A4B5C6D7E_zYxWvUtSrQpOnMlKjIhGfE";
const VIEWER_CODE = "viewer-code-7Hq2ExampleExample";

/* --- the HTTP library the SMS service is called with ------------------------------ */
const sent = [];
let answer = () => ({ status: 200, data: { success: true, data: { message: "Fax queued", result: { faxId: "fax-1" } } } });
{
    const filename = require.resolve("axios", { paths: [DIST] });
    const mod = new Module(filename);
    const http = { create: () => async (config) => { sent.push(config); return answer(config); }, isAxiosError: () => false };
    mod.filename = filename; mod.loaded = true; mod.exports = Object.assign({}, http, { default: http });
    require.cache[filename] = mod;
}
process.env.SMS_PORT = "3999";
process.env.PRIVATE_CALL_SECRET = "made-up-internal-secret";

const { SmsApiService } = require(at("services/SmsApiService.js"));
const logDir = path.join(DIST, "..", "logs");
const today = new Date().toISOString().slice(0, 10);
const logText = (name) => { try { return fs.readFileSync(path.join(logDir, `${name}-${today}.log`), "utf8"); } catch (error) { return ""; } };
/* winston writes when it gets round to it */
const waitFor = async (check) => { for (let i = 0; i < 100; i += 1) { if (check()) return true; await new Promise((resolve) => setTimeout(resolve, 20)); } return false; };
const USER = { company_uuid: "c-1", uuid: "u-1", role: "ADMIN" };

/* =============================================================================
 * F7. The carrier's key travels in a header
 * ========================================================================== */

test("a fax send: the carrier's credentials go in the x-fax-carrier header and are not in the body", async () => {
    sent.length = 0;
    const body = { from: "+12125550100", to: "+14155550199", mediaUrl: "https://api.example.invalid/fax/x.pdf", pageCount: 2, telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "2791200000000000001" }, usage_charge_deducted: true };
    const before = JSON.stringify(body);
    await SmsApiService.callSmsApi("fax/send", "POST", body, USER);
    assert.equal(sent.length, 1);
    const [config] = sent;
    assert.equal(config.url, "http://localhost:3999/api/v1/fax/send");
    assert.deepEqual(JSON.parse(config.headers["x-fax-carrier"]), { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "2791200000000000001" });
    assert.deepEqual(config.data, { from: "+12125550100", to: "+14155550199", mediaUrl: "https://api.example.invalid/fax/x.pdf", pageCount: 2, usage_charge_deducted: true });
    assert.equal(JSON.stringify(config.data).includes("KEY0199"), false, "NEGATIVE CONTROL: nothing of the key is in the body the SMS service's request log writes");
    assert.equal(JSON.stringify(body), before, "the caller's own object still has them: the charge and the answer are worked out from it as before");
    /* the headers every call has always carried are still there */
    assert.deepEqual([config.headers["X-Tenant-company_uuid"], config.headers["X-User-uuid"], config.headers["x-secure-code"]], ["c-1", "u-1", "made-up-internal-secret"]);
});

test("every other call to the SMS service is sent exactly as before: no header, the body as it was given", async () => {
    for (const [endpoint, data] of [["fax/list", { filters: { faxMessageId: "1_2" } }], ["fax/usage", { lines: ["+12125550100"] }], ["fax/ledger", { page: 1, limit: 50 }], ["fax/webhook/inbound", { data: { payload: {} }, telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "x" } }]]) {
        sent.length = 0;
        await SmsApiService.callSmsApi(endpoint, "POST", data, USER);
        assert.equal(Object.prototype.hasOwnProperty.call(sent[0].headers, "x-fax-carrier"), false, endpoint);
        assert.equal(sent[0].data, data, `${endpoint}: the same object`);
    }
    /* a send with nothing usable on it goes as it is - the SMS service refuses it, as before */
    sent.length = 0;
    const bare = { from: "+12125550100", to: "+14155550199" };
    await SmsApiService.callSmsApi("fax/send", "POST", bare, USER);
    assert.deepEqual([Object.prototype.hasOwnProperty.call(sent[0].headers, "x-fax-carrier"), sent[0].data === bare], [false, true]);
    /* a header from one call does not ride along on the next */
    sent.length = 0;
    await SmsApiService.callSmsApi("fax/send", "POST", { telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "x" } }, USER);
    await SmsApiService.callSmsApi("fax/list", "POST", {}, USER);
    assert.deepEqual(sent.map((config) => Object.prototype.hasOwnProperty.call(config.headers, "x-fax-carrier")), [true, false]);
});

/* =============================================================================
 * F3. logs/combined-<date>.log and logs/errors-<date>.log
 * ========================================================================== */

test("NEGATIVE CONTROL: default-api's own log of a call to the SMS service cannot hold the key, even if the answer carried it", async () => {
    /* it logs the ANSWER of every call (not what it sent). An answer would never carry the key - but if one did: */
    const marker = `marker-${Date.now()}`;
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { telnyx_details: { telnyx_api_key: FAKE_KEY }, echoed: `sent with ${FAKE_KEY}`, payment_intent: "pi_3QxTestAbc123_secret_Zk9ExampleExample" } } } });
    try {
        await SmsApiService.callSmsApi("fax/send", "POST", { telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "x" } }, USER);
    } finally {
        answer = () => ({ status: 200, data: { success: true, data: { message: "ok", result: {} } } });
    }
    assert.ok(await waitFor(() => logText("combined").includes(marker)), "the call is in logs/combined-<date>.log");
    const line = logText("combined").split("\n").filter((text) => text.includes(marker)).pop();
    assert.equal(line.includes("zYxWvUtSrQpOnMlKjIhGfE"), false, "not the key");
    assert.equal(line.includes(FAKE_KEY), false);
    assert.equal(line.includes("Zk9ExampleExample"), false, "nor a payment's client secret");
    assert.ok(line.includes("Sms API call successful: http://localhost:3999/api/v1/fax/send"), "the rest of the line is as it was");
    assert.equal(logText("combined").includes("x-fax-carrier"), false, "and what was SENT is not logged at all: neither the header's name nor its value");
});

test("an error caught on a route is written with its address redacted, in both files", async () => {
    const { catchErrors } = require(at("helpers/responseHelper.js"));
    const marker = `route-marker-${Date.now()}`;
    const out = { statusCode: 200, headersSent: false, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, send(body) { this.body = body; return this; } };
    await catchErrors(async () => { throw Object.assign(new Error(`could not read ${marker}`), { statusCode: 422 }); })(
        { method: "GET", originalUrl: `/api/didw/logs?securityCode=${VIEWER_CODE}&file=requests-${today}.log&token=abc123def456ghi789`, url: "/logs" }, out, () => {});
    assert.equal(out.statusCode, 422, "the caller is answered as before");
    for (const name of ["errors", "combined"]) {
        assert.ok(await waitFor(() => logText(name).includes(marker)), `logs/${name}-<date>.log has the error`);
        const line = logText(name).split("\n").filter((text) => text.includes(marker)).pop();
        assert.equal(line.includes(VIEWER_CODE), false, `${name}: the log viewer's code`);
        assert.equal(line.includes("abc123def456ghi789"), false, `${name}: the token`);
        assert.ok(line.includes(`/api/didw/logs?securityCode=*****&file=requests-${today}.log&token=*****`), `${name}: the address is still readable`);
        const parsed = JSON.parse(line);
        assert.deepEqual([parsed.method, parsed.statusCode, parsed.level], ["GET", 422, "error"], "and the line is still the JSON it was");
    }
});

test("every logger that writes those two files goes through the redaction, and so does the access log", () => {
    const loggers = [
        "helpers/responseHelper.js", "services/CalendarApiService.js", "services/CampaignApiService.js", "services/CRMApiService.js", "services/ContactApiService.js",
        "services/ContactApiServiceOld.js", "services/MediaApiService.js", "services/NotificationApiService.js", "services/SmsApiService.js", "services/SocketApiService.js",
        "services/TenantApiService.js", "services/VideoApiService.js", "services/admin/TenantApiService.js", "services/admin/VideoApiService.js",
    ];
    for (const rel of loggers) {
        const src = fs.readFileSync(at(rel), "utf8");
        assert.equal((src.match(/redactedFormat\(winston_1\.default\)/g) || []).length, 1, rel);
        assert.match(src, /winston_1\.default\.format\.json\(\), \/\*MCM_NUMBERS_ROUND3_V1\*\/ require\("(\.\/|\.\.\/helpers\/|\.\.\/\.\.\/helpers\/)numbersRound3"\)\.redactedFormat\(winston_1\.default\)/, rel);
        /* the path it names is this tree's helper */
        const named = src.match(/require\("([^"]*numbersRound3)"\)\.redactedFormat/)[1];
        assert.equal(require.resolve(path.join(path.dirname(at(rel)), named)), at("helpers/numbersRound3.js"), rel);
    }
    /* NEGATIVE CONTROL: no file in the tree builds a logger for errors-/combined- without it */
    const missed = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith(".js")) {
                const src = fs.readFileSync(full, "utf8");
                if (/(errors|combined)-\$\{ymdDate\}\.log/.test(src) && /createLogger/.test(src) && !/redactedFormat/.test(src)) missed.push(path.relative(DIST, full));
            }
        }
    };
    walk(DIST);
    assert.deepEqual(missed, []);
    const app = fs.readFileSync(at("app.js"), "utf8");
    assert.match(app, /app\.use\(\(0, morgan_1\.default\)\(customFormat, \{ stream: require\("\.\/helpers\/numbersRound3"\)\.redactedStream\(accessLogStream\) \}\)\);/);
    assert.equal((app.match(/morgan_1\.default\)\(/g) || []).length, 1, "the access log is written in one place");
});

test("the access log's stream, as installed: an address with a secret in it reaches the file redacted", () => {
    const written = [];
    const { redactedStream } = require(at("helpers/numbersRound3.js"));
    const stream = redactedStream({ write: (line) => written.push(line) });
    stream.write(`GET /api/logs?securityCode=${VIEWER_CODE} 200 2.1 ms 512\n`);
    stream.write("POST /api/fax/ledger 200 14.2 ms 913\n");
    assert.deepEqual(written, ["GET /api/logs?securityCode=***** 200 2.1 ms 512\n", "POST /api/fax/ledger 200 14.2 ms 913\n"]);
});
