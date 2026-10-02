/* The gaps in default-api's log redaction, on the patched files, loaded from a
 * dist/ tree:
 *
 *   LOG_REDACTION_DIST=/path/to/dist node --test test/patched-logs.test.cjs
 *
 * Real, from the tree under test: services/SmsApiService, MediaApiService and
 * admin/TenantApiService with their own winston loggers, helpers/responseHelper,
 * middlewares/Logger, morgan through the installed stream, and the two files
 * that write the [MASTER_OTP] lines. What the loggers write goes to logs/
 * BESIDE the dist under test (and, for the admin service, to dist/logs/ - that
 * is the point of one test), and is read back from those files. Only the HTTP
 * library is a stand-in. Every "secret" below is made up for this file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const DIST = process.env.LOG_REDACTION_DIST;
assert.ok(DIST, "set LOG_REDACTION_DIST to a patched dist directory");
assert.ok(!DIST.startsWith("/var/www/"), "this test writes log files beside the dist: give it a copy, never the live tree");
const at = (rel) => path.join(DIST, rel);

const COMPANY = "c0000000-0000-4000-8000-000000000001";
const FAX_FILE = "21281509-aaaa-4bbb-8ccc-0123456789ab.pdf";
const VIDEO_FILE = "room-7731_1790000000-442.mp4";
/* three runs of base64url: the shape of a signed token - Google's ID token for a person */
const ID_TOKEN = ["eyJhbGciOiJSUzI1NiIsImtpZCI6Im1hZGUtdXAifQ", "eyJlbWFpbCI6ImFkYUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBZGEifQ", "c2lnbmF0dXJlLW1hZGUtdXAtZm9yLXRoaXMtZmlsZQ"].join(".");

/* --- the HTTP library the services call each other with --------------------------- */
let answer = () => ({ status: 200, data: { success: true, data: { message: "ok", result: {} } } });
const stand = (name, exports) => {
    const filename = require.resolve(name, { paths: [DIST] });
    const mod = new Module(filename);
    mod.filename = filename; mod.loaded = true; mod.exports = exports;
    require.cache[filename] = mod;
};
{
    const http = { create: () => Object.assign(async (config) => answer(config), { interceptors: { request: { use() {} }, response: { use() {} } }, defaults: {} }), isAxiosError: () => false };
    stand("axios", Object.assign({}, http, { default: http }));
    const retry = Object.assign(() => undefined, { exponentialDelay: () => 0, isNetworkOrIdempotentRequestError: () => false });
    stand("axios-retry", Object.assign(retry, { default: retry }));
}
Object.assign(process.env, { SMS_PORT: "3999", MEDIA_PORT: "3005", TENANT_PORT: "3002", PRIVATE_CALL_SECRET: "made-up-internal-secret" });
delete process.env.SERVICE_LOG_BODIES;

const { SmsApiService } = require(at("services/SmsApiService.js"));
const { MediaApiService } = require(at("services/MediaApiService.js"));
const today = new Date().toISOString().slice(0, 10);
const LOGS = path.join(DIST, "..", "logs");
const INNER_LOGS = path.join(DIST, "logs");
const logText = (name, dir = LOGS) => { try { return fs.readFileSync(path.join(dir, `${name}-${today}.log`), "utf8"); } catch (error) { return ""; } };
/* winston writes when it gets round to it */
const waitFor = async (check) => { for (let i = 0; i < 150; i += 1) { if (check()) return true; await new Promise((resolve) => setTimeout(resolve, 20)); } return false; };
const lineWith = (name, marker, dir) => logText(name, dir).split("\n").filter((text) => text.includes(marker)).pop();
const USER = { company_uuid: COMPANY, uuid: "u-1", role: "ADMIN" };
const ROWS = Array.from({ length: 400 }, (_, i) => ({ uuid: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, email: `person${i}@example.com`, first_name: "Ada", phone: `+1212555${String(i).padStart(4, "0")}`, storedMediaUrl: `https://api.example.invalid/api/media/direct/${COMPANY}/fax/${FAX_FILE}` }));

/* =============================================================================
 * The service log: an internal call's answer is not written whole
 * ========================================================================== */

test("NEGATIVE CONTROL: the answer of an internal call is written as what it said about itself - a list as its length, never its rows", async () => {
    const marker = `list-marker-${Date.now()}`;
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { rows: ROWS, count: ROWS.length, page: 1 } } } });
    await SmsApiService.callSmsApi("fax/list", "POST", { page: 1, limit: 400 }, USER);
    assert.ok(await waitFor(() => logText("combined").includes(marker)), "the call is in logs/combined-<date>.log");
    const line = lineWith("combined", marker);
    assert.ok(line.length < 600, `the line is ${line.length} characters, not the ${JSON.stringify(ROWS).length} of the answer`);
    assert.equal(/person\d+@example\.com|\+1212555\d{4}|"first_name"/.test(line), false, "not one row, not one address, not one number");
    assert.deepEqual(JSON.parse(line).responseData, { success: true, data: { message: marker, result: { rows: "[list of 400]", count: 400, page: 1 } } });
    assert.deepEqual([JSON.parse(line).responseStatus, JSON.parse(line).level, JSON.parse(line).message], [200, "info", "Sms API call successful: http://localhost:3999/api/v1/fax/list"], "the rest of the line is what it was, and still a line of JSON");
});

test("NEGATIVE CONTROL: SERVICE_LOG_BODIES=full writes whole answers again, still through the redaction - and no other value does", async () => {
    for (const [setting, whole] of [["full", true], ["FULL", true], ["true", false], ["summary", false], ["", false]]) {
        const marker = `switch-${setting || "empty"}-${Date.now()}`;
        answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { rows: ROWS.slice(0, 3), count: 3 } } } });
        process.env.SERVICE_LOG_BODIES = setting;
        try { await SmsApiService.callSmsApi("fax/list", "POST", { page: 1 }, USER); } finally { delete process.env.SERVICE_LOG_BODIES; }
        assert.ok(await waitFor(() => logText("combined").includes(marker)));
        const line = lineWith("combined", marker);
        assert.equal(line.includes("person2@example.com"), whole, `SERVICE_LOG_BODIES=${JSON.stringify(setting)}`);
        assert.equal(line.includes(FAX_FILE) || line.includes("21281509"), false, "whichever it is, a document's address is not in it");
        if (whole) assert.ok(line.includes('"storedMediaUrl":"*****"'), "a whole answer is still redacted");
    }
});

test("NEGATIVE CONTROL: a text of an answer is redacted before it is cut, and a line is made short before it meets the ceiling - through the real logger", async () => {
    /* a signed token longer than the cut, under a name nothing would guess; and JSON in a text whose password the cut would fall inside */
    const long = ["eyJhbGciOiJSUzI1NiIsImtpZCI6Im1hZGUtdXAifQ", `eyJ${"bWFkZS11cC1wYXlsb2Fk".repeat(40)}`, "c2lnbmF0dXJlLW1hZGUtdXAtZm9yLXRoaXMtZmlsZQ"].join(".");
    const inner = `${"x".repeat(285)}{"user":"ada","password":"hunter2-made-up-and-long-enough-to-cross"}${"y".repeat(100)}`;
    let marker = `cut-marker-${Date.now()}`;
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { blob: long, detail: inner } } } });
    await SmsApiService.callSmsApi("fax/list", "POST", { page: 1 }, USER);
    assert.ok(await waitFor(() => logText("combined").includes(marker)));
    let line = lineWith("combined", marker);
    assert.equal(line.includes("eyJ"), false, "nothing of the token: not its header, not the beginning of who it is for");
    assert.equal(line.includes("hunter2"), false, "nothing of the password the cut fell inside");
    assert.equal(JSON.parse(line).responseData.data.result.blob, `*****...[cut: ${long.length} characters in all]`);
    /* an answer of megabytes: summarised to a short line, which is searched - not withheld for its length */
    marker = `big-marker-${Date.now()}`;
    const many = Array.from({ length: 12000 }, (_, i) => ({ uuid: `u-${i}`, email: `person${i}@example.com`, note: "x".repeat(300) }));
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, token: "tokMADEUP9f8e7d6c5b4a", result: { rows: many } } } });
    assert.ok(JSON.stringify(many).length > 3 * 1024 * 1024);
    await SmsApiService.callSmsApi("fax/list", "POST", { page: 1 }, USER);
    assert.ok(await waitFor(() => logText("combined").includes(marker)));
    line = lineWith("combined", marker);
    assert.ok(line.length < 600 && !line.includes("withheld"), `the line is ${line.length} characters`);
    assert.deepEqual(JSON.parse(line).responseData.data, { message: marker, token: "*****", result: { rows: "[list of 12000]" } });
    /* THE CONTROL: with whole answers asked for, that same line is longer than the ceiling - and is then not searched, and not written */
    marker = `whole-marker-${Date.now()}`;
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { rows: many } } } });
    const before = logText("combined").length;
    process.env.SERVICE_LOG_BODIES = "full";
    try { await SmsApiService.callSmsApi("fax/list", "POST", { page: 1 }, USER); } finally { delete process.env.SERVICE_LOG_BODIES; }
    assert.ok(await waitFor(() => /\[withheld: \d+ bytes, too long to scan\]\n?$/.test(logText("combined").slice(before))), "its length, and nothing of it");
    assert.equal(logText("combined").slice(before).includes("person11999@example.com"), false);
});

test("an error's line is the line it was: its message and its stack are kept whole", async () => {
    const { catchErrors } = require(at("helpers/responseHelper.js"));
    const marker = `stack-marker-${Date.now()}`;
    const out = { statusCode: 200, headersSent: false, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, send(body) { this.body = body; return this; } };
    const thrown = Object.assign(new Error(`could not read ${marker}`), { statusCode: 422 });
    await catchErrors(async () => { throw thrown; })({ method: "GET", originalUrl: "/api/x", url: "/x" }, out, () => {});
    assert.ok(await waitFor(() => logText("errors").includes(marker)));
    const parsed = JSON.parse(lineWith("errors", marker));
    assert.equal(parsed.error, thrown.stack, "the stack, whole");
    assert.deepEqual([parsed.method, parsed.statusCode, parsed.level, parsed.endpoint], ["GET", 422, "error", "/api/x"]);
});

/* =============================================================================
 * Gap (a): a document's address in the forms the platform uses inside itself
 * ========================================================================== */

test("NEGATIVE CONTROL gap a: the media service's own address of a document, and the endpoint a failed call names, do not reach the service logs", async () => {
    /* a call that succeeds: the address it was made to is in the message */
    answer = () => ({ status: 200, data: { success: true, data: { message: "ok" } } });
    await MediaApiService.callMediaApi(`direct/${COMPANY}/video_recording/${VIDEO_FILE}`, "GET");
    assert.ok(await waitFor(() => logText("combined").includes(`api/v1/direct/${COMPANY}/video_recording/`)));
    /* a call that fails: the endpoint is a field of the error's line, in both files */
    answer = () => { throw Object.assign(new Error("Request failed with status code 404"), { response: { status: 404, data: { message: "Not found" } } }); };
    await assert.rejects(MediaApiService.callMediaApi(`direct/${COMPANY}/fax/${FAX_FILE}`, "GET"));
    answer = () => ({ status: 200, data: { success: true, data: { message: "ok", result: {} } } });
    for (const name of ["errors", "combined"]) {
        assert.ok(await waitFor(() => logText(name).includes(`"endpoint":"direct/${COMPANY}/fax/`)), `logs/${name}-<date>.log has the failed call`);
        const text = logText(name);
        assert.equal(text.includes(FAX_FILE) || text.includes("21281509"), false, `${name}: the fax's file name`);
        assert.ok(text.includes(`"endpoint":"direct/${COMPANY}/fax/*****"`), `${name}: whose document it was is still readable`);
    }
    const combined = logText("combined");
    assert.equal(combined.includes(VIDEO_FILE) || combined.includes("7731"), false, "the recording's file name");
    assert.ok(combined.includes(`Media server call successful: http://localhost:3005/api/v1/direct/${COMPANY}/video_recording/*****`));
});

/* =============================================================================
 * Gap (d): the second log directory
 * ========================================================================== */

test("gap d: the two administrator services write into dist/logs/, not logs/ - and what they write there goes through the same redaction and the same summary", async () => {
    const { TenantApiService } = require(at("services/admin/TenantApiService.js"));
    const marker = `inner-marker-${Date.now()}`;
    answer = () => ({ status: 200, data: { success: true, data: { message: marker, result: { rows: ROWS, count: ROWS.length }, token: "abc123def456ghi789" } } });
    await TenantApiService.callTenantApi("mcm_test", `user/list?credential=${ID_TOKEN}`, "POST", { page: 1 }, USER);
    answer = () => ({ status: 200, data: { success: true, data: { message: "ok", result: {} } } });
    assert.ok(await waitFor(() => logText("combined", INNER_LOGS).includes(marker)), "the call is in dist/logs/combined-<date>.log");
    assert.equal(logText("combined").includes(marker), false, "and not in logs/ - which is why the rotation, the modes and the scrub must know both directories");
    const line = lineWith("combined", marker, INNER_LOGS);
    assert.equal(/person\d+@example\.com/.test(line) || line.includes("abc123def456ghi789") || line.includes("eyJ"), false);
    assert.deepEqual(JSON.parse(line).responseData.data.result, { rows: "[list of 400]", count: 400 });
    assert.ok(line.includes("user/list?credential=*****"));
    /* why: both resolve "../../logs" from one directory deeper than every other file that does */
    for (const rel of ["services/admin/TenantApiService.js", "services/admin/VideoApiService.js"]) {
        assert.match(fs.readFileSync(at(rel), "utf8"), /const logDir = path_1\.default\.join\(__dirname, "\.\.\/\.\.\/logs"\);/, rel);
    }
});

/* =============================================================================
 * Gap (b): what a sign-in with Google posts
 * ========================================================================== */

const requestLogged = async ({ method = "POST", url, body, answer: sent, contentType = "application/json" }) => {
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
        response.end(sent);
        return written.join("");
    } finally {
        Object.assign(fs, { appendFile, existsSync, mkdirSync });
    }
};

/* One request's line in the access log: morgan itself, writing through the
   stream app.js installs (helpers/numbersRound3: redactedStream). */
const accessLogged = async (method, url) => {
    const morgan = require(require.resolve("morgan", { paths: [DIST] }));
    const lines = [];
    const log = morgan(":method :url :status", { stream: require(at("helpers/numbersRound3.js")).redactedStream({ write: (line) => lines.push(line) }) });
    await new Promise((resolve) => {
        const res = { statusCode: 200, getHeader() {}, on(event, done) { if (event === "finish") setImmediate(done); }, once(event, done) { if (event === "finish") setImmediate(done); }, emit() {}, headersSent: true, _header: "x", writableEnded: true, finished: true };
        log({ method, url, originalUrl: url, headers: {}, socket: {} }, res, () => {});
        setTimeout(resolve, 60);
    });
    return lines;
};

test("NEGATIVE CONTROL gap b: the request log of a sign-in with Google does not hold the person's ID token - nor does any log hold a signed token under another name", async () => {
    const body = { credential: ID_TOKEN, device_id: "d-1" };
    const text = await requestLogged({ url: "/api/auth/google", body, answer: JSON.stringify({ success: true, data: { result: { session: ID_TOKEN, user: { email: "ada@example.com" } } } }) });
    assert.equal(text.includes("eyJ"), false, "not in the request's body, not in the answer");
    assert.match(text, /URL: api\.example\.invalid\/api\/auth\/google - Body: \{"credential":"\*{5}","device_id":"d-1"\}/);
    assert.match(text, /"session":"\*{5}","user":\{"email":"ada@example\.com"\}/, "under a name nothing would guess, the value says what it is; the rest of the answer is as it was");
    assert.deepEqual(body, { credential: ID_TOKEN, device_id: "d-1" }, "the request the handler is given is not touched");
    /* the access log, written by morgan itself through the installed stream */
    const lines = await accessLogged("GET", `/api/auth/google/callback?credential=${ID_TOKEN}&state=1`);
    assert.equal(lines.join("").includes("eyJ"), false);
    assert.ok(lines.join("").includes("/api/auth/google/callback?credential=*****&state=1"), lines.join(""));
});

test("NEGATIVE CONTROL: a request whose body is longer than the ceiling is written to the request log as its length and which request it was - the logger does not search it, and is not held by it", async () => {
    /* what the review sent: a JSON body whose text repeats the beginning of a rule's pattern */
    for (const piece of ["eyJaaaaaaaaa-", "[MASTER_OTP] ", '\\"otp\\": \\"']) {
        const body = { note: piece.repeat(Math.ceil(300 * 1024 / piece.length)), password: "hunter2-made-up" };
        const started = Date.now();
        const text = await requestLogged({ url: "/api/anything?token=tokMADEUP9f8e7d&page=2", body, answer: JSON.stringify({ success: false, token: "tokMADEUP9f8e7d" }) });
        const took = Date.now() - started;
        assert.ok(took < 1000, `${took} ms for 300 kB of ${JSON.stringify(piece)}`);
        /* its length; and, read from the head the logger made, the time, the method, the address without its query, the status - nothing of either body */
        assert.ok(/^\n\[withheld: \d+ bytes, too long to scan\] \d{4}-\d{2}-\d{2}T[\d:.]+Z POST api\.example\.invalid\/api\/anything -> 200\n$/.test(text), JSON.stringify(text.slice(0, 160)) + JSON.stringify(text.slice(-40)));
        for (const secret of ["hunter2", "tokMADEUP", "page=2", piece.slice(0, 8)]) assert.equal(text.includes(secret), false, secret);
    }
    /* a body under it is searched, and quickly, whatever it repeats */
    for (const piece of ["eyJaaaaaaaaa-", "[MASTER_OTP] ", '\\"otp\\": \\"']) {
        const started = Date.now();
        const text = await requestLogged({ url: "/api/anything", body: { note: piece.repeat(Math.floor(120 * 1024 / piece.length)), password: "hunter2-made-up" }, answer: JSON.stringify({ success: false }) });
        assert.ok(Date.now() - started < 1000, `${Date.now() - started} ms for 120 kB of ${JSON.stringify(piece)}`);
        assert.ok(text.includes('"password":"*****"') && text.includes("URL: api.example.invalid/api/anything"), text.slice(0, 120));
    }
});

test("NEGATIVE CONTROL: the request apply-log-redaction.sh sends after the restart is in the access log, and none of its three made-up values is", async () => {
    /* exactly what the script sends: a value under the name `credential`, a
       signed token under a name nothing would guess, and a document's address
       in the platform's internal form */
    const id = "mcmprobe20261002-101500";
    const value = "probe-value-20261002-101500-12345";
    const token = "eyJwcm9iZS1oZWFkZXI.eyJwcm9iZS1ib2R5LTEyMzQ1.probe-20261002-101500-12345";
    const file = "sheet-12345-6789.pdf";
    const lines = (await accessLogged("POST", `/api/fax/list?probe=${id}&credential=${value}&seen=${token}&doc=direct/mcmprobe/fax/${file}`)).join("");
    assert.ok(lines.includes(`probe=${id}`), "the request is there, findable by its made-up id");
    assert.equal(lines.includes(value), false, "the value under `credential`");
    assert.equal(lines.includes(token), false, "the signed token under another name");
    assert.equal(lines.includes(file), false, "the document's name");
    assert.ok(lines.includes("doc=direct/mcmprobe/fax/*****"), lines);
});

test("NEGATIVE CONTROL: the request log of a fax send does not hold the stored document's name, which with the company's id is its address", async () => {
    const text = await requestLogged({ url: "/api/fax/send", body: { from: "+12125550100", to: "+14155550199", mediaUrl: `https://api.example.invalid/api/media/direct/${COMPANY}/fax/${FAX_FILE}`, pageCount: 1, fileName: FAX_FILE }, answer: JSON.stringify({ success: true }) });
    assert.equal(text.includes(FAX_FILE) || text.includes("21281509"), false);
    assert.match(text, /"mediaUrl":"\*{5}","pageCount":1,"fileName":"\*{5}\.pdf"/);
    /* an ordinary file name is still readable */
    const plain = await requestLogged({ url: "/api/upload", body: { fileName: "contract.pdf" }, answer: JSON.stringify({ success: true }) });
    assert.match(plain, /"fileName":"contract\.pdf"/);
});

/* =============================================================================
 * The line written when the support sign-in code is used
 * ========================================================================== */

/* The lines themselves - where each is, the names it uses, what it must write -
   are in lines.cjs, which patch-tree.test.sh also runs against a tree whose
   helper another patch's --restore has put back. */
const { SITES, WHOLE, written, everyLine } = require("./lines.cjs");

test("NEGATIVE CONTROL: every line default-api writes straight to pm2's log names a person by the first letter of their address and its domain, or the last four digits of their number - never whole", () => {
    assert.ok(SITES.length >= 26);
    for (const { site, wrote, wanted, threw } of everyLine(DIST)) {
        assert.equal(threw, null, `${site.rel}: ${threw && threw.message}`);
        assert.deepEqual(wrote, wanted.full, site.rel);
        for (const line of wrote) for (const whole of WHOLE) assert.equal(line.includes(whole), false, `${site.rel}: ${whole}`);
    }
    /* "[MASTER_OTP] bypass used" is written in two places: the sign-in by e-mailed code, and the second step of a sign-in */
    const used = written(DIST, "controllers/AuthController.js", /console\.warn\(`\[MASTER_OTP\] bypass used [^\n]*\);/g, { normalizedEmail: "ada.lovelace@example.com", normalizedDeviceId: "7f3c2a10-0000-4000-8000-00000000d001", trustedClientIp: "203.0.113.9" });
    assert.deepEqual(used, Array(2).fill("[MASTER_OTP] bypass used email=a*****@example.com device=7f3c2a10-0000-4000-8000-00000000d001 ip=203.0.113.9 env=production"));
    /* an administrator known only by an id, a caller with no number, a voicemail e-mailed to nobody: written as before */
    assert.deepEqual(written(DIST, "services/MasterOtpSettingService.js", /console\.warn\(`\[MASTER_OTP\] settings changed [^\n]*\);/g,
        { replacements: { updated_by: "u-9" }, normalizeIp: (ip) => ip, clientIp: "::1", enabled: false, ips: [], newOtp: "" }), ["[MASTER_OTP] settings changed by=u-9 ip=::1 enabled=false ips=0 otp_changed=false"]);
    assert.deepEqual(written(DIST, "controllers/MissedCallProcess/index.js", /console\.log\(`missed-call \$\{callUuid\}: ext=[^\n]*no person on that extension`\);/g, { callUuid: "c", extension: "1001", from: "" }),
        ["missed-call c: ext=1001 from=unknown skipped: no person on that extension"]);
    assert.deepEqual(written(DIST, "controllers/VoicemailProcess/index.js", /console\.log\(`voicemail-process \$\{callUuid\}: [^\n]*\);/g,
        { callUuid: "c", decision: { on: false, source: "company" }, result: { transcript: "", emailed_to: "", sent: "", notes: [] } }), ["voicemail-process c: to_text=off (company) transcript=none emailed=no sent=none "]);
    /* nothing else of the sign-in was changed: the other [MASTER_OTP] line, which names no address, is as it was */
    const auth = fs.readFileSync(at("controllers/AuthController.js"), "utf8");
    assert.equal(auth.split("console.warn(`[MASTER_OTP] rejected: correct code, ip not allowed ip=${trustedClientIp} allowlist_size=${masterOtpAllowedIps.length} production=${isProduction}`);").length - 1, 2);
    assert.equal(auth.split("email=${normalizedEmail}").length - 1, 0, "no line of the sign-in is left that writes the address whole");
    assert.equal(auth.split("/*MCM_LOG_REDACTION_V1*/").length - 1, 4);
    /* THE WHOLE TREE: no console line writes `email=`, `by=`, `from=`, `to=` or `customer=` from a name without the guarded mask */
    const unmasked = [];
    const look = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (entry.name !== "logs") look(full); continue; }
            if (!entry.name.endsWith(".js")) continue;
            for (const found of fs.readFileSync(full, "utf8").matchAll(/console\.(?:warn|log|error|info)\(`[^`\n]*\b(?:email|by|from|to|customer|emailed)=\$\{(?!(?:\/\*MCM_LOG_REDACTION_V1\*\/ )?\(\(value\) => \{ try \{ const mask = require\()[^`\n]*`/g)) unmasked.push(`${path.relative(DIST, full)}: ${found[0].slice(0, 60)}`);
        }
    };
    look(DIST);
    assert.deepEqual(unmasked, []);
});

test("NEGATIVE CONTROL: not one of those lines can throw - with a helper that has no such function, or that cannot be loaded, each writes a fixed mask and carries on", () => {
    /* an earlier copy of the helper, as another patch's --restore can put back: it redacts, and knows nothing of maskEmail */
    const earlier = { redactLogText: (text) => text, isSecretKey: () => false };
    for (const helper of [earlier, {}, { maskEmail: "not a function", maskContact: null }, new Error("Cannot find module '../helpers/requestLogRedaction'")]) {
        for (const { site, wrote, wanted, threw } of everyLine(DIST, helper)) {
            assert.equal(threw, null, `${site.rel}: THREW ${threw && threw.message}`);
            assert.deepEqual(wrote, wanted.bare, site.rel);
            for (const line of wrote) for (const whole of WHOLE) assert.equal(line.includes(whole), false, `${site.rel}: ${whole}`);
        }
    }
    /* a function that itself throws: the same */
    const throwing = { maskEmail() { throw new Error("no"); }, maskContact() { throw new Error("no"); } };
    for (const { site, wrote, wanted, threw } of everyLine(DIST, throwing)) { assert.equal(threw, null, site.rel); assert.deepEqual(wrote, wanted.bare, site.rel); }
    /* THE CONTROL: the call as the first cut of this patch made it - require(...).maskEmail(x), unguarded - throws with that same helper,
       and the [TRUSTED_DEVICE] line stands inside the try whose catch sends the person a code after all */
    const unguarded = "console.warn(`[TRUSTED_DEVICE] otp skipped email=${require(\"../helpers/requestLogRedaction\").maskEmail(normalizedEmail)} device=${normalizedDeviceId}`);";
    assert.throws(() => new Function("console", "require", "normalizedEmail", "normalizedDeviceId", unguarded)({ warn() {} }, () => earlier, "ada.lovelace@example.com", "d-1"), /maskEmail is not a function/);
    const auth = fs.readFileSync(at("controllers/AuthController.js"), "utf8");
    assert.equal(/requestLogRedaction"\)\.mask[A-Za-z]+\(/.test(auth), false, "no unguarded call is left in the sign-in");
});

test("NEGATIVE CONTROL: every call of a mask function on the tree is one of the guarded ones, and what it is handed is ONE VALUE - a name, a property, never a body or the text of a request", () => {
    /* every guarded call on the tree, with the function it calls and what it hands it */
    const GUARD = /\(\(value\) => \{ try \{ const mask = require\("(?:\.\.\/)+helpers\/requestLogRedaction"\)\.(mask[A-Za-z]+); return typeof mask === "function" \? mask\(value\) : "\*{5}"; \} catch \(error\) \{ return "\*{5}"; \} \}\)\(/g;
    const calls = [];
    const stray = [];
    const look = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (entry.name !== "logs") look(full); continue; }
            if (!entry.name.endsWith(".js")) continue;
            const rel = path.relative(DIST, full);
            const src = fs.readFileSync(full, "utf8");
            let guarded = 0;
            for (const found of src.matchAll(GUARD)) {
                guarded += 1;
                /* what stands between the bracket that opens the call and the one that closes it */
                let depth = 1, at = found.index + found[0].length;
                const from = at;
                while (depth > 0 && at < src.length) { if (src[at] === "(") depth += 1; else if (src[at] === ")") depth -= 1; at += 1; }
                calls.push({ rel, fn: found[1], handed: src.slice(from, at - 1) });
            }
            if (rel === path.join("helpers", "requestLogRedaction.js")) continue;
            /* any other mention of a mask function of the helper is a call that is not guarded */
            const mentions = (src.match(/requestLogRedaction"\)\.mask[A-Za-z]+|\.mask(?:Email|Phone|Contact)\(/g) || []).length;
            if (mentions !== guarded) stray.push(`${rel}: ${mentions} mentions, ${guarded} guarded`);
        }
    };
    look(DIST);
    assert.deepEqual(stray, [], "a call of a mask function that is not one of the guarded ones");
    assert.equal(calls.length, 34);
    /* WHAT EACH IS HANDED: these, and nothing else. A new call site is added here by somebody who has looked at what it hands over. */
    const ONE_VALUE = new Set([
        "normalizedEmail",
        'replacements.updated_by_email || replacements.updated_by || "unknown"',
        'data.updated_by_email || data.updated_by || "unknown"',
        "user.email", "recipient.email || recipient.phone", "actor.email",
        "created === null || created === void 0 ? void 0 : created.email",
        "decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR",
        "decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR",
        "from", "to", 'from || "unknown"', "customer_number", "(0, exports.normaliseNumber)(our)", 'result.emailed_to || "no"',
    ]);
    const handed = [...new Set(calls.map((call) => call.handed))];
    assert.deepEqual(handed.filter((value) => !ONE_VALUE.has(value)), [], "a call that hands over something that is not on the list");
    for (const value of handed) assert.equal(/JSON\.stringify|\bbody\b|\breq\b|\bres\b|\.data\b(?!\.)|\+|`/.test(value), false, `not one value: ${value}`);
    /* and what a value of ANY length costs: nothing - the function looks at no more than a contact's length */
    const redaction = require(at("helpers/requestLogRedaction.js"));
    for (const fn of new Set(calls.map((call) => call.fn))) {
        const started = process.hrtime.bigint();
        for (const piece of [" ", ",", " , ", "a@", "+1 "]) assert.equal(redaction[fn](piece.repeat(5 * 1024 * 1024 / piece.length)).startsWith("*****("), true, fn);
        const took = Number(process.hrtime.bigint() - started) / 1e6;
        assert.ok(took < 50, `${fn}: ${took.toFixed(1)} ms for five texts of 5 MB`);
    }
    /* THE LINE THE REVIEW SENT: the carrier's webhook with a sender of megabytes of spaces - written, masked, at once */
    const { written } = require("./lines.cjs");
    const started = Date.now();
    const line = written(DIST, "controllers/SmsController.js", /console\.warn\(`\[SMS_OFF\] inbound dropped[^\n]*\);/g,
        { companyUuid: "c-1", decodedData: { SMS_SRC_ADDR: `+1${" ".repeat(5 * 1024 * 1024)},2125550100`, SMS_DST_ADDR: "+14155550199" }, keyword: "" });
    assert.ok(Date.now() - started < 200, `${Date.now() - started} ms`);
    assert.deepEqual(line, ["[SMS_OFF] inbound dropped: texting is off for company=c-1 from=*****(5242893 chars) to=*****0199 keyword=none"]);
});

/* =============================================================================
 * What is installed is what is here
 * ========================================================================== */

test("the helpers on the tree are this checkout's, and every service logger still ends in the redaction", () => {
    const here = path.join(__dirname, "..", "..");
    assert.equal(fs.readFileSync(at("helpers/requestLogRedaction.js"), "utf8"), fs.readFileSync(path.join(here, "fax-settlement", "requestLogRedaction.js"), "utf8"));
    assert.equal(fs.readFileSync(at("helpers/numbersRound3.js"), "utf8"), fs.readFileSync(path.join(here, "numbers-round-3", "numbersRound3.js"), "utf8"));
    const redaction = require(at("helpers/requestLogRedaction.js"));
    for (const name of ["redactLogText", "redactStoredLogText", "isSecretKey", "bodyForLog", "maskEmail", "maskPhone", "maskContact", "answerForLog", "serviceLogLine", "serviceLogBodies"]) assert.equal(typeof redaction[name], "function", name);
    assert.ok(Array.isArray(redaction.RULES) && redaction.SCAN_MAX === 256 * 1024);
    let loggers = 0;
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (entry.name !== "logs") walk(full); continue; }
            if (!entry.name.endsWith(".js")) continue;
            const src = fs.readFileSync(full, "utf8");
            if (!/(errors|combined)-\$\{ymdDate\}\.log/.test(src) || !/createLogger/.test(src)) continue;
            loggers += 1;
            assert.match(src, /winston_1\.default\.format\.json\(\), \/\*MCM_NUMBERS_ROUND3_V1\*\/ require\("[^"]*numbersRound3"\)\.redactedFormat\(winston_1\.default\)/, path.relative(DIST, full));
        }
    };
    walk(DIST);
    assert.ok(loggers >= 13, `${loggers} loggers write the service logs`);
    /* and the format they end in is the one that summarises: the installed helper calls the installed redaction */
    assert.match(fs.readFileSync(at("helpers/numbersRound3.js"), "utf8"), /helper\.serviceLogLine\(info, info\[MESSAGE\], process\.env\.SERVICE_LOG_BODIES\)/);
});
