/* Every module this package touches, loaded inside a replica of the live tree.
 *
 * WHY THIS EXISTS. `node --check` proves a file PARSES. It does not prove that
 * `require("../services/QueueDutyScopeService")` resolves to anything, and it
 * does not prove that the symbol the caller reaches for is exported. Both of
 * those fail at MODULE LOAD, which on 181 means the API does not come up and
 * the only evidence is in the process log. The esbuild output for the new
 * service carried exactly that defect before it was fixed: tsc leaves the
 * `@/models/QueueModel` alias in the emit, and nothing in the deployed dist
 * resolves it.
 *
 * WHAT IT CHECKS, against the REAL live bytes pulled off 104.194.8.181:
 *   1  every require(...) in every patched or installed file resolves to a
 *      file that exists in the replica
 *   2  every symbol read off one of those requires is exported by the live
 *      file it resolves to
 *   3  the dependency-free modules actually load, and export what the callers
 *      reach for
 *   4  the new service loads with the live QueueModel stubbed, and its own
 *      statics are callable
 * and each of 1-3 carries a control that proves the same check can fail.
 *
 * Run: node module-load-and-symbols.cjs <lifecycle-work-dir>
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const Module = require("module");

/* Resolved, because require() needs an absolute path: a relative one used to
   make every load fail and read as 15 product defects. */
const work = process.argv[2] ? path.resolve(process.argv[2]) : "";
if (!work) { console.error("usage: node module-load-and-symbols.cjs <work-dir>"); process.exit(2); }

const PKG = path.resolve(__dirname, "..");
const LIVE = path.join(PKG, "live-bytes", "default-api", "dist");

let pass = 0, fail = 0;
const check = (label, want, got) => {
    if (JSON.stringify(want) === JSON.stringify(got)) { pass += 1; console.log("    PASS  " + label); }
    else { fail += 1; console.log("    FAIL  " + label + "  expected " + JSON.stringify(want) + ", got " + JSON.stringify(got)); }
};

/* ---- build ONE replica with every default-api patcher applied ---------- */
const root = path.join(work, "replica", "default-api", "dist");
fs.rmSync(path.join(work, "replica"), { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });
fs.cpSync(LIVE, root, { recursive: true });

/* The live API is CommonJS. This repository is "type":"module", so a .js file
   loaded from a replica sitting inside it would be read as an ES module and
   every dist file would fail with "exports is not defined". Say what the real
   package says, so the replica behaves like 181 wherever it is built. */
fs.writeFileSync(path.join(work, "replica", "default-api", "package.json"), JSON.stringify({ type: "commonjs" }, null, 2) + "\n");

const ORDER = [
    "apply-workday-permission-keys.sh",
    "apply-queue-duty-scope-service.sh",
    "apply-admin-office-scope.sh",
    "apply-workday-permission-guard.sh",
    "apply-audit-record-rejections.sh",
    "apply-auth-monitor-claims.sh",
    "apply-auth-logout-self-only.sh",
    "apply-call-queue-duty-route.sh",
];
console.log("\n  building a replica with the whole default-api chain applied, in deploy order");
for (const s of ORDER) {
    let rc = 0;
    try { execFileSync("bash", [path.join(PKG, s), "--apply", "--root", root], { stdio: "pipe" }); }
    catch (error) { rc = error.status === undefined ? 1 : error.status; }
    check("apply " + s, 0, rc);
}

const TOUCHED = [
    "constants/workdayPermissions.js",
    "services/QueueDutyScopeService.js",
    "helpers/adminScope.js",
    "middlewares/WorkdayPermissionGuard.js",
    "middlewares/AuditTrail.js",
    "controllers/AuthController.js",
    "routers/callQueueRoute.js",
];

/* ---- 1 · every require resolves ---------------------------------------- */
console.log("\n  1  every require path in a patched file resolves inside the replica");
const REQ = /require\(\s*"((?:\.\.?\/)[^"]+)"\s*\)/g;
const resolveRel = (from, spec) => {
    const base = path.resolve(path.dirname(path.join(root, from)), spec);
    for (const candidate of [base, base + ".js", path.join(base, "index.js")]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    return null;
};
/* live-bytes mirrors only the files this package edits or reaches for, not the
   whole 400-file dist, so "does it resolve here" would flag every pre-existing
   require to a file nobody needed to copy. The question that matters is
   different and sharper: the patch must ADD requires that resolve, and must
   not touch, drop or rename a single one that was already there and was
   already resolving on 181. */
const requiresIn = (text) => [...text.matchAll(REQ)].map((m) => m[1]);
const before = {}, after = {};
let requireCount = 0;
for (const rel of TOUCHED) {
    const liveFile = path.join(LIVE, rel);
    before[rel] = fs.existsSync(liveFile) ? requiresIn(fs.readFileSync(liveFile, "utf8")) : [];
    after[rel] = requiresIn(fs.readFileSync(path.join(root, rel), "utf8"));
    requireCount += after[rel].length;
}
console.log("      " + requireCount + " relative requires read across " + TOUCHED.length + " files");
const lost = [];
const added = [];
for (const rel of TOUCHED) {
    for (const spec of before[rel]) if (!after[rel].includes(spec)) lost.push(rel + " lost " + spec);
    for (const spec of after[rel]) if (!before[rel].includes(spec)) added.push([rel, spec]);
}
check("the patch drops or renames no existing require", [], lost);
console.log("      requires ADDED by this package: " + added.map(([r, s]) => path.basename(r) + " -> " + s).join(", "));
check("every require the patch ADDS resolves in the replica", [],
    added.filter(([rel, spec]) => !resolveRel(rel, spec)).map(([rel, spec]) => rel + " -> " + spec));
check("CONTROL: a require that cannot resolve is seen", null, resolveRel(TOUCHED[0], "../services/NoSuchServiceZZ"));

/* The requires this package ADDS, named one by one so a silent rename shows. */
const ADDED_REQUIRES = [
    ["middlewares/WorkdayPermissionGuard.js", "../services/QueueDutyScopeService"],
    ["middlewares/WorkdayPermissionGuard.js", "../services/AdminScopeService"],
    ["services/QueueDutyScopeService.js", "../models/QueueModel"],
    ["controllers/AuthController.js", "../services/QueueDutyScopeService"],
];
for (const [from, spec] of ADDED_REQUIRES) {
    check("added require resolves: " + from + " -> " + spec, true, !!resolveRel(from, spec));
}
check("no @/ path alias survived anywhere", [],
    TOUCHED.filter((rel) => /require\(\s*"@\//.test(fs.readFileSync(path.join(root, rel), "utf8"))));

/* ---- 2 · every symbol reached for is exported by the live target -------- */
console.log("\n  2  every symbol read off a require is exported by the file it resolves to");
/* `X_1.default.foo(` / `X_1.NAME` where X_1 = require("..."). Reading the
   live target's own text, because that is what is deployed. */
/* Three emit shapes appear in this dist: tsc's `exports.NAME =`, esbuild's
   `__export(x, { NAME: () => ... })`, and a plain `module.exports = NAME`.
   A reader that knows only the first would call an esbuild module's `default`
   missing when it is there - which is a false alarm, and false alarms are how
   a test gets ignored. */
function exportsOf(file) {
    const text = fs.readFileSync(file, "utf8");
    const named = new Set([...text.matchAll(/exports\.([A-Za-z_$][\w$]*)\s*=/g)].map((m) => m[1]));
    for (const block of text.matchAll(/__export\([^,]+,\s*\{([\s\S]*?)\}\s*\)/g)) {
        for (const m of block[1].matchAll(/([A-Za-z_$][\w$]*)\s*:/g)) named.add(m[1]);
    }
    for (const m of text.matchAll(/^\s*(?:class|function)\s+([A-Za-z_$][\w$]*)/gm)) named.add(m[1]);
    return named;
}
const REACHES = [
    ["middlewares/WorkdayPermissionGuard.js", "../services/QueueDutyScopeService", ["default"]],
    ["middlewares/WorkdayPermissionGuard.js", "../services/AdminScopeService", ["default"]],
    ["middlewares/WorkdayPermissionGuard.js", "../helpers/permissionTree", ["permissionMode", "applyMode", "readPermission"]],
    ["middlewares/WorkdayPermissionGuard.js", "../constants/workdayPermissions",
        ["isWorkdayKey", "workdayTreePath", "readDutyLock", "resolveWorkdayPermission",
            "isSupervisorRole", "resolveSupervisorDutySwitch"]],
    ["services/QueueDutyScopeService.js", "../models/QueueModel", ["default"]],
];
const missingSymbols = [];
for (const [from, spec, symbols] of REACHES) {
    const target = resolveRel(from, spec);
    if (!target) { missingSymbols.push(from + " -> " + spec + " (unresolved)"); continue; }
    const have = exportsOf(target);
    for (const s of symbols) if (!have.has(s)) missingSymbols.push(spec + " does not export " + s);
}
check("every symbol reached for is exported", [], missingSymbols);
check("CONTROL: a symbol that is not exported is seen", false,
    exportsOf(path.join(root, "constants/workdayPermissions.js")).has("noSuchExportZZ"));
check("CONTROL: the same reader finds a symbol that IS there", true,
    exportsOf(path.join(root, "constants/workdayPermissions.js")).has("resolveSupervisorDutySwitch"));

/* ---- 3 · the dependency-free modules really load ------------------------ */
console.log("\n  3  the modules with no external dependency load for real");
const loadFresh = (rel) => {
    const f = path.join(root, rel);
    delete require.cache[require.resolve(f)];
    return require(f);
};
let wp = null, as = null;
try { wp = loadFresh("constants/workdayPermissions.js"); } catch (e) { console.log("      " + e.message); }
try { as = loadFresh("helpers/adminScope.js"); } catch (e) { console.log("      " + e.message); }
check("constants/workdayPermissions.js loads", true, !!wp);
check("helpers/adminScope.js loads", true, !!as);
for (const s of ["isSupervisorRole", "resolveSupervisorDutySwitch", "readQueueDutySwitch",
    "readSupervisorDutySwitch", "readDutyPolicyFlag", "QUEUE_DUTY_SWITCH_KEY", "readDutyLock"]) {
    check("workdayPermissions exports " + s, true, wp ? wp[s] !== undefined : false);
}
for (const s of ["ALL_OFFICES_TOKEN", "GROUP_IDENTITY_KEYS", "GROUP_IDENTITY_FIELDS", "normaliseAdminScope"]) {
    check("adminScope exports " + s, true, as ? as[s] !== undefined : false);
}
check("CONTROL: a symbol nobody exports is undefined", true, wp ? wp.noSuchExportZZ === undefined : false);

/* ---- 4 · the new service loads against the live QueueModel's shape ------ */
console.log("\n  4  QueueDutyScopeService loads and its statics are callable");
/* The live QueueModel pulls in mongoose and a database connection, which is
   not available offline. Its require is intercepted so the SERVICE's own code
   is exercised; the require PATH was already proven to resolve in step 1 and
   its `default` export in step 2. */
const realResolve = Module._resolveFilename;
const stubPath = path.join(work, "replica", "QueueModelStub.cjs");
/* The stub mirrors the LIVE QueueModel.js export shape exactly: tsc output
   with __esModule true and the model on `default`. Get that wrong and
   esbuild's __toESM wrapper hands back the whole module as `default`, which
   is precisely the failure this test is here to catch. */
fs.writeFileSync(stubPath,
    'Object.defineProperty(exports, "__esModule", { value: true });\n' +
    "const chain = (rows) => ({ select: () => ({ lean: async () => rows }) });\n" +
    "exports.default = {\n" +
    "  find: () => chain([{ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', manager: { user_uuid: 'u1' }, members: [] }]),\n" +
    "  findOne: () => chain({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', settings: { supervisors_may_change_duty: true } }),\n" +
    "};\n");
Module._resolveFilename = function (request, parent, ...rest) {
    if (request.endsWith("models/QueueModel")) return stubPath;
    return realResolve.call(this, request, parent, ...rest);
};
let svc = null, loadError = null;
try { svc = loadFresh("services/QueueDutyScopeService.js").default; }
catch (error) { loadError = error && error.message; }
Module._resolveFilename = realResolve;

check("the service loads", true, !!svc);
if (loadError) console.log("      " + loadError);
if (svc) {
    for (const s of ["queuesOf", "watchableQueuesOf", "reachFor", "isWatcher"]) {
        check("it exposes " + s, "function", typeof svc[s]);
    }
    (async () => {
        const good = "a".repeat(24);
        check("a blank company reaches nothing", [], await svc.queuesOf("", "u1"));
        check("a blank user reaches nothing", [], await svc.queuesOf("c1", ""));
        const bad = await svc.reachFor({ company_uuid: "c1", uuid: "u1" }, "not-a-queue-id", "u2");
        check("a malformed contact-centre id is refused 422", 422, bad.status);
        check("  with a reason, not a guess", "bad_queue_id", bad.reason);
        const okReach = await svc.reachFor({ company_uuid: "c1", uuid: "u1" }, good, "u1");
        check("a caller who is in the queue reaches it", true, okReach.ok);
        check("  and gets that queue's own settings back", true,
            !!(okReach.queueSettings && okReach.queueSettings.supervisors_may_change_duty === true));
        check("the manager of a queue is a watcher", true, svc.isWatcher({ manager: { user_uuid: "u1" } }, "u1"));
        check("an ordinary member is NOT a watcher", false,
            svc.isWatcher({ manager: { user_uuid: "zz" }, members: [{ user_uuid: "u1" }] }, "u1"));
        check("a member marked supervisor IS a watcher", true,
            svc.isWatcher({ manager: null, members: [{ user_uuid: "u1", role: "supervisor" }] }, "u1"));
        check("the legacy JSON-string shape is read", true,
            svc.isWatcher({ manager: JSON.stringify({ user_uuid: "u1" }) }, "u1"));

        console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
        process.exit(fail === 0 ? 0 : 1);
    })();
} else {
    console.log("\n  checks passed: " + pass + "    checks failed: " + fail);
    process.exit(1);
}
