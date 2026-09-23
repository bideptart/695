/* The C12 extension index: one copy of the migration, and the right one.
 *
 * -----------------------------------------------------------------------------
 * WHAT WENT WRONG, AND WHAT THIS STOPS HAPPENING AGAIN
 *
 * Two packages shipped 20260921100000-c12-extension-pool.js with DIFFERENT
 * bytes. c12-structure-setups had a plain UNIQUE (company_uuid, extension),
 * which dies with ER_DUP_ENTRY on 181 - 1815 duplicate groups once soft-deleted
 * rows count, and a unique index has no WHERE. c12-service-half had the
 * correction: the index over a generated column. The deploy order named the
 * broken one.
 *
 * So this asserts two things:
 *   1. exactly ONE package in the tree defines each C12 migration, and
 *   2. the surviving 20260921100000 builds over 181's data SHAPE, while the
 *      one it replaced - the MUTANT - is refused by the same measurement.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE AND WHAT IS A MODEL. READ THIS BEFORE BELIEVING A PASS.
 *
 * REAL: the migration's own bytes, reconstructed from the package's patch with
 * `git apply`, and the generated column's SQL expression read out of them. If
 * the migration changes, what is measured changes with it.
 *
 * A MODEL: MySQL's unique-index semantics, applied here in JavaScript - one key
 * per row, NULL keys never collide, a repeated non-NULL key is ER_DUP_ENTRY.
 * There is no MySQL in `npm run test:core` and there must not be one, so this
 * cannot be the last word. The last word is
 * `scripts/c12-rehearsal/rehearse-migrations.js` in the package, which does the
 * same thing against a real mysql:8.4 container (181 runs 8.4.11) and carries
 * the same mutant. Run that before the migration goes anywhere near a server.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PATCHES = path.join(ROOT, "backend-patches");

const MIGRATIONS = [
    "20260921100000-c12-extension-pool.js",
    "20260921100100-c12-manager-and-caller-id-name.js",
    "20260921100200-c12-default-office-guard.js",
];

let passed = 0;
let failed = 0;
const check = (name, fn) => {
    try {
        fn();
        passed += 1;
        console.log(`  ok   ${name}`);
    } catch (error) {
        failed += 1;
        console.error(`  FAIL ${name}\n    ${error.message}`);
    }
};

/* ---- 1 · Who defines each migration -------------------------------------- */

const walk = (dir, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else out.push(full);
    }
    return out;
};

const files = walk(PATCHES);
const patchFiles = files.filter((f) => f.endsWith(".patch"));

/** package directory -> the migrations its patch creates or changes. */
const definedBy = new Map();
for (const patch of patchFiles) {
    const text = fs.readFileSync(patch, "utf8");
    for (const name of MIGRATIONS) {
        if (text.includes(`diff --git a/migrations/${name} b/migrations/${name}`)) {
            const pkg = path.relative(ROOT, path.dirname(patch));
            if (!definedBy.has(name)) definedBy.set(name, new Set());
            definedBy.get(name).add(pkg);
        }
    }
}

console.log("c12 migration index");

check("the scan reaches the patches at all", () => {
    assert.ok(patchFiles.length > 5, `only ${patchFiles.length} .patch files found under backend-patches`);
    /* CONTROL for the counts below: a name that is in no patch must come back
       with nobody defining it. A scanner that found everything, or nothing,
       would give the same answer for this as for a real migration. */
    const absent = patchFiles.filter((f) =>
        fs.readFileSync(f, "utf8").includes("diff --git a/migrations/20260921999999-c12-no-such-migration.js"));
    assert.strictEqual(absent.length, 0, "the control migration was found, so the search is not exact");
});

for (const name of MIGRATIONS) {
    check(`exactly one package defines ${name}`, () => {
        const owners = [...(definedBy.get(name) || [])].sort();
        assert.ok(owners.length > 0, `no package defines ${name} - the scan or the packages have moved`);
        assert.strictEqual(
            owners.length, 1,
            `${owners.length} packages define ${name}: ${owners.join(", ")}.\n`
            + "    Two copies of one migration is how the deploy order came to name the broken one.\n"
            + "    Keep one. If both must carry it, assert the bytes are identical here.",
        );
    });
}

/* CHANGED 22 September 2026. This used to refuse ANY checked-in copy, which is
   why the three migrations and the two reports existed only inside the bundle
   and the patch - and a deployer told to run them had nothing to run. The
   defect was never "a file exists"; it was "two packages ship DIFFERENT bytes
   for one migration". So: at most one package may carry a file copy, and its
   bytes must be identical to the ones that package's own .patch defines. */
check("at most one package carries a file copy of each C12 migration", () => {
    for (const name of MIGRATIONS) {
        const loose = files.filter((f) => path.basename(f) === name);
        const dirs = [...new Set(loose.map((f) => path.relative(ROOT, path.dirname(f))))];
        assert.ok(
            dirs.length <= 1,
            `${name} is checked in under ${dirs.length} directories: ${dirs.join(", ")}.\n`
            + "    Two copies of one migration is how the deploy order came to name the broken one.",
        );
    }
});

check("a checked-in C12 migration is byte-identical to the patch that defines it", () => {
    const scratch2 = fs.mkdtempSync(path.join(os.tmpdir(), "c12-loose-"));
    try {
        execFileSync("git", ["init", "-q"], { cwd: scratch2, stdio: "pipe" });
        for (const name of MIGRATIONS) {
            const loose = files.filter((f) => path.basename(f) === name);
            if (!loose.length) continue;
            const ownerDir = [...(definedBy.get(name) || [])][0];
            assert.ok(ownerDir, `${name} is checked in but no .patch defines it`);
            const patch = patchFiles.find((f) => path.relative(ROOT, path.dirname(f)) === ownerDir);
            execFileSync("git", ["apply", "--include", `migrations/${name}`, patch],
                { cwd: scratch2, stdio: "pipe" });
            const fromPatch = fs.readFileSync(path.join(scratch2, "migrations", name));
            const onDisk = fs.readFileSync(loose[0]);
            assert.ok(
                fromPatch.equals(onDisk),
                `${name} on disk (${path.relative(ROOT, loose[0])}) is NOT the bytes `
                + `${ownerDir}'s patch defines. One of them is the broken copy.`,
            );
        }
    } finally {
        fs.rmSync(scratch2, { recursive: true, force: true });
    }
});

/* ---- 2 · Reconstruct the surviving migration ----------------------------- */

const owner = [...(definedBy.get(MIGRATIONS[0]) || [])][0];
if (!owner) {
    console.error("REFUSED: nothing in backend-patches defines the extension-pool migration.");
    process.exit(2);
}
const ownerPatch = patchFiles.find((f) => path.relative(ROOT, path.dirname(f)) === owner);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "c12-migration-"));
let migrationSource;
try {
    execFileSync("git", ["init", "-q"], { cwd: scratch, stdio: "pipe" });
    execFileSync("git", ["apply", "--include", "migrations/*", ownerPatch], { cwd: scratch, stdio: "pipe" });
    migrationSource = fs.readFileSync(path.join(scratch, "migrations", MIGRATIONS[0]), "utf8");
} catch (error) {
    console.error(`REFUSED: could not reconstruct ${MIGRATIONS[0]} from ${path.relative(ROOT, ownerPatch)}: `
        + `${String(error.stderr || error.message).trim()}`);
    fs.rmSync(scratch, { recursive: true, force: true });
    process.exit(2);
}
fs.rmSync(scratch, { recursive: true, force: true });

check("the surviving migration is the corrected one, not the plain index", () => {
    assert.ok(
        /ADD COLUMN `c12_extension_guard`/.test(migrationSource) || /c12_extension_guard/.test(migrationSource),
        "the generated column is gone",
    );
    assert.ok(
        /GENERATED ALWAYS AS/.test(migrationSource),
        "the index is no longer over a generated column",
    );
    /* The shape that died on 181. Either spelling of it. */
    assert.ok(
        !/addIndex\(\s*"users"\s*,\s*\[\s*"company_uuid"\s*,\s*"extension"\s*\]/.test(migrationSource),
        "the plain UNIQUE (company_uuid, extension) is back",
    );
    assert.ok(
        !/UNIQUE\s+INDEX\s+\w+\s*\(\s*`?company_uuid`?\s*,\s*`?extension`?\s*\)/i.test(migrationSource),
        "the plain UNIQUE (company_uuid, extension) is back, as raw SQL",
    );
});

/* The generated column's own expression, read out of the migration rather than
   written here, so a change to the migration changes what is measured. */
const clauses = [
    "CASE WHEN `deleted_at` IS NULL",
    "TRIM(`extension`) <> ''",
    "CONCAT(`company_uuid`, ':', TRIM(`extension`))",
    "ELSE NULL END",
    "VIRTUAL",
];

check("the guard expression is the one this test models", () => {
    for (const clause of clauses) {
        assert.ok(
            migrationSource.includes(clause),
            `the migration no longer contains ${clause} - re-read it before trusting the rehearsal below`,
        );
    }
});

/* ---- 3 · The rehearsal, over 181's data SHAPE ---------------------------- */

const fixturePath = path.join(
    ROOT, "backend-patches/default-api/c12-service-half/fixtures/users-181-shape.json",
);
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

/** The migration's index key: the generated column, as the SQL above computes it. */
const guardKey = (row) => {
    if (row.deleted_at !== null && row.deleted_at !== undefined) return null;
    if (row.extension === null || row.extension === undefined) return null;
    const trimmed = String(row.extension).trim();
    if (trimmed === "") return null;
    return `${row.company_uuid}:${trimmed}`;
};

/** THE MUTANT: the plain UNIQUE (company_uuid, extension) this migration used
    to carry. Both columns are NOT NULL on 181, so every row gets a key. */
const plainKey = (row) => `${row.company_uuid}\u0000${String(row.extension)}`;

/** What MySQL would do: the first repeated non-NULL key, or null for "builds". */
const firstCollision = (rows, key) => {
    const seen = new Map();
    for (const row of rows) {
        const k = key(row);
        if (k === null) continue;
        if (seen.has(k)) return { key: k, rows: [seen.get(k), row.uuid] };
        seen.set(k, row.uuid);
    }
    return null;
};

check("the fixture still carries 181's shape", () => {
    const rows = fixture.rows;
    assert.ok(rows.length >= 15, `only ${rows.length} rows in the fixture`);
    assert.ok(rows.some((r) => r.deleted_at && rows.some((o) => !o.deleted_at
        && o.company_uuid === r.company_uuid && String(o.extension).trim() === String(r.extension).trim())),
    "no soft-deleted row recycles a live extension - the mutant below would be proved against nothing");
    assert.ok(rows.filter((r) => !r.deleted_at && String(r.extension).trim() === "").length >= 2,
        "fewer than two live rows with a blank extension");
    assert.strictEqual(fixture.measured_on_181.duplicate_company_extension_groups_live_rows, 0);
    assert.strictEqual(fixture.measured_on_181.duplicate_company_extension_groups_all_rows, 1815);
});

const notBlank = (row) => String(row.extension).trim() !== "";
const nonBlankRows = fixture.rows.filter(notBlank);

check("MUTANT: the plain UNIQUE (company_uuid, extension) is REFUSED by this fixture", () => {
    const clash = firstCollision(fixture.rows, plainKey);
    assert.ok(
        clash,
        "the OLD index built over 181's shape - then the fixture no longer resembles 181 "
        + "and nothing below is proved",
    );
});

/* Two INDEPENDENT reasons the old index died on 181, asserted separately so a
   pass cannot come from only one of them being present. */

check("MUTANT, reason 1: an extension recycled from somebody who left", () => {
    const clash = firstCollision(nonBlankRows, plainKey);
    assert.ok(clash, "no recycled extension in the fixture - the first reason is not being measured");
    console.log(`         refused on ${JSON.stringify(clash.key)} (rows ${clash.rows.join(" and ")})`);
});

check("MUTANT, reason 2: two people with no extension at all", () => {
    const blanks = fixture.rows.filter((row) => !notBlank(row) && !row.deleted_at);
    const clash = firstCollision(blanks, plainKey);
    assert.ok(clash, "no two live blank extensions - the second reason is not being measured");
});

check("CONTROL: with both reasons taken out, the MUTANT builds as well", () => {
    /* Otherwise "the mutant is refused" could be a constant rather than a
       measurement of the fixture's shape. */
    const clean = nonBlankRows.filter((row) => !row.deleted_at);
    assert.strictEqual(
        firstCollision(clean, plainKey), null,
        "the mutant is refused even with nothing recycled and no blanks - this test is not measuring the shape",
    );
});

check("the corrected index BUILDS over the same fixture", () => {
    const clash = firstCollision(fixture.rows, guardKey);
    assert.strictEqual(
        clash, null,
        `the corrected index was refused too, on ${clash && clash.key} - the migration would not build`,
    );
});

check("CONTROL: two LIVE people sharing a number ARE refused by the corrected index", () => {
    /* Otherwise "the corrected index builds" could mean it refuses nothing. */
    const rows = [...fixture.rows, {
        uuid: "x01", company_uuid: "c1", extension: "2000", deleted_at: null,
    }];
    const clash = firstCollision(rows, guardKey);
    assert.ok(clash, "the corrected index accepted two live people on one extension - it guards nothing");
    assert.strictEqual(clash.key, "c1:2000");
});

check("CONTROL: a blank extension on a second live row is still accepted", () => {
    const rows = [...fixture.rows, {
        uuid: "x02", company_uuid: "c1", extension: "", deleted_at: null,
    }];
    assert.strictEqual(firstCollision(rows, guardKey), null, "a blank extension collided");
});

check("CONTROL: the same extension in a different company is still accepted", () => {
    const rows = [...fixture.rows, {
        uuid: "x03", company_uuid: "c9", extension: "2000", deleted_at: null,
    }];
    assert.strictEqual(firstCollision(rows, guardKey), null, "two companies collided on one extension");
});

/* ---- 4 · The pre-flight report guards the same thing --------------------- */

check("the pre-flight report measures the rows the index covers, not only the live ones", () => {
    const report = path.join(ROOT, "backend-patches/default-api/c12-service-half/c12-service-half.patch");
    const text = fs.readFileSync(report, "utf8");
    assert.ok(
        text.includes("rows the migration's unique index covers"),
        "c12-extension-collisions.js no longer reports the count the index asks for",
    );
    assert.ok(
        text.includes("all users rows, soft-deleted included"),
        "c12-extension-collisions.js no longer reports what a plain index would have seen",
    );
    assert.ok(
        text.includes("DO NOT RUN THE MIGRATION."),
        "c12-extension-collisions.js no longer refuses when the migration would fail",
    );
});

const total = passed + failed;
console.log(`c12 migration index: ${passed} passed, ${failed} failed, ${total} checks`);
if (total < 17) {
    console.error(`REFUSED: only ${total} checks ran.`);
    process.exit(2);
}
if (failed > 0) process.exitCode = 1;

const stamp = crypto.createHash("md5").update(migrationSource).digest("hex");
console.log(`  migration md5 ${stamp}  (from ${path.relative(ROOT, ownerPatch)})`);
