/* End to end: NumberPurchaseController -> NumberPurchaseRunner (detached) -> stock-inventory.js v2
   -> fake DIDWW, with a throwaway MySQL at 127.0.0.1:3306 and a fake notification-api. Nothing real
   is contacted, bought or emailed.
   Usage: nsenter -t <mysql container pid> -n node test_purchase_e2e.cjs <patch files dir>   (NODE_PATH = default-api node_modules) */
const http = require("http"), path = require("path"), fs = require("fs"), os = require("os"), assert = require("assert");
const mysql = require("mysql2/promise");
const FILES = path.resolve(process.argv[2]);
const T = fs.mkdtempSync(path.join(os.tmpdir(), "npe2e-"));
const w = (p, s) => { fs.mkdirSync(path.dirname(path.join(T, p)), { recursive: true }); fs.writeFileSync(path.join(T, p), s); };
for (const f of ["controllers/Admin/NumberPurchaseController.js", "helpers/NumberPurchaseRules.js", "helpers/NumberPurchaseSchema.js", "helpers/NumberPurchaseMail.js", "helpers/NumberPurchaseRunner.js", "helpers/NumberPurchaseExecutor.js"]) w("dist/" + f, fs.readFileSync(path.join(FILES, f)));
w("dist/models/Company.js", `const { Sequelize } = require("sequelize"); exports.default = { sequelize: new Sequelize("mysql://root:testpw@127.0.0.1:3306/t", { logging: false, timezone: "+00:00" }) };`);
w("dist/models/Admin/Organisation.js", `exports.default = { findOne: async () => ({ email_provider: "SENDGRID", sendgrid_api_key: "enc", username: null, password: null, sender_email: "noreply@example.test", no_reply_email: null }) };`);
w("dist/helpers/CommonHelper.js", `exports.default = { decrypt: async (v) => "dec(" + v + ")" };`);
w("opt/stock-inventory.js", fs.readFileSync(path.join(FILES, "opt/did-inventory/stock-inventory.js")));

/* fake DIDWW: the carrier balance drops by the setup + a month for each order */
const REGIONS = { California: "r-ca", Texas: "r-tx", Florida: "r-fl", "New York": "r-ny" };
const GROUPS = {
  "r-ca": [["g-ca-213", "213", "Los Angeles"], ["g-ca-415", "415", "San Francisco"], ["g-ca-310", "310", "Santa Monica"], ["g-ca-619", "619", "San Diego"]],
  "r-tx": [["g-tx-214", "214", "Dallas"], ["g-tx-713", "713", "Houston"], ["g-tx-512", "512", "Austin"], ["g-tx-832", "832", "Houston"]],
  "r-fl": [["g-fl-305", "305", "Miami"], ["g-fl-407", "407", "Orlando"], ["g-fl-786", "786", "Miami"]],
  "r-ny": [["g-ny-212", "212", "New York"], ["g-ny-646", "646", "New York"], ["g-ny-917", "917", "New York"]],
  TF: [["g-tf-844", "844", null], ["g-tf-888", "888", null]],
};
const T_TF = "1b8076db-df6c-42ee-bdc0-392367b7e070";
const S = { balance: 500, orders: [], dids: {}, failAvailable: new Set(), pricey: new Set(), empty: new Set() };
const groupOf = (gid) => Object.values(GROUPS).flat().find((g) => g[0] === gid);
const didww = http.createServer((req, res) => { let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
  const u = new URL(req.url, "http://x"), q = Object.fromEntries(u.searchParams), p = u.pathname.replace(/^\//, "");
  const send = (code, o) => { res.writeHead(code, { "content-type": "application/vnd.api+json" }); res.end(JSON.stringify(o)); };
  if (p === "balance") return send(200, { data: { attributes: { balance: S.balance.toFixed(2) } } });
  if (p === "regions") return send(200, { data: Object.entries(REGIONS).map(([name, id]) => ({ id, attributes: { name } })) });
  if (p === "did_groups") { const key = q["filter[did_group_type.id]"] === T_TF ? "TF" : q["filter[region.id]"]; const list = S.empty.has(key) ? [] : GROUPS[key] || [];
    return send(200, { data: list.map(([id, prefix, area_name]) => ({ id, attributes: { prefix, area_name }, relationships: { stock_keeping_units: { data: [{ id: "sku-" + id }] } } })), included: list.map(([id]) => ({ type: "stock_keeping_units", id: "sku-" + id, attributes: { monthly_price: "0.5", setup_price: "0.25" } })) }); }
  if (p === "available_dids") { const g = groupOf(q["filter[did_group.id]"]); const sold = new Set(S.orders.map((o) => o.available_did_id)); return send(200, { data: [0, 1, 2].filter((i) => !sold.has(`av-${g[0]}-${i}`)).map((i) => ({ id: `av-${g[0]}-${i}`, attributes: { number: `1${g[1]}55501${i}${g[1].slice(-1)}` } })) }); }
  if (p.startsWith("available_dids/")) { const gid = p.split("/")[1].replace(/^av-/, "").replace(/-\d+$/, ""); const hi = S.pricey.has(gid); return send(200, { data: { id: p.split("/")[1] }, included: [{ type: "stock_keeping_units", id: "sku-" + gid, attributes: { monthly_price: hi ? "4.0" : "0.5", setup_price: hi ? "3" : "0.25" } }] }); }
  if (p === "orders") { const it = JSON.parse(body).data.attributes.items[0].attributes; if (S.failAvailable.has(it.available_did_id)) return send(422, { errors: [{ title: "gone" }] });
    const id = "ord-" + (S.orders.length + 1); S.orders.push(it); S.balance -= 0.75; S.dids[id] = { id: "did-" + S.orders.length, number: "1" + it.available_did_id.replace(/\D/g, "").slice(0, 10), tf: it.available_did_id.includes("g-tf") }; return send(201, { data: { id } }); }
  if (p === "dids") { const d = S.dids[q["filter[order.id]"]]; return send(200, { data: d ? [{ id: d.id, attributes: { number: d.number } }] : [] }); }
  if (p.startsWith("dids/")) { const rel = JSON.parse(body).data.relationships; const d = Object.values(S.dids).find((x) => x.id === p.split("/")[1]); if (d.tf && rel.capacity_pool) return send(422, {}); return send(200, { data: {} }); }
  send(404, {});
}); });
const mails = []; let mailOk = true;
const notif = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { mails.push(JSON.parse(b)); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ success: true, data: { result: [{ channel: "email", result: { status: mailOk ? "202" : "401" } }] } })); }); });

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("ok   " + name); } catch (e) { fail++; console.log("FAIL " + name + ": " + e.message); } };
(async () => {
  await new Promise((r) => didww.listen(0, "127.0.0.1", r)); await new Promise((r) => notif.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { DB_USER: "root", DB_PASSWORD: "testpw", DB_NAME: "t", DID_WW_URL: `http://127.0.0.1:${didww.address().port}/`, DID_WW_KEY: "k",
    DIDWW_VOICE_TRUNK: "tr", DIDWW_CAPACITY_POOLS: "cp", DIDWW_SHARED_CAPACITY_GROUP: "scg", NOTIFICATION_PORT: String(notif.address().port),
    NUMBER_STOCK_SCRIPT: path.join(T, "opt/stock-inventory.js"), NUMBER_PURCHASE_LOG_DIR: path.join(T, "logs"), JWT_SECRET: "test-secret-at-least-16-chars" });
  const conn = await mysql.createConnection({ host: "127.0.0.1", port: 3306, user: "root", password: "testpw", database: "t", dateStrings: true });
  const Q = async (sql, p = []) => (await conn.query(sql, p))[0];
  for (const tb of ["admin_number_purchases", "number_purchase_record_lines", "number_purchase_records", "number_purchase_record_seq", "did_inventory"]) await Q(`drop table if exists ${tb}`);
  for (const tr of ["trg_npr_no_update", "trg_npr_no_delete", "trg_nprl_no_update", "trg_nprl_no_delete"]) await Q(`drop trigger if exists ${tr}`);
  /* did_inventory as on the host today: without purchase_request_uuid, so ensure() must add it */
  await Q(`create table did_inventory (id int unsigned auto_increment primary key, uuid varchar(36) not null, did_number varchar(20) null, country_iso varchar(2) not null, region_name varchar(50) null, region_id varchar(64) null, did_type varchar(16) not null, area_code varchar(10) null, area_name varchar(100) null, didww_available_did_id varchar(64) not null unique, didww_did_id varchar(64) null, didww_group_id varchar(64) null, didww_sku_id varchar(64) null, didww_order_id varchar(64) null, setup_cost decimal(10,3) null, monthly_cost decimal(10,3) null, features json null, trunk_attached tinyint not null default 0, status varchar(16) not null, status_note varchar(255) null, held_until datetime null, held_by varchar(64) null, company_uuid varchar(36) null, sold_at datetime null, purchased_at datetime null, created_at timestamp default current_timestamp, updated_at timestamp default current_timestamp on update current_timestamp)`);

  const { NumberPurchaseController, rules } = require(path.join(T, "dist/controllers/Admin/NumberPurchaseController.js"));
  const C = new NumberPurchaseController();
  const SA = { uuid: "11111111-1111-4111-8111-111111111111", role: "SA", email: "sa@example.test", org_id: "a894b6f1-9b23-48e7-b3be-36297753d991" };
  const call = (fn, body = {}, params = {}) => new Promise((resolve) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { resolve({ code: this.code, body: o }); } }; C[fn]({ body, params, auth: SA }, res).catch((e) => resolve({ code: 500, body: { message: e.message } })); });
  const until = async (uuid, done, ms = 90000) => { const end = Date.now() + ms; let r; while (Date.now() < end) { r = await call("status", {}, { uuid }); if (done(r.body.data)) return r.body.data; await new Promise((z) => setTimeout(z, 500)); } throw new Error("timed out at " + JSON.stringify(r && r.body.data && r.body.data.status)); };
  const codeOf = (m) => m.notification_payload.email_notification.data.subject.match(/Code (\d{6})/)[1];

  await t("options: the script's states and defaults, cap 10", async () => { const r = await call("options"); assert.deepEqual(r.body.data.default_plan.local, { California: 3, Texas: 3, Florida: 2, "New York": 2 }); assert.equal(r.body.data.max_per_run, 10); });
  for (const [label, body] of [["unknown state", { plan: { local: { Ohio: 1 } } }], ["11 numbers", { plan: { local: { California: 6 }, tollfree: 5 } }], ["nothing", { plan: { local: { Texas: 0 } } }], ["extra field", { plan: { tollfree: 1 }, email: "x@y" }], ["no plan", {}]]) {
    await t(`request refused: ${label} (422)`, async () => assert.equal((await call("request", body)).code, 422));
  }
  /* 1. the default plan: 3/3/2/2 local */
  const r1 = await call("request", { plan: { local: { California: 3, Texas: 3, Florida: 2, "New York": 2 } } });
  await t("request: starts a price check (previewing)", () => { assert.equal(r1.code, 200, JSON.stringify(r1.body)); assert.equal(r1.body.data.status, "previewing"); });
  await t("a second request while checking is refused (409)", async () => assert.equal((await call("request", { plan: { tollfree: 1 } })).code, 409));
  const q1 = await until(r1.body.data.uuid, (d) => d.status !== "previewing");
  await t("quote: 10 numbers, 3/3/2/2, priced, with the carrier balance", () => { assert.equal(q1.status, "ready", JSON.stringify(q1)); assert.equal(q1.quote.count, 10); assert.equal(q1.quote.setup_micros, 2500000); assert.equal(q1.quote.monthly_micros, 5000000); assert.equal(q1.quote.balance_micros, 500000000); const by = Object.fromEntries(q1.quote.buckets.map((b) => [b.region, b.buying])); assert.deepEqual(by, { California: 3, Texas: 3, Florida: 2, "New York": 2 }); });
  await t("the check bought nothing and wrote nothing", async () => { assert.equal(S.orders.length, 0); assert.equal((await Q("select count(*) n from did_inventory"))[0].n, 0); });
  const s1 = await call("send-code".replace("send-code", "sendCode"), { request_id: q1.uuid });
  const m1 = mails.at(-1);
  await t("send-code: the quote goes to the fixed approver with the code", () => { assert.equal(s1.code, 200, JSON.stringify(s1.body)); const d = m1.notification_payload.email_notification.data; assert.equal(d.to, "admin@ucaas.co.in"); assert.match(d.subject, /Code \d{6} - approve buying 10 numbers \(\$2\.50 setup, \$5\.00\/month\)/); assert.ok(d.body.includes("Local · California")); });
  await t("verify: a wrong code is 422, never 401", async () => { const v = await call("verify", { request_id: q1.uuid, otp: codeOf(m1) === "000000" ? "000001" : "000000" }); assert.equal(v.code, 422); });
  const v1 = await call("verify", { request_id: q1.uuid, otp: codeOf(m1) });
  await t("verify: the right code starts the purchase", () => { assert.equal(v1.code, 200, JSON.stringify(v1.body)); assert.equal(v1.body.data.status, "running"); assert.equal(v1.body.data.approved_plan.local.California, 3); });
  const d1 = await until(q1.uuid, (d) => !["running"].includes(d.status));
  await t("purchase: completed, 10 bought, record PUR-<year>-000001", () => { assert.equal(d1.status, "completed", JSON.stringify(d1)); assert.equal(d1.record_no, `PUR-${new Date().getUTCFullYear()}-000001`); assert.equal(S.orders.length, 10); });
  const rec1 = (await call("record", {}, { uuid: q1.uuid })).body.data;
  await t("record: 10 bought lines, totals match the quote, carrier charge = balance difference", () => { const r = rec1.record; assert.equal(rec1.lines.length, 10); assert.ok(rec1.lines.every((l) => l.outcome === "bought" && l.did_number && l.didww_order_id)); assert.equal(Number(r.setup_micros), 2500000); assert.equal(Number(r.monthly_micros), 5000000); assert.equal(Number(r.carrier_charge_micros), 7500000); assert.equal(r.outcome, "completed"); assert.equal(r.vendor, "DIDWW"); assert.match(r.approved_via, /admin@ucaas\.co\.in/); });
  for (let i = 0; i < 40 && !/Purchase record/.test(mails.at(-1).notification_payload.email_notification.data.subject); i++) await new Promise((z) => setTimeout(z, 250));
  await t("receipt emailed to the approver after the record was issued", () => { const m = mails.at(-1).notification_payload.email_notification.data; assert.equal(m.to, "admin@ucaas.co.in"); assert.match(m.subject, /Purchase record PUR-\d{4}-000001: 10 of 10 numbers bought/); });
  await t("shelf: 10 free numbers tagged with this request", async () => assert.equal((await Q("select count(*) n from did_inventory where purchase_request_uuid = ? and status = 'free' and trunk_attached = 1", [q1.uuid]))[0].n, 10));
  await t("records are append-only in the database (UPDATE and DELETE refused)", async () => {
    await assert.rejects(Q("update number_purchase_records set setup_micros = 0"), /append-only/);
    await assert.rejects(Q("delete from number_purchase_record_lines"), /append-only/);
  });

  /* 2. mixed plan, one number priced above the quote at order time, one order refused */
  const r2 = await call("request", { plan: { local: { California: 2 }, tollfree: 2 } });
  const q2 = await until(r2.body.data.uuid, (d) => d.status !== "previewing");
  await t("mixed quote: 2 local + 2 toll-free", () => { assert.equal(q2.status, "ready"); assert.equal(q2.quote.count, 4); assert.equal(q2.quote.lines.filter((l) => l.type === "tollfree").length, 2); });
  await call("sendCode", { request_id: q2.uuid });
  const c2 = codeOf(mails.at(-1));
  const firstCa = q2.quote.lines.find((l) => l.type === "local");
  const tf = q2.quote.lines.filter((l) => l.type === "tollfree");
  S.pricey.add(Object.values(GROUPS).flat().find((g) => g[1] === firstCa.area_code)[0]);
  S.failAvailable.add(`av-${Object.values(GROUPS).flat().find((g) => g[1] === tf[0].area_code)[0]}-0`);
  await call("verify", { request_id: q2.uuid, otp: c2 });
  const d2 = await until(q2.uuid, (d) => d.status !== "running");
  const rec2 = (await call("record", {}, { uuid: q2.uuid })).body.data;
  await t("partial: price above the quote released (never ordered), refused order not billed", () => {
    assert.equal(d2.status, "partial", JSON.stringify(d2)); assert.equal(d2.record_no, `PUR-${new Date().getUTCFullYear()}-000002`);
    const o = rec2.lines.map((l) => l.outcome).sort(); assert.deepEqual(o, ["bought", "bought", "failed", "released"]);
    const rel = rec2.lines.find((l) => l.outcome === "released"); assert.equal(Number(rel.setup_micros), 0); assert.match(rel.note, /above approved/);
    assert.equal(Number(rec2.record.count_bought), 2); assert.equal(Number(rec2.record.quote_count), 4);
  });
  S.pricey.clear(); S.failAvailable.clear();

  /* 3. quote expiry, nothing to buy */
  const r3 = await call("request", { plan: { local: { Texas: 1 } } }); const q3 = await until(r3.body.data.uuid, (d) => d.status !== "previewing");
  await Q("update admin_number_purchases set run_finished_at = utc_timestamp() - interval 16 minute where uuid = ?", [q3.uuid]);
  await t("a quote older than 15 minutes must be checked again (410)", async () => assert.equal((await call("sendCode", { request_id: q3.uuid })).code, 410));
  S.empty.add("r-fl");
  const r4 = await call("request", { plan: { local: { Florida: 2 } } }); const q4 = await until(r4.body.data.uuid, (d) => d.status !== "previewing");
  await t("carrier has nothing: 'nothing_to_buy', no code can be sent", async () => { assert.equal(q4.status, "nothing_to_buy"); assert.equal((await call("sendCode", { request_id: q4.uuid })).code, 409); });
  S.empty.clear();

  /* 4. a changed script is refused */
  fs.appendFileSync(process.env.NUMBER_STOCK_SCRIPT, "\n// tampered\n");
  const r5 = await call("request", { plan: { tollfree: 1 } }); const q5 = await until(r5.body.data.uuid, (d) => d.status !== "previewing");
  await t("a stock script that is not the approved version is never run", () => { assert.equal(q5.status, "preview_failed"); assert.match(q5.error, /not the approved version/); });
  fs.writeFileSync(process.env.NUMBER_STOCK_SCRIPT, fs.readFileSync(path.join(FILES, "opt/did-inventory/stock-inventory.js")));

  /* 5. one run at a time, even against the lock */
  await Q("select get_lock('mcm_number_purchase', 0)");
  const r6 = await call("request", { plan: { tollfree: 1 } }); const q6 = await until(r6.body.data.uuid, (d) => d.status !== "previewing");
  await t("the one-run lock: a second runner gives up", () => { assert.equal(q6.status, "preview_failed"); assert.match(q6.error, /Another purchase run/); });
  await Q("select release_lock('mcm_number_purchase')");

  /* 6. a purchase whose runner died: the record is rebuilt from the shelf rows it tagged */
  const dead = "99999999-9999-4999-8999-999999999999";
  await Q(`insert into admin_number_purchases (uuid, org_id, admin_uuid, admin_email, quantity, country, did_type, status, approver_email, plan, approved_plan, quote, runner_pid, run_mode, run_started_at, verified_at)
    values (?, ?, ?, 'sa@example.test', 2, 'US', 'local', 'running', 'admin@ucaas.co.in', '{"local":{"Texas":2}}', '{"local":{"Texas":2}}', '{"count":2,"setup_micros":500000,"monthly_micros":1000000,"lines":[]}', 999999, 'apply', utc_timestamp(), utc_timestamp())`, [dead, SA.org_id, SA.uuid]);
  await Q(`insert into did_inventory (uuid, did_number, country_iso, region_name, did_type, didww_available_did_id, didww_order_id, setup_cost, monthly_cost, trunk_attached, status, purchase_request_uuid) values
    ('inv-a', '12145550001', 'US', 'Texas', 'local', 'av-dead-1', 'ord-x1', 0.25, 0.5, 1, 'free', ?), ('inv-b', null, 'US', 'Texas', 'local', 'av-dead-2', 'ord-x2', 0.25, 0.5, 0, 'ordering', ?)`, [dead, dead]);
  const healed = await until(dead, (d) => d.status !== "running");
  const rec6 = (await call("record", {}, { uuid: dead })).body.data;
  await t("dead runner: record rebuilt from the shelf, the mid-purchase number flagged as possibly billed", () => { assert.equal(healed.status, "partial", JSON.stringify(healed)); assert.deepEqual(rec6.lines.map((l) => l.outcome), ["bought", "failed_charged"].sort((a, b) => ({ bought: 0, failed_charged: 1 })[a] - ({ bought: 0, failed_charged: 1 })[b])); assert.match(rec6.lines[1].note, /check the carrier/); assert.equal(rec6.record.record_no, `PUR-${new Date().getUTCFullYear()}-000003`); });

  await t("record numbers are gapless", async () => { const n = (await Q("select record_no from number_purchase_records order by id")).map((r) => r.record_no.slice(-6)); assert.deepEqual(n, ["000001", "000002", "000003"]); });
  await t("no route ever answers 401", () => assert.ok(!/fail\(res, 401|: 401,/.test(fs.readFileSync(path.join(FILES, "controllers/Admin/NumberPurchaseController.js"), "utf8"))));
  await t("guard: an admin (AD) is refused", () => { let code = 0; NumberPurchaseController.superAdminOnly({ auth: { role: "AD" } }, { status(c) { code = c; return this; }, json() { } }, () => { }); assert.equal(code, 403); });
  await t("the runner pins the exact script shipped with this patch", () => { const pin = fs.readFileSync(path.join(FILES, "helpers/NumberPurchaseRunner.js"), "utf8").match(/SCRIPT_SHA256 = "([0-9a-f]{64})"/)[1]; assert.equal(pin, require("crypto").createHash("sha256").update(fs.readFileSync(path.join(FILES, "opt/did-inventory/stock-inventory.js"))).digest("hex")); });
  console.log(`${pass} passed, ${fail} failed`);
  await conn.end(); await require(path.join(T, "dist/models/Company.js")).default.sequelize.close(); didww.close(); notif.close();
  fs.rmSync(T, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("ERROR " + e.stack); process.exit(1); });
