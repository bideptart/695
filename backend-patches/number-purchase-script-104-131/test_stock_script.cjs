/* Tests stock-inventory.js v2 (--plan) against v1, with a fake DIDWW and a throwaway MySQL reachable at
   127.0.0.1:3306 (run inside that container's network namespace). Nothing real is contacted or bought.
   Usage: nsenter -t <mysql container pid> -n node test_stock_script.cjs <v1.js> <v2.js>   (NODE_PATH: axios, mysql2, dotenv) */
const http = require("http"), path = require("path"), fs = require("fs"), os = require("os"), assert = require("assert");
const { spawnSync, spawn } = require("child_process");
const mysql = require("mysql2/promise");
const V1 = path.resolve(process.argv[2]), V2 = path.resolve(process.argv[3]);
const DB = { host: "127.0.0.1", port: 3306, user: "root", password: "testpw", database: "t" };

/* ---- fake DIDWW ---- */
const REGIONS = { California: "r-ca", Texas: "r-tx", Florida: "r-fl", "New York": "r-ny" };
const GROUPS = {
  "r-ca": [["g-ca-999", "999", "Nowhere"], ["g-ca-213", "213", "Los Angeles"], ["g-ca-415", "415", "San Francisco"], ["g-ca-310", "310", "Santa Monica"], ["g-ca-619", "619", "San Diego"]],
  "r-tx": [["g-tx-214", "214", "Dallas"], ["g-tx-713", "713", "Houston"], ["g-tx-512", "512", "Austin"], ["g-tx-832", "832", "Houston"]],
  "r-fl": [["g-fl-305", "305", "Miami"], ["g-fl-407", "407", "Orlando"], ["g-fl-786", "786", "Miami"]],
  "r-ny": [["g-ny-212", "212", "New York"], ["g-ny-646", "646", "New York"], ["g-ny-917", "917", "New York"]],
  TF: [["g-tf-844", "844", null], ["g-tf-888", "888", null]],
};
const T_TF = "1b8076db-df6c-42ee-bdc0-392367b7e070";
let S; const reset = () => (S = { requests: 0, orders: [], patches: [], failAvailable: new Set(), dids: {} });
reset();
const groupOf = (gid) => Object.values(GROUPS).flat().find((g) => g[0] === gid);
const isTF = (gid) => gid.startsWith("g-tf");
const srv = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    S.requests++;
    const u = new URL(req.url, "http://x"); const q = Object.fromEntries(u.searchParams); const p = u.pathname.replace(/^\//, "");
    const send = (code, o) => { res.writeHead(code, { "content-type": "application/vnd.api+json" }); res.end(JSON.stringify(o)); };
    if (req.headers["api-key"] !== "test-key") return send(401, { errors: [{ title: "bad key" }] });
    if (p === "balance") return send(200, { data: { attributes: { balance: "100.00" } } });
    if (p === "regions") return send(200, { data: Object.entries(REGIONS).map(([name, id]) => ({ id, attributes: { name } })) });
    if (p === "did_groups") {
      const list = q["filter[did_group_type.id]"] === T_TF ? GROUPS.TF : GROUPS[q["filter[region.id]"]] || [];
      return send(200, { data: list.map(([id, prefix, area_name]) => ({ id, attributes: { prefix, area_name }, relationships: { stock_keeping_units: { data: [{ id: "sku-" + id + "-2ch" }, { id: "sku-" + id }] } } })),
        included: list.flatMap(([id]) => [{ type: "stock_keeping_units", id: "sku-" + id, attributes: { monthly_price: "0.5", setup_price: "0" } }, { type: "stock_keeping_units", id: "sku-" + id + "-2ch", attributes: { monthly_price: "2.5", setup_price: "0" } }]) });
    }
    if (p === "available_dids") { const g = groupOf(q["filter[did_group.id]"]); return send(200, { data: [0, 1, 2, 3, 4].map((i) => ({ id: `av-${g[0]}-${i}`, attributes: { number: `1${g[1]}55500${i}${g[0].length % 10}` } })) }); }
    if (p.startsWith("available_dids/")) { const gid = p.split("/")[1].replace(/^av-/, "").replace(/-\d+$/, ""); const pricey = S.pricey && S.pricey.has(gid); return send(200, { data: { id: p.split("/")[1] }, included: [{ type: "stock_keeping_units", id: "sku-" + gid, attributes: { monthly_price: pricey ? "9.0" : "0.5", setup_price: pricey ? "5" : "0" } }] }); }
    if (p === "orders" && req.method === "POST") {
      const item = JSON.parse(body).data.attributes.items[0].attributes;
      if (S.failAvailable.has(item.available_did_id)) return send(422, { errors: [{ title: "not available" }] });
      const id = "ord-" + (S.orders.length + 1); S.orders.push({ id, ...item });
      S.dids[id] = { id: "did-" + S.orders.length, number: "1" + item.available_did_id.replace(/\D/g, "").slice(0, 10), tf: isTF(item.available_did_id.replace(/^av-/, "").replace(/-\d+$/, "")) };
      return send(201, { data: { id } });
    }
    if (p === "dids") { const d = S.dids[q["filter[order.id]"]]; return send(200, { data: d ? [{ id: d.id, attributes: { number: d.number } }] : [] }); }
    if (p.startsWith("dids/") && req.method === "PATCH") {
      const id = p.split("/")[1]; const rel = JSON.parse(body).data.relationships; const d = Object.values(S.dids).find((x) => x.id === id);
      S.patches.push({ id, tf: d.tf, keys: Object.keys(rel).sort() });
      if (d.tf && (rel.capacity_pool || rel.shared_capacity_group)) return send(422, { errors: [{ detail: `does not allow additional channels in Toll-free #${id}` }] });
      return send(200, { data: { id } });
    }
    send(404, { errors: [{ title: "unknown " + p }] });
  });
});

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("ok   " + name); } catch (e) { fail++; console.log("FAIL " + name + ": " + e.message); } };
(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "stock-"));
  /* run copies from a folder with no package.json, as on the host (/opt/did-inventory) */
  fs.copyFileSync(V1, path.join(cwd, "v1.js")); fs.copyFileSync(V2, path.join(cwd, "v2.js"));
  const [v1, v2] = [path.join(cwd, "v1.js"), path.join(cwd, "v2.js")];
  const env = { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH, DID_WW_URL: `http://127.0.0.1:${srv.address().port}/`, DID_WW_KEY: "test-key", DIDWW_VOICE_TRUNK: "trunk-1", DIDWW_CAPACITY_POOLS: "pool-1", DIDWW_SHARED_CAPACITY_GROUP: "scg-1", DB_USER: "root", DB_PASSWORD: "testpw", DB_NAME: "t" };
  const run = (file, args) => new Promise((resolve) => { const c = spawn(process.execPath, [file, ...args], { cwd, env }); let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => resolve({ code, out })); });
  const conn = await mysql.createConnection(DB);
  await conn.query("drop table if exists did_inventory");
  await conn.query(`create table did_inventory (id int unsigned auto_increment primary key, uuid varchar(36) not null, did_number varchar(20) null,
    country_iso varchar(2) not null, region_name varchar(50) null, region_id varchar(64) null, did_type varchar(16) not null, area_code varchar(10) null,
    area_name varchar(100) null, didww_available_did_id varchar(64) not null unique, didww_did_id varchar(64) null, didww_group_id varchar(64) null,
    didww_sku_id varchar(64) null, didww_order_id varchar(64) null, setup_cost decimal(10,3) null, monthly_cost decimal(10,3) null, features json null,
    trunk_attached tinyint not null default 0, status varchar(16) not null, status_note varchar(255) null, held_until datetime null, held_by varchar(64) null,
    company_uuid varchar(36) null, sold_at datetime null, purchased_at datetime null, purchase_request_uuid varchar(36) null, created_at timestamp default current_timestamp,
    updated_at timestamp default current_timestamp on update current_timestamp)`);
  const clean = async () => { await conn.query("delete from did_inventory"); reset(); };
  const rows = async (w = "1=1") => (await conn.query(`select * from did_inventory where ${w} order by id`))[0];
  const fillShelf = async () => { const want = { California: 3, Texas: 3, Florida: 2, "New York": 2 }; let i = 0;
    for (const [r, n] of Object.entries(want)) for (let k = 0; k < n; k++) await conn.query("insert into did_inventory (uuid,country_iso,region_name,did_type,didww_available_did_id,status) values (?, 'US', ?, 'local', ?, 'free')", [`u${++i}`, r, `pre-${i}`]); };
  const strip = (o) => o.replace(/\s+$/gm, "");

  /* v1 == v2 without --plan */
  for (const [label, prep, args] of [["empty shelf, dry run", async () => {}, ["--limit=5"]], ["empty shelf, --apply --limit=4", async () => {}, ["--limit=4", "--apply"]], ["full shelf, --apply", fillShelf, ["--limit=5", "--apply"]]]) {
    await clean(); await prep(); const a = await run(v1, args); const ra = (await rows()).map((r) => [r.region_name, r.did_type, r.status, r.didww_available_did_id]); const oa = S.orders.length;
    await clean(); await prep(); const b = await run(v2, args); const rb = (await rows()).map((r) => [r.region_name, r.did_type, r.status, r.didww_available_did_id]); const ob = S.orders.length;
    await t(`no --plan (${label}): v2 output, orders and rows identical to v1`, () => { assert.equal(strip(b.out), strip(a.out)); assert.equal(b.code, a.code); assert.deepEqual(rb, ra); assert.equal(ob, oa); });
  }
  await t("no --plan, full shelf: nothing bought (top-up semantics kept)", async () => { assert.equal(S.orders.length, 0); });

  await clean(); await fillShelf();
  const dry = await run(v2, ['--plan={"local":{"California":3,"Texas":3,"Florida":2,"New York":2}}']);
  await t("--plan dry run on a FULL shelf: would buy exactly 3/3/2/2, no orders", () => { assert.equal(dry.code, 0, dry.out); assert.equal((dry.out.match(/would buy \d+/g) || []).length, 10); assert.match(dry.out, /would buy: 10 numbers/); assert.equal(S.orders.length, 0); assert.match(dry.out, /local\/California\s+have 3, asked 3, buying 3/); });
  await t("--plan dry run writes nothing to the shelf", async () => assert.equal((await rows()).length, 10));

  await clean();
  const mix = await run(v2, ['--plan={"local":{"California":2},"tollfree":2}', "--apply"]);
  const inv = await rows();
  await t("--plan apply (2 local CA + 2 toll-free): 4 orders, 4 rows free with trunk", () => { assert.equal(mix.code, 0, mix.out); assert.equal(S.orders.length, 4); assert.equal(inv.length, 4); assert.ok(inv.every((r) => r.status === "free" && r.trunk_attached === 1 && r.did_number && r.didww_order_id)); });
  await t("toll-free rows: did_type tollfree, no state", () => { const tf = inv.filter((r) => r.did_type === "tollfree"); assert.equal(tf.length, 2); assert.ok(tf.every((r) => r.region_name === null)); });
  await t("trunk rule: toll-free gets the voice trunk only, local gets all three", () => { const tf = S.patches.filter((x) => x.tf), lo = S.patches.filter((x) => !x.tf); assert.ok(tf.length === 2 && tf.every((x) => x.keys.join() === "voice_in_trunk")); assert.ok(lo.length === 2 && lo.every((x) => x.keys.join() === "capacity_pool,shared_capacity_group,voice_in_trunk")); });
  await t("metro area codes first: California skips the 999 group", () => assert.ok(inv.filter((r) => r.region_name === "California").every((r) => r.area_code !== "999")));

  await clean();
  const lim = await run(v2, ['--plan={"local":{"Texas":3,"Florida":2},"tollfree":1}', "--limit=3", "--apply"]);
  await t("--limit lowers a plan: plan of 6 with --limit=3 buys 3", () => { assert.equal(lim.code, 0); assert.equal(S.orders.length, 3); assert.match(lim.out, /bought: 3 numbers/); });

  await clean();
  const short = await run(v2, ['--plan={"local":{"Florida":5}}']);
  await t("carrier has fewer than asked: says so and plans only what exists", () => { assert.match(short.out, /buying 3 \(only 3 available\)/); assert.match(short.out, /would buy: 3 numbers/); });

  await clean(); S.failAvailable.add("av-g-tx-214-0");
  const part = await run(v2, ['--plan={"local":{"Texas":3}}', "--apply"]);
  await t("a failed order is recorded as failed and the run carries on", async () => { const r = await rows(); assert.equal(r.filter((x) => x.status === "failed").length, 1); assert.equal(r.filter((x) => x.status === "free").length, 2); assert.match(part.out, /FAILED \d+: HTTP 422/); });

  await clean(); await conn.query("insert into did_inventory (uuid,country_iso,region_name,did_type,didww_available_did_id,status) values ('x','US','New York','local','av-g-ny-212-0','sold')");
  const claimed = await run(v2, ['--plan={"local":{"New York":2}}', "--apply"]);
  await t("claim-before-pay: an already-claimed number is skipped, never ordered", () => { assert.match(claimed.out, /skip \d+: already claimed/); assert.ok(!S.orders.some((o) => o.available_did_id === "av-g-ny-212-0")); });

  await clean();
  const RID = "4c1f2d3e-0000-4000-8000-00000000abcd";
  const ev = await run(v2, ['--plan={"local":{"California":2},"tollfree":1}', "--apply", `--request=${RID}`, "--max-unit-setup=0", "--max-unit-monthly=0.5"]);
  const events = ev.out.split("\n").filter((l) => l.startsWith("@@ ")).map((l) => JSON.parse(l.slice(3)));
  await t("--request tags every row it writes", async () => { const r = await rows(); assert.ok(r.length === 3 && r.every((x) => x.purchase_request_uuid === RID)); });
  await t("events: balance before/after, buckets, one 'bought' per number, summary", () => {
    const k = events.map((e) => e.ev); assert.ok(k.includes("balance_before") && k.includes("balance_after") && k.includes("summary"));
    const b = events.filter((e) => e.ev === "bought"); assert.equal(b.length, 3); assert.ok(b.every((e) => e.order_id && e.inventory_uuid && typeof e.setup === "number" && typeof e.monthly === "number"));
    assert.equal(events.find((e) => e.ev === "summary").count, 3);
  });
  await clean(); S.pricey = new Set(["g-ca-213"]);
  const cap = await run(v2, ['--plan={"local":{"California":2}}', "--apply", `--request=${RID}`, "--max-unit-setup=0", "--max-unit-monthly=0.5"]);
  await t("price ceiling: a number above the approved price is released, never ordered", async () => {
    assert.ok(!S.orders.some((o) => o.available_did_id.startsWith("av-g-ca-213")));
    const r = await rows("status='released'"); assert.equal(r.length, 1); assert.match(r[0].status_note, /above approved/);
    assert.match(cap.out, /"ev":"skipped","reason":"price"/);
  });
  S.pricey = null;
  await clean();
  const quiet = await run(v2, ["--limit=2", "--apply", `--request=${RID}`, "--max-unit-monthly=0"]);
  await t("without --plan the new options are ignored: no events, no tag, no ceiling", async () => { assert.ok(!quiet.out.includes("@@ ")); const r = await rows(); assert.ok(r.length === 2 && r.every((x) => x.purchase_request_uuid === null && x.status === "free")); });
  await clean();
  const badReq = await run(v2, ['--plan={"tollfree":1}', "--request=not-a-uuid"]);
  await t("bad --request: FATAL before the carrier is contacted", () => { assert.equal(badReq.code, 1); assert.equal(S.requests, 0); });

  for (const [label, plan] of [["unknown state", '{"local":{"Ohio":1}}'], ["over the cap (11)", '{"local":{"California":6,"Texas":5}}'], ["negative", '{"local":{"Texas":-1}}'], ["fraction", '{"tollfree":1.5}'], ["not JSON", "{local:1"], ["unknown key", '{"local":{"Texas":1},"mobile":2}'], ["asks for nothing", '{"local":{"Texas":0}}']]) {
    await clean(); const r = await run(v2, [`--plan=${plan}`, "--apply"]);
    await t(`bad plan (${label}): FATAL, exit 1, carrier never contacted, nothing written`, async () => { assert.equal(r.code, 1); assert.match(r.out, /^FATAL: --plan/m); assert.equal(S.requests, 0); assert.equal((await rows()).length, 0); });
  }
  console.log(`${pass} passed, ${fail} failed`);
  await conn.end(); srv.close(); fs.rmSync(cwd, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("ERROR " + e.stack); process.exit(1); });
