/* Compile the C12 modules into the shape the LIVE dist tree has.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS EXISTS, AND WHY THE EARLIER "there can be no dist patcher" WAS WRONG
 *
 * default-api at this base does not compile: `tsc --noEmit` returns 46 errors,
 * almost all TS2307 for eleven modules the RUNNING service has and the
 * repository has not got (AuditLogService, PermissionTreeService, RoleGuard,
 * PersonRemovalHooks and so on). That is true, it is pre-existing, and it is
 * not this lane's.
 *
 * It is also not an obstacle. `tsc -b` fails because it type-checks the WHOLE
 * PROGRAMME. C12's own files are not what is broken - they merely IMPORT the
 * missing modules, the same way three production routers already do. Compiling
 * a file is not type-checking a programme: esbuild transpiles each file on its
 * own, erases the types, and emits CommonJS whose `require()`s are resolved by
 * node at run time - against the live dist tree, where all eleven of those
 * modules exist.
 *
 * So: per-file transpile, no bundling, no type-checking, and then a test that
 * LOADS every emitted file inside a replica of the live tree and fails on the
 * first require that does not resolve or symbol that is not exported. That test
 * is the thing that makes this honest, not this script.
 *
 * -----------------------------------------------------------------------------
 * THE ONE TRANSFORM THIS SCRIPT DOES BEYOND TRANSPILING
 *
 * The service builds with `tsc && tsc-alias`. tsc-alias rewrites the `@/…`
 * paths to relative ones, so the live dist contains `require("../models/User")`
 * and never `require("@/models/User")` - there is no runtime alias resolver in
 * the running process. This script does the same rewrite, from each output
 * file's own position in the tree. Getting that wrong is a module that throws
 * MODULE_NOT_FOUND the first time the route is hit, which is why the loader
 * test checks every specifier rather than trusting the arithmetic here.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HERE = __dirname;
const REPO = path.resolve(HERE, "..", "..", "..");
const OUT = path.join(HERE, "install");

/* Where the C12 TypeScript lives. A default-api checkout carrying this lane's
   commit; MCM_API_SRC overrides for anybody whose worktree is elsewhere. */
const API_CANDIDATES = [
    process.env.MCM_API_SRC,
    "/tmp/claude-0/-home-ucaas-mycountrymobile-web/c51856cb-f6b6-4531-abb6-f0a66a42ff3e/scratchpad/c12dep/default-api",
    "/home/ucaas/UCAAS/mcm-repos/default-api",
].filter(Boolean);

const API = API_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "src", "lib", "c12", "mount.ts")));
if (!API) {
    console.error("REFUSED: no default-api checkout carrying src/lib/c12/mount.ts. Set MCM_API_SRC.");
    process.exit(2);
}

let esbuild;
try {
    esbuild = require(path.join(REPO, "node_modules", "esbuild"));
} catch (error) {
    console.error(`REFUSED: esbuild not available (${error && error.message}).`);
    process.exit(2);
}

/* Every file C12 installs. Each is NEW on the live host: nothing here overwrites
   anything the service already has, which is what lets the installer refuse any
   collision outright instead of having to merge one. */
const MODULES = [
    "lib/c12/auditRules",
    "lib/c12/auditSeam",
    "lib/c12/callerIdName",
    "lib/c12/contactCentreLicences",
    "lib/c12/defaultOffice",
    "lib/c12/extensionPool",
    "lib/c12/managerLine",
    "lib/c12/mount",
    "lib/c12/refusalStatus",
    "lib/c12/roomOperators",
    "constants/c12Permissions",
    "controllers/C12StructureController",
    "middlewares/C12MembershipGuards",
    "routers/c12Route",
    "routers/c12UserRoute",
    "services/C12CompanyService",
    "services/C12ExtensionService",
    "services/C12ManagerService",
    "services/C12MembershipService",
];

/** `@/models/User` seen from `services/X.js` becomes `../models/User`. */
function aliasToRelative(specifier, fromDistPath) {
    const target = specifier.slice(2); // drop the "@/"
    let rel = path.relative(path.dirname(fromDistPath), target).split(path.sep).join("/");
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return rel;
}

/* Only inside require("…"), so a "@/" that happens to be in a comment or a
   string is left alone. esbuild has already turned every import into one. */
function rewriteAliases(code, distPath) {
    return code.replace(/require\((["'])(@\/[^"']+)\1\)/g, (whole, quote, specifier) =>
        `require(${quote}${aliasToRelative(specifier, distPath)}${quote})`);
}

fs.rmSync(OUT, { recursive: true, force: true });

const manifest = [];
for (const mod of MODULES) {
    const source = path.join(API, "src", `${mod}.ts`);
    if (!fs.existsSync(source)) {
        console.error(`REFUSED: ${source} is missing.`);
        process.exit(2);
    }
    const distPath = `${mod}.js`;
    const result = esbuild.transformSync(fs.readFileSync(source, "utf8"), {
        loader: "ts",
        format: "cjs",
        platform: "node",
        /* 181 runs node v22.23.2 (read there, 21 Sep 2026). The live dist is
           tsc output at a lower target, so this only ever emits plainer code
           than node there accepts, never newer. */
        target: "node18",
        sourcefile: source,
    });
    if (result.warnings && result.warnings.length) {
        result.warnings.forEach((warning) => console.error(`warning: ${warning.text}`));
    }
    const code = rewriteAliases(result.code, distPath);
    if (/require\((["'])@\//.test(code)) {
        console.error(`REFUSED: ${distPath} still has an unrewritten @/ require.`);
        process.exit(2);
    }
    const target = path.join(OUT, distPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code);
    manifest.push({ path: distPath, md5: crypto.createHash("md5").update(code).digest("hex") });
}

manifest.sort((a, b) => a.path.localeCompare(b.path));
fs.writeFileSync(
    path.join(OUT, "MANIFEST.json"),
    `${JSON.stringify({ built_from: "src/**.ts by esbuild, per file, no bundling", files: manifest }, null, 2)}\n`,
);

console.log(`built ${manifest.length} files into ${path.relative(REPO, OUT)}`);
