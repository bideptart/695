"use strict";

process.chdir("/var/www/prod/default-api");
require("/var/www/prod/default-api/node_modules/dotenv").config({
  path: "/var/www/prod/default-api/.env",
});
const { QueryTypes } = require("/var/www/prod/default-api/node_modules/sequelize");
const { sequelize } = require("/var/www/prod/default-api/dist/config/database");

const apply = process.argv.includes("--apply");
const quoteId = (value) => `\`${String(value).replace(/`/g, "``")}\``;

const settingsSql = (db) =>
  `CREATE TABLE IF NOT EXISTS ${quoteId(db)}.company_settings (` +
  "`id` INT UNSIGNED NOT NULL AUTO_INCREMENT, " +
  "`section` VARCHAR(64) NOT NULL, " +
  "`settings` JSON NOT NULL, " +
  "`version` INT UNSIGNED NOT NULL DEFAULT 1, " +
  "`updated_by` VARCHAR(36) NULL, " +
  "`updated_by_name` VARCHAR(120) NULL, " +
  "`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
  "`updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, " +
  "PRIMARY KEY (`id`), UNIQUE KEY `company_settings_section` (`section`)" +
  ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

const historySql = (db) =>
  `CREATE TABLE IF NOT EXISTS ${quoteId(db)}.company_settings_history (` +
  "`id` INT UNSIGNED NOT NULL AUTO_INCREMENT, " +
  "`section` VARCHAR(64) NOT NULL, " +
  "`settings` JSON NOT NULL, " +
  "`version` INT UNSIGNED NOT NULL, " +
  "`changed_by` VARCHAR(36) NULL, " +
  "`changed_by_name` VARCHAR(120) NULL, " +
  "`changed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
  "PRIMARY KEY (`id`), KEY `company_settings_history_section` (`section`, `changed_at`)" +
  ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

async function tableSet() {
  const rows = await sequelize.query(
    "SELECT table_schema AS db_name, table_name AS object_name FROM information_schema.tables " +
      "WHERE table_name IN ('company_settings','company_settings_history')",
    { type: QueryTypes.SELECT },
  );
  return new Set(rows.map((row) => `${row.db_name}.${row.object_name}`));
}

(async () => {
  const companies = await sequelize.query(
    "SELECT db_name FROM companies WHERE deleted_at IS NULL ORDER BY db_name",
    { type: QueryTypes.SELECT },
  );
  const before = await tableSet();
  const missing = companies
    .map((row) => String(row.db_name || "").trim())
    .filter((db) => db && (!before.has(`${db}.company_settings`) || !before.has(`${db}.company_settings_history`)));

  if (apply) {
    for (const db of missing) {
      await sequelize.query(settingsSql(db));
      await sequelize.query(historySql(db));
    }
  }

  const after = await tableSet();
  const complete = companies.filter((row) => {
    const db = String(row.db_name || "").trim();
    return db && after.has(`${db}.company_settings`) && after.has(`${db}.company_settings_history`);
  }).length;
  console.log(JSON.stringify({
    mode: apply ? "apply" : "dry_run",
    active_companies: companies.length,
    missing_before: missing.length,
    created_pairs: apply ? missing.length : 0,
    complete_after: complete,
    missing_after: companies.length - complete,
  }));
  if (apply && complete !== companies.length) process.exitCode = 2;
})()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
