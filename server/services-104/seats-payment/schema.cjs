/* The one table the seats-payment fix needs. Additive only: nothing existing
 * is renamed, dropped or rewritten, and no existing row is changed.
 *
 *   node schema.cjs <default-api dir> --check    say what is missing, change nothing (exit 0)
 *   node schema.cjs <default-api dir> --apply    add what is missing
 *   node schema.cjs <default-api dir> --drop     remove the table again - ONLY while it is empty
 *
 * Run by apply-seats-payment.sh, BEFORE the code that uses it. It uses
 * default-api's own database connection (its .env, its dist/config/database).
 *
 *   payment_intent_uses   one row per PaymentIntent that has paid for something;
 *                         UNIQUE(payment_intent_id) is what makes a payment
 *                         single-use. Ids, amounts and codes only - no personal data.
 *
 * Marker: MCM_SEATS_PAYMENT_V1.
 */
const path = require("path");

const api = path.resolve(process.argv[2] || "/var/www/prod/default-api");
const mode = ["--check", "--apply", "--drop"].find((flag) => process.argv.includes(flag));
if (!mode) {
    console.error("usage: node schema.cjs <default-api dir> --check | --apply | --drop");
    process.exit(2);
}
require(require.resolve("dotenv", { paths: [api] })).config({ path: path.join(api, ".env") });
const { sequelize } = require(path.join(api, "dist/config/database"));
const { QueryTypes } = require(require.resolve("sequelize", { paths: [api] }));

const TABLE = "payment_intent_uses";
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

(async () => {
    const hasTable = async (table) => (await select(
        "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", [table],
    ))[0].n > 0;
    const hasUnique = async () => (await select(
        "SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = 'uq_payment_intent_uses_pi' AND NON_UNIQUE = 0", [TABLE],
    ))[0].n > 0;

    if (mode === "--drop") {
        if (!(await hasTable(TABLE))) {
            console.log(`   ${TABLE} is not there: nothing to remove`);
        }
        else {
            const [{ n }] = await select(`SELECT COUNT(*) AS n FROM \`${TABLE}\``, []);
            if (Number(n) > 0)
                throw new Error(`${TABLE} holds ${n} payment record(s); it is kept. They are the proof which payments were spent.`);
            await sequelize.query(`DROP TABLE \`${TABLE}\``);
            console.log(`   removed: table ${TABLE} (it was empty)`);
        }
        await sequelize.close();
        return;
    }

    const [{ collation }] = await select("SELECT TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies'", []);
    if (!/^[a-z0-9_]+$/i.test(String(collation || "")))
        throw new Error("the companies table's collation could not be read");
    const charset = String(collation).split("_")[0];

    const todo = [];
    if (!(await hasTable(TABLE))) {
        todo.push([`table ${TABLE}`, `CREATE TABLE IF NOT EXISTS \`${TABLE}\` (
            \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            \`payment_intent_id\` VARCHAR(128) NOT NULL,
            \`purpose\` VARCHAR(40) NOT NULL,
            \`company_uuid\` VARCHAR(36) NOT NULL,
            \`actor_uuid\` VARCHAR(36) NULL,
            \`seats\` INT UNSIGNED NULL,
            \`amount_cents\` BIGINT UNSIGNED NULL,
            \`currency\` VARCHAR(8) NULL,
            \`source\` VARCHAR(20) NOT NULL,
            \`created_at\` DATETIME NOT NULL,
            UNIQUE KEY \`uq_payment_intent_uses_pi\` (\`payment_intent_id\`),
            KEY \`idx_payment_intent_uses_company\` (\`company_uuid\`, \`created_at\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=${charset} COLLATE=${collation}`]);
    }
    else if (!(await hasUnique())) {
        throw new Error(`${TABLE} exists but has no UNIQUE key uq_payment_intent_uses_pi - it was not made by this script. Nothing was changed.`);
    }

    if (!todo.length) {
        console.log("   the schema is complete: nothing to add");
        await sequelize.close();
        return;
    }
    for (const [what] of todo)
        console.log(`   ${mode === "--apply" ? "adding" : "missing"}: ${what}`);
    if (mode === "--apply") {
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
