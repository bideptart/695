/* Boots the BUILT bundle - the file that gets deployed - and talks to it over
 * HTTP the way default-api does.
 *
 * It is given a throwaway MongoDB (FAX_TEST_MONGO_URL), a MySQL address nothing
 * listens on, and a local server standing in for the carrier's media link and
 * for default-api's internal upload route. It runs from an empty directory so
 * the service's real .env is never read.
 */
const { spawn } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const mongoose = require("mongoose");

const ROOT = path.resolve(__dirname, "..");
const BUNDLE = path.join(ROOT, "dist/src/index.js");
const SECRET = "smoke-internal-secret";
const COMPANY = "cccccccc-3333-4333-8333-cccccccccccc";
const OUR = "+12125550100";
const THEIR = "+14155550199";

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed += 1; return; }
  failed += 1;
  console.log(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const fake = { seen: [], base: "" };
const startFake = () => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      fake.seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", bytes: raw.length });
      const json = (status, payload) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(payload)); };
      if (req.method === "GET" && req.url === "/carrier/in.pdf") { res.writeHead(200, { "Content-Type": "application/pdf" }); return res.end("%PDF-1.4 smoke"); }
      if (req.method === "POST" && req.url === "/api/media/direct/upload/url") {
        if (req.headers.authorization !== `Bearer ${SECRET}`) return json(401, {});
        return json(200, { data: { result: { url: `${fake.base}/bucket/put`, file_name: "stored-in.pdf" } } });
      }
      if (req.method === "PUT" && req.url === "/bucket/put") return json(200, {});
      if (req.url.startsWith("/telnyx/")) return json(200, { data: { id: "should-not-be-called" } });
      return json(404, {});
    });
  });
  server.listen(0, "127.0.0.1", () => { fake.base = `http://127.0.0.1:${server.address().port}`; resolve(server); });
});

const call = (port, route, body, headers = {}) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body ?? {});
  const req = http.request({ host: "127.0.0.1", port, path: `/api/v1/${route}`, method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data), ...headers } }, (res) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => {
      let parsed = null;
      try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* not json */ }
      resolve({ status: res.statusCode, body: parsed });
    });
  });
  req.on("error", reject);
  req.end(data);
});
const message = (r) => r.body?.error?.message ?? r.body?.data?.message ?? null;

(async () => {
  if (!process.env.FAX_TEST_MONGO_URL) { console.log("FAIL run this through test/run-fax-tests.sh"); process.exit(1); }
  const fakeServer = await startFake();
  const port = 39000 + Math.floor(Math.random() * 2000);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fax-smoke-"));
  const child = spawn(process.execPath, [BUNDLE], {
    cwd,
    env: {
      PATH: process.env.PATH, NODE_ENV: "test", PORT: String(port),
      DB_CONNECTION_STR: process.env.FAX_TEST_MONGO_URL, DB_NAME: "fax_bundle_smoke",
      SQL_DB_HOST: "127.0.0.1", SQL_DB_PORT: "1", SQL_DB_USER: "nobody", SQL_DB_PASSWORD: "x", SQL_DB_NAME: "nothing",
      PRIVATE_CALL_SECRET: SECRET,
      MAIN_API_URL: fake.base, WEBHOOK_URL: `${fake.base}/sms/webhook`, TELNYX_API_URL: `${fake.base}/telnyx`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });

  const stop = async (code) => {
    child.kill();
    fakeServer.close();
    await mongoose.disconnect().catch(() => {});
    fs.rmSync(cwd, { recursive: true, force: true });
    console.log(`${passed} passed, ${failed} failed`);
    process.exit(code);
  };

  let up = false;
  for (let i = 0; i < 80 && !up; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    up = await call(port, "fax/list", {}).then((r) => r.status === 401, () => false);
  }
  if (!up) { console.log(`FAIL the bundle did not start\n${log.slice(-800)}`); failed += 1; return stop(1); }

  const tenant = { "x-secure-code": SECRET, "x-tenant-company_uuid": COMPANY, "x-user-uuid": "user-1" };

  /* --- the door ----------------------------------------------------------- */
  for (const route of ["fax/send", "fax/list", "fax/to-number-list", "fax/webhook/inbound", "fax/allowance/claim", "fax/allowance/release", "fax/usage", "fax/ledger"]) {
    const r = await call(port, route, {});
    check(`${route} refuses a caller without the internal secret`, [r.status, message(r)], [401, "Unauthorized internal request"]);
  }
  let r = await call(port, "fax/list", {}, { "x-secure-code": SECRET });
  check("the secret alone is not enough - it must say who is asking", [r.status, message(r)], [401, "Missing required headers"]);
  r = await call(port, "fax/nothing-here", {}, tenant);
  check("a route that does not exist is a 404", r.status, 404);
  r = await call(port, "sms/list", {});
  check("the SMS routes are still there", [r.status, message(r)], [401, "Unauthorized internal request"]);

  /* --- validation --------------------------------------------------------- */
  r = await call(port, "fax/list", {}, tenant);
  check("fax/list needs a conversation", [r.status, message(r)], [422, "A fax conversation is required"]);
  r = await call(port, "fax/list", { filters: { faxMessageId: "'; drop" } }, tenant);
  check("fax/list refuses an id that is not a thread id", [r.status, message(r)], [422, "That is not a fax conversation"]);
  r = await call(port, "fax/to-number-list", {}, tenant);
  check("fax/to-number-list needs a number", [r.status, message(r)], [422, "A fax number is required"]);
  r = await call(port, "fax/send", { from: OUR, to: THEIR, mediaUrl: "x", pageCount: 0, telnyx_details: { telnyx_api_key: "k", telnyx_fax_connection_id: "c" } }, tenant);
  check("fax/send refuses zero pages", [r.status, message(r)], [422, "Page count must be at least 1"]);
  const sendable = {
    from: OUR, to: THEIR, pageCount: 2, mediaUrl: `${fake.base}/api/media/direct/${COMPANY}/fax/a.pdf`,
    telnyx_details: { telnyx_api_key: "k", telnyx_fax_connection_id: "c" },
  };
  for (const bad of ["too-short", "sixteen chars but with spaces", "", null, 1234567890123456]) {
    r = await call(port, "fax/send", { ...sendable, idempotency_key: bad }, tenant);
    check(`fax/send refuses the idempotency key ${JSON.stringify(bad)}`, [r.status, message(r)],
      [422, "The idempotency key must be 16 to 64 letters, digits, hyphens or underscores"]);
  }
  const conversation = { faxMessageId: "12125550100_14155550199" };
  r = await call(port, "fax/list", { filters: { ...conversation, direction: "sideways" } }, tenant);
  check("fax/list refuses a direction that is not one", [r.status, message(r)], [422, "Direction must be outbound or inbound"]);
  r = await call(port, "fax/list", { filters: { ...conversation, status: "queued" } }, tenant);
  check("fax/list refuses a status that is not one of the four", [r.status, message(r)], [422, "Status must be delivered, received, failed or pending"]);
  r = await call(port, "fax/list", { filters: { ...conversation, status: { $ne: "failed" } } }, tenant);
  check("fax/list refuses a status that is a query, not a word", [r.status, message(r)], [422, "Status must be delivered, received, failed or pending"]);
  r = await call(port, "fax/list", { filters: conversation, peek: "true" }, tenant);
  check("fax/list refuses a peek that is not a boolean", [r.status, message(r)], [422, "Peek must be true or false"]);
  r = await call(port, "fax/list", { filters: { ...conversation, direction: "inbound", status: "pending" }, peek: true }, tenant);
  check("fax/list accepts the filters and peek", [r.status, r.body?.data?.result?.rows], [200, []]);

  r = await call(port, "fax/send", { ...sendable, allowance_pages: 3, allowance_period: "2026-10" }, { "x-secure-code": "not-the-secret", "x-tenant-company_uuid": COMPANY, "x-user-uuid": "user-1" });
  check("a wrong secret is no better than none", [r.status, message(r)], [401, "Unauthorized internal request"]);
  for (const [bad, why] of [
    [{ allowance_pages: 3 }, "more allowance pages than pages"], [{ allowance_pages: -1 }, "a negative count"],
    [{ allowance_pages: 1.5 }, "half a page"], [{ allowance_pages: "one" }, "a word"],
  ]) {
    r = await call(port, "fax/send", { ...sendable, ...bad }, tenant);
    check(`fax/send refuses ${why} from the allowance`, [r.status, message(r)], [422, "Allowance pages must be a whole number from 0 to the page count"]);
  }
  r = await call(port, "fax/send", { ...sendable, allowance_pages: 1, allowance_period: "October" }, tenant);
  check("fax/send refuses an allowance month that is not one", [r.status, message(r)], [422, "Allowance period must be a month, as YYYY-MM"]);

  /* --- the numbers table is unreachable: nothing may be sent --------------- */
  r = await call(port, "fax/send", sendable, tenant);
  check("with the numbers table away, a send is refused as temporary", r.status, 503);
  r = await call(port, "fax/send", { ...sendable, idempotency_key: "smoke-key-0123456789" }, tenant);
  check("...the same with an idempotency key", r.status, 503);
  r = await call(port, "fax/send", { ...sendable, allowance_pages: 2, allowance_period: "2026-10" }, tenant);
  check("...and with pages from the allowance: they are accepted, and the line is still checked", r.status, 503);
  check("...and the carrier was never called", fake.seen.filter((s) => s.url.startsWith("/telnyx/")).length, 0);

  /* --- the carrier's credentials, and the request log ----------------------- */
  /* The service writes every request's body to logs/requests-<date>.log beside
     the bundle, and keeps the file. A header is not written there, so that is
     where default-api puts the carrier's key. The key below is made up, in the
     shape of a real one: KEY, 32 hex, "_", 22 letters. */
  const FAKE_KEY_ID = ["KEY", "0193A4B5C6D7E8F9", "0A1B2C3D4E5F6071"].join("");
  const FAKE_KEY_SECRET = ["qWertYuiop", "AsdfGhjklZxc"].join("");
  const FAKE_KEY = `${FAKE_KEY_ID}_${FAKE_KEY_SECRET}`;
  const LOGS = path.join(ROOT, "logs");
  const requestLogs = () => (fs.existsSync(LOGS) ? fs.readdirSync(LOGS).filter((name) => /^requests-.*\.log$/.test(name)) : []);
  const logMark = () => Object.fromEntries(requestLogs().map((name) => [name, fs.statSync(path.join(LOGS, name)).size]));
  /* What the bundle has written to its request log since a mark was taken. */
  const loggedSince = (mark) => requestLogs().map((name) => {
    const whole = fs.readFileSync(path.join(LOGS, name));
    return whole.subarray(mark[name] ?? 0).toString("utf8");
  }).join("");
  const { telnyx_details: inTheBody, ...withoutCredentials } = sendable;
  const carrier = { "x-fax-carrier": JSON.stringify({ telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "smoke-connection" }) };

  /* The same request names its document as somebody hostile might: a path, a
     line break and a header, markup. The name is a field of the body, so it is
     in the log - written by JSON, which writes a line break as two characters
     and so cannot be made to start a line of the log. */
  const HOSTILE_NAME = "a\r\nSet-Cookie: x=1\n[2026-01-01T00:00:00.000Z] Request: POST forged ../../etc/passwd <img src=x onerror=alert(1)>.pdf";
  let mark = logMark();
  r = await call(port, "fax/send", { ...withoutCredentials, to: "+14155550142", fileName: HOSTILE_NAME }, { ...tenant, ...carrier });
  check("credentials in the x-fax-carrier header are taken: the send gets as far as checking the line", r.status, 503);
  let written = loggedSince(mark);
  check("...the request is in the request log, with its ordinary fields", [written.includes("fax/send"), written.includes('"to":"+14155550142"')], [true, true]);
  const entries = written.split("\n").filter((line) => line !== "");
  check("...as one line for the request and one for the answer, whatever the document was called",
    [entries.length, /^\[[^\]]+\] Request: POST \S+\/api\/v1\/fax\/send - Body: \{.*\}$/.test(entries[0] ?? ""), /^\[[^\]]+\] Response: 503 - Body: \{.*\}$/.test(entries[1] ?? "")],
    [2, true, true]);
  check("...the name's line breaks written out as text, not as line breaks",
    [written.includes("\r"), written.includes('"fileName":"a\\r\\nSet-Cookie: x=1\\n[2026-01-01T00:00:00.000Z] Request: POST forged'), written.split("\n").filter((line) => /Request: POST forged/.test(line) && !/fax\/send/.test(line)).length],
    [false, true, 0]);
  check("...and nothing of the key is: not the key, not either half of it, not its field, not the header",
    [FAKE_KEY, FAKE_KEY_ID, FAKE_KEY_SECRET, "telnyx_details", "telnyx_api_key", "smoke-connection", "x-fax-carrier"].filter((secret) => written.includes(secret)), []);
  check("...nor in what was sent back", JSON.stringify(r.body).includes("KEY"), false);

  r = await call(port, "fax/send", withoutCredentials, tenant);
  check("with credentials in neither the header nor the body, a send is refused", [r.status, message(r)], [422, "Fax is not configured for this account."]);
  for (const [bad, why] of [
    ["", "an empty header"], ["not json", "a header that is not JSON"], [JSON.stringify({ telnyx_api_key: FAKE_KEY }), "a header with no connection"],
    [JSON.stringify({ telnyx_api_key: "", telnyx_fax_connection_id: "c" }), "a header with an empty key"],
  ]) {
    r = await call(port, "fax/send", sendable, { ...tenant, "x-fax-carrier": bad });
    check(`fax/send refuses ${why}, even beside credentials in the body`, [r.status, message(r)], [422, "Fax is not configured for this account."]);
    check("...without saying it back", JSON.stringify(r.body).includes("KEY"), false);
  }

  /* The same key sent the old way, in the body, by a default-api that has not
     changed yet. The service's logger used to write it to the request log as
     it was (it hid only a field called `password`); it writes the logged copy
     through helpers/requestLogRedaction now, and the key does not get there. */
  mark = logMark();
  r = await call(port, "fax/send", { ...withoutCredentials, to: "+14155550143", telnyx_details: { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "smoke-connection" } }, tenant);
  check("credentials in the body are still taken, for a default-api that has not changed yet", r.status, 503);
  written = loggedSince(mark);
  check("...the request is logged, and the key in its body is NOT: the whole credentials object is hidden",
    [written.includes('"to":"+14155550143"'), written.includes('"telnyx_details":"*****"'), [FAKE_KEY, FAKE_KEY_ID, FAKE_KEY_SECRET, "smoke-connection"].filter((secret) => written.includes(secret))], [true, true, []]);
  check("...and the carrier was still never called", fake.seen.filter((s) => s.url.startsWith("/telnyx/")).length, 0);

  /* --- what the request log may not hold ------------------------------------ */
  /* Every value below is made up. One request carries, in its body and in its
     address, each kind of thing the log used to keep: a password, a one-time
     code, a payment's client secret, a carrier key as loose text, a signed
     address, the address of a fax document (ours and the carrier's), and the
     internal code itself. */
  const MADE_UP = {
    password: "hunter2-smoke-pass", otp: "771904", clientSecret: "smokeSecretPart987", signature: "0f1e2d3c4b5a69788796a5b4c3d2e1f0", credential: "AKIASMOKEEXAMPLE0001",
    document: "21281509-aaaa-4bbb-8ccc-smokedoc0001.pdf", carrierFile: "carrier-smoke-in-0001.pdf", token: "tokSMOKE9f8e7d6c5b4a",
  };
  const documentAddress = `https://api.example.test/api/media/direct/${COMPANY}/fax/${MADE_UP.document}`;
  mark = logMark();
  r = await call(port, `fax/send?token=${MADE_UP.token}&page=2`, {
    ...withoutCredentials, to: "+14155550144",
    mediaUrl: documentAddress,
    password: MADE_UP.password, new_password: MADE_UP.password, email_otp: MADE_UP.otp,
    payment_intent: `pi_3SMOKEabc_secret_${MADE_UP.clientSecret}`,
    note: `the key is ${FAKE_KEY} and the document is at ${documentAddress}`,
    upload: `https://uploads.example.test/faxes/c/file.pdf?X-Amz-Credential=${MADE_UP.credential}%2Fs3&X-Amz-Expires=3600&X-Amz-Signature=${MADE_UP.signature}`,
    carrier_event: { media_url: `https://s3.example.test/faxes/${MADE_UP.carrierFile}`, original_media_url: `https://s3.example.test/faxes/${MADE_UP.carrierFile}`, preview_url: `https://s3.example.test/faxes/${MADE_UP.carrierFile}.png` },
  }, { ...tenant, ...carrier });
  written = loggedSince(mark);
  check("a request that carries secrets is still logged, with its ordinary fields", [written.includes("fax/send"), written.includes('"to":"+14155550144"'), written.includes("page=2")], [true, true, true]);
  check("NEGATIVE CONTROL ...and not one of the secrets reaches the log file: a password, a one-time code, a payment's secret, a carrier key, a signed address, a token in the address",
    [MADE_UP.password, MADE_UP.otp, MADE_UP.clientSecret, FAKE_KEY, FAKE_KEY_SECRET, MADE_UP.signature, MADE_UP.credential, MADE_UP.token].filter((secret) => written.includes(secret)), []);
  check("NEGATIVE CONTROL ...nor the address of a fax document - not ours, as a field or in the middle of other text, and not the carrier's",
    [MADE_UP.document, MADE_UP.carrierFile, "smokedoc0001"].filter((secret) => written.includes(secret)), []);
  check("...whose document it was stays readable, and what is hidden is said to be hidden",
    [written.includes(`/api/media/direct/${COMPANY}/fax/*****`), written.includes('"mediaUrl":"*****"'), written.includes('"password":"*****"'), written.includes("token=*****&page=2")], [true, true, true, true]);
  check("...and the handler still got the request as it was sent: the document's address is the one it was given",
    [r.status, JSON.stringify(r.body).includes("*****")], [503, false]);

  /* The gaps the first hour of the logs showed (2 October 2026), through the
     BUILT bundle: a sign-in's `credential` (a signed token), a signed token
     under a name nothing would guess, a document's address in the form the
     platform uses inside itself (an `endpoint`, the media service's own
     address) with the document's name beside it. Every value is made up. */
  const SIGNED = ["eyJhbGciOiJSUzI1NiIsImtpZCI6InNtb2tlIn0", "eyJlbWFpbCI6InNtb2tlQGV4YW1wbGUudGVzdCJ9", "c21va2Utc2lnbmF0dXJlLW1hZGUtdXA"].join(".");
  const INSIDE = "0c0ffee5-aaaa-4bbb-8ccc-5m0ked0c0002.pdf";
  mark = logMark();
  r = await call(port, `fax/send?seen=${SIGNED}`, {
    ...withoutCredentials, to: "+14155550146",
    credential: SIGNED, session: SIGNED,
    endpoint: `direct/${COMPANY}/fax/${INSIDE}`, fileName: INSIDE,
    note: `Media server call successful: http://localhost:3005/api/v1/direct/${COMPANY}/fax/${INSIDE}`,
  }, { ...tenant, ...carrier });
  written = loggedSince(mark);
  check("a request that carries a sign-in's credential and a document's internal address is still logged", [written.includes("fax/send"), written.includes('"to":"+14155550146"')], [true, true]);
  check("NEGATIVE CONTROL ...and neither a signed token (under `credential`, under another name, in the address) nor the document's name (in an `endpoint`, in the media service's address, as `fileName`) reaches the log file",
    [SIGNED, "eyJ", INSIDE, "5m0ked0c0002"].filter((secret) => written.includes(secret)), []);
  check("...whose document it was stays readable, and what is hidden is said to be hidden",
    [written.includes(`"endpoint":"direct/${COMPANY}/fax/*****"`), written.includes(`/api/v1/direct/${COMPANY}/fax/*****`), written.includes('"credential":"*****"'), written.includes("seen=*****")], [true, true, true, true]);

  /* A body made to be slow to search - what held default-api for seconds -
     through the BUILT bundle: the logger is not held by it. (This service
     takes a JSON body of 100 kB at most - express's own limit - so a body
     longer than the redaction's ceiling never reaches its logger: it is
     refused at the door, and nothing of it is written.) */
  for (const piece of ["eyJaaaaaaaaa-", "[MASTER_OTP] ", '\\"otp\\": \\"']) {
    mark = logMark();
    let started = Date.now();
    r = await call(port, "fax/send", { ...withoutCredentials, to: "+14155550147", password: "hunter2-smoke-pass", note: piece.repeat(Math.ceil(50 * 1024 / piece.length)) }, { ...tenant, ...carrier });
    let took = Date.now() - started;
    written = loggedSince(mark);
    check(`50 kB of ${JSON.stringify(piece)} in a body: answered and logged in under two seconds, searched, and the password in it masked`,
      [took < 2000, written.includes("hunter2"), written.includes('"password":"*****"'), written.includes('"to":"+14155550147"')], [true, false, true, true]);
    mark = logMark();
    started = Date.now();
    r = await call(port, "fax/send", { ...withoutCredentials, to: "+14155550148", password: "hunter2-smoke-pass", note: piece.repeat(Math.ceil(300 * 1024 / piece.length)) }, { ...tenant, ...carrier });
    took = Date.now() - started;
    written = loggedSince(mark);
    check(`...300 kB of it: refused at the door (the body is over this service's limit), quickly, and nothing of it is in the log`,
      [r.status, took < 2000, written.includes("hunter2"), written.includes(piece.repeat(3))], [413, true, false, false]);
  }

  /* The internal code, in the ADDRESS: it is no longer accepted there, and the log does not keep it. */
  mark = logMark();
  r = await call(port, `fax/list?securityCode=${SECRET}`, {}, { "x-tenant-company_uuid": COMPANY, "x-user-uuid": "user-1" });
  check("NEGATIVE CONTROL the internal code in the address (?securityCode=) no longer lets a caller in", [r.status, message(r)], [401, "Unauthorized internal request"]);
  written = loggedSince(mark);
  check("...and the request log does not keep it", [written.includes(SECRET), written.includes("securityCode=*****")], [false, true]);
  r = await call(port, "fax/list", { page: 1, limit: 5 }, tenant);
  check("...the header still does", r.status === 401, false);

  /* An error answer says what went wrong, not where in the service's code it was thrown. */
  r = await call(port, "fax/send", withoutCredentials, tenant);
  check("NEGATIVE CONTROL an error answer has no `location`", [r.status, typeof message(r), Object.keys(r.body?.error || {}).sort(), JSON.stringify(r.body).includes("webpack"), JSON.stringify(r.body).includes(".ts:")],
    [422, "string", ["message"], false, false]);
  r = await call(port, "fax/send", { ...withoutCredentials, to: "+14155550145" }, { ...tenant, ...carrier });
  check("...whatever kind of error it is", [r.status, Object.keys(r.body?.error || {}).sort()], [503, ["message"]]);

  /* --- an inbound fax, end to end through the real carrier and store code -- */
  const inboundEvent = (type, id, extra) => ({
    data: { id, event_type: type, payload: { fax_id: "smoke-in-1", direction: "inbound", ...extra } },
    direction: "inbound", fromNumber: OUR, toNumber: THEIR, sender_user_uuid: "user-1",
  });
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.receiving.started", "e1", {}), tenant);
  check("receiving.started is accepted", [r.status, r.body?.data?.result?.fax?.status, r.body?.data?.result?.billing], [200, "receiving", { action: "none" }]);
  check("...a fax still arriving has not arrived, and nobody has counted its pages",
    [r.body?.data?.result?.first_received, r.body?.data?.result?.fax?.pages], [false, null]);
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.received", "e2", { page_count: 4, media_url: `${fake.base}/carrier/in.pdf` }), tenant);
  check("received is accepted", [r.status, r.body?.data?.result?.fax?.status], [200, "received"]);
  check("...and the answer says a fax has arrived, with the carrier's page count",
    r.body?.data?.result, { fax: { faxId: "smoke-in-1", faxMessageId: "12125550100_14155550199", status: "received", direction: "inbound", pages: 4 }, billing: { action: "none" }, first_received: true });
  check("the document was fetched from the carrier", fake.seen.filter((s) => s.method === "GET" && s.url === "/carrier/in.pdf").length, 1);
  check("default-api was asked for an upload address, with the internal secret",
    fake.seen.filter((s) => s.url === "/api/media/direct/upload/url").map((s) => s.auth), [`Bearer ${SECRET}`]);
  check("the bytes were uploaded", fake.seen.filter((s) => s.method === "PUT").map((s) => s.bytes), [14]);

  await mongoose.connect(process.env.FAX_TEST_MONGO_URL, { dbName: "fax_bundle_smoke" });
  const messages = mongoose.connection.collection("fax_messages");
  const threads = mongoose.connection.collection("fax_threads");
  const stored = await messages.findOne({ faxId: "smoke-in-1" });
  check("the received fax is recorded for the right company and line",
    [stored?.companyId, stored?.direction, stored?.status, stored?.pageCount, stored?.from, stored?.to],
    [COMPANY, "inbound", "received", 4, THEIR, OUR]);
  check("...with our own copy's address",
    stored?.storedMediaUrl, `${fake.base}/api/media/direct/${COMPANY}/fax/stored-in.pdf`);
  const thread = await threads.findOne({ companyId: COMPANY });
  check("the thread has our number first", [thread?.faxMessageId, thread?.from, thread?.to, thread?.metaData?.lastMessage],
    ["12125550100_14155550199", OUR, THEIR, "received"]);
  check("the received fax is unread", thread?.metaData?.unread, 1);
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.received", "e2", { page_count: 4, media_url: `${fake.base}/carrier/in.pdf` }), tenant);
  check("a replayed event is recognised", [r.status, r.body?.data?.result?.duplicate], [200, true]);
  check("...and does not say the fax has arrived a second time", r.body?.data?.result, { fax: null, billing: { action: "none" }, duplicate: true, first_received: false });
  check("...and the document is not fetched again", fake.seen.filter((s) => s.url === "/carrier/in.pdf").length, 1);
  r = await call(port, "fax/list", { filters: conversation }, tenant);
  check("with the numbers table away, the conversation cannot be read", r.status, 503);
  check("...or marked as read", (await threads.findOne({ companyId: COMPANY }))?.metaData?.unread, 1);
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.received", "e3", { page_count: 4 }), tenant);
  check("...and the fax is not unread twice, even under a new event id",
    [r.status, (await threads.findOne({ companyId: COMPANY }))?.metaData?.unread], [200, 1]);
  check("...nor said to have arrived twice", [r.body?.data?.result?.first_received, r.body?.data?.result?.fax?.status], [false, "received"]);

  /* --- a charged outbound fax that fails ----------------------------------- */
  await messages.insertOne({
    faxId: "smoke-out-1", faxMessageId: "12125550100_14155550199", companyId: COMPANY, userUuid: "user-1",
    direction: "outbound", from: OUR, to: THEIR, status: "queued", pageCount: 2, eventIds: [],
    usageChargeDeducted: true, usageWebhookFulfilled: false, usageCreditsDeducted: 0.004, usageWalletDeducted: 0.01,
  });
  const outboundEvent = (type, id, extra) => ({
    data: { id, event_type: type, payload: { fax_id: "smoke-out-1", direction: "outbound", ...extra } },
    direction: "outbound", fromNumber: OUR, toNumber: THEIR, sender_user_uuid: "user-1",
  });
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.failed", "f1", { failure_reason: "fax_signaling_error", internal_failure_reason: "fs_fax_diconnected_after_permitted_retries" }), tenant);
  check("a failed charged fax asks default-api for a refund of exactly what was taken",
    [r.status, r.body?.data?.result?.billing], [200, { action: "refund", credits_deducted: 0.004, wallet_deducted: 0.01 }]);
  check("...a fax we sent is never one that has arrived; its pages are the ones asked for",
    [r.body?.data?.result?.first_received, r.body?.data?.result?.fax?.pages], [false, 2]);
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.failed", "f2", { failure_reason: "user_busy" }), tenant);
  check("a second failure event refunds nothing", [r.status, r.body?.data?.result?.billing], [200, { action: "none" }]);
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.delivered", "f3", { preview_url: `${fake.base}/carrier/preview.pdf` }), tenant);
  check("a late 'delivered' does not un-fail it", r.body?.data?.result?.fax?.status, "failed");
  const failedFax = await messages.findOne({ faxId: "smoke-out-1" });
  check("the failed fax keeps the carrier's own account of the failure, beside the reason, through the events that said nothing",
    [failedFax?.failureReason, failedFax?.failureDetail], ["fax_signaling_error", "fs_fax_diconnected_after_permitted_retries"]);
  check("...says its whole charge went back, because it did", failedFax?.usageRefunded, true);
  check("...and keeps no preview link, having asked the carrier for none", [failedFax?.previewUrl ?? null, JSON.stringify(failedFax).includes("preview.pdf")], [null, false]);

  /* --- charged outbound faxes the carrier counted differently --------------- */
  const charged = (faxId, extra) => ({
    faxId, faxMessageId: "12125550100_14155550199", companyId: COMPANY, userUuid: "user-1",
    direction: "outbound", from: OUR, to: THEIR, status: "sending", pageCount: 7, faxRate: 0.007, faxCost: 0.049, eventIds: [],
    usageChargeDeducted: true, usageWebhookFulfilled: false, usageCreditsDeducted: 0.02, usageWalletDeducted: 0.029, ...extra,
  });
  const delivered = (faxId, id, pages) => ({
    data: { id, event_type: "fax.delivered", payload: { fax_id: faxId, direction: "outbound", ...(pages === null ? {} : { page_count: pages }) } },
    direction: "outbound", fromNumber: OUR, toNumber: THEIR, sender_user_uuid: "user-1",
  });
  const settled = async (faxId) => {
    const row = await messages.findOne({ faxId });
    return [row?.status, row?.pageCount, row?.carrierPageCount, row?.settledPages, row?.settledCost, row?.usageWebhookFulfilled];
  };
  await messages.insertMany([charged("smoke-short"), charged("smoke-long"), charged("smoke-same"), charged("smoke-unsaid")]);

  r = await call(port, "fax/webhook/inbound", delivered("smoke-short", "s1", 1), tenant);
  check("fewer pages than charged: the difference goes back, wallet first",
    [r.status, r.body?.data?.result?.billing],
    [200, { action: "refund", credits_deducted: 0.013, wallet_deducted: 0.029, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 }]);
  r = await call(port, "fax/webhook/inbound", delivered("smoke-short", "s2", 1), tenant);
  check("...once", [r.status, r.body?.data?.result?.billing], [200, { action: "none" }]);
  check("...and the fax records what it settled at", await settled("smoke-short"), ["delivered", 7, 1, 1, 0.007, true]);

  r = await call(port, "fax/webhook/inbound", delivered("smoke-long", "l1", 10), tenant);
  check("more pages than charged: the difference is still owed",
    [r.status, r.body?.data?.result?.billing],
    [200, { action: "charge", amount: 0.021, reason: "more_pages", billed_pages: 7, carrier_pages: 10 }]);
  r = await call(port, "fax/webhook/inbound", delivered("smoke-long", "l2", 10), tenant);
  check("...once", [r.status, r.body?.data?.result?.billing], [200, { action: "none" }]);
  check("...and the fax records what it settled at", await settled("smoke-long"), ["delivered", 7, 10, 10, 0.07, true]);

  r = await call(port, "fax/webhook/inbound", delivered("smoke-same", "m1", 7), tenant);
  check("the pages that were charged for: the charge stands", [r.status, r.body?.data?.result?.billing], [200, { action: "none" }]);
  check("...and is what the fax settled at", await settled("smoke-same"), ["delivered", 7, 7, 7, 0.049, true]);
  r = await call(port, "fax/webhook/inbound", delivered("smoke-unsaid", "u1", null), tenant);
  check("no page count from the carrier: the charge stands", [r.status, r.body?.data?.result?.billing], [200, { action: "none" }]);
  check("...and is what the fax settled at", await settled("smoke-unsaid"), ["delivered", 7, null, 7, 0.049, true]);
  check("the failed fax above settled at nothing", (await settled("smoke-out-1")).slice(3), [0, 0, true]);

  /* --- the page allowance --------------------------------------------------- */
  const result = (res) => res.body?.data?.result;
  /* A month that can never be this month, so that what is claimed "now" and
     what is claimed for a named month cannot meet in one count. */
  const P = "2020-02";
  const LINE = "+12125550100";
  const allowances = mongoose.connection.collection("fax_allowances");
  const countOf = async (line = "12125550100", period = P, company = COMPANY) =>
    (await allowances.findOne({ _id: `${company}:${line}:${period}` }))?.used ?? null;

  for (const [route, body, expected] of [
    ["fax/allowance/claim", {}, "Line must be a fax number"],
    ["fax/allowance/claim", { line: "nine", pages: 1, included: 10 }, "Line must be a fax number"],
    ["fax/allowance/claim", { line: { $ne: "" }, pages: 1, included: 10 }, "Line must be a fax number"],
    ["fax/allowance/claim", { line: LINE, included: 10 }, "Pages must be a whole number from 1 to 1000"],
    ["fax/allowance/claim", { line: LINE, pages: 0, included: 10 }, "Pages must be a whole number from 1 to 1000"],
    ["fax/allowance/claim", { line: LINE, pages: 1001, included: 10 }, "Pages must be a whole number from 1 to 1000"],
    ["fax/allowance/claim", { line: LINE, pages: 1.5, included: 10 }, "Pages must be a whole number from 1 to 1000"],
    ["fax/allowance/claim", { line: LINE, pages: 1, included: -1 }, "Included pages must be a whole number, 0 or more"],
    ["fax/allowance/claim", { line: LINE, pages: 1, included: "lots" }, "Included pages must be a whole number, 0 or more"],
    ["fax/allowance/claim", { line: LINE, pages: 1, included: 10, period: "2020-13" }, "Period must be a month, as YYYY-MM"],
    ["fax/allowance/claim", { line: LINE, pages: 1, included: 10, period: 202002 }, "Period must be a month, as YYYY-MM"],
    ["fax/allowance/release", { pages: 1, period: P }, "Line must be a fax number"],
    ["fax/allowance/release", { line: LINE, pages: 0, period: P }, "Pages must be a whole number from 1 to 1000"],
    ["fax/allowance/release", { line: LINE, pages: 1 }, "Period must be a month, as YYYY-MM"],
    ["fax/allowance/release", { line: LINE, pages: 1, period: "this month" }, "Period must be a month, as YYYY-MM"],
    ["fax/usage", {}, "Lines must be a list of up to 1000 fax numbers"],
    ["fax/usage", { lines: LINE }, "Lines must be a list of up to 1000 fax numbers"],
    ["fax/usage", { lines: [LINE, "nope"] }, "Lines must be a list of up to 1000 fax numbers"],
    ["fax/usage", { lines: [{ $ne: "" }] }, "Lines must be a list of up to 1000 fax numbers"],
    ["fax/usage", { lines: new Array(1001).fill(LINE) }, "Lines must be a list of up to 1000 fax numbers"],
    ["fax/usage", { lines: [LINE], period: "2020-00" }, "Period must be a month, as YYYY-MM"],
  ]) {
    r = await call(port, route, body, tenant);
    check(`${route} refuses ${JSON.stringify(body).slice(0, 70)}`, [r.status, message(r)], [422, expected]);
  }
  check("nothing was counted by the calls that were refused", await allowances.countDocuments({}), 0);

  /* The numbers table is away for this whole test, and these calls do not need it. */
  r = await call(port, "fax/allowance/claim", { line: LINE, pages: 3, included: 10, period: P }, tenant);
  check("a claim answers in the usual envelope", [r.status, r.body?.success, message(r)], [200, true, "Success"]);
  check("a claim takes free pages", result(r), { free: 3, charged: 0, used: 3, remaining: 7, period: P });
  r = await call(port, "fax/allowance/claim", { line: "12125550100", pages: "9", included: "10", period: P }, tenant);
  check("the claim that crosses the allowance is split (figures in quotes are still figures)", result(r), { free: 7, charged: 2, used: 10, remaining: 0, period: P });
  r = await call(port, "fax/allowance/claim", { line: 12125550100, pages: 2, included: 10, period: P }, tenant);
  check("after that every page is charged", result(r), { free: 0, charged: 2, used: 10, remaining: 0, period: P });
  r = await call(port, "fax/allowance/claim", { line: LINE, pages: 2, period: P }, tenant);
  check("no `included` is no allowance", result(r), { free: 0, charged: 2, used: 10, remaining: 0, period: P });
  r = await call(port, "fax/allowance/claim", { line: LINE, pages: 2, included: 10 }, tenant);
  const thisMonth = new Date().toISOString().slice(0, 7);
  check("no month is this month, in UTC", [result(r)?.period, result(r)?.free], [thisMonth, 2]);
  r = await call(port, "fax/allowance/release", { line: LINE, pages: 2, period: thisMonth }, tenant);
  check("a give-back says what is left", [r.status, result(r)], [200, { used: 0, period: thisMonth }]);

  const otherCompany = { ...tenant, "x-tenant-company_uuid": "dddddddd-4444-4444-8444-dddddddddddd" };
  r = await call(port, "fax/allowance/claim", { line: LINE, pages: 4, included: 10, period: P }, otherCompany);
  check("another company naming the same line has its own allowance", result(r), { free: 4, charged: 0, used: 4, remaining: 6, period: P });
  r = await call(port, "fax/allowance/release", { line: LINE, pages: 1000, period: P }, otherCompany);
  check("...and its give-back reaches only its own", [result(r), await countOf()], [{ used: 0, period: P }, 10]);

  const many = await Promise.all(Array.from({ length: 20 }, () =>
    call(port, "fax/allowance/claim", { line: "+12125550155", pages: 1, included: 10, period: P }, tenant)));
  check("twenty claims at once against ten pages: all answered", many.map((m) => m.status).filter((status) => status !== 200), []);
  check("...ten pages handed out, ten charged", [many.reduce((sum, m) => sum + result(m).free, 0), many.reduce((sum, m) => sum + result(m).charged, 0)], [10, 10]);
  check("...and the count is ten", await countOf("12125550155"), 10);

  r = await call(port, "fax/allowance/release", { line: LINE, pages: 4, period: P }, tenant);
  check("a give-back returns pages", result(r), { used: 6, period: P });
  r = await call(port, "fax/allowance/release", { line: LINE, pages: 1000, period: "2020-01" }, tenant);
  check("a give-back to a month with no count makes none", [result(r), await countOf("12125550100", "2020-01")], [{ used: 0, period: "2020-01" }, null]);
  check("the count is kept under an id, with no index to wait for",
    (await allowances.indexes()).map((i) => Object.keys(i.key).join("+")), ["_id"]);

  /* --- settling faxes that used the allowance -------------------------------- */
  /* The line has 6 pages used. Two faxes: 3 free + 4 paid for, and 5 all free. */
  await allowances.updateOne({ _id: `${COMPANY}:12125550100:${P}` }, { $set: { used: 14 } });
  const inFebruary = { localNumber: OUR, allowancePeriod: P, createdAt: new Date("2020-02-10T12:00:00Z"), usageCreditsDeducted: 0 };
  const uncharged = { usageChargeDeducted: false, usageWalletDeducted: 0, faxCost: 0 };
  await messages.insertMany([
    charged("smoke-part", { ...inFebruary, allowancePages: 3, usageWalletDeducted: 0.028, faxCost: 0.028 }),
    charged("smoke-free", { ...inFebruary, ...uncharged, pageCount: 5, allowancePages: 5 }),
    charged("smoke-free-ok", { ...inFebruary, ...uncharged, pageCount: 2, allowancePages: 2 }),
    /* Still on its way: 4 pages, 1 of them free and 3 paid for. */
    charged("smoke-on-its-way", { ...inFebruary, pageCount: 4, allowancePages: 1, usageWalletDeducted: 0.021, faxCost: 0.021 }),
  ]);
  const failedEvent = (faxId, id) => ({
    data: { id, event_type: "fax.failed", payload: { fax_id: faxId, direction: "outbound", failure_reason: "user_busy", internal_failure_reason: "remote hung up\r\n(cause 16) \u00e9" } },
    direction: "outbound", fromNumber: OUR, toNumber: THEIR, sender_user_uuid: "user-1",
  });
  r = await call(port, "fax/webhook/inbound", delivered("smoke-part", "a1", 1), tenant);
  check("fewer pages on a fax partly inside the allowance: only the money is in the billing answer",
    [r.status, result(r)?.billing],
    [200, { action: "refund", credits_deducted: 0, wallet_deducted: 0.028, reason: "fewer_pages", billed_pages: 7, carrier_pages: 1 }]);
  check("...and the pages that were left over went back to the allowance", await countOf(), 12);
  r = await call(port, "fax/webhook/inbound", delivered("smoke-part", "a2", 1), tenant);
  check("...once", [result(r)?.billing, await countOf()], [{ action: "none" }, 12]);
  check("...and the fax records it", await settled("smoke-part"), ["delivered", 7, 1, 1, 0, true]);

  r = await call(port, "fax/webhook/inbound", failedEvent("smoke-free", "a3"), tenant);
  check("a fax wholly inside the allowance that fails: no money moves", [r.status, result(r)?.billing], [200, { action: "none" }]);
  check("...its pages go back", await countOf(), 7);
  r = await call(port, "fax/webhook/inbound", failedEvent("smoke-free", "a4"), tenant);
  check("...once", [result(r)?.billing, await countOf()], [{ action: "none" }, 7]);
  check("...and it is settled, at nothing", (await settled("smoke-free")).slice(3), [0, 0, true]);
  r = await call(port, "fax/webhook/inbound", delivered("smoke-free-ok", "a5", 2), tenant);
  check("one that is delivered keeps its pages and settles at them, for nothing",
    [result(r)?.billing, await countOf(), (await settled("smoke-free-ok")).slice(3)], [{ action: "none" }, 7, [2, 0, true]]);

  /* --- what the lines used ---------------------------------------------------- */
  r = await call(port, "fax/usage", { lines: [LINE, "+12125550155", 12125550199], period: P }, tenant);
  check("usage answers in the usual envelope", [r.status, r.body?.success, message(r), result(r)?.period], [200, true, "Success", P]);
  check("usage has a row per line asked about, named as it was asked", result(r)?.lines.map((l) => l.line), [LINE, "+12125550155", 12125550199]);
  check("...with the pages used of the allowance", result(r)?.lines.map((l) => l.used), [7, 10, 0]);
  check("...and zeros for a line that sent nothing", result(r)?.lines[2], { line: 12125550199, used: 0, faxes: 0, pages: 0, charged_pages: 0, cost: 0 });
  /* Sent in the month and not failed: smoke-part (1 page went, all refunded),
     smoke-free-ok (2 free pages) and smoke-on-its-way (4 pages, 3 paid for). */
  check("usage adds up the month's faxes", result(r)?.lines[0], { line: LINE, used: 7, faxes: 3, pages: 7, charged_pages: 3, cost: 0.021 });
  r = await call(port, "fax/usage", { lines: [LINE] }, tenant);
  check("no month is this month: nothing was sent in it", [result(r)?.period, result(r)?.lines], [thisMonth, [{ line: LINE, used: 0, faxes: 0, pages: 0, charged_pages: 0, cost: 0 }]]);
  r = await call(port, "fax/usage", { lines: [LINE], period: P }, otherCompany);
  check("another company asking about the same line is told about its own - nothing",
    result(r)?.lines, [{ line: LINE, used: 0, faxes: 0, pages: 0, charged_pages: 0, cost: 0 }]);
  r = await call(port, "fax/usage", { lines: [] }, tenant);
  check("no lines, no rows", [r.status, result(r)], [200, { period: thisMonth, lines: [] }]);

  /* --- a company's fax history ------------------------------------------------- */
  for (const [body, expected] of [
    [{ limit: 201 }, "Limit must be a whole number from 1 to 200"],
    [{ limit: 0 }, "Limit must be a whole number from 1 to 200"],
    [{ limit: "lots" }, "Limit must be a whole number from 1 to 200"],
    [{ page: 0 }, "Page must be a whole number, 1 or more"],
    [{ page: 1.5 }, "Page must be a whole number, 1 or more"],
    [{ from: "2020-02-30" }, "From must be a date, as YYYY-MM-DD"],
    [{ from: "February" }, "From must be a date, as YYYY-MM-DD"],
    [{ from: 20200201 }, "From must be a date, as YYYY-MM-DD"],
    [{ from: { $gt: "" } }, "From must be a date, as YYYY-MM-DD"],
    [{ from: "2020-02-01", to: "2020-02-31" }, "To must be a date, as YYYY-MM-DD"],
    [{ from: "2020-02-01", to: "2020/02/29" }, "To must be a date, as YYYY-MM-DD"],
    [{ from: "2020-02-02", to: "2020-02-01" }, "From must not be after to"],
    [{ direction: "sideways" }, "Direction must be outbound or inbound"],
    [{ direction: { $ne: "inbound" } }, "Direction must be outbound or inbound"],
    [{ status: "queued" }, "Status must be delivered, received, failed or pending"],
    [{ status: { $ne: "failed" } }, "Status must be delivered, received, failed or pending"],
    [{ lines: LINE }, "Lines must be a list of up to 1000 fax numbers"],
    [{ lines: null }, "Lines must be a list of up to 1000 fax numbers"],
    [{ lines: [LINE, "nope"] }, "Lines must be a list of up to 1000 fax numbers"],
    [{ lines: [{ $ne: "" }] }, "Lines must be a list of up to 1000 fax numbers"],
    [{ lines: new Array(1001).fill(LINE) }, "Lines must be a list of up to 1000 fax numbers"],
  ]) {
    r = await call(port, "fax/ledger", body, tenant);
    check(`fax/ledger refuses ${JSON.stringify(body).slice(0, 70)}`, [r.status, message(r)], [422, expected]);
  }

  /* February 2020 holds the four faxes of the settlement tests above, made in
     one moment: newest first is then the last one written first. */
  const february = { from: "2020-02-01", to: "2020-02-29" };
  const ROW = ["fax_id", "created_at", "finished_at", "did_number", "direction", "remote_number", "status", "failure_reason", "failure_detail",
    "pages", "settled_pages", "allowance_pages", "charged_pages", "rate", "cost", "refunded"];
  r = await call(port, "fax/ledger", february, tenant);
  check("the history answers in the usual envelope", [r.status, r.body?.success, message(r), Object.keys(result(r) ?? {})],
    [200, true, "Success", ["from", "to", "total", "page", "limit", "rows"]]);
  check("...with the days used, the size of the range, and the page", [result(r)?.from, result(r)?.to, result(r)?.total, result(r)?.page, result(r)?.limit],
    ["2020-02-01", "2020-02-29", 4, 1, 50]);
  check("...newest first", result(r)?.rows.map((row) => row.fax_id), ["smoke-on-its-way", "smoke-free-ok", "smoke-free", "smoke-part"]);
  check("...each row the named fields, in the order they are documented in, and no others", result(r)?.rows.map((row) => Object.keys(row)), [ROW, ROW, ROW, ROW]);
  const finished = (row) => ({ ...row, finished_at: row.finished_at === null ? null : /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.finished_at) });
  const ours = { created_at: "2020-02-10T12:00:00.000Z", did_number: OUR, direction: "outbound", remote_number: THEIR, failure_detail: null, rate: 0.007 };
  /* `check` compares what is written out, so the fields are put in the row's own order. */
  const asRow = (fields) => Object.fromEntries(ROW.map((name) => [name, fields[name]]));
  check("a fax still on its way: what was asked for, and what is being held for it", finished(result(r)?.rows[0]), asRow({
    fax_id: "smoke-on-its-way", ...ours, finished_at: null, status: "sending", failure_reason: null,
    pages: 4, settled_pages: null, allowance_pages: 1, charged_pages: 3, cost: 0.021, refunded: false }));
  check("a delivered fax wholly inside the allowance: its pages, and no cost", finished(result(r)?.rows[1]), asRow({
    fax_id: "smoke-free-ok", ...ours, finished_at: true, status: "delivered", failure_reason: null,
    pages: 2, settled_pages: 2, allowance_pages: 2, charged_pages: 0, cost: 0, refunded: false }));
  check("a failed fax: how big it was, why it failed, and nothing standing against the line", finished(result(r)?.rows[2]), asRow({
    fax_id: "smoke-free", ...ours, finished_at: true, status: "failed", failure_reason: "user_busy",
    /* What the carrier said, as plain text. Nothing had been charged for it, so nothing was refunded. */
    failure_detail: "remote hung up(cause 16)",
    pages: 5, settled_pages: 0, allowance_pages: 0, charged_pages: 0, cost: 0, refunded: false }));
  check("a fax delivered short: what went, what was given back, what it cost in the end", finished(result(r)?.rows[3]), asRow({
    fax_id: "smoke-part", ...ours, finished_at: true, status: "delivered", failure_reason: null,
    pages: 1, settled_pages: 1, allowance_pages: 1, charged_pages: 0, cost: 0, refunded: false }));

  /* The same line and month as the usage above: the rows usage counts add up to it. */
  const counted = result(r)?.rows.filter((row) => row.direction === "outbound" && row.status !== "failed");
  const sum = (figure) => Math.round(counted.reduce((total, row) => total + row[figure], 0) * 10000) / 10000;
  check("the history's rows add up to the line's usage for the month",
    { faxes: counted.length, pages: sum("pages"), charged_pages: sum("charged_pages"), cost: sum("cost") },
    { faxes: 3, pages: 7, charged_pages: 3, cost: 0.021 });

  r = await call(port, "fax/ledger", { ...february, page: 2, limit: 3 }, tenant);
  check("the history is paged", [result(r)?.total, result(r)?.page, result(r)?.limit, result(r)?.rows.map((row) => row.fax_id)], [4, 2, 3, ["smoke-part"]]);
  r = await call(port, "fax/ledger", { ...february, page: "1", limit: "200" }, tenant);
  check("200 rows is the most one answer carries, and a figure in quotes is still a figure", [r.status, result(r)?.limit, result(r)?.rows.length], [200, 200, 4]);
  r = await call(port, "fax/ledger", { ...february, status: "failed" }, tenant);
  check("the history can be narrowed to a status", [result(r)?.total, result(r)?.rows.map((row) => row.fax_id)], [1, ["smoke-free"]]);
  r = await call(port, "fax/ledger", { ...february, status: "pending", direction: "outbound" }, tenant);
  check("...pending is every status that is not final", result(r)?.rows.map((row) => row.fax_id), ["smoke-on-its-way"]);
  r = await call(port, "fax/ledger", { ...february, direction: "inbound" }, tenant);
  check("...and to a direction", [result(r)?.total, result(r)?.rows], [0, []]);
  r = await call(port, "fax/ledger", { ...february, lines: ["12125550100", 12125550100, LINE] }, tenant);
  check("...and to lines, a line being its digits however it is written", result(r)?.total, 4);
  r = await call(port, "fax/ledger", { ...february, lines: ["+12125550155"] }, tenant);
  check("a line with no faxes has no history", [result(r)?.total, result(r)?.rows], [0, []]);
  r = await call(port, "fax/ledger", { ...february, lines: [] }, tenant);
  check("no lines is nobody's faxes - not everybody's", [r.status, result(r)], [200, { from: "2020-02-01", to: "2020-02-29", total: 0, page: 1, limit: 50, rows: [] }]);

  /* No dates: this month, in which one fax was received. Its record holds the
     document's name and addresses; the history says none of them. */
  r = await call(port, "fax/ledger", {}, tenant);
  const monthStart = `${thisMonth}-01`;
  const monthEnd = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)), 0)).toISOString().slice(0, 10);
  check("no dates is the current month, in UTC", [r.status, result(r)?.from, result(r)?.to, result(r)?.total], [200, monthStart, monthEnd, 1]);
  const receivedRow = result(r)?.rows[0] ?? {};
  check("a received fax's row", { ...receivedRow, created_at: typeof receivedRow.created_at, finished_at: typeof receivedRow.finished_at }, {
    fax_id: "smoke-in-1", created_at: "string", finished_at: "string", did_number: OUR, direction: "inbound", remote_number: THEIR,
    status: "received", failure_reason: null, failure_detail: null, pages: 4, settled_pages: null, allowance_pages: 0, charged_pages: 0, rate: null, cost: 0, refunded: false });
  const kept = await messages.findOne({ faxId: "smoke-in-1" });
  check("...whose record does hold the document's name and addresses",
    [kept?.fileName, kept?.storedMediaUrl?.endsWith("/fax/stored-in.pdf"), kept?.mediaUrl?.endsWith("/carrier/in.pdf")], ["stored-in.pdf", true, true]);
  const said = JSON.stringify(r.body);
  check("...and the history says nothing of the document: no name, no address, nobody's id",
    ["stored-in", ".pdf", "/api/media/", "/carrier/", "http", "fileName", "mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl", "eventIds",
      "userUuid", "remoteUserUuid", "companyId", COMPANY, "user-1", SECRET].filter((hidden) => said.includes(hidden)), []);

  /* Another company - and one that says, in the body, that it is this one. */
  r = await call(port, "fax/ledger", february, otherCompany);
  check("another company's history has none of these faxes", [r.status, result(r)?.total, result(r)?.rows], [200, 0, []]);
  r = await call(port, "fax/ledger", { ...february, lines: [LINE], companyId: COMPANY, companyUuid: COMPANY, company_uuid: COMPANY, filters: { companyId: COMPANY } }, otherCompany);
  check("...even when it names the line, and names this company in the body", [r.status, result(r)?.total, result(r)?.rows], [200, 0, []]);
  r = await call(port, "fax/ledger", {}, otherCompany);
  check("...nor this month's", [result(r)?.total, result(r)?.rows], [0, []]);

  /* --- an event for a fax that belongs to another company ------------------ */
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.failed", "f4", {}), { ...tenant, "x-tenant-company_uuid": "dddddddd-4444-4444-8444-dddddddddddd" });
  check("an event arriving under another company is acknowledged and ignored",
    [r.status, r.body?.data?.result?.ignored], [200, "fax belongs to another account"]);

  const indexes = (await messages.indexes()).map((i) => `${Object.keys(i.key).join("+")}${i.unique ? " unique" : ""}`).sort();
  check("the fax id is unique in the database", indexes.includes("faxId unique"), true);
  /* The collection exists, with its index, before any claim has been made:
     the service made both when it started. */
  const claims = mongoose.connection.collection("fax_send_claims");
  const claimIndexes = (await claims.indexes()).map((i) => `${Object.keys(i.key).join("+")}${i.expireAfterSeconds ? ` ttl ${i.expireAfterSeconds}` : ""}`).sort();
  check("idempotency claims are dropped by the database after a day", claimIndexes, ["_id", "claimedAt ttl 86400"]);
  check("no claim was left by the sends that were refused", await claims.countDocuments({}), 0);

  await mongoose.connection.dropDatabase();
  return stop(failed === 0 ? 0 : 1);
})().catch((error) => { console.log(`FAIL the smoke test itself crashed: ${error.stack}`); process.exit(1); });
