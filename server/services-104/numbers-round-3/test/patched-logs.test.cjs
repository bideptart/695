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

/* =============================================================================
 * S8 / SR2. A fax document's address in the logs
 * ========================================================================== */

/* A fax is somebody's document, and the last part of its address is all that
   is needed to fetch it. (Every name below is made up.) */
const FAX_FILE = "7c2e9a10-made-up-fax-file-41.pdf";
const FAX_ADDRESS = `/api/media/direct/c0000000-0000-4000-8000-000000000001/fax/${FAX_FILE}`;

test("the access log, written by morgan itself through the installed stream: a fax document's address loses its file name", async () => {
    const http = require("node:http");
    const morgan = require(require.resolve("morgan", { paths: [DIST] }));
    const app = fs.readFileSync(at("app.js"), "utf8");
    const format = /const customFormat = "([^"]+)";/.exec(app)[1];
    const written = [];
    const { redactedStream } = require(at("helpers/numbersRound3.js"));
    const log = morgan(format, { stream: redactedStream({ write: (line) => written.push(line) }) });
    const server = http.createServer((request, response) => log(request, response, () => { response.setHeader("content-length", "2"); response.end("ok"); }));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const get = (address) => new Promise((resolve, reject) => http.get({ host: "127.0.0.1", port, path: address }, (response) => { response.resume(); response.on("end", resolve); }).on("error", reject));
    try {
        await get(`${FAX_ADDRESS}?download=1`);
        await get(`/api/media/direct/c0000000-0000-4000-8000-000000000001/video_recording/made-up-meeting-99.mp4`);
        await get(`/api/fax/send?mediaUrl=${encodeURIComponent(`https://api.example.invalid${FAX_ADDRESS}`)}`);
        await get("/api/fax/ledger?page=2");
    } finally { await new Promise((resolve) => server.close(resolve)); }
    assert.ok(await waitFor(() => written.length === 4), "morgan wrote one line a request");
    const text = written.join("");
    assert.equal(text.includes(FAX_FILE), false, "NEGATIVE CONTROL: the fax's file name is in no line");
    assert.equal(text.includes("made-up-fax-file"), false);
    assert.equal(text.includes("made-up-meeting-99"), false, "nor a recording's");
    assert.match(written[0], /^GET \/api\/media\/direct\/c0000000-0000-4000-8000-000000000001\/fax\/\*{5}\?download=1 200 [\d.]+ ms 2\n$/, "whose document it is, that it is a fax, and how the request went are still there");
    assert.match(written[1], /^GET \/api\/media\/direct\/c0000000-0000-4000-8000-000000000001\/video_recording\/\*{5} 200 /);
    assert.match(written[2], /^GET \/api\/fax\/send\?mediaUrl=\*{5} 200 /);
    assert.match(written[3], /^GET \/api\/fax\/ledger\?page=2 200 [\d.]+ ms 2\n$/, "an ordinary line is as it was");
});

test("the error logs: a fax document's address in an error's sentence, and in the address it happened on, loses its file name", async () => {
    const { catchErrors } = require(at("helpers/responseHelper.js"));
    const marker = `fax-document-marker-${Date.now()}`;
    const out = { statusCode: 200, headersSent: false, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, send(body) { this.body = body; return this; } };
    await catchErrors(async () => { throw Object.assign(new Error(`${marker}: could not read https://api.example.invalid${FAX_ADDRESS}`), { statusCode: 422 }); })(
        { method: "GET", originalUrl: FAX_ADDRESS, url: FAX_ADDRESS }, out, () => {});
    for (const name of ["errors", "combined"]) {
        assert.ok(await waitFor(() => logText(name).includes(marker)), `logs/${name}-<date>.log has the error`);
        const lines = logText(name).split("\n").filter((text) => text.includes(marker));
        assert.equal(lines.some((line) => line.includes(FAX_FILE) || line.includes("made-up-fax-file")), false, `NEGATIVE CONTROL (${name}): the file's name is not in the log`);
        assert.equal(lines.every((line) => line.includes("/fax/*****")), true, `${name}: the rest of the address is`);
    }
});

test("the SMS service's answers and errors, as default-api logs them: the carrier's addresses of a fax are masked", async () => {
    sent.length = 0;
    const carrier = "https://s3.carrier.example.invalid/faxes/5d2f-made-up/original.pdf?X-Amz-Signature=89ab0123cdef4567";
    const marker = `fax-answer-marker-${Date.now()}`;
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { faxId: "fax-2", mediaUrl: `https://api.example.invalid${FAX_ADDRESS}`, original_media_url: carrier, preview_url: carrier } } } });
    await SmsApiService.callSmsApi("fax/send", "POST", { from: "+12125550100", to: "+14155550199", mediaUrl: `https://api.example.invalid${FAX_ADDRESS}`, pageCount: 1 }, USER);
    assert.ok(await waitFor(() => logText("combined").includes("fax/send")));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const text = logText("combined") + logText("errors");
    for (const secret of [FAX_FILE, "5d2f-made-up", "89ab0123cdef4567"]) assert.equal(text.includes(secret), false, `NEGATIVE CONTROL: ${secret}`);
});

/* --- the request log (logs/requests-<date>.log), through the installed middleware -------- */
/* One request through middlewares/Logger. Returns what would have been
   appended to the log file; the file is never written. */
const requestLogged = async ({ method = "POST", url, body, answer, contentType = "application/json; charset=utf-8" }) => {
    {
        const filename = require.resolve(at("helpers/CommonHelper.js"));
        if (!require.cache[filename]) {
            const mod = new Module(filename);
            mod.filename = filename; mod.loaded = true; mod.exports = { __esModule: true, default: { getClientIp: async () => "203.0.113.5" } };
            require.cache[filename] = mod;
        }
    }
    const Logger = require(at("middlewares/Logger.js")).default;
    const written = [];
    const { appendFile, existsSync, mkdirSync } = fs;
    fs.appendFile = (file, text, done) => { written.push(text); if (done) done(null); };
    fs.existsSync = () => true;
    fs.mkdirSync = () => undefined;
    try {
        const response = { statusCode: 200, getHeader: (name) => ({ "content-type": contentType })[String(name).toLowerCase()], end() {} };
        let passedOn = false;
        await Logger({ method, url, headers: { host: "api.example.invalid" }, body }, response, () => { passedOn = true; });
        assert.equal(passedOn, true, "the logger must hand the request on");
        response.end(answer);
        return written.join("");
    } finally {
        Object.assign(fs, { appendFile, existsSync, mkdirSync });
    }
};
const CARRIER_FILE = "https://s3.carrier.example.invalid/faxes/4b1e-made-up/original.pdf?X-Amz-Signature=0123abcd4567ef89&X-Amz-Expires=600";

test("the request log: a fax document's address is logged without its file name - the address line of the request", async () => {
    const text = await requestLogged({ method: "GET", url: `${FAX_ADDRESS}?download=1`, body: {}, answer: "%PDF-1.4 ...", contentType: "application/pdf" });
    assert.equal(text.includes(FAX_FILE), false, "NEGATIVE CONTROL: the file's name is not in the request log");
    assert.equal(text.includes("made-up-fax-file"), false);
    assert.match(text, /URL: api\.example\.invalid\/api\/media\/direct\/c0000000-0000-4000-8000-000000000001\/fax\/\*{5}\?download=1/, "the rest of the address - whose document, and that it is a fax - is still readable");
});

test("the request log: the body fields of a send, and of the carrier's events, are masked whole", async () => {
    const send = await requestLogged({ url: "/api/fax/send", body: { from: "+12125550100", to: "+14155550199", mediaUrl: `https://api.example.invalid${FAX_ADDRESS}`, storedMediaUrl: `https://api.example.invalid${FAX_ADDRESS}`, originalMediaUrl: CARRIER_FILE, previewUrl: CARRIER_FILE, pageCount: 2 }, answer: JSON.stringify({ success: true, data: { result: { faxId: "fax-1", mediaUrl: `https://api.example.invalid${FAX_ADDRESS}` } } }) });
    for (const secret of [FAX_FILE, "made-up-fax-file", "4b1e-made-up", "0123abcd4567ef89"]) assert.equal(send.includes(secret), false, `NEGATIVE CONTROL: ${secret}`);
    assert.match(send, /"mediaUrl":"\*{5}","storedMediaUrl":"\*{5}","originalMediaUrl":"\*{5}","previewUrl":"\*{5}","pageCount":2/);
    assert.match(send, /"from":"\+12125550100","to":"\+14155550199"/, "who it is from and to is still there");
    assert.match(send, /Response: 200 - Body: \{"success":true,"data":\{"result":\{"faxId":"fax-1","mediaUrl":"\*{5}"\}\}\}/, "and the answer's copy of the address is masked too");
    const event = await requestLogged({ url: "/api/fax/webhook/inbound", body: { data: { event_type: "fax.received", payload: { fax_id: "f-1", media_url: CARRIER_FILE, original_media_url: CARRIER_FILE, preview_url: CARRIER_FILE, page_count: 3 } } }, answer: JSON.stringify({ success: true }) });
    for (const secret of ["4b1e-made-up", "0123abcd4567ef89", "original.pdf"]) assert.equal(event.includes(secret), false, `NEGATIVE CONTROL: ${secret}`);
    assert.match(event, /"media_url":"\*{5}","original_media_url":"\*{5}","preview_url":"\*{5}","page_count":3/);
});

test("the request log: a fax document's address inside free text - an error's sentence - loses its file name too", async () => {
    const text = await requestLogged({ url: "/api/fax/send", body: { note: `could not read https://api.example.invalid${FAX_ADDRESS}` }, answer: JSON.stringify({ success: false, message: `fetch failed for ${FAX_ADDRESS}` }) });
    assert.equal(text.includes(FAX_FILE), false);
    assert.equal((text.match(/\/fax\/\*{5}/g) || []).length, 2);
});
