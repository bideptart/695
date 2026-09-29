/* Recover the 10 toll-free numbers whose order succeeded but whose trunk PATCH
   was refused.
 *
 * Toll-free DIDs reject `shared_capacity_group` / `capacity_pool` - the carrier
 * answers 422 "does not allow additional channels". They take the voice trunk
 * on its own. The numbers were already bought and billed, so this attaches the
 * trunk and files them, rather than buying replacements.
 */
require("dotenv").config();
const axios = require("axios");
const mysql = require("mysql2/promise");
const BASE = (process.env.DID_WW_URL || "").replace(/\/?$/, "/");
const H = { "Api-Key": process.env.DID_WW_KEY, Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json" };
const get = async (p, params) => (await axios.get(BASE + p, { headers: H, params, timeout: 40000 })).data;
const APPLY = process.argv.includes("--apply");

(async () => {
  let all = [], n = 1;
  while (n <= 20) {
    const r = await get("dids", { "page[size]": 100, "page[number]": n, include: "voice_in_trunk" });
    all = all.concat((r.data || []).map(d => ({ ...d, _inc: r.included || [] })));
    if (!r.data || r.data.length < 100) break; n++;
  }
  const tf = all.filter(d => /^1(800|833|844|855|866|877|888)/.test(d.attributes?.number || ""));

  const c = await mysql.createConnection({ host:"127.0.0.1", user:process.env.DB_USER||process.env.DB_USERNAME,
    password:process.env.DB_PASSWORD||process.env.DB_PASS, database:process.env.DB_NAME||"mycountrymobile_db" });
  const [rows] = await c.query("SELECT * FROM did_inventory WHERE did_type='tollfree' AND status='failed' AND did_number IS NULL ORDER BY id");
  console.log(`  orphan toll-free on carrier: ${tf.length}   failed inventory rows to fill: ${rows.length}`);
  console.log(APPLY ? "  == APPLY ==\n" : "  == DRY RUN ==\n");

  const byPrefix = {};
  for (const r of rows) (byPrefix[r.area_code] = byPrefix[r.area_code] || []).push(r);

  let fixed = 0;
  for (const d of tf) {
    const num = d.attributes.number;
    const prefix = num.slice(1, 4);
    const slot = (byPrefix[prefix] || []).shift();
    if (!slot) { console.log(`    ${num}  no matching row for prefix ${prefix} — skipped`); continue; }
    if (!APPLY) { console.log(`    ${num}  would attach voice trunk and file into row #${slot.id}`); fixed++; continue; }
    try {
      await axios.patch(BASE + `dids/${d.id}`, {
        data: { id: d.id, type: "dids", relationships: {
          voice_in_trunk: { data: { type: "voice_in_trunks", id: process.env.DIDWW_VOICE_TRUNK } },
        } },
      }, { headers: H, timeout: 45000 });
      await c.execute(
        `UPDATE did_inventory SET did_number=?, didww_did_id=?, setup_cost=1.05, monthly_cost=1.05,
           trunk_attached=1, status='free', status_note=NULL, purchased_at=NOW() WHERE id=?`,
        [num, d.id, slot.id]
      );
      fixed++;
      console.log(`    ${num}  trunk attached, filed`);
    } catch (e) {
      console.log(`    ${num}  FAILED: ${e.response ? e.response.status + " " + JSON.stringify(e.response.data).slice(0,140) : e.message}`);
    }
  }
  console.log(`\n  ${APPLY ? "recovered" : "would recover"}: ${fixed}`);
  await c.end();
})().catch(e => console.log("ERR", e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0,200)}` : e.message));
