"use strict";

/* Which companies have no default office, and which have more than one.
 *
 * SELECT ONLY. It proposes; it never writes. The proposal is always the OLDEST
 * live office, because that is the one a company started with and the one its
 * numbers and people are most likely already pointed at. Where a company has
 * TWO defaults the script proposes nothing at all — choosing between two
 * offices somebody deliberately flagged is not a script's decision.
 *
 * Run it before migrations/20260921100200-c12-default-office-guard.js. That
 * migration adds a unique index that a company with two defaults will fail.
 *
 * Measured on 181 on 21 Sep 2026 (read-only): 83 companies, every one with
 * exactly one default, so this report was empty. It is still the right thing to
 * run on the day, because that number is not today's.
 *
 *   node scripts/c12-default-office-report.js
 */

const mysql = require("mysql2/promise");

const isDefault = (value) => ["1", "true", "y", "yes"].includes(String(value ?? "").trim().toLowerCase());

const main = async () => {
    const db = await mysql.createConnection({
        host: process.env.DB_HOST || "127.0.0.1",
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME || "mycountrymobile_db",
    });

    const [companies] = await db.execute(
        "SELECT uuid, name FROM companies WHERE deleted_at IS NULL ORDER BY id",
    );

    let none = 0;
    let many = 0;
    let fine = 0;
    let empty = 0;

    for (const company of companies) {
        const [offices] = await db.execute(
            "SELECT uuid, name, is_default, created_at FROM sites "
            + "WHERE company_uuid = ? AND deleted_at IS NULL ORDER BY created_at ASC, id ASC",
            [company.uuid],
        );
        if (!offices.length) {
            empty += 1;
            continue;
        }
        const defaults = offices.filter((office) => isDefault(office.is_default));

        if (defaults.length === 1) {
            fine += 1;
            continue;
        }

        if (defaults.length === 0) {
            none += 1;
            const oldest = offices[0];
            console.log(`\nNO DEFAULT  ${company.name}  ${company.uuid}`);
            console.log(`  ${offices.length} locations. A repair WOULD choose the oldest:`);
            console.log(`      ${oldest.name}  ${oldest.uuid}  created ${oldest.created_at}`);
            continue;
        }

        many += 1;
        console.log(`\nTWO OR MORE ${company.name}  ${company.uuid}`);
        console.log("  This script proposes nothing here. Somebody must choose:");
        defaults.forEach((office) => {
            console.log(`      ${office.name}  ${office.uuid}  created ${office.created_at}`);
        });
    }

    console.log(`\n${companies.length} companies examined.`);
    console.log(`  exactly one default : ${fine}`);
    console.log(`  no default          : ${none}`);
    console.log(`  more than one       : ${many}`);
    console.log(`  no locations at all : ${empty}`);
    console.log("\nNothing was changed. This script has no write path.");

    await db.end();
};

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
