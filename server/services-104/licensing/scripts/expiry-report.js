"use strict";
/* Plan-expiry dry-run report. READ ONLY: SELECTs only, nothing is written,
   nothing is sent. Installed as dist/helpers/licensing/expiryReport.js.

     cd /var/www/prod/default-api && node dist/helpers/licensing/expiryReport.js [--date YYYY-MM-DD]

   Per company (counts only, no names):
     - plan status, expiry, last payment date (billings Completed / licensing paid)
     - LICENSING companies: the lifecycle state today and where the job would
       move it (with what blocks a release)
     - EVERY company: what the OLD hourly jobs would do today
         planInactive        users it would switch off (expiry < today - 7)
         releaseInactiveDID  numbers it would release (EXPIRED, expiry < today - 30)
       and whether SAFE_EXPIRY is stopping them (LICENSING_SAFE_EXPIRY)
     - users already INACTIVE in an expired company ("possibly switched off by the
       old job" - the owner decides; this report changes nothing)

   scripts/expiry-report-cron.sh writes it to /root/backups/expiry-report-<date>.txt
   each morning WHEN someone installs that cron (this kit installs none). */

const path = require("path");

async function report(opts = {}) {
  const s = opts.sequelize;
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const T = s.QueryTypes.SELECT;
  const minus = (n) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  const day7 = minus(7);
  const day30 = minus(30);
  const safeOn = String(opts.safeExpiry !== undefined ? opts.safeExpiry : process.env.LICENSING_SAFE_EXPIRY || "on").toLowerCase() !== "off";
  const hasTable = async (t) => (await s.query("SELECT COUNT(*) n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t", { replacements: { t }, type: T }))[0].n > 0;
  const licensing = await hasTable("licensing_subscriptions");

  const companies = await s.query(`
    SELECT c.uuid, c.name, c.plan_status, DATE_FORMAT(c.plan_expiration_date, '%Y-%m-%d') AS exp,
      (SELECT DATE_FORMAT(MAX(b.paid_date), '%Y-%m-%d') FROM billings b WHERE b.company_uuid = c.uuid AND b.status = 'Completed') AS last_billing_paid,
      (SELECT COUNT(*) FROM users u WHERE u.company_uuid = c.uuid AND u.deleted_at IS NULL AND u.status = 'ACTIVE') AS active_users,
      (SELECT COUNT(*) FROM users u WHERE u.company_uuid = c.uuid AND u.deleted_at IS NULL AND u.status = 'INACTIVE') AS inactive_users,
      (SELECT COUNT(*) FROM did_numbers d WHERE d.company_uuid = c.uuid AND d.deleted_at IS NULL) AS numbers
      ${licensing ? `, (SELECT state FROM licensing_subscriptions ls WHERE ls.company_uuid COLLATE utf8mb4_unicode_ci = c.uuid COLLATE utf8mb4_unicode_ci) AS lic_state,
        (SELECT DATE_FORMAT(MAX(p.created_at), '%Y-%m-%d') FROM licensing_payments p WHERE p.company_uuid COLLATE utf8mb4_unicode_ci = c.uuid COLLATE utf8mb4_unicode_ci AND p.status = 'paid') AS last_licensing_paid` : ""}
    FROM companies c WHERE c.deleted_at IS NULL ORDER BY c.plan_expiration_date`, { type: T });

  let preview = new Map();
  if (licensing && opts.service) {
    for (const p of await opts.service.previewLifecycle(today)) preview.set(p.orgId, p);
  }
  const lines = [];
  const totals = { companies: 0, wouldDeactivate: 0, wouldRelease: 0, licensingMoves: 0, possiblyOff: 0 };
  lines.push(`Plan-expiry dry-run report for ${today} (read only - nothing was changed)`);
  lines.push(`SAFE_EXPIRY: ${safeOn ? "ON - the old jobs switch nobody off and release nothing" : "OFF - the old jobs act on non-licensing companies"}`);
  lines.push("");
  lines.push("company                               status    expiry      last paid   lifecycle (licensing)            old planInactive   old releaseInactiveDID   INACTIVE users");
  for (const c of companies) {
    const isLic = licensing && c.lic_state;
    const exp = c.exp || "";
    const deact = !isLic && exp && exp < day7 ? Number(c.active_users) : 0;
    const rel = !isLic && c.plan_status === "EXPIRED" && exp && exp < day30 ? Number(c.numbers) : 0;
    const expired = exp && exp < today;
    const possiblyOff = expired ? Number(c.inactive_users) : 0;
    const p = preview.get(c.uuid);
    const lc = isLic ? (p ? `${p.from} -> ${p.to}${p.to !== p.from ? " (move)" : ""}${p.blockers && p.blockers.length ? ` [${p.blockers.join("; ")}]` : ""}${p.exempt ? " [exempt]" : ""}` : c.lic_state) : "-";
    if (!deact && !rel && !isLic && !possiblyOff && !expired) continue;
    totals.companies++;
    totals.wouldDeactivate += deact;
    totals.wouldRelease += rel;
    totals.possiblyOff += possiblyOff;
    if (p && p.to !== p.from) totals.licensingMoves++;
    const last = [c.last_billing_paid, c.last_licensing_paid].filter(Boolean).sort().pop() || "never";
    const old = (n, what) => (n ? `${n} ${what}${safeOn ? " (stopped)" : ""}` : "-");
    lines.push([
      String(c.uuid).padEnd(38), String(c.plan_status || "").padEnd(9), exp.padEnd(11), last.padEnd(11), lc.padEnd(32),
      old(deact, "users").padEnd(18), old(rel, "numbers").padEnd(24), possiblyOff ? `${possiblyOff} (possibly the old job)` : "-",
    ].join(" "));
  }
  lines.push("");
  lines.push(`Totals: ${totals.companies} companies listed; old jobs would switch off ${totals.wouldDeactivate} users and release ${totals.wouldRelease} numbers${safeOn ? " - both STOPPED by SAFE_EXPIRY" : ""}; ${totals.licensingMoves} licensing lifecycle move(s) due; ${totals.possiblyOff} users already INACTIVE in expired companies.`);
  return { text: lines.join("\n"), totals };
}

module.exports = { report };

if (require.main === module) {
  require("dotenv").config({ path: path.join(__dirname, "..", "..", "..", ".env") });
  const i = process.argv.indexOf("--date");
  const today = i > 0 ? process.argv[i + 1] : undefined;
  const sequelize = require("../../config/database").sequelize;
  let service = null;
  try {
    const { createLicensingService } = require("./licensingService");
    const { createSequelizeStore } = require("./store.sequelize");
    const { createSimulatedGateway } = require("./gateway.simulated");
    service = createLicensingService({ store: createSequelizeStore(), gateway: createSimulatedGateway() });
  } catch (e) { service = null; }
  report({ sequelize, today, service }).then((r) => { console.log(r.text); return sequelize.close(); }, (e) => { console.error(e); process.exit(1); });
}
