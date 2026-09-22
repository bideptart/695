"use strict";

/* Extension collisions across a whole company, reported and never repaired.
 *
 * SELECT ONLY. There is no write in this file, no --fix flag, and none is
 * coming. Deciding which of two people keeps 2001 changes whose phone rings,
 * and that is the business's decision, not a script's.
 *
 * WHAT IT LOOKS AT — one namespace, four homes
 *   users.extension                       people          central MySQL
 *   sip_devices.sip_username <ext>_p<n>   room phones     central MySQL
 *   <tenant>.ring_groups.extension        departments     each company's own DB
 * Contact-centre queues live in MongoDB and are NOT read here; that is stated
 * in the output rather than left for somebody to assume. A report that silently
 * covers three of four sources is a report that produces a false all-clear.
 *
 * It also lists anybody sitting on an emergency or feature code, and any two
 * offices whose extension ranges overlap.
 *
 * THE TWO DUPLICATE COUNTS, AND WHY THERE HAVE TO BE TWO
 *
 * This report is run immediately before
 * migrations/20260921100000-c12-extension-pool.js, so it has to answer the
 * question the INDEX asks, not only the question the business asks. They are
 * different questions and the first version of this script answered only the
 * second, with `deleted_at IS NULL` in the WHERE, and printed a 0 that made
 * the migration look safe.
 *
 *   LIVE HOLDERS   people, room phones and departments who are here today and
 *                  share a number. The business question: two phones ring.
 *   INDEX ROWS     what the migration's unique index actually covers. The
 *                  index is over the generated column c12_extension_guard,
 *                  which is "<company>:<extension>" for a LIVE row with a
 *                  non-blank extension and NULL otherwise, so this count is
 *                  over the `users` table only and must be 0 or the ALTER
 *                  cannot build.
 *   ALL ROWS       what a plain UNIQUE (company_uuid, extension) would have
 *                  covered — every row, soft-deleted included. Reported
 *                  because it is the number that made the plain index
 *                  impossible (1815 groups on 181 on 21 Sep 2026) and because
 *                  a reader who sees only two zeroes has no way to tell that
 *                  the generated column is doing anything.
 *
 * It exits 1 when INDEX ROWS is not 0 — that is the migration failing, before
 * it is run. ALL ROWS being large is expected and is not a failure.
 *
 *   node scripts/c12-extension-collisions.js            all companies
 *   node scripts/c12-extension-collisions.js <uuid>     one company
 */

const mysql = require("mysql2/promise");

const EMERGENCY_CODES = ["911", "112", "999", "988", "000", "0"];
const FEATURE_CODES = ["*97"];

const isReserved = (value) => {
    const text = String(value || "").trim();
    if (!text) return false;
    if (FEATURE_CODES.includes(text)) return true;
    return EMERGENCY_CODES.some((code) => text === code || text.startsWith(code));
};

const extensionOfLogin = (login) => {
    const text = String(login || "").trim();
    const cut = text.indexOf("_p");
    return cut > 0 ? text.slice(0, cut) : text;
};

const officeRange = (office, pool) => {
    const start = String(office.extension_range_start || "").trim();
    const end = String(office.extension_range_end || "").trim();
    if (/^\d{3,6}$/.test(start) && /^\d{3,6}$/.test(end) && Number(start) <= Number(end)) {
        return { start, end };
    }
    const prefix = String(office.extension_prefix || "").trim();
    if (!/^\d+$/.test(prefix)) return null;
    const width = /^\d{3,6}$/.test(String(pool.start || "")) ? String(pool.start).length : 4;
    const tail = width - prefix.length;
    if (tail <= 0) return null;
    return { start: prefix + "0".repeat(tail), end: prefix + "9".repeat(tail) };
};

const connection = async () => mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "mycountrymobile_db",
});

/* The two counts the index cares about, asked of `users` directly.
 *
 * indexRows repeats the generated column's own expression — live row, extension
 * not NULL and not blank after TRIM — so it measures what the ALTER will
 * measure. allRows drops the WHERE entirely, which is what a plain
 * UNIQUE (company_uuid, extension) would have covered. */
const countIndexShapes = async (db, only) => {
    const scope = only ? " AND company_uuid = ?" : "";
    const args = only ? [only] : [];

    const [indexGroups] = await db.execute(
        "SELECT company_uuid, TRIM(extension) AS extension, COUNT(*) AS rows_in_group FROM users "
        + "WHERE deleted_at IS NULL AND extension IS NOT NULL AND TRIM(extension) <> ''" + scope + " "
        + "GROUP BY company_uuid, TRIM(extension) HAVING COUNT(*) > 1",
        args,
    );
    const [allGroups] = await db.execute(
        "SELECT COUNT(*) AS groups_found FROM ("
        + "SELECT company_uuid, extension FROM users WHERE 1 = 1" + scope + " "
        + "GROUP BY company_uuid, extension HAVING COUNT(*) > 1) t",
        args,
    );
    const [totals] = await db.execute(
        "SELECT COUNT(*) AS rows_total, SUM(deleted_at IS NOT NULL) AS soft_deleted FROM users WHERE 1 = 1" + scope,
        args,
    );
    return {
        indexGroups,
        allRows: Number((allGroups[0] || {}).groups_found || 0),
        rowsTotal: Number((totals[0] || {}).rows_total || 0),
        softDeleted: Number((totals[0] || {}).soft_deleted || 0),
    };
};

const main = async () => {
    const only = process.argv[2] || null;
    const db = await connection();

    const [companies] = await db.execute(
        "SELECT uuid, name, db_name, extension_pool_start, extension_pool_end "
        + "FROM companies WHERE deleted_at IS NULL"
        + (only ? " AND uuid = ?" : ""),
        only ? [only] : [],
    );

    let duplicateCount = 0;
    let reservedCount = 0;
    let overlapCount = 0;

    for (const company of companies) {
        const holders = [];

        const [people] = await db.execute(
            "SELECT uuid, first_name, last_name, extension, site_uuid FROM users "
            + "WHERE company_uuid = ? AND deleted_at IS NULL AND extension IS NOT NULL AND extension <> ''",
            [company.uuid],
        );
        people.forEach((row) => holders.push({
            kind: "person",
            uuid: row.uuid,
            name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || row.uuid,
            extension: String(row.extension),
            site_uuid: row.site_uuid,
        }));

        const [devices] = await db.execute(
            "SELECT uuid, label, sip_username, site_uuid FROM sip_devices "
            + "WHERE company_uuid = ? AND deleted_at IS NULL AND user_uuid IS NULL",
            [company.uuid],
        );
        devices.forEach((row) => {
            const extension = extensionOfLogin(row.sip_username);
            if (extension) {
                holders.push({
                    kind: "room", uuid: row.uuid, name: row.label || `Room ${extension}`,
                    extension, site_uuid: row.site_uuid,
                });
            }
        });

        /* The tenant database is a separate schema per company. A company whose
           schema is missing or unreadable is REPORTED, never skipped silently —
           a silent skip is how a clean report gets produced for a company that
           was never examined. */
        if (company.db_name) {
            try {
                const [groups] = await db.query(
                    "SELECT uuid, name, extension FROM `" + company.db_name.replace(/[^A-Za-z0-9_]/g, "") + "`.ring_groups "
                    + "WHERE extension IS NOT NULL AND extension <> ''",
                );
                groups.forEach((row) => holders.push({
                    kind: "department", uuid: row.uuid, name: row.name || row.uuid,
                    extension: String(row.extension),
                }));
            } catch (error) {
                console.log(`  ! ${company.name}: departments not read — ${error.code || error.message}`);
            }
        }

        const byExtension = new Map();
        holders.forEach((holder) => {
            const list = byExtension.get(holder.extension) || [];
            list.push(holder);
            byExtension.set(holder.extension, list);
        });

        const duplicates = Array.from(byExtension.entries()).filter(([, list]) => list.length > 1);
        const reserved = holders.filter((holder) => isReserved(holder.extension));

        const [offices] = await db.execute(
            "SELECT uuid, name, extension_prefix, extension_range_start, extension_range_end "
            + "FROM sites WHERE company_uuid = ? AND deleted_at IS NULL",
            [company.uuid],
        );
        const pool = { start: company.extension_pool_start, end: company.extension_pool_end };
        const ranged = offices
            .map((office) => ({ office, range: officeRange(office, pool) }))
            .filter((entry) => entry.range);
        const overlaps = [];
        for (let i = 0; i < ranged.length; i += 1) {
            for (let j = i + 1; j < ranged.length; j += 1) {
                const a = ranged[i];
                const b = ranged[j];
                if (Number(a.range.start) > Number(b.range.end)) continue;
                if (Number(b.range.start) > Number(a.range.end)) continue;
                overlaps.push(`${a.office.name} (${a.range.start}-${a.range.end}) overlaps `
                    + `${b.office.name} (${b.range.start}-${b.range.end})`);
            }
        }

        if (!duplicates.length && !reserved.length && !overlaps.length) continue;

        console.log(`\n${company.name}  ${company.uuid}`);
        duplicates.forEach(([extension, list]) => {
            duplicateCount += 1;
            console.log(`  DUPLICATE ${extension}`);
            list.forEach((holder) => {
                console.log(`      ${holder.kind.padEnd(11)} ${holder.name}  (${holder.uuid})`
                    + (holder.site_uuid ? `  office ${holder.site_uuid}` : ""));
            });
        });
        reserved.forEach((holder) => {
            reservedCount += 1;
            console.log(`  RESERVED  ${holder.extension}  ${holder.kind} ${holder.name} (${holder.uuid})`);
        });
        overlaps.forEach((line) => {
            overlapCount += 1;
            console.log(`  OVERLAP   ${line}`);
        });
    }

    const shapes = await countIndexShapes(db, only);

    if (shapes.indexGroups.length) {
        console.log("\nGROUPS THE MIGRATION'S UNIQUE INDEX WOULD REFUSE TO BUILD OVER");
        shapes.indexGroups.forEach((group) => {
            console.log(`  ${group.company_uuid}  extension ${group.extension}  ${group.rows_in_group} live rows`);
        });
    }

    console.log(`\n${companies.length} companies examined.  users rows ${shapes.rowsTotal}`
        + ` (${shapes.softDeleted} soft-deleted, ${shapes.rowsTotal - shapes.softDeleted} live).`);
    console.log("\nDUPLICATE EXTENSIONS — two counts, two different questions");
    console.log(`  live people, rooms and departments sharing a number : ${duplicateCount} groups`);
    console.log("      the BUSINESS question: two phones ring for one number, today.");
    console.log(`  rows the migration's unique index covers            : ${shapes.indexGroups.length} groups`);
    console.log("      the MIGRATION question: the index is over the generated column");
    console.log("      c12_extension_guard (live rows with a non-blank extension), so this");
    console.log("      MUST BE 0 or 20260921100000-c12-extension-pool.js cannot build.");
    console.log(`  all users rows, soft-deleted included              : ${shapes.allRows} groups`);
    console.log("      what a PLAIN UNIQUE (company_uuid, extension) would have covered.");
    console.log("      181 carried 1815 of these on 21 Sep 2026, which is why the index is");
    console.log("      on a generated column. A number here is expected, not a failure.");
    console.log("\nOTHER FINDINGS");
    console.log(`  reserved codes in use: ${reservedCount}`);
    console.log(`  office range overlaps: ${overlapCount}`);
    console.log("\nCONTACT-CENTRE QUEUES ARE NOT IN THIS REPORT. They live in MongoDB,");
    console.log("not in MySQL. A zero above is a zero for people, room phones and");
    console.log("departments only.");
    console.log("\nNothing was changed. This script has no write path.");

    await db.end();

    if (shapes.indexGroups.length) {
        console.log("\nDO NOT RUN THE MIGRATION. The unique index cannot be built over the rows");
        console.log("listed above; the ALTER would stop with ER_DUP_ENTRY. Free the numbers first.");
        process.exitCode = 1;
        return;
    }
    console.log("\nThe migration's index can be built over this data.");
};

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
