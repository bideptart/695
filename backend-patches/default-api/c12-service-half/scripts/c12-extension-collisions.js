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
 * IT MUST RUN BEFORE ITS OWN MIGRATION, AND NOW IT CAN
 *
 * Until 22 September 2026 this script's FIRST query selected
 * companies.extension_pool_start and extension_pool_end — two columns that
 * 20260921100000-c12-extension-pool.js creates. README section 10 says to run
 * this report and read it BEFORE running that migration, so the gate was
 * circular: on 181 the query died with "Unknown column 'extension_pool_start'",
 * and because the rejection left an open mysql socket behind, it presented as a
 * 43-minute hang rather than as an error.
 *
 * The five columns the migration adds — the two pool columns on `companies`,
 * and extension_prefix / extension_range_start / extension_range_end on
 * `sites` — are now looked up in information_schema first and selected only if
 * they are there. Absent means "no pool configured yet" and is REPORTED as
 * that, with a positive control (uuid, name, db_name) printed beside it so an
 * absence can be told apart from a broken lookup. Everything the gate actually
 * needs — the three duplicate counts and the reserved codes — does not depend
 * on them. The office-range overlap check does, and says so rather than
 * printing a 0 that means "not looked".
 *
 * It cannot hang. Connect, every query and the whole run are on timers, and a
 * failure exits non-zero with a banner on BOTH stdout and stderr, written
 * unbuffered so a caller's `| tail` cannot swallow it. See report-runtime.js.
 *
 *   node scripts/c12-extension-collisions.js            all companies
 *   node scripts/c12-extension-collisions.js <uuid>     one company
 *
 * Runtime on 181's data: seconds, not minutes. If it has not answered within
 * C12_OVERALL_TIMEOUT_MS (default 300000) it stops itself and says so.
 */

const {
    say, query, rawQuery, columnsPresent, run,
    CONNECT_TIMEOUT_MS, QUERY_TIMEOUT_MS, OVERALL_TIMEOUT_MS,
} = require("./report-runtime");

const POOL_COLUMNS = ["extension_pool_start", "extension_pool_end"];
const RANGE_COLUMNS = ["extension_prefix", "extension_range_start", "extension_range_end"];
/* The control for those two lookups: columns that are on the tables whatever
   the migration has or has not done. A zero above means nothing until these
   three come back. */
const CONTROL_COLUMNS = ["uuid", "name", "db_name"];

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

/* The two counts the index cares about, asked of `users` directly.
 *
 * indexRows repeats the generated column's own expression — live row, extension
 * not NULL and not blank after TRIM — so it measures what the ALTER will
 * measure. allRows drops the WHERE entirely, which is what a plain
 * UNIQUE (company_uuid, extension) would have covered. */
const countIndexShapes = async (db, only) => {
    const scope = only ? " AND company_uuid = ?" : "";
    const args = only ? [only] : [];

    const [indexGroups] = await query(db,
        "SELECT company_uuid, TRIM(extension) AS extension, COUNT(*) AS rows_in_group FROM users "
        + "WHERE deleted_at IS NULL AND extension IS NOT NULL AND TRIM(extension) <> ''" + scope + " "
        + "GROUP BY company_uuid, TRIM(extension) HAVING COUNT(*) > 1",
        args, "counting the groups the migration's unique index would cover");
    const [allGroups] = await query(db,
        "SELECT COUNT(*) AS groups_found FROM ("
        + "SELECT company_uuid, extension FROM users WHERE 1 = 1" + scope + " "
        + "GROUP BY company_uuid, extension HAVING COUNT(*) > 1) t",
        args, "counting every duplicated users row, soft-deleted included");
    const [totals] = await query(db,
        "SELECT COUNT(*) AS rows_total, SUM(deleted_at IS NOT NULL) AS soft_deleted FROM users WHERE 1 = 1" + scope,
        args, "counting users rows");
    return {
        indexGroups,
        allRows: Number((allGroups[0] || {}).groups_found || 0),
        rowsTotal: Number((totals[0] || {}).rows_total || 0),
        softDeleted: Number((totals[0] || {}).soft_deleted || 0),
    };
};

const main = async (db) => {
    const only = process.argv[2] || null;

    /* THE PRE-MIGRATION PROBE. These five columns are created by
       20260921100000-c12-extension-pool.js, the migration this report is the
       gate for, so on a database where the migration has not run they are not
       there and selecting them is what killed this script on 181. */
    const pool = await columnsPresent(db, "companies", POOL_COLUMNS);
    const range = await columnsPresent(db, "sites", RANGE_COLUMNS);
    const control = await columnsPresent(db, "companies", CONTROL_COLUMNS);
    const poolReady = pool.length === POOL_COLUMNS.length;
    const rangeReady = range.length === RANGE_COLUMNS.length;

    say("SCHEMA, BEFORE ANYTHING IS COUNTED");
    say(`  companies pool columns  : ${pool.length} of ${POOL_COLUMNS.length}`
        + `  (${POOL_COLUMNS.join(", ")})`);
    say(`  sites range columns     : ${range.length} of ${RANGE_COLUMNS.length}`
        + `  (${RANGE_COLUMNS.join(", ")})`);
    say(`  positive control        : ${control.length} of ${CONTROL_COLUMNS.length}`
        + `  (${CONTROL_COLUMNS.join(", ")}) -- must be ${CONTROL_COLUMNS.length}`);
    if (control.length !== CONTROL_COLUMNS.length) {
        throw Object.assign(new Error(
            "the control columns are not on `companies` either, so the two counts above "
            + "prove nothing. This is not the database this report was written for."),
            { what: "checking the schema" });
    }
    if (!poolReady || !rangeReady) {
        say("");
        say("  NO EXTENSION POOL CONFIGURED YET. The migration this report gates");
        say("  (20260921100000-c12-extension-pool.js) is what adds those columns, so");
        say("  this is the EXPECTED state when the report is run at the right moment.");
        say("  Everything the gate needs is below and does not depend on them.");
        if (!rangeReady) {
            say("  The office-range overlap check is the one thing that does: it is");
            say("  REPORTED AS NOT RUN rather than as a zero.");
        }
    }

    const companyColumns = ["uuid", "name", "db_name"].concat(poolReady ? POOL_COLUMNS : []);
    const [companies] = await query(db,
        "SELECT " + companyColumns.join(", ")
        + " FROM companies WHERE deleted_at IS NULL"
        + (only ? " AND uuid = ?" : ""),
        only ? [only] : [], "listing companies");

    let duplicateCount = 0;
    let reservedCount = 0;
    let overlapCount = 0;
    let departmentsUnread = 0;

    for (const company of companies) {
        const holders = [];

        const [people] = await query(db,
            "SELECT uuid, first_name, last_name, extension, site_uuid FROM users "
            + "WHERE company_uuid = ? AND deleted_at IS NULL AND extension IS NOT NULL AND extension <> ''",
            [company.uuid], `reading people for ${company.uuid}`);
        people.forEach((row) => holders.push({
            kind: "person",
            uuid: row.uuid,
            name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || row.uuid,
            extension: String(row.extension),
            site_uuid: row.site_uuid,
        }));

        const [devices] = await query(db,
            "SELECT uuid, label, sip_username, site_uuid FROM sip_devices "
            + "WHERE company_uuid = ? AND deleted_at IS NULL AND user_uuid IS NULL",
            [company.uuid], `reading room phones for ${company.uuid}`);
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
                const [groups] = await rawQuery(db,
                    "SELECT uuid, name, extension FROM `" + company.db_name.replace(/[^A-Za-z0-9_]/g, "") + "`.ring_groups "
                    + "WHERE extension IS NOT NULL AND extension <> ''",
                    `reading departments for ${company.uuid}`);
                groups.forEach((row) => holders.push({
                    kind: "department", uuid: row.uuid, name: row.name || row.uuid,
                    extension: String(row.extension),
                }));
            } catch (error) {
                /* A timeout is not a missing schema, and must not be reported as
                   one: it means the run is failing, so it goes up. */
                if (error && error.code === "C12_TIMEOUT") throw error;
                departmentsUnread += 1;
                say(`  ! ${company.name}: departments not read — ${error.code || error.message}`);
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

        /* The overlap check needs the three columns the migration adds. Where
           they are absent it is NOT RUN, which is a different answer from
           zero overlaps and is counted separately below. */
        const overlaps = [];
        if (rangeReady) {
            const [offices] = await query(db,
                "SELECT uuid, name, extension_prefix, extension_range_start, extension_range_end "
                + "FROM sites WHERE company_uuid = ? AND deleted_at IS NULL",
                [company.uuid], `reading offices for ${company.uuid}`);
            const poolOf = {
                start: poolReady ? company.extension_pool_start : null,
                end: poolReady ? company.extension_pool_end : null,
            };
            const ranged = offices
                .map((office) => ({ office, range: officeRange(office, poolOf) }))
                .filter((entry) => entry.range);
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
        }

        if (!duplicates.length && !reserved.length && !overlaps.length) continue;

        say(`\n${company.name}  ${company.uuid}`);
        duplicates.forEach(([extension, list]) => {
            duplicateCount += 1;
            say(`  DUPLICATE ${extension}`);
            list.forEach((holder) => {
                say(`      ${holder.kind.padEnd(11)} ${holder.name}  (${holder.uuid})`
                    + (holder.site_uuid ? `  office ${holder.site_uuid}` : ""));
            });
        });
        reserved.forEach((holder) => {
            reservedCount += 1;
            say(`  RESERVED  ${holder.extension}  ${holder.kind} ${holder.name} (${holder.uuid})`);
        });
        overlaps.forEach((line) => {
            overlapCount += 1;
            say(`  OVERLAP   ${line}`);
        });
    }

    const shapes = await countIndexShapes(db, only);

    if (shapes.indexGroups.length) {
        say("\nGROUPS THE MIGRATION'S UNIQUE INDEX WOULD REFUSE TO BUILD OVER");
        shapes.indexGroups.forEach((group) => {
            say(`  ${group.company_uuid}  extension ${group.extension}  ${group.rows_in_group} live rows`);
        });
    }

    say(`\n${companies.length} companies examined.  users rows ${shapes.rowsTotal}`
        + ` (${shapes.softDeleted} soft-deleted, ${shapes.rowsTotal - shapes.softDeleted} live).`);
    say("\nDUPLICATE EXTENSIONS — two counts, two different questions");
    say(`  live people, rooms and departments sharing a number : ${duplicateCount} groups`);
    say("      the BUSINESS question: two phones ring for one number, today.");
    say(`  rows the migration's unique index covers            : ${shapes.indexGroups.length} groups`);
    say("      the MIGRATION question: the index is over the generated column");
    say("      c12_extension_guard (live rows with a non-blank extension), so this");
    say("      MUST BE 0 or 20260921100000-c12-extension-pool.js cannot build.");
    say(`  all users rows, soft-deleted included              : ${shapes.allRows} groups`);
    say("      what a PLAIN UNIQUE (company_uuid, extension) would have covered.");
    say("      181 carried 1815 of these on 21 Sep 2026, which is why the index is");
    say("      on a generated column. A number here is expected, not a failure.");
    say("\nOTHER FINDINGS");
    say(`  reserved codes in use: ${reservedCount}`);
    say(`  office range overlaps: ${rangeReady ? `${overlapCount}` : "NOT RUN"}`);
    if (!rangeReady) {
        say("      The three sites.extension_* columns are not on this database yet,");
        say("      so this check was not run. That is not the same as zero overlaps,");
        say("      and it is the expected answer before the migration.");
    }
    say(`  companies whose departments could not be read: ${departmentsUnread}`);
    say("\nCONTACT-CENTRE QUEUES ARE NOT IN THIS REPORT. They live in MongoDB,");
    say("not in MySQL. A zero above is a zero for people, room phones and");
    say("departments only.");
    say("\nNothing was changed. This script has no write path.");

    if (shapes.indexGroups.length) {
        say("\nDO NOT RUN THE MIGRATION. The unique index cannot be built over the rows");
        say("listed above; the ALTER would stop with ER_DUP_ENTRY. Free the numbers first.");
        process.exitCode = 1;
        return;
    }
    say("\nThe migration's index can be built over this data.");
};

run(main);
