/* number-purchase-otp-104-131 test. Runs the real controller + router guard against a throwaway MySQL
   and a fake notification-api that records what would have been emailed. Never touches production.
   Usage: node test_number_purchase.cjs <patch files dir> <mysql url>   (NODE_PATH = a default-api node_modules) */
const path = require("path"), fs = require("fs"), os = require("os"), http = require("http"), assert = require("assert");
const FILES = path.resolve(process.argv[2]); const URL_ = process.argv[3];
const { Sequelize } = require("sequelize");
const sequelize = new Sequelize(URL_, { logging: false, timezone: "+00:00" });
/* a mirror of dist/ with fakes for the models/helpers the controller reaches for */
const T = fs.mkdtempSync(path.join(os.tmpdir(), "npotp-"));
const w = (p, s) => { fs.mkdirSync(path.dirname(path.join(T, p)), { recursive: true }); fs.writeFileSync(path.join(T, p), s); };
global.__npotp = { sequelize };
w("models/Company.js", "exports.default = { sequelize: global.__npotp.sequelize };");
w("models/Admin/Organisation.js", "exports.default = { findOne: async () => ({ email_provider: 'SENDGRID', sendgrid_api_key: 'enc-key', username: 'u', password: 'enc-pw', sender_email: 'noreply@example.test', no_reply_email: null }) };");
w("helpers/CommonHelper.js", "exports.default = { decrypt: async (v) => 'dec(' + v + ')' };");
for (const f of ["controllers/Admin/NumberPurchaseController.js", "helpers/NumberPurchaseExecutor.js"]) w(f, fs.readFileSync(path.join(FILES, f)));
const { NumberPurchaseController, rules, APPROVER_EMAIL } = require(path.join(T, "controllers/Admin/NumberPurchaseController.js"));
/* fake notification-api */
const mails = []; let mailMode = "ok";
const srv = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
  const body = JSON.parse(b || "{}"); mails.push(body);
  const status = mailMode === "ok" ? "202" : "401";
  res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ success: true, data: { message: "Success", result: [{ channel: "email", result: { status, body: "" } }] } }));
}); });
const lastCode = () => { const m = mails[mails.length - 1]; return (m.notification_payload.email_notification.data.subject.match(/Code (\d{6})/) || [])[1]; };
const C = new NumberPurchaseController();
const SA = { uuid: "11111111-1111-4111-8111-111111111111", role: "SA", email: "sa@example.test", org_id: "a894b6f1-9b23-48e7-b3be-36297753d991" };
const SA2 = Object.assign({}, SA, { uuid: "22222222-2222-4222-8222-222222222222", email: "sa2@example.test" });
const call = (fn, body, auth = SA) => new Promise((resolve) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { resolve({ code: this.code, body: o }); } }; C[fn]({ body, auth }, res).catch((e) => resolve({ code: 500, body: { message: e.message } })); });
const q = async (sql, r = []) => (await sequelize.query(sql, { replacements: r }))[0];
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("ok   " + name); } catch (e) { fail++; console.log("FAIL " + name + ": " + e.message); } };
(async () => {
  process.env.JWT_SECRET = "test-secret-at-least-16-chars";
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); process.env.NOTIFICATION_PORT = srv.address().port;
  for (let i = 0; i < 30; i++) { try { await sequelize.authenticate(); break; } catch (e) { await new Promise((r) => setTimeout(r, 2000)); } }

  await t("rules: codes are 6 digits, hashes differ per request", () => { const c = rules.newCode(); assert.match(c, /^\d{6}$/); assert.notEqual(rules.hash("a", c, "k"), rules.hash("b", c, "k")); assert.ok(rules.codeMatches(rules.hash("a", c, "k"), "a", c, "k")); assert.ok(!rules.codeMatches(rules.hash("a", c, "k"), "a", "000000" === c ? "000001" : "000000", "k")); });
  await t("rules: mask", () => assert.equal(rules.mask("admin@ucaas.co.in"), "a***n@ucaas.co.in"));
  await t("guard: an admin (AD) is refused, a super-admin passes", () => { let code = 0, nexted = false; const res = { status(c) { code = c; return this; }, json() { } }; NumberPurchaseController.superAdminOnly({ auth: { role: "AD" } }, res, () => (nexted = true)); assert.equal(code, 403); assert.ok(!nexted); NumberPurchaseController.superAdminOnly({ auth: SA }, res, () => (nexted = true)); assert.ok(nexted); });

  const r1 = await call("request", {});
  await t("request: defaults to 5 local US numbers", () => { assert.equal(r1.code, 200, JSON.stringify(r1.body)); const d = r1.body.data; assert.equal(d.quantity, 5); assert.equal(d.country, "US"); assert.equal(d.did_type, "local"); assert.equal(d.status, "awaiting_otp"); });
  await t("request: code emailed only to the fixed approver", () => { const m = mails[0].notification_payload.email_notification; assert.equal(m.data.to, APPROVER_EMAIL); assert.equal(APPROVER_EMAIL, "admin@ucaas.co.in"); assert.match(lastCode(), /^\d{6}$/); assert.ok(m.data.body.includes("5 local numbers")); assert.ok(m.data.body.includes("sa@example.test")); });
  await t("request: uses the organisation's mail settings (decrypted)", () => { const m = mails[0].notification_payload.email_notification; assert.equal(m.service_type, "SENDGRID"); assert.equal(m.data.sendgrid_details.sendgrid_api_key, "dec(enc-key)"); });
  await t("request: response hides the code and hash, masks the address", () => { const s = JSON.stringify(r1.body); assert.ok(!s.includes(lastCode())); assert.ok(!s.includes("otp_hash")); assert.equal(r1.body.data.approver_email, "a***n@ucaas.co.in"); assert.ok(r1.body.data.expires_in_s > 550 && r1.body.data.expires_in_s <= 600); });
  await t("request: stored hash only, never the code", async () => { const [row] = await q("select * from admin_number_purchases where uuid=?", [r1.body.data.uuid]); assert.equal(row.otp_hash.length, 64); assert.ok(!JSON.stringify(row).includes(`"${lastCode()}"`)); });
  for (const [label, body] of [["quantity 0", { quantity: 0 }], ["quantity 51", { quantity: 51 }], ["quantity 2.5", { quantity: 2.5 }], ["country XX", { country: "XX" }], ["a client-supplied recipient", { email: "attacker@example.test" }], ["a client-supplied to", { to: "attacker@example.test" }]]) {
    const r = await call("request", body);
    await t(`request: ${label} is refused (422)`, () => assert.equal(r.code, 422));
  }
  const id1 = r1.body.data.uuid; const code1 = (() => { const m = mails[0]; return m.notification_payload.email_notification.data.subject.match(/Code (\d{6})/)[1]; })();
  const r2 = await call("request", { quantity: 7, country: "US", region: "Texas", did_type: "local" });
  const id2 = r2.body.data.uuid, code2 = lastCode();
  await t("new request supersedes the older open one", async () => { const [o] = await q("select status, otp_hash from admin_number_purchases where uuid=?", [id1]); assert.equal(o.status, "superseded"); assert.equal(o.otp_hash, null); const v = await call("verify", { request_id: id1, otp: code1 }); assert.equal(v.code, 409); });
  await t("verify: another super-admin cannot use this request", async () => { const v = await call("verify", { request_id: id2, otp: code2 }, SA2); assert.equal(v.code, 404); });
  await t("verify: no route ever answers 401 (the portal would sign out)", () => { const src = fs.readFileSync(path.join(FILES, "controllers/Admin/NumberPurchaseController.js"), "utf8"); assert.ok(!/fail\(res, 401|: 401,/.test(src)); });
  await t("verify: 5 digits refused", async () => assert.equal((await call("verify", { request_id: id2, otp: "12345" })).code, 422));
  const wrong = code2 === "000000" ? "000001" : "000000";
  await t("verify: wrong code counts down", async () => { const v = await call("verify", { request_id: id2, otp: wrong }); assert.equal(v.code, 422); assert.match(v.body.message, /4 tries left/); });
  const r3 = await call("request", { quantity: 3 }); const id3 = r3.body.data.uuid, code3 = lastCode();
  /* Force the race: hold the "mark verified" write so both submits have read the request first. */
  const realQuery = sequelize.query.bind(sequelize);
  sequelize.query = async (sql, opts) => { if (String(sql).includes("set status = 'verified'")) await new Promise((r) => setTimeout(r, 300)); return realQuery(sql, opts); };
  const both = await Promise.all([call("verify", { request_id: id3, otp: code3 }), call("verify", { request_id: id3, otp: code3 })]);
  sequelize.query = realQuery;
  await t("verify: two simultaneous submits - exactly one wins", () => { const codes = both.map((b) => b.code).sort(); assert.deepEqual(codes, [200, 409]); });
  const won = both.find((b) => b.code === 200);
  await t("verify: success queues it for the purchase script (no purchase yet)", () => { assert.equal(won.body.data.status, "queued"); assert.match(won.body.data.result.note, /DIDWW purchase script/); assert.equal(won.body.data.quantity, 3); });
  await t("verify: the code is single use", async () => assert.equal((await call("verify", { request_id: id3, otp: code3 })).code, 409));
  const r4 = await call("request", {}); const id4 = r4.body.data.uuid;
  for (let i = 0; i < 4; i++) await call("verify", { request_id: id4, otp: "999999" === lastCode() ? "999998" : "999999" });
  const lock = await call("verify", { request_id: id4, otp: "999999" === lastCode() ? "999998" : "999999" });
  await t("verify: 5 wrong codes lock the request", () => assert.equal(lock.code, 423));
  await t("verify: a locked request refuses even the right code", async () => assert.equal((await call("verify", { request_id: id4, otp: lastCode() })).code, 423));
  await q("delete from admin_number_purchases"); // reset the hourly counter for the next group
  const r5 = await call("request", {}); const id5 = r5.body.data.uuid, code5 = lastCode();
  await t("resend: refused inside 60 s", async () => { const r = await call("resend", { request_id: id5 }); assert.equal(r.code, 429); assert.match(r.body.message, /Wait \d+ s/); });
  await q("update admin_number_purchases set last_sent_at = last_sent_at - interval 61 second where uuid=?", [id5]);
  const rs = await call("resend", { request_id: id5 }); const code5b = lastCode();
  await t("resend: after 60 s a new code is sent", () => { assert.equal(rs.code, 200, JSON.stringify(rs.body)); assert.equal(rs.body.data.otp_sends, 2); });
  await t("resend: the old code stops working, the new one works", async () => { if (code5b !== code5) assert.equal((await call("verify", { request_id: id5, otp: code5 })).code, 422); const v = await call("verify", { request_id: id5, otp: code5b }); assert.equal(v.code, 200); });
  const r6 = await call("request", {}); const id6 = r6.body.data.uuid;
  for (let i = 0; i < 2; i++) { await q("update admin_number_purchases set last_sent_at = last_sent_at - interval 61 second where uuid=?", [id6]); await call("resend", { request_id: id6 }); }
  await q("update admin_number_purchases set last_sent_at = last_sent_at - interval 61 second where uuid=?", [id6]);
  await t("resend: at most 3 sends per request", async () => assert.equal((await call("resend", { request_id: id6 })).code, 429));
  await q("update admin_number_purchases set otp_expires_at = utc_timestamp() - interval 1 second where uuid=?", [id6]);
  await t("verify: an expired code is refused and the request marked expired", async () => { const v = await call("verify", { request_id: id6, otp: lastCode() }); assert.equal(v.code, 410); const [row] = await q("select status from admin_number_purchases where uuid=?", [id6]); assert.equal(row.status, "expired"); });
  const sixth = await call("request", {}); const id8 = sixth.body.data && sixth.body.data.uuid;
  await t("hourly cap: the 6th code email this hour is still sent", () => assert.equal(sixth.code, 200));
  await t("hourly cap: the 7th is refused (new request)", async () => assert.equal((await call("request", {})).code, 429));
  await q("update admin_number_purchases set last_sent_at = last_sent_at - interval 61 second where uuid=?", [id8]);
  await t("hourly cap: the 7th is refused (resend)", async () => { const r = await call("resend", { request_id: id8 }); assert.equal(r.code, 429); assert.match(r.body.message, /this hour/); });
  await q("delete from admin_number_purchases");
  mailMode = "fail";
  const rf = await call("request", {});
  await t("mail failure: nothing proceeds (502, request cancelled, no hash)", async () => { assert.equal(rf.code, 502); const [row] = await q("select status, otp_hash, error from admin_number_purchases order by id desc limit 1"); assert.equal(row.status, "cancelled"); assert.equal(row.otp_hash, null); assert.match(row.error, /401/); });
  mailMode = "ok";
  const r7 = await call("request", {}); const id7 = r7.body.data.uuid;
  await t("cancel: an open request can be cancelled; then its code fails", async () => { assert.equal((await call("cancel", { request_id: id7 })).code, 200); assert.equal((await call("verify", { request_id: id7, otp: lastCode() })).code, 409); });
  const L = await new Promise((resolve) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { resolve(o); } }; C.list({ auth: SA }, res); });
  await t("list: recent requests, no hashes or codes", () => { assert.ok(L.data.length >= 2); assert.ok(!JSON.stringify(L).includes("otp_hash")); });
  delete process.env.JWT_SECRET;
  const nk = await call("request", {});
  await t("no signing key: refuses to issue a code", () => assert.equal(nk.code, 500));
  console.log(`${pass} passed, ${fail} failed`);
  srv.close(); await sequelize.close(); fs.rmSync(T, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("ERROR " + e.stack); process.exit(1); });
