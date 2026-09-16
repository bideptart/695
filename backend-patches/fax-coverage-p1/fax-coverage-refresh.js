#!/usr/bin/env node
/* Asks the carrier which country/type combinations actually have fax-capable
   stock, and records the answer in fax_number_coverage.is_covered.
 
   It never touches is_enabled: what we are willing to sell is a commercial
   decision made in super-admin, not something a cron job gets to change.
 
   Run daily. Safe to run by hand. Read-only against Telnyx. */

process.chdir("/var/www/prod/default-api");
require("dotenv").config();

const mysql = require("/var/www/prod/default-api/node_modules/mysql2/promise");
const CommonHelper = require("/var/www/prod/default-api/dist/helpers/CommonHelper").default;
const TelnyxLib = require("/var/www/prod/default-api/node_modules/telnyx");

/* Any company with a working Telnyx key can answer "does this country have fax
   stock" - the answer is a property of the carrier, not of the tenant. We take
   the first key that works so the job does not depend on one company staying
   subscribed. */
async function resolveClient(conn) {
  const [rows] = await conn.execute(
    "SELECT DISTINCT company_uuid FROM did_numbers WHERE company_uuid IS NOT NULL LIMIT 25"
  );
  const seen = [];
  for (const r of rows) {
    try {
      const d = await CommonHelper.getTelnyxDetails(r.company_uuid);
      const key = String((d && d.telnyx_api_key) || "").trim();
      if (!key || seen.includes(key)) continue;
      seen.push(key);
      const Ctor = TelnyxLib.default || TelnyxLib;
      return new Ctor({ apiKey: key });
    } catch (_) { /* try the next company */ }
  }
  return null;
}

async function probe(client, country, type) {
  try {
    const r = await client.availablePhoneNumbers.list({
      /* Same filter shape TelnyxService.availableDidNumbers uses, so what we
         record here is exactly what the buy screen would find. */
      filter: {
        country_code: country,
        phone_number_type: type,
        features: ["fax"],
        best_effort: true,
        exclude_held_numbers: true,
        quickship: true,
        reservable: true,
        limit: 1,
      },
    });
    return { count: ((r && r.data) || []).length, error: null };
  } catch (e) {
    const det = (e && e.raw && e.raw.errors && e.raw.errors[0]) || {};
    return { count: 0, error: String(det.detail || det.title || e.message || e).slice(0, 255) };
  }
}

(async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    port: process.env.DB_PORT || 3306,
  });

  const client = await resolveClient(conn);
  if (!client) {
    console.error("fax-coverage-refresh: no usable Telnyx key; leaving coverage untouched");
    await conn.end();
    process.exit(1);
  }

  /* By default only re-check what we actually sell. Sweeping all 56 countries
     nightly to maintain two US rows is a lot of carrier traffic for nothing.
     Run with --all when you are deciding where to open up next: that fills in
     every country's coverage so the widening decision has real numbers behind
     it. Coverage for a country we do not sell is research, not operations. */
  const sweepAll = process.argv.includes("--all");
  const [targets] = await conn.execute(
    sweepAll
      ? "SELECT country_code_iso2 AS cc, number_type AS t FROM fax_number_coverage" +
        " ORDER BY country_code_iso2, number_type"
      : "SELECT country_code_iso2 AS cc, number_type AS t FROM fax_number_coverage" +
        " WHERE is_enabled = 1 ORDER BY country_code_iso2, number_type"
  );
  if (!targets.length) {
    console.error(
      "fax-coverage-refresh: nothing is enabled, so there is nothing to check." +
      " Enable a country in super-admin, or run with --all to survey coverage."
    );
    await conn.end();
    process.exit(1);
  }

  let covered = 0, dropped = 0, added = 0;
  for (const row of targets) {
    const { count, error } = await probe(client, row.cc, row.t);
    const nowCovered = count > 0 ? 1 : 0;
    const [res] = await conn.execute(
      "UPDATE fax_number_coverage SET is_covered=?, sample_count=?, last_error=?, checked_at=NOW()" +
      " WHERE country_code_iso2=? AND number_type=? AND (is_covered<>? OR sample_count<>?)",
      [nowCovered, count, error, row.cc, row.t, nowCovered, count]
    );
    if (res.affectedRows) { if (nowCovered) added++; else dropped++; }
    if (nowCovered) covered++;
    /* Gentle on the carrier's rate limit; this job is never urgent. */
    await new Promise((r) => setTimeout(r, 120));
  }

  /* Always stamp checked_at even where nothing changed, so a stale sweep is
     visible rather than looking like a fresh clean result. */
  await conn.execute("UPDATE fax_number_coverage SET checked_at=NOW() WHERE checked_at IS NULL");

  console.log(
    `fax-coverage-refresh${sweepAll ? " (full survey)" : ""}: ${targets.length} combinations probed, ` +
    `${covered} covered, ${added} newly covered, ${dropped} no longer covered`
  );
  await conn.end();
  process.exit(0);
})().catch((e) => { console.error("fax-coverage-refresh failed:", e && e.message); process.exit(1); });
