/* did-stock-lifecycle-104-131 test. Pure checks, then the real queries against the live database
   (SELECT only). Prints counts and field names only - no numbers, no company names.
   Usage (on the host, staged next to a helpers/ dir whose ../models points at the live models):
     node test_did_stock.cjs <path to helpers/DidStockLifecycle.js> <org uuid> */
const assert = require("assert");
const stock = require(require("path").resolve(process.argv[2]));
const ORG = process.argv[3];
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("ok   " + name); } catch (e) { fail++; console.log("FAIL " + name + ": " + e.message); } };
(async () => {
  /* pure */
  await t("parse: sold means assigned", () => assert.equal(stock.parseListQuery({ status: "sold" }).state, "assigned"));
  await t("parse: unknown status means all", () => assert.equal(stock.parseListQuery({ status: "held" }).state, ""));
  await t("parse: limit capped at 200, page >= 1", () => { const f = stock.parseListQuery({ limit: "9999", page: "-3" }); assert.equal(f.limit, 200); assert.equal(f.page, 1); });
  await t("parse: country '' kept (unknown), absent = any", () => { assert.equal(stock.parseListQuery({ country: "" }).country, ""); assert.equal(stock.parseListQuery({}).country, null); });
  await t("where: empty scope = unowned only", () => assert.ok(stock.buildWhere({ scope: [] }).sql.includes("n.company_uuid IS NULL") && !stock.buildWhere({ scope: [] }).sql.includes("IN (?)")));
  await t("where: search is parameterised", () => { const w = stock.buildWhere({ search: "x'; drop table t; --" }); assert.ok(!w.sql.includes("drop")); assert.ok(w.repl.some((r) => String(r).includes("drop"))); });
  await t("where: digits search adds number match", () => { const w = stock.buildWhere({ search: "(415) 55" }); assert.ok(w.sql.includes("n.did_number LIKE ?")); assert.ok(w.repl.includes("%41555%")); });

  /* live, read-only */
  const sequelize = require(require("path").resolve(require("path").dirname(process.argv[2]), "../models/DIDNumber")).default.sequelize;
  const req = (query = {}, org = ORG) => ({ auth: { org_id: org }, query });
  const L = await stock.levels(sequelize, req());
  const sum = (k) => L.reduce((a, r) => a + r[k], 0);
  const totals = { assigned: sum("assigned"), free: sum("free"), expired: sum("expired"), released: sum("released"), total: sum("total") };
  console.log("     levels:", L.length, "buckets", JSON.stringify(totals), "monthly", sum("monthly_cost").toFixed(2));
  await t("levels: states add up to total", () => assert.equal(totals.assigned + totals.free + totals.expired + totals.released, totals.total));
  await t("levels: old fields present (free, sold, held, failed)", () => L.forEach((r) => ["free", "sold", "held", "failed", "total", "region", "did_type", "country"].forEach((k) => assert.ok(k in r, k))));
  await t("levels: released and expired are counted", () => assert.ok(totals.released > 0 && totals.expired > 0));
  const all = await stock.list(sequelize, req());
  console.log("     list(all):", all.count, "rows on page", all.rows.length, JSON.stringify(all.states), "fields", Object.keys(all.rows[0] || {}).join(","));
  await t("list: count equals levels total", () => assert.equal(all.count, totals.total));
  await t("list: per-state counts equal levels", () => ["assigned", "free", "expired", "released"].forEach((s) => assert.equal(all.states[s], totals[s], s)));
  for (const s of ["assigned", "free", "expired", "released"]) {
    const r = await stock.list(sequelize, req({ status: s, limit: "200" }));
    await t(`list: status=${s} -> only ${s} (${r.count})`, () => { assert.equal(r.count, totals[s]); assert.ok(r.rows.every((x) => x.state === s)); assert.equal(r.rows.length, Math.min(200, totals[s])); });
  }
  const sold = await stock.list(sequelize, req({ status: "sold" }));
  await t("list: old status=sold returns assigned", () => assert.equal(sold.count, totals.assigned));
  const p1 = await stock.list(sequelize, req({ limit: "10", page: "1" })), p2 = await stock.list(sequelize, req({ limit: "10", page: "2" }));
  await t("list: pages do not overlap", () => { const a = new Set(p1.rows.map((r) => r.uuid)); assert.ok(p2.rows.length > 0 && p2.rows.every((r) => !a.has(r.uuid))); });
  const us = await stock.list(sequelize, req({ country: "US" })), unk = await stock.list(sequelize, req({ country: "" }));
  console.log("     country US:", us.count, " unknown:", unk.count);
  await t("list: US + unknown + others = all", async () => { const others = L.filter((r) => r.country !== "US" && r.country !== "").reduce((a, r) => a + r.total, 0); assert.equal(us.count + unk.count + others, all.count); });
  const bucket = L.find((r) => r.region);
  const reg = await stock.list(sequelize, req({ country: bucket.country, region_name: bucket.region }));
  await t("list: one state/region matches its bucket", () => assert.equal(reg.count, L.filter((r) => r.country === bucket.country && r.region === bucket.region).reduce((a, r) => a + r.total, 0)));
  const inj = await stock.list(sequelize, req({ search: "x'; drop table did_numbers; --" }));
  await t("list: hostile search is harmless (0 rows, no error)", () => assert.equal(inj.count, 0));
  const dig = await stock.list(sequelize, req({ search: "1" }));
  await t("list: single-character search does not error", () => assert.ok(dig.count >= 0));
  const other = await stock.list(sequelize, req({}, "00000000-0000-4000-8000-000000000000"));
  await t("list: another organisation sees only unowned stock", () => assert.equal(other.count, other.rows.filter((r) => !r.company_uuid).length));
  const named = all.rows.filter((r) => r.company_uuid).every((r) => r.company_name !== undefined);
  await t("list: company name joined", () => assert.ok(named));
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("ERROR " + e.message); process.exit(1); });
