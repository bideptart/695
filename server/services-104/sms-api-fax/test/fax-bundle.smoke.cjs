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
  for (const route of ["fax/send", "fax/list", "fax/to-number-list", "fax/webhook/inbound", "fax/allowance/claim", "fax/allowance/release", "fax/usage"]) {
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

  /* --- an inbound fax, end to end through the real carrier and store code -- */
  const inboundEvent = (type, id, extra) => ({
    data: { id, event_type: type, payload: { fax_id: "smoke-in-1", direction: "inbound", ...extra } },
    direction: "inbound", fromNumber: OUR, toNumber: THEIR, sender_user_uuid: "user-1",
  });
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.receiving.started", "e1", {}), tenant);
  check("receiving.started is accepted", [r.status, r.body?.data?.result?.fax?.status, r.body?.data?.result?.billing], [200, "receiving", { action: "none" }]);
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.received", "e2", { page_count: 4, media_url: `${fake.base}/carrier/in.pdf` }), tenant);
  check("received is accepted", [r.status, r.body?.data?.result?.fax?.status], [200, "received"]);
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
  check("...and the document is not fetched again", fake.seen.filter((s) => s.url === "/carrier/in.pdf").length, 1);
  r = await call(port, "fax/list", { filters: conversation }, tenant);
  check("with the numbers table away, the conversation cannot be read", r.status, 503);
  check("...or marked as read", (await threads.findOne({ companyId: COMPANY }))?.metaData?.unread, 1);
  r = await call(port, "fax/webhook/inbound", inboundEvent("fax.received", "e3", { page_count: 4 }), tenant);
  check("...and the fax is not unread twice, even under a new event id",
    [r.status, (await threads.findOne({ companyId: COMPANY }))?.metaData?.unread], [200, 1]);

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
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.failed", "f1", { failure_reason: "user_busy" }), tenant);
  check("a failed charged fax asks default-api for a refund of exactly what was taken",
    [r.status, r.body?.data?.result?.billing], [200, { action: "refund", credits_deducted: 0.004, wallet_deducted: 0.01 }]);
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.failed", "f2", { failure_reason: "user_busy" }), tenant);
  check("a second failure event refunds nothing", [r.status, r.body?.data?.result?.billing], [200, { action: "none" }]);
  r = await call(port, "fax/webhook/inbound", outboundEvent("fax.delivered", "f3", {}), tenant);
  check("a late 'delivered' does not un-fail it", r.body?.data?.result?.fax?.status, "failed");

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
    data: { id, event_type: "fax.failed", payload: { fax_id: faxId, direction: "outbound", failure_reason: "user_busy" } },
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
