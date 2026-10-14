/* The tables and columns the per-company Stripe modes need. Additive only:
 * nothing is renamed, dropped or rewritten, and no row is changed.
 *
 *   node schema.cjs <default-api dir> --check    say what is missing, change nothing (exit 0)
 *   node schema.cjs <default-api dir> --apply    add what is missing
 *
 * Run by apply-stripe-modes.sh, BEFORE the code that uses them. It uses
 * default-api's own database connection (its .env, its dist/config/database).
 *
 *   website_settings  stripe_default_mode, stripe_test_keys, stripe_live_keys
 *   companies         stripe_mode, stripe_customer_test, stripe_customer_live (+ two indexes)
 *   stripe_parked_cards  a table LIKE cards, plus parked_mode and parked_at
 *   stripe_mode_audit    the history
 *
 * Until an organisation's Stripe screen is used, nothing reads these: an
 * organisation with no default mode and no saved set works exactly as before.
 * Marker: MCM_STRIPE_MODES_V2.
 */
const path = require("path");

const api = path.resolve(process.argv[2] || "/var/www/prod/default-api");
const apply = process.argv.includes("--apply");
if (!apply && !process.argv.includes("--check")) {
    console.error("usage: node schema.cjs <default-api dir> --check | --apply");
    process.exit(2);
}
require(require.resolve("dotenv", { paths: [api] })).config({ path: path.join(api, ".env") });
const { sequelize } = require(path.join(api, "dist/config/database"));
const { QueryTypes } = require(require.resolve("sequelize", { paths: [api] }));

const COLUMNS = [
    ["website_settings", "stripe_default_mode", "VARCHAR(4) NULL DEFAULT NULL"],
    ["website_settings", "stripe_test_keys", "TEXT NULL"],
    ["website_settings", "stripe_live_keys", "TEXT NULL"],
    ["companies", "stripe_mode", "VARCHAR(4) NULL DEFAULT NULL"],
    ["companies", "stripe_customer_test", "VARCHAR(100) NULL DEFAULT NULL"],
    ["companies", "stripe_customer_live", "VARCHAR(100) NULL DEFAULT NULL"],
];
const INDEXES = [
    ["companies", "idx_companies_stripe_customer_test", "(stripe_customer_test)"],
    ["companies", "idx_companies_stripe_customer_live", "(stripe_customer_live)"],
];

const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

(async () => {
    const todo = [];
    const has = async (table, column) => (await select(
        "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?", [table, column],
    ))[0].n > 0;
    const hasTable = async (table) => (await select(
        "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", [table],
    ))[0].n > 0;
    const hasIndex = async (table, name) => (await select(
        "SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?", [table, name],
    ))[0].n > 0;

    for (const [table, column, type] of COLUMNS) {
        if (!(await has(table, column)))
            todo.push([`${table}.${column}`, `ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${type}`]);
    }
    for (const [table, name, columns] of INDEXES) {
        if (!(await hasIndex(table, name)))
            todo.push([`index ${name}`, `ALTER TABLE \`${table}\` ADD INDEX \`${name}\` ${columns}`]);
    }
    if (!(await hasTable("stripe_parked_cards"))) {
        todo.push(["table stripe_parked_cards", "CREATE TABLE `stripe_parked_cards` LIKE `cards`"]);
        todo.push(["stripe_parked_cards.parked_mode", "ALTER TABLE `stripe_parked_cards` ADD COLUMN `parked_mode` VARCHAR(8) NOT NULL DEFAULT 'unset', ADD COLUMN `parked_at` DATETIME NULL, ADD INDEX `idx_parked_company_mode` (`company_uuid`, `parked_mode`)"]);
    }
    else if (!(await has("stripe_parked_cards", "parked_mode"))) {
        todo.push(["stripe_parked_cards.parked_mode", "ALTER TABLE `stripe_parked_cards` ADD COLUMN `parked_mode` VARCHAR(8) NOT NULL DEFAULT 'unset', ADD COLUMN `parked_at` DATETIME NULL, ADD INDEX `idx_parked_company_mode` (`company_uuid`, `parked_mode`)"]);
    }
    /* The history is joined to companies: it takes their character set and collation. */
    const [{ collation }] = await select("SELECT TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies'", []);
    const charset = String(collation || "utf8mb4_unicode_ci").split("_")[0];
    if (!/^[a-z0-9_]+$/i.test(String(collation || "")))
        throw new Error("the companies table's collation could not be read");
    if (!(await hasTable("stripe_mode_audit"))) {
        todo.push(["table stripe_mode_audit", `CREATE TABLE \`stripe_mode_audit\` (
            \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            \`uuid\` CHAR(36) NOT NULL,
            \`org_uuid\` VARCHAR(36) NULL,
            \`company_uuid\` VARCHAR(36) NULL,
            \`action\` VARCHAR(40) NOT NULL,
            \`mode\` VARCHAR(8) NULL,
            \`from_mode\` VARCHAR(8) NULL,
            \`to_mode\` VARCHAR(8) NULL,
            \`account_id\` VARCHAR(64) NULL,
            \`detail\` TEXT NULL,
            \`admin_uuid\` VARCHAR(36) NULL,
            \`admin_email\` VARCHAR(191) NULL,
            \`reason\` VARCHAR(500) NULL,
            \`client_ip\` VARCHAR(64) NULL,
            \`created_at\` DATETIME NOT NULL,
            INDEX \`idx_stripe_mode_audit_org\` (\`org_uuid\`, \`created_at\`),
            INDEX \`idx_stripe_mode_audit_company\` (\`company_uuid\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=${charset} COLLATE=${collation}`]);
    }

    if (!todo.length) {
        console.log("   the schema is complete: nothing to add");
        await sequelize.close();
        return;
    }
    for (const [what] of todo)
        console.log(`   ${apply ? "adding" : "missing"}: ${what}`);
    if (apply) {
        for (const [what, sql] of todo) {
            await sequelize.query(sql);
            console.log(`   added: ${what}`);
        }
    }
    await sequelize.close();
})().catch(async (error) => {
    console.error(`STOPPING: ${error && error.message}`);
    try { await sequelize.close(); } catch (closing) { /* already closed */ }
    process.exit(1);
});
