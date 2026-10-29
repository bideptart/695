"use strict";
/* Licensing backfill. Run from default-api's folder AFTER the migration:

     node dist/helpers/licensing/backfill.js            # report only, writes nothing
     node dist/helpers/licensing/backfill.js --apply    # writes

   For every live company that has a plan (companies.plan_uuid):
     a. every company_licenses row with no plan_uuid gets the company's current
        plan (companies.plan_uuid) - the same plan everyone was on before;
     b. one licensing_subscriptions row (if there is none yet):
          cycle         plan_duration 1 -> MONTHLY, 12 -> YEARLY; 3 and 6 are not
                        supported by the per-seat model and are REPORTED, not written
          renewal_date  companies.plan_expiration_date (the existing expiry is
                        the one renewal day of the organization); missing -> reported
          state         is_trial 'Y' -> trial (trial_end = expiry);
                        plan_status ACTIVE -> active, EXPIRED -> hold, INACTIVE -> suspended
          main plan     companies.plan_uuid
     c. one licensing_settings row with the defaults (INSERT IGNORE).
   It also REPORTS (never fixes) companies whose licence rows do not match
   companies.licenses, and owners without a licence row.

   Idempotent: a second --apply finds nothing to do. Each company is written in
   its own transaction. */

const path = require("path");
const APPLY = process.argv.includes("--apply");

function load() {
  require("dotenv").config({ path: path.join(__dirname, "..", "..", "..", ".env") });
  return require("../../config/database").sequelize;
}

const CYCLE = { 1: "MONTHLY", 12: "YEARLY" };
const STATE = { ACTIVE: "active", EXPIRED: "hold", INACTIVE: "suspended" };
const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

/** The decision for one company, with no database in it (tested). */
function planFor(company, existingSub) {
  const out = { companyUuid: company.uuid, writes: [], report: [] };
  if (!company.plan_uuid) { out.report.push("no plan on the company: skipped"); return out; }
  const missingPlan = Number(company.licences_without_plan) || 0;
  if (missingPlan) out.writes.push({ what: "license_plan", count: missingPlan, plan: company.plan_uuid });
  if (!existingSub) {
    const cycle = CYCLE[Number(company.plan_duration)];
    const renewal = day(company.plan_expiration_date);
    if (!cycle) out.report.push(`plan_duration ${company.plan_duration} is not monthly or yearly: no subscription written`);
    else if (!renewal) out.report.push("no plan_expiration_date: no subscription written");
    else {
      const trial = company.is_trial === "Y";
      out.writes.push({ what: "subscription", cycle, renewal, state: trial ? "trial" : STATE[company.plan_status] || "active", trialEnd: trial ? renewal : null, mainPlan: company.plan_uuid });
    }
  }
  out.writes.push({ what: "settings" });
  /* Seats = max(companies.licenses, licence rows): a company keeps every seat
     it paid for (missing ones are added as free seats of its plan), and
     companies.licenses then equals the seat count Licensing bills - the number
     the dialplan caps concurrent calls at. */
  const held = Number(company.licence_rows) || 0;
  const paid = Number(company.licenses) || 0;
  if (paid > held) out.writes.push({ what: "add_seats", count: paid - held, plan: company.plan_uuid });
  const seats = Math.max(paid, held);
  if (seats !== paid) out.writes.push({ what: "licenses", from: paid, to: seats });
  if (paid !== held) out.report.push(`companies.licenses = ${paid}, licence rows = ${held}: ${paid > held ? `${paid - held} free seat(s) added` : `licenses set to ${held}`}`);
  if (!Number(company.owner_has_licence)) out.report.push("the owner (role ADMIN) holds no licence row");
  return out;
}

/** The company row planFor reads; callers add the WHERE clause. */
const COMPANY_SQL = `
    SELECT c.uuid, c.plan_uuid, c.plan_duration, c.plan_expiration_date, c.plan_status, c.is_trial, c.licenses,
           (SELECT COUNT(*) FROM company_licenses l WHERE l.company_uuid = c.uuid AND l.plan_uuid IS NULL) AS licences_without_plan,
           (SELECT COUNT(*) FROM company_licenses l WHERE l.company_uuid = c.uuid AND l.is_license_revoked = 0) AS licence_rows,
           (SELECT COUNT(*) FROM company_licenses l JOIN users u ON u.uuid = l.user_uuid WHERE l.company_uuid = c.uuid AND u.role = 'ADMIN') AS owner_has_licence
    FROM companies c`;

/** Writes one company's planFor decision inside the caller's transaction. Shared
    with lib/ensureSubscription.js, so a company created after the backfill gets
    exactly what the backfill would have written for it. */
async function writePlan(s, companyUuid, p, transaction, seatEvent = "Added by the licensing backfill (paid in companies.licenses)") {
  for (const w of p.writes) {
    if (w.what === "license_plan") {
      await s.query("UPDATE company_licenses SET plan_uuid = :plan, updated_at = NOW() WHERE company_uuid = :c AND plan_uuid IS NULL", { replacements: { plan: w.plan, c: companyUuid }, transaction });
    } else if (w.what === "subscription") {
      await s.query(`INSERT IGNORE INTO licensing_subscriptions (company_uuid, cycle, renewal_date, state, main_plan_uuid, trial_start, trial_end, cancel_at_renewal, renewal_attempts, created_at, updated_at)
                     VALUES (:c, :cycle, :renewal, :state, :plan, NULL, :te, 0, 0, NOW(), NOW())`, { replacements: { c: companyUuid, cycle: w.cycle, renewal: w.renewal, state: w.state, plan: w.mainPlan, te: w.trialEnd }, transaction });
    } else if (w.what === "add_seats") {
      for (let n = 0; n < w.count; n++) {
        await s.query(`INSERT INTO company_licenses (uuid, company_uuid, user_uuid, is_license_revoked, plan_uuid, seat_status, bought_on, history, created_at, updated_at)
                       VALUES (UUID(), :c, NULL, 0, :plan, 'unassigned', CURDATE(), JSON_ARRAY(JSON_OBJECT('at', CURDATE(), 'event', :event)), NOW(), NOW())`, { replacements: { c: companyUuid, plan: w.plan, event: seatEvent }, transaction });
      }
    } else if (w.what === "licenses") {
      await s.query("UPDATE companies SET licenses = :n, updated_at = NOW() WHERE uuid = :c", { replacements: { n: w.to, c: companyUuid }, transaction });
    } else if (w.what === "settings") {
      await s.query("INSERT IGNORE INTO licensing_settings (company_uuid, created_at, updated_at) VALUES (:c, NOW(), NOW())", { replacements: { c: companyUuid }, transaction });
    }
  }
}

async function main(s = load(), doApply = APPLY) {
  const T = s.QueryTypes.SELECT;
  const companies = await s.query(`${COMPANY_SQL} WHERE c.deleted_at IS NULL ORDER BY c.created_at`, { type: T });
  const subs = new Set((await s.query("SELECT company_uuid FROM licensing_subscriptions", { type: T })).map((r) => r.company_uuid));
  let wrote = 0;
  for (const c of companies) {
    const p = planFor(c, subs.has(c.uuid));
    const lines = p.writes.filter((w) => w.what !== "settings").map((w) => ({
      license_plan: () => `set plan on ${w.count} licence(s)`,
      subscription: () => `subscription ${w.cycle} renews ${w.renewal} (${w.state})`,
      add_seats: () => `add ${w.count} free seat(s)`,
      licenses: () => `companies.licenses ${w.from} -> ${w.to}`,
    }[w.what]()));
    console.log(`${c.uuid}: ${lines.join("; ") || "nothing to write"}${p.report.length ? `  | REPORT: ${p.report.join("; ")}` : ""}`);
    if (!doApply) continue;
    await s.transaction((transaction) => writePlan(s, c.uuid, p, transaction));
    wrote++;
  }
  console.log(doApply ? `\nWritten for ${wrote} compan${wrote === 1 ? "y" : "ies"}.` : `\nREPORT ONLY - nothing was written. ${companies.length} companies read. Re-run with --apply to write.`);
}

module.exports = { planFor, writePlan, COMPANY_SQL, run: main };
if (require.main === module) main().then(() => load().close(), (e) => { console.error(e); process.exit(1); });
