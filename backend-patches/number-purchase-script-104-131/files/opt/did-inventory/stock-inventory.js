/* Buy numbers into did_inventory.
 *
 * Mirrors the production purchase path exactly (didHelper.ts):
 *   findDID -> placeDidOrder -> dids?filter[order.id] -> addTrunk
 * A number with no voice trunk cannot receive calls, so the trunk step is not
 * optional.
 *
 * Safety: the inventory row is written with status 'ordering' and the
 * available_did id BEFORE any money is spent. That column is UNIQUE, so a crash
 * or a second run can never buy the same number twice.
 *
 * Dry run unless --apply. Use --limit=N to buy fewer than the cap.
 *
 * 16 Sep 2026 policy: LOCAL NUMBERS ONLY, AT MOST 10 PER RUN. No toll-free is
 * bought any more (the 10 bought on 11 Sep stay on the shelf until sold). The
 * targets below are the size of the UNSOLD local shelf - 10 in total - so a
 * run on an empty shelf buys 10 and a run on a full one buys nothing.
 *
 * 28 Sep 2026 (number-purchase-script-104-131): --plan=<json> buys EXACTLY the
 * amounts a super-admin chose on Number Stock, after an emailed code approved
 * them. {"local":{"California":3,"Texas":3,"Florida":2,"New York":2},"tollfree":2}
 * Same destinations (only the four states below), same picking rules, same
 * claim-before-pay safety, same toll-free trunk rule, same hard cap of 10 per
 * run. Toll-free is bought only when a plan asks for it. Without --plan this
 * file behaves exactly as before (top-up to TARGETS, local only).
 *
 * With --plan, three more options (all ignored without --plan):
 *   --request=<uuid>        tags every row it writes (did_inventory.purchase_request_uuid)
 *   --max-unit-setup=<$>    a number whose setup price at order time is higher is
 *   --max-unit-monthly=<$>  released unbought (status 'released') - the approved quote
 *                           is a ceiling, not a guess
 * and it prints one "@@ {json}" line per event, for the super-admin screen.
 */
require("dotenv").config();
const axios = require("axios");
const mysql = require("mysql2/promise");
const crypto = require("crypto");

const APPLY = process.argv.includes("--apply");
/* Hard cap: never more than 10 numbers in one run, whatever --limit says. */
const MAX_PER_RUN = 10;
let LIMIT = Math.min(
  MAX_PER_RUN,
  parseInt((process.argv.find((a) => a.startsWith("--limit=")) || "").split("=")[1] || String(MAX_PER_RUN), 10) || MAX_PER_RUN
);

/* --plan: exact amounts, checked in full before anything else runs. */
const PLAN_STATES = ["California", "Texas", "Florida", "New York"];
function parsePlan(raw) {
  let p;
  try { p = JSON.parse(raw); } catch (e) { throw new Error("--plan is not valid JSON"); }
  if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("--plan must be an object");
  const whole = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_PER_RUN;
  const local = p.local || {};
  if (typeof local !== "object" || Array.isArray(local)) throw new Error("--plan local must be an object");
  const out = [];
  for (const [region, n] of Object.entries(local)) {
    if (!PLAN_STATES.includes(region)) throw new Error(`--plan: ${region} is not one of ${PLAN_STATES.join(", ")}`);
    if (!whole(n)) throw new Error(`--plan: ${region} must be a whole number 0-${MAX_PER_RUN}`);
    if (n) out.push({ type: "local", region, want: n, exact: true });
  }
  const tf = p.tollfree === undefined ? 0 : p.tollfree;
  if (!whole(tf)) throw new Error(`--plan: tollfree must be a whole number 0-${MAX_PER_RUN}`);
  if (tf) out.push({ type: "tollfree", region: null, want: tf, exact: true });
  for (const k of Object.keys(p)) if (k !== "local" && k !== "tollfree") throw new Error(`--plan: unknown key ${k}`);
  const total = out.reduce((a, t) => a + t.want, 0);
  if (total < 1) throw new Error("--plan asks for nothing");
  if (total > MAX_PER_RUN) throw new Error(`--plan asks for ${total}; the cap is ${MAX_PER_RUN} per run`);
  return out;
}
const PLAN_ARG = process.argv.find((a) => a.startsWith("--plan="));
/* A bad plan stops here - before the carrier or the database is touched. */
const PLAN = PLAN_ARG ? (() => {
  try { return parsePlan(PLAN_ARG.slice("--plan=".length)); }
  catch (e) { console.log("FATAL:", e.message); process.exit(1); }
})() : null;
if (PLAN) LIMIT = Math.min(LIMIT, PLAN.reduce((a, t) => a + t.want, 0));
const argOf = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const REQUEST = PLAN ? argOf("request") : null;
const MAX_UNIT = PLAN ? { setup: argOf("max-unit-setup"), monthly: argOf("max-unit-monthly") } : { setup: null, monthly: null };
if (PLAN) {
  if (REQUEST !== null && !/^[0-9a-f-]{36}$/i.test(REQUEST)) { console.log("FATAL: --request must be a uuid"); process.exit(1); }
  for (const k of ["setup", "monthly"]) {
    if (MAX_UNIT[k] === null) continue;
    const n = Number(MAX_UNIT[k]);
    if (!Number.isFinite(n) || n < 0) { console.log(`FATAL: --max-unit-${k} must be a number >= 0`); process.exit(1); }
    MAX_UNIT[k] = n;
  }
}
/* machine-readable events, plan runs only */
const emit = (o) => { if (PLAN) console.log("@@ " + JSON.stringify(o)); };

const BASE = (process.env.DID_WW_URL || "").replace(/\/?$/, "/");
const H = {
  Accept: "application/vnd.api+json",
  "Content-Type": "application/vnd.api+json",
  "Api-Key": process.env.DID_WW_KEY,
};
const US = "3b11ad09-dc7e-451a-9d32-ae9c1604aaa8";
const T_LOCAL = "a57de664-789f-4306-a397-ab9100c9304b";
const T_TF = "1b8076db-df6c-42ee-bdc0-392367b7e070";

/* The area codes people actually recognise, best first. Without this the carrier
   returns its groups alphabetically by town - Agoura, Abilene, Alachua - and we
   would stock a shelf of numbers nobody asks for. Anything not on a list is
   still usable, but only after the preferred codes are exhausted. */
const PREFERRED = {
  California: ["213","310","323","415","424","619","650","818","858","510","626","714","949","925","909","760","916","408"],
  Texas:      ["214","713","512","832","281","469","817","210","972","737","346","726","915","361"],
  Florida:    ["305","786","954","407","813","561","321","754","727","904","239","352"],
  "New York": ["212","646","917","718","347","929","332","516","914","631","585","716"],
  // 800 is not offered by this carrier; 888 is the next most recognisable.
  TOLLFREE:   ["888","877","866","855","844","833"],
};

/* Unsold local numbers to keep per state - 10 in all, matching MAX_PER_RUN.
   Local only: toll-free is no longer bought. */
const TARGETS = [
  { type: "local", region: "California", want: 3 },
  { type: "local", region: "Texas", want: 3 },
  { type: "local", region: "Florida", want: 2 },
  { type: "local", region: "New York", want: 2 },
];

const get = async (p, params) => (await axios.get(BASE + p, { headers: H, params, timeout: 45000 })).data;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function db() {
  return mysql.createConnection({
    host: "127.0.0.1", port: 3306,
    user: process.env.DB_USER || process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD || process.env.DB_PASS,
    database: process.env.DB_NAME || "mycountrymobile_db",
  });
}

/* Candidate numbers for one bucket, spread across groups so the customer sees a
   choice of areas rather than five consecutive numbers from one exchange. */
async function candidates(target, need) {
  const typeId = target.type === "local" ? T_LOCAL : T_TF;
  const base = { "filter[country.id]": US, "filter[did_group_type.id]": typeId };
  if (target.type === "local") {
    const regions = await get("regions", { "filter[country.id]": US, "page[size]": 100 });
    const reg = regions.data.find((r) => r.attributes.name === target.region);
    if (!reg) throw new Error(`region not found: ${target.region}`);
    base["filter[region.id]"] = reg.id;
    target.region_id = reg.id;
  }

  /* Page right through the state. California alone has more groups than one
     page holds, and the metro codes are not on page one. */
  let all = [], skuByGroup = {};
  for (let page = 1; page <= 12; page++) {
    const r = await get("did_groups", { ...base, "page[size]": 100, "page[number]": page, include: "stock_keeping_units" });
    /* The included SKUs carry no pointer back to their group - the group
       points at them. Resolve in that direction, and take the cheapest of a
       group's SKUs, which is the plain one without bundled channels. */
    const skuById = {};
    for (const inc of r.included || []) if (inc.type === "stock_keeping_units") skuById[inc.id] = inc.attributes;
    for (const g of r.data || []) {
      const ids = (g.relationships?.stock_keeping_units?.data || []).map((x) => x.id);
      const found = ids.map((id) => skuById[id]).filter(Boolean)
        .sort((a, b) => Number(a.monthly_price) - Number(b.monthly_price));
      if (found.length) skuByGroup[g.id] = found[0];
    }
    all = all.concat(r.data || []);
    if (!r.data || r.data.length < 100) break;
  }

  const pref = PREFERRED[target.type === "tollfree" ? "TOLLFREE" : target.region] || [];
  const rank = (g) => {
    const i = pref.indexOf(String(g.attributes?.prefix || "").slice(0, 3));
    return i === -1 ? 999 : i;
  };
  all.sort((a, b) => rank(a) - rank(b));

  const out = [];
  const perGroup = target.type === "tollfree" ? 2 : 1;
  const seenNpa = {};
  for (const g of all) {
    if (out.length >= need) break;
    const npa = String(g.attributes?.prefix || "").slice(0, 3);
    /* Spread across codes: at most two numbers from any one area code for
       local, so the five on screen are not all the same exchange. */
    if (target.type === "local" && (seenNpa[npa] || 0) >= 2) continue;
    let av;
    try { av = await get("available_dids", { "filter[did_group.id]": g.id, "page[size]": 10 }); }
    catch (e) { continue; }
    for (const d of (av.data || []).slice(0, perGroup)) {
      if (out.length >= need) break;
      const sku = skuByGroup[g.id] || {};
      seenNpa[npa] = (seenNpa[npa] || 0) + 1;
      out.push({
        available_id: d.id,
        number: d.attributes?.number,
        group_id: g.id,
        area_code: g.attributes?.prefix,
        area_name: g.attributes?.area_name || null,
        features: g.attributes?.features || null,
        setup: Number(sku.setup_price ?? 0),
        monthly: Number(sku.monthly_price ?? 0),
        preferred: rank(g) !== 999,
      });
    }
  }
  return out;
}

(async () => {
  console.log(APPLY ? "== APPLY: this will spend real money ==" : "== DRY RUN: nothing will be bought ==");
  if (PLAN) console.log(`   plan: exactly ${PLAN.map((t) => `${t.want} ${t.type}${t.region ? "/" + t.region : ""}`).join(", ")}`);
  const bal = await get("balance");
  console.log(`   balance before: $${bal.data.attributes.balance}\n`);
  emit({ ev: "balance_before", balance: bal.data.attributes.balance });

  const conn = await db();
  let bought = 0, spentSetup = 0, spentMonthly = 0;

  for (const t of (PLAN || TARGETS)) {
    if (t.type !== "local" && !t.exact) { console.log(`  skipping ${t.type}: only local numbers are bought`); continue; }
    const [rows] = await conn.execute(
      `SELECT COUNT(*) AS n FROM did_inventory
        WHERE country_iso='US' AND did_type=? AND ${t.region ? "region_name=?" : "region_name IS NULL"}
          AND status IN ('ordering','free','held')`,
      t.region ? [t.type, t.region] : [t.type]
    );
    const have = rows[0].n;
    /* A plan buys exactly what was chosen; otherwise top up to the target. */
    const need = t.exact ? t.want : Math.max(0, t.want - have);
    const label = `${t.type}/${t.region || "national"}`;
    if (!need) { console.log(`  ${label.padEnd(22)} have ${have}/${t.want} — nothing to do`); continue; }

    const cands = await candidates(t, need);
    console.log(`  ${label.padEnd(22)} ${t.exact ? `have ${have}, asked ${t.want}` : `have ${have}/${t.want}`}, buying ${Math.min(need, cands.length)}${cands.length < need ? ` (only ${cands.length} available)` : ""}`);
    emit({ ev: "bucket", type: t.type, region: t.region, have, asked: t.want, buying: Math.min(need, cands.length), available: cands.length });

    for (const c of cands.slice(0, need)) {
      if (bought >= LIMIT) { console.log(`     limit ${LIMIT} reached, stopping`); break; }
      if (!APPLY) {
        console.log(`     would buy ${c.number}  ${String(c.area_code).padEnd(6)} ${(c.area_name || "").padEnd(18)} $${c.monthly}pm ${c.preferred ? "[metro]" : ""}`);
        emit({ ev: "quote_line", type: t.type, region: t.region, number: c.number, area_code: c.area_code, area_name: c.area_name, setup: c.setup, monthly: c.monthly, preferred: c.preferred });
        bought++; spentSetup += c.setup; spentMonthly += c.monthly;
        continue;
      }

      const uuid = crypto.randomUUID();
      try {
        // Claim first: UNIQUE(didww_available_did_id) makes a double-buy impossible.
        const tagCol = REQUEST ? ",purchase_request_uuid" : "", tagVal = REQUEST ? ",?" : "";
        await conn.execute(
          `INSERT INTO did_inventory
             (uuid,country_iso,region_name,region_id,did_type,area_code,area_name,
              didww_available_did_id,didww_group_id,setup_cost,monthly_cost,features,status${tagCol})
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'ordering'${tagVal})`,
          [uuid, "US", t.region, t.region_id || null, t.type, c.area_code, c.area_name,
           c.available_id, c.group_id, c.setup, c.monthly, c.features ? JSON.stringify(c.features) : null, ...(REQUEST ? [REQUEST] : [])]
        );
      } catch (e) {
        console.log(`     skip ${c.number}: already claimed`);
        emit({ ev: "skipped", reason: "claimed", type: t.type, region: t.region, number: c.number });
        continue;
      }

      let orderId = null, didId = null, didNumber = null;
      try {
        const found = await get(`available_dids/${c.available_id}`, { include: "did_group.stock_keeping_units" });
        const skuRow = (found.included || []).find((x) => x.type === "stock_keeping_units");
        const skuId = skuRow?.id;
        if (!skuId) throw new Error("no sku on this did");
        /* Bill from the SKU actually ordered, so the inventory records what we
           really pay rather than what the catalogue advertised. */
        const paidSetup = Number(skuRow.attributes?.setup_price ?? c.setup);
        const paidMonthly = Number(skuRow.attributes?.monthly_price ?? c.monthly);
        /* Price ceiling from the approved quote: above it, release the claim unbought. */
        if ((MAX_UNIT.setup !== null && paidSetup > MAX_UNIT.setup) || (MAX_UNIT.monthly !== null && paidMonthly > MAX_UNIT.monthly)) {
          const why = `price $${paidSetup} setup / $${paidMonthly}pm above approved $${MAX_UNIT.setup ?? "-"} / $${MAX_UNIT.monthly ?? "-"}pm`;
          await conn.execute(`UPDATE did_inventory SET status='released', status_note=? WHERE uuid=?`, [why.slice(0, 250), uuid]);
          console.log(`     skip ${c.number}: ${why}`);
          emit({ ev: "skipped", reason: "price", type: t.type, region: t.region, number: c.number, setup: paidSetup, monthly: paidMonthly, inventory_uuid: uuid });
          continue;
        }

        const order = await axios.post(BASE + "orders", {
          data: { type: "orders", attributes: { allow_back_ordering: false,
            items: [{ type: "did_order_items", attributes: { available_did_id: c.available_id, sku_id: skuId } }] } },
        }, { headers: H, timeout: 60000 });
        orderId = order.data?.data?.id;
        if (!orderId) throw new Error("no order id returned");

        for (let i = 0; i < 10 && !didId; i++) {
          await sleep(1500);
          const d = await get(`dids`, { "filter[order.id]": orderId, "page[size]": 5 });
          didId = d.data?.[0]?.id || null;
          didNumber = d.data?.[0]?.attributes?.number || null;
        }
        if (!didId) throw new Error(`order ${orderId} placed but no DID appeared`);

        /* Toll-free DIDs refuse a capacity pool or shared capacity group - the
           carrier answers 422 "does not allow additional channels" - and the
           order has already been paid for by this point, so getting this wrong
           strands a number we own outside the inventory. Toll-free takes the
           voice trunk alone; local takes the full set, as production does. */
        const rel = { voice_in_trunk: { data: { type: "voice_in_trunks", id: process.env.DIDWW_VOICE_TRUNK } } };
        if (t.type !== "tollfree") {
          rel.capacity_pool = { data: { type: "capacity_pools", id: process.env.DIDWW_CAPACITY_POOLS } };
          rel.shared_capacity_group = { data: { type: "shared_capacity_groups", id: process.env.DIDWW_SHARED_CAPACITY_GROUP } };
        }
        await axios.patch(BASE + `dids/${didId}`, {
          data: { id: didId, type: "dids", relationships: rel },
        }, { headers: H, timeout: 45000 });

        await conn.execute(
          `UPDATE did_inventory SET did_number=?, didww_did_id=?, didww_sku_id=?, didww_order_id=?,
             setup_cost=?, monthly_cost=?, trunk_attached=1, status='free', purchased_at=NOW() WHERE uuid=?`,
          [didNumber, didId, skuId, orderId, paidSetup, paidMonthly, uuid]
        );
        bought++; spentSetup += paidSetup; spentMonthly += paidMonthly;
        console.log(`     bought ${didNumber}  ${c.area_code}${c.area_name ? " " + c.area_name : ""}  trunk attached`);
        emit({ ev: "bought", type: t.type, region: t.region, number: didNumber, area_code: c.area_code, area_name: c.area_name, setup: paidSetup, monthly: paidMonthly, order_id: orderId, did_id: didId, inventory_uuid: uuid });
      } catch (e) {
        const msg = e.response ? `HTTP ${e.response.status} ${JSON.stringify(e.response.data).slice(0, 160)}` : e.message;
        /* Keep whatever we learned. If the order went through and only the
           trunk failed, the number is already bought and billed - recording it
           is what makes the failure repairable instead of stranding it. */
        await conn.execute(
          `UPDATE did_inventory SET status='failed', status_note=?, did_number=COALESCE(?,did_number),
             didww_did_id=COALESCE(?,didww_did_id), didww_order_id=COALESCE(?,didww_order_id) WHERE uuid=?`,
          [String(msg).slice(0, 250), didNumber ?? null, didId ?? null, orderId ?? null, uuid]
        );
        console.log(`     FAILED ${c.number}: ${msg}`);
        /* charged: an order id exists, so the carrier may have billed it (see the trunk rule above) */
        emit({ ev: "failed", type: t.type, region: t.region, number: didNumber || c.number, order_id: orderId, did_id: didId, charged: !!orderId, error: String(msg).slice(0, 250), inventory_uuid: uuid });
      }
    }
    if (bought >= LIMIT) break;
  }

  console.log(`\n  ${APPLY ? "bought" : "would buy"}: ${bought} numbers   setup $${spentSetup.toFixed(2)}   monthly $${spentMonthly.toFixed(2)}`);
  emit({ ev: "summary", mode: APPLY ? "apply" : "dry", count: bought, setup: Number(spentSetup.toFixed(4)), monthly: Number(spentMonthly.toFixed(4)) });
  if (APPLY) {
    const after = await get("balance");
    console.log(`  balance after: $${after.data.attributes.balance}`);
    emit({ ev: "balance_after", balance: after.data.attributes.balance });
  }
  await conn.end();
})().catch((e) => { const m = e.response ? `${e.response.status} ${JSON.stringify(e.response.data).slice(0,300)}` : e.message; console.log("FATAL:", m); emit({ ev: "fatal", error: String(m).slice(0, 300) }); process.exit(1); });
