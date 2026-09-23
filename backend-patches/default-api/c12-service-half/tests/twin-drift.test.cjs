/* The six decision modules exist twice. This fails the moment they differ.
 *
 * WHY THERE ARE TWO COPIES AT ALL
 *
 * The screen and the service have to refuse for the same reason in the same
 * words. They are different repositories on different release trains, and
 * neither can import the other. The choice is between writing the rules twice -
 * which is how a screen ends up allowing what the server refuses, and an admin
 * ends up staring at a save button that does nothing - and keeping one file in
 * two places with a test that will not let them drift.
 *
 * THE BACKEND COPY IS THE ONE THAT MOVES. src/lib/*.ts in this repository is
 * the source; src/lib/c12/*.ts in default-api is the copy. If you change a rule,
 * change it here and re-copy. This test tells you exactly which file and which
 * direction.
 *
 * It needs default-api's C12 source, and it carries it: api-source.cjs extracts
 * it from this package's own patch into a temp directory, so this runs anywhere
 * the repository is checked out. Set MCM_API_SRC to compare against a real
 * default-api worktree instead. Where neither can be had it exits 2 - "could
 * not run" - and never 0, because a twin test that silently passes with nothing
 * to compare is worse than no twin test.
 */

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "..", "..", "..", "..");

const { resolveApiSource } = require("../api-source.cjs");

/* The C12 source, extracted from this package's own patch into a temp
   directory, so this suite runs on any machine and not only the one it was
   written on. MCM_API_SRC points it at a real default-api worktree instead. */
const source = resolveApiSource();
if (!source.ok) {
    console.error(`REFUSED: no C12 source to test against - ${source.why}`);
    process.exit(2);
}
const API = source.dir;

/** frontend file -> the backend twin it must equal, byte for byte. */
const TWINS = {
    "src/lib/extension-pool.ts": "src/lib/c12/extensionPool.ts",
    "src/lib/manager-line.ts": "src/lib/c12/managerLine.ts",
    "src/lib/caller-id-name.ts": "src/lib/c12/callerIdName.ts",
    "src/lib/default-office.ts": "src/lib/c12/defaultOffice.ts",
    "src/lib/contact-centre-licences.ts": "src/lib/c12/contactCentreLicences.ts",
    "src/lib/room-operators.ts": "src/lib/c12/roomOperators.ts",
};

const md5 = (file) => crypto.createHash("md5").update(fs.readFileSync(file)).digest("hex");

let checks = 0;
let failed = 0;

for (const [here, there] of Object.entries(TWINS)) {
    checks += 1;
    const front = path.join(REPO, here);
    const back = path.join(API, there);
    try {
        assert.ok(fs.existsSync(front), `the frontend module is missing: ${front}`);
        assert.ok(fs.existsSync(back), `the backend twin is missing: ${back}`);
        const a = md5(front);
        const b = md5(back);
        assert.strictEqual(
            a,
            b,
            `${here} and ${there} have drifted.\n`
            + `    ${here}  md5 ${a}\n`
            + `    ${there}  md5 ${b}\n`
            + `  The frontend file is the source. Copy it over the backend twin:\n`
            + `    cp ${front} ${back}`,
        );
    } catch (error) {
        failed += 1;
        console.error(`FAIL ${here}\n  ${error.message}`);
    }
}

/* The test must be able to fail. A byte changed in a copy of one of the files
   has to be detected by the same comparison that passed above - otherwise the
   passes mean only that the reader returned the same thing twice. */
checks += 1;
try {
    const front = path.join(REPO, "src/lib/extension-pool.ts");
    const mutant = path.join(
        fs.mkdtempSync(path.join(require("os").tmpdir(), "c12-twin-mutant-")),
        "extensionPool.ts",
    );
    const source = fs.readFileSync(front, "utf8");
    /* One character, in a rule that matters: the emergency-code list. */
    fs.writeFileSync(mutant, source.replace("'911'", "'912'"));
    assert.notStrictEqual(source.replace("'911'", "'912'"), source, "the mutation did not change anything");
    assert.notStrictEqual(md5(front), md5(mutant), "MUTANT NOT DETECTED: this comparison cannot fail");
    fs.rmSync(path.dirname(mutant), { recursive: true, force: true });
} catch (error) {
    failed += 1;
    console.error(`FAIL mutant\n  ${error.message}`);
}

if (checks < 7) {
    console.error(`REFUSED: only ${checks} checks ran.`);
    process.exit(2);
}
console.log(`c12 twin drift (${API}): ${checks - failed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
