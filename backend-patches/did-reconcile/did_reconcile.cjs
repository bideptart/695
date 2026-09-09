#!/usr/bin/env node
/**
 * DID inventory reconciliation - carrier vs platform.
 *
 * READ-ONLY. Makes no change to DIDWW, the database, or any service. Safe to run
 * on a timer, safe to run by hand while someone is mid-purchase.
 *
 * Why this exists
 * ---------------
 * On 2026-09-08 a manual reconciliation found that of 35 numbers the platform
 * believed it owned, only 5 could actually receive an inbound call:
 *
 *     5   on our own "unified" trunk        - working
 *     5   at the carrier on ANOTHER trunk   - inbound goes elsewhere
 *    25   not on the DIDWW account this key can see
 *
 * Nothing detected that, because nothing was looking. A number can stop routing
 * to us without any error being raised anywhere - the purchase succeeded, the
 * row exists, the UI shows it, and calls silently land on someone else's trunk.
 *
 * What it checks, in both directions
 * ----------------------------------
 *   DRIFT-1  platform row -> carrier says another trunk   (cannot receive calls)
 *   DRIFT-2  platform row -> not on this carrier account  (unverifiable here)
 *   DRIFT-3  on OUR trunk -> no platform row              (paying for an orphan)
 *   DRIFT-4  platform row -> carrier marks it terminated  (dead but still listed)
 *
 * The blind spot, stated up front
 * -------------------------------
 * There are TWO DIDWW accounts. DIDWW_VOICE_TRUNK (30842888-..., "unified")
 * resolves on this key; DIDWW_VOICE_TRUNK_WHOLESALE (fee437bc-...) returns 404,
 * so numbers bought through the in-house wholesale path live on an account this
 * key cannot see. DRIFT-2 therefore means "cannot verify", NOT "does not exist".
 * Until api2 can read the wholesale inventory, that bucket stays ambiguous and
 * this job says so rather than guessing.
 *
 * Usage
 * -----
 *   node did_reconcile.cjs            human-readable report
 *   node did_reconcile.cjs --json     machine-readable, for alerting
 *   node did_reconcile.cjs --quiet    only print if drift is found (cron-friendly)
 *
 * Exit codes:  0 = no drift   1 = drift found   2 = could not run
 */

const PREFIX = "/var/www/prod/default-api";
require(`${PREFIX}/node_modules/dotenv`).config({ path: `${PREFIX}/.env` });
const axios = require(`${PREFIX}/node_modules/axios`);
const mysql = require(`${PREFIX}/node_modules/mysql2/promise`);

const ARGS = process.argv.slice(2);
const AS_JSON = ARGS.includes("--json");
const QUIET = ARGS.includes("--quiet");

const DIDWW_URL = process.env.DID_WW_URL;
const OUR_TRUNK_ID = process.env.DIDWW_VOICE_TRUNK;
const HEADERS = {
  Accept: "application/vnd.api+json",
  "Content-Type": "application/vnd.api+json",
  "Api-Key": process.env.DID_WW_KEY,
};

const digits = (v) => String(v == null ? "" : v).replace(/\D/g, "");

async function carrierInventory() {
  const byNumber = new Map();
  let ourTrunkName = null;
  for (let page = 1; page <= 20; page++) {
    const res = await axios.get(
      `${DIDWW_URL}dids?page[size]=100&page[number]=${page}&include=voice_in_trunk`,
      { headers: HEADERS },
    );
    const rows = res.data.data || [];
    const included = res.data.included || [];
    for (const did of rows) {
      const rel = did.relationships && did.relationships.voice_in_trunk;
      const trunkRef = rel && rel.data;
      const trunk = included.find((x) => trunkRef && x.id === trunkRef.id);
      if (trunkRef && trunkRef.id === OUR_TRUNK_ID && trunk) ourTrunkName = trunk.attributes.name;
      byNumber.set(digits(did.attributes.number), {
        id: did.id,
        trunkId: trunkRef ? trunkRef.id : null,
        trunkName: trunk ? trunk.attributes.name : "(none)",
        terminated: !!did.attributes.terminated,
      });
    }
    if (rows.length < 100) break;
  }
  return { byNumber, ourTrunkName };
}

async function platformInventory() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  try {
    const [rows] = await conn.execute(
      `SELECT d.id, d.did_number, d.did_name, d.company_uuid, c.name AS company,
              c.plan_status, d.created_at
         FROM did_numbers d
         LEFT JOIN companies c ON c.uuid = d.company_uuid`,
    );
    return rows;
  } finally {
    await conn.end();
  }
}

(async () => {
  if (!DIDWW_URL || !OUR_TRUNK_ID) {
    console.error("DID_WW_URL or DIDWW_VOICE_TRUNK not configured - cannot reconcile.");
    process.exit(2);
  }

  let carrier, platform;
  try {
    [carrier, platform] = await Promise.all([carrierInventory(), platformInventory()]);
  } catch (err) {
    console.error("Reconcile failed to gather data:", err && err.message ? err.message : err);
    process.exit(2);
  }

  const drift = { misTrunked: [], notOnThisAccount: [], orphanOnOurTrunk: [], terminated: [], blank: [] };
  const seen = new Set();
  let healthy = 0;

  for (const row of platform) {
    const num = digits(row.did_number);
    const who = `${row.company || "(no company)"}${row.plan_status ? " / " + row.plan_status : ""}`;
    if (!num) {
      drift.blank.push({ id: row.id, company: who, did_name: row.did_name });
      continue;
    }
    seen.add(num);
    const at = carrier.byNumber.get(num);
    if (!at) {
      drift.notOnThisAccount.push({ number: num, company: who });
    } else if (at.terminated) {
      drift.terminated.push({ number: num, company: who, trunk: at.trunkName });
    } else if (at.trunkId !== OUR_TRUNK_ID) {
      drift.misTrunked.push({ number: num, company: who, trunk: at.trunkName, didId: at.id });
    } else {
      healthy++;
    }
  }

  for (const [num, at] of carrier.byNumber) {
    if (at.trunkId === OUR_TRUNK_ID && !seen.has(num)) {
      drift.orphanOnOurTrunk.push({ number: num, didId: at.id });
    }
  }

  const total =
    drift.misTrunked.length + drift.notOnThisAccount.length +
    drift.orphanOnOurTrunk.length + drift.terminated.length + drift.blank.length;

  if (AS_JSON) {
    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      our_trunk: { id: OUR_TRUNK_ID, name: carrier.ourTrunkName },
      carrier_dids_visible: carrier.byNumber.size,
      platform_rows: platform.length,
      healthy,
      drift_count: total,
      drift,
    }, null, 2));
    process.exit(total ? 1 : 0);
  }

  if (QUIET && total === 0) process.exit(0);

  console.log(`DID reconciliation - ${new Date().toISOString()}`);
  console.log(`  our trunk            : ${carrier.ourTrunkName || "(unresolved)"} (${OUR_TRUNK_ID})`);
  console.log(`  visible at carrier   : ${carrier.byNumber.size}`);
  console.log(`  rows in did_numbers  : ${platform.length}`);
  console.log(`  routing correctly    : ${healthy}`);
  console.log(`  DRIFT                : ${total}`);

  const section = (title, items, fmt) => {
    if (!items.length) return;
    console.log(`\n  ${title} (${items.length})`);
    items.forEach((i) => console.log("     " + fmt(i)));
  };

  section("CANNOT RECEIVE CALLS - at carrier on another trunk", drift.misTrunked,
    (i) => `${i.number}  -> ${i.trunk}   ${i.company}   did ${i.didId}`);
  section("TERMINATED at carrier but still listed locally", drift.terminated,
    (i) => `${i.number}  ${i.company}`);
  section("PAYING FOR AN ORPHAN - on our trunk, no platform row", drift.orphanOnOurTrunk,
    (i) => `${i.number}  did ${i.didId}`);
  section("BLANK number in did_numbers", drift.blank,
    (i) => `row ${i.id}  ${i.did_name || "(no name)"}   ${i.company}`);
  section("NOT ON THIS CARRIER ACCOUNT - unverifiable, see header", drift.notOnThisAccount,
    (i) => `${i.number}  ${i.company}`);

  if (drift.notOnThisAccount.length) {
    console.log("\n  Note: the last bucket means 'this API key cannot see it', not");
    console.log("  'it does not exist'. Numbers bought via the in-house wholesale path");
    console.log("  live on a second DIDWW account. Give api2 read access to that");
    console.log("  inventory and this bucket becomes meaningful.");
  }

  process.exit(total ? 1 : 0);
})().catch((err) => {
  console.error("Unexpected failure:", err && err.stack ? err.stack : err);
  process.exit(2);
});
