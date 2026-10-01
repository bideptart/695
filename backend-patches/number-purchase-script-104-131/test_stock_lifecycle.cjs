/* DidStockLifecycle with the shelf, on a throwaway MySQL (127.0.0.1:3306 inside its netns).
   Usage: nsenter -t <pid> -n node test_stock_lifecycle.cjs <DidStockLifecycle.js>   (NODE_PATH: sequelize, mysql2) */
const assert = require("assert"), path = require("path");
const { Sequelize } = require("sequelize");
const S = require(path.resolve(process.argv[2]));
const sq = new Sequelize("mysql://root:testpw@127.0.0.1:3306/t", { logging: false });
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log("ok   " + n); } catch (e) { fail++; console.log("FAIL " + n + ": " + e.message); } };
(async () => {
  const q = (s) => sq.query(s);
  for (const x of ["did_numbers", "deleted_did_numbers", "companies"]) await q(`drop table if exists ${x}`);
  await q("create table companies (uuid varchar(36) primary key, name varchar(100), website_uuid varchar(36)) default charset utf8mb4 collate utf8mb4_unicode_ci");
  await q(`create table did_numbers (id int auto_increment primary key, uuid varchar(36), did_number varchar(36), did_type enum('L','N','T','M'), did_country varchar(100), did_state varchar(50), did_city varchar(100), company_uuid varchar(36), user_uuid varchar(36), owner_type varchar(16), owner_uuid varchar(36), monthly_cost decimal(10,3), buy_date date, renewal_date date, status enum('A','D'), deleted_at datetime) default charset utf8mb4 collate utf8mb4_unicode_ci`);
  await q(`create table deleted_did_numbers (id int auto_increment primary key, uuid varchar(36), did_number varchar(15), did_type enum('N','L','T'), did_country varchar(50), did_state varchar(50), did_city varchar(50), company_uuid varchar(36), monthly_cost decimal(10,3), buy_date date, renewal_date date, deleted_at datetime, created_at datetime) default charset utf8mb4 collate utf8mb4_unicode_ci`);
  await q("delete from did_inventory");
  await q("insert into companies values ('c1','Acme','org1')");
  await q(`insert into did_numbers (uuid,did_number,did_type,did_country,did_state,company_uuid,user_uuid,owner_type,monthly_cost,renewal_date,status) values
    ('d1','+12135550001','L','US','California','c1','u1','person',1,'2030-01-01','A'),
    ('d2','+12135550002','L','United States','California','c1',null,'none',1,'2030-01-01','A')`);
  await q("insert into deleted_did_numbers (uuid,did_number,did_type,did_country,did_state,company_uuid,renewal_date,deleted_at,created_at) values ('x1','+14155550009','L','US','California','c1','2030-01-01','2026-09-01','2026-09-01')");
  await q(`insert into did_inventory (uuid,did_number,country_iso,region_name,did_type,didww_available_did_id,didww_order_id,monthly_cost,status,purchased_at) values
    ('i1','12145550101','US','Texas','local','a1','o1',0.5,'free',now()), ('i2','18885550102','US',null,'tollfree','a2','o2',0.4,'free',now()),
    ('i3','12135550001','US','California','local','a3','o3',0.5,'sold',now()), ('i4',null,'US','Texas','local','a4',null,0.5,'failed',null),
    ('i5','13055550105','US','Florida','local','a5','o5',0.5,'failed',now()), ('i6',null,'US','Texas','local','a6',null,0.5,'released',null),
    ('i7','16465550107','US','New York','local','a7','o7',0.5,'held',now())`);
  const req = (query = {}) => ({ auth: { org_id: "org1" }, query });
  const L = await S.levels(sq, req());
  const tot = (k) => L.reduce((a, r) => a + r[k], 0);
  await t("shelf free/held count as free; company numbers unchanged", () => { assert.equal(tot("assigned"), 1); assert.equal(tot("free"), 4); });
  await t("a failed purchase with an order id shows as expired; one without an order does not appear", () => assert.equal(tot("expired"), 1));
  await t("sold shelf rows are not counted twice (the company row is enough)", async () => { const all = await S.list(sq, req({ limit: "200" })); assert.equal(all.rows.filter((r) => r.did_number === "12135550001").length, 1); });
  await t("released-unbought shelf rows (price skip) are not numbers and do not appear", async () => { const all = await S.list(sq, req({ limit: "200" })); assert.ok(!all.rows.some((r) => r.uuid === "i6" || r.uuid === "i4")); });
  await t("numbers come back without a leading +", async () => { const all = await S.list(sq, req({ limit: "200" })); assert.ok(all.rows.every((r) => !String(r.did_number).startsWith("+"))); });
  await t("toll-free shelf number: type tollfree, national", async () => { const r = (await S.list(sq, req({ search: "888" }))).rows; assert.equal(r.length, 1); assert.equal(r[0].did_type, "tollfree"); assert.equal(r[0].stage, "shelf"); });
  await t("free tab lists shelf and unrouted company numbers", async () => { const r = await S.list(sq, req({ status: "free" })); assert.equal(r.count, 4); assert.deepEqual([...new Set(r.rows.map((x) => x.stage))].sort(), ["held", "live", "shelf"]); });
  await t("search by digits finds a shelf number", async () => assert.equal((await S.list(sq, req({ search: "214555" }))).count, 1));
  await t("monthly cost counts live and shelf free/assigned numbers", () => assert.equal(Number(tot("monthly_cost").toFixed(2)), 1 + 1 + 0.5 + 0.4 + 0.5));
  await t("per-state totals add up", async () => { const all = await S.list(sq, req()); assert.equal(all.count, tot("total")); });
  console.log(`${pass} passed, ${fail} failed`); await sq.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("ERROR " + ((e.parent && e.parent.sqlMessage) || e.stack)); process.exit(1); });
