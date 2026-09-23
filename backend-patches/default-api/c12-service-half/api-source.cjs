/* Where the C12 TypeScript is, on any machine.
 *
 * WHY THIS FILE EXISTS
 *
 * twin-drift.test.cjs, drive-c12-services.test.cjs and build-install.cjs all
 * need default-api's C12 source. They used to look for it at a session
 * scratchpad path on one developer's machine. Off that machine they exited 2 -
 * "could not run" - and 40 assertions the README counts as evidence could not
 * be reproduced by anybody else. An exit 2 fails the gate rather than passing
 * it, so nothing was ever laundered; but a test nobody else can run is not a
 * test anybody else can believe.
 *
 * WHAT IT DOES INSTEAD
 *
 * The C12 source is already in this package: c12-service-half.patch carries
 * every one of those files as a new-file diff. So this extracts them from the
 * package's own bundle into a temp directory, with `git apply` restricted to
 * the paths the series CREATES - nothing here is applied on top of anything,
 * so no default-api checkout is needed at all.
 *
 * The extraction is cached under the system temp directory, keyed by the md5 of
 * the patch, so a second test in the same run re-uses it and a changed patch
 * never re-uses a stale tree.
 *
 * MCM_API_SRC still overrides, for anybody who wants these tests run against a
 * real default-api worktree rather than the package's copy of it. When it is
 * set and does not carry src/lib/c12, that is an error and not a fallback: an
 * override that silently pointed somewhere else would be the same defect again.
 */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const PACKAGE = __dirname;
const PATCH = path.join(PACKAGE, "c12-service-half.patch");

/** The paths the patch series CREATES. Everything else in it is a modification
    of a file only a real default-api checkout has, and is not extracted. */
const CREATED = [
    "src/lib/c12/*",
    "src/constants/c12Permissions.ts",
    "src/controllers/C12StructureController.ts",
    "src/middlewares/C12MembershipGuards.ts",
    "src/routers/c12Route.ts",
    "src/routers/c12UserRoute.ts",
    "src/services/C12*.ts",
];

/** The one file every caller checks for before believing a directory. */
const WITNESS = path.join("src", "lib", "c12", "refusalStatus.ts");

const md5 = (file) => crypto.createHash("md5").update(fs.readFileSync(file)).digest("hex");

function extract() {
    if (!fs.existsSync(PATCH)) {
        return { ok: false, why: `the package's own ${path.basename(PATCH)} is missing` };
    }
    const dir = path.join(os.tmpdir(), `c12-api-src-${md5(PATCH).slice(0, 12)}`);
    if (fs.existsSync(path.join(dir, WITNESS))) return { ok: true, dir, from: "the package's own patch (cached)" };

    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    try {
        execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "pipe" });
        execFileSync(
            "git",
            ["apply", ...CREATED.flatMap((glob) => ["--include", glob]), PATCH],
            { cwd: dir, stdio: "pipe" },
        );
    } catch (error) {
        return { ok: false, why: `git apply of the package's patch failed: ${String(error.stderr || error.message).trim()}` };
    }
    if (!fs.existsSync(path.join(dir, WITNESS))) {
        return { ok: false, why: `the patch applied but produced no ${WITNESS}` };
    }
    /* The C12 files import each other as "@/lib/c12/...". esbuild resolves that
       through tsconfig `paths`, and default-api's real tsconfig.json maps
       "@/*" to "src/*" - so the extraction carries the same mapping, or every
       cross-import comes back "Could not resolve". */
    fs.writeFileSync(
        path.join(dir, "tsconfig.json"),
        `${JSON.stringify({ compilerOptions: { baseUrl: "./", paths: { "@/*": ["src/*"] } } }, null, 2)}\n`,
    );
    return { ok: true, dir, from: "the package's own patch" };
}

/**
 * The directory whose `src/lib/c12/...` is this package's C12 source.
 *
 * Returns { ok, dir, from } or { ok: false, why }. Callers exit 2 on a false -
 * never 0, because a twin test that passes with nothing to compare is worse
 * than no twin test.
 */
function resolveApiSource() {
    const override = process.env.MCM_API_SRC;
    if (override) {
        if (fs.existsSync(path.join(override, WITNESS))) {
            return { ok: true, dir: override, from: "MCM_API_SRC" };
        }
        return { ok: false, why: `MCM_API_SRC=${override} does not carry ${WITNESS}` };
    }
    return extract();
}

module.exports = { resolveApiSource, CREATED, WITNESS };
