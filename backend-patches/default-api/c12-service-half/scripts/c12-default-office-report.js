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
 * IT RAN CLEAN ON 181 ON 22 SEPTEMBER 2026 — 72 companies, one default each,
 * exit 0 — and nothing about what it asks has changed. What it gained that
 * day is the runtime its sibling needed: connect, every query and the whole
 * run are on timers, and a failure exits non-zero with a banner on BOTH stdout
 * and stderr, written unbuffered so a caller's `| tail` cannot swallow it.
 * Its sibling died on its first query and presented as a 43-minute hang,
 * because a rejected promise left an open mysql socket holding the event loop.
 * This one reads no column any migration adds, so it can be run at any point.
 *
 *   node scripts/c12-default-office-report.js
 *
 * Runtime on 181's data: seconds, not minutes. If it has not answered within
 * C12_OVERALL_TIMEOUT_MS (default 300000) it stops itself and says so.
 */

const { say, query, run } = require("./report-runtime");

const isDefault = (value) => ["1", "true", "y", "yes"].includes(String(value ?? "").trim().toLowerCase());

const main = async (db) => {
    const [companies] = await query(db,
        "SELECT uuid, name FROM companies WHERE deleted_at IS NULL ORDER BY id",
        [], "listing companies");

    let none = 0;
    let many = 0;
    let fine = 0;
    let empty = 0;

    for (const company of companies) {
        const [offices] = await query(db,
            "SELECT uuid, name, is_default, created_at FROM sites "
            + "WHERE company_uuid = ? AND deleted_at IS NULL ORDER BY created_at ASC, id ASC",
            [company.uuid], `reading offices for ${company.uuid}`);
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
            say(`\nNO DEFAULT  ${company.name}  ${company.uuid}`);
            say(`  ${offices.length} locations. A repair WOULD choose the oldest:`);
            say(`      ${oldest.name}  ${oldest.uuid}  created ${oldest.created_at}`);
            continue;
        }

        many += 1;
        say(`\nTWO OR MORE ${company.name}  ${company.uuid}`);
        say("  This script proposes nothing here. Somebody must choose:");
        defaults.forEach((office) => {
            say(`      ${office.name}  ${office.uuid}  created ${office.created_at}`);
        });
    }

    say(`\n${companies.length} companies examined.`);
    say(`  exactly one default : ${fine}`);
    say(`  no default          : ${none}`);
    say(`  more than one       : ${many}`);
    say(`  no locations at all : ${empty}`);
    say("\nNothing was changed. This script has no write path.");
};

run(main);
