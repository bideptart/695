"use strict";

process.chdir("/var/www/prod/default-api");
require("/var/www/prod/default-api/node_modules/dotenv").config({
  path: "/var/www/prod/default-api/.env",
});
const { QueryTypes } = require("/var/www/prod/default-api/node_modules/sequelize");
const { sequelize } = require("/var/www/prod/default-api/dist/config/database");
const SettingsHierarchyService = require("/var/www/prod/default-api/dist/services/SettingsHierarchyService").default;
const SitePolicyService = require("/var/www/prod/default-api/dist/services/SitePolicyService").default;

const authFor = (row) => ({
  uuid: String(row.uuid),
  company_uuid: String(row.company_uuid),
  site_uuid: row.site_uuid ? String(row.site_uuid) : "",
  db_name: String(row.db_name),
  role: String(row.role || "AGENT"),
  first_name: String(row.first_name || ""),
  last_name: String(row.last_name || ""),
  email: String(row.email || ""),
  extension: String(row.extension || ""),
});

async function one(where) {
  const rows = await sequelize.query(
    `SELECT u.uuid, u.company_uuid, u.site_uuid, u.role, u.first_name, u.last_name,
            u.email, u.extension, c.db_name
       FROM users u JOIN companies c ON c.uuid=u.company_uuid AND c.deleted_at IS NULL
      WHERE u.deleted_at IS NULL AND ${where}
      ORDER BY u.id LIMIT 1`,
    { type: QueryTypes.SELECT },
  );
  return rows[0] || null;
}

(async () => {
  const withSite = await one("u.site_uuid IS NOT NULL AND u.site_uuid<>''");
  const withoutSite = await one("u.site_uuid IS NULL OR u.site_uuid=''");
  if (!withSite || !withoutSite) throw new Error("expected both site-assigned and unassigned users");

  const assigned = await SettingsHierarchyService.resolveForUser(authFor(withSite), withSite.uuid);
  const unassigned = await SettingsHierarchyService.resolveForUser(authFor(withoutSite), withoutSite.uuid);
  if (!assigned || !unassigned) throw new Error("hierarchy resolver returned no result");
  if (JSON.stringify(assigned.precedence) !== JSON.stringify(["company", "office", "user"])) {
    throw new Error("resolver precedence is not explicit");
  }
  if (assigned.office_policy_source !== "none" || unassigned.office_policy_source !== "none") {
    throw new Error("empty office policy store did not resolve as none");
  }
  if (Object.keys(assigned.fields || {}).length !== 8) throw new Error("resolver did not return all governed fields");

  let isolationStatus = 0;
  try {
    await SitePolicyService.get(withSite.company_uuid, "00000000-0000-4000-8000-000000000000", "recording");
  } catch (error) {
    isolationStatus = Number(error?.status || 0);
  }
  if (isolationStatus !== 404) throw new Error("site ownership guard did not return 404");

  const counts = await sequelize.query(
    "SELECT (SELECT COUNT(*) FROM site_policy_sections) current_rows, " +
      "(SELECT COUNT(*) FROM site_policy_history) history_rows, " +
      "(SELECT COUNT(*) FROM domain_outbox WHERE event_type='office.policy.updated.v1') event_rows",
    { type: QueryTypes.SELECT },
  );
  console.log(JSON.stringify({
    assigned_user_resolved: true,
    unassigned_user_resolved: true,
    precedence: assigned.precedence,
    governed_fields: Object.keys(assigned.fields).length,
    assigned_office_policy_source: assigned.office_policy_source,
    unassigned_office_policy_source: unassigned.office_policy_source,
    cross_site_guard_status: isolationStatus,
    current_rows: Number(counts[0]?.current_rows || 0),
    history_rows: Number(counts[0]?.history_rows || 0),
    event_rows: Number(counts[0]?.event_rows || 0),
  }));
})()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
