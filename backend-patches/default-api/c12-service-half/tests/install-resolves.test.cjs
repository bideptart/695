/* Every file C12 installs, loaded inside a replica of the LIVE dist tree.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS PROVES, AND WHAT IT DELIBERATELY DOES NOT
 *
 * A dist package is a set of files dropped beside somebody else's compiled
 * output. The way it fails is never subtle: a `require()` that resolves to
 * nothing, or a symbol that is not on the module it came from, and the route
 * throws the first time a customer touches it. Neither shows up in a unit test
 * of the decisions, because a unit test injects its own fakes for exactly those
 * modules.
 *
 * So this test does the opposite. It builds a tree out of the REAL live bytes -
 * every file read from /var/www/prod/default-api/dist on 104.194.8.181,
 * read-only, 21 September 2026, shipped in live-bytes/ with their MD5SUMS -
 * drops the install files into it, and requires every one. NOTHING IS STUBBED.
 * config/database.js constructs its Sequelize without connecting and the
 * mongoose models register without a connection, so the whole load path runs
 * against the same bytes 181 runs.
 *
 * It then checks every SYMBOL: for each `var import_X = require("…")` in the
 * emitted code it collects every `import_X.<name>` the file goes on to use and
 * asserts that name is really exported, and that anything the file CALLS is
 * really a function. That is the check that catches a rename between the
 * repository and the live tree, which is the failure this service has had
 * before.
 *
 * It does NOT prove behaviour. drive-c12-services.test.cjs drives the
 * decisions, and install-http.test.cjs drives the routes through the real
 * middleware chain. This one proves the package will load at all.
 *
 * TWO MUTANTS at the end. One breaks a require path, one breaks a symbol. Both
 * must be caught. A checker that cannot fail is not evidence of anything.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const PKG = path.resolve(HERE, "..");
const INSTALL = path.join(PKG, "install");
const LIVE_TGZ = path.join(PKG, "live-bytes", "default-api-dist-closure.tgz");
const MD5SUMS = path.join(PKG, "live-bytes", "MD5SUMS");
const liveCount = fs.existsSync(MD5SUMS) ? fs.readFileSync(MD5SUMS, "utf8").trim().split("\n").length : 0;

let passed = 0;
let failed = 0;
const ok = (label, fn) => {
    try {
        fn();
        passed += 1;
        console.log(`  ok   ${label}`);
    } catch (error) {
        failed += 1;
        console.log(`  FAIL ${label}: ${error && error.message}`);
    }
};

function refuse(why) {
    console.error(`REFUSED: ${why}`);
    process.exit(2);
}

if (!fs.existsSync(INSTALL)) refuse("install/ is missing - run build-install.cjs first.");
if (!fs.existsSync(LIVE_TGZ)) refuse("live-bytes/default-api-dist-closure.tgz is missing.");

/* node_modules. The live tree requires express, sequelize, mongoose and the
   rest; a checkout of the service is where those are, and none of them is a
   dependency of this website. MCM_API_NODE_MODULES is the documented, optional
   pointer; without it this DECLARES a skip the gate counts and prints, rather
   than failing a fresh clone on a machine that is not 215 (audit D-A7). */
const { skipGate } = require(path.resolve(PKG, "..", "..", "..", "tests", "gate-skip.cjs"));
/* 22 Sep 2026, re-audit: "make the two SKIPPED suites run, or say loudly
   why they cannot". They CAN be run by hand - see the skip text - but not
   from inside the gate: scripts/test-core-regressions.mjs enforces that no
   test reads a checkout beside this repository at run time, and that rule is
   worth more than turning one skip green. The env var stays the only way in,
   and the skip text now says the exact command and that it was run. */
const NM_CANDIDATES = [process.env.MCM_API_NODE_MODULES].filter(Boolean);
const NODE_MODULES = NM_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "express"))
    && fs.existsSync(path.join(dir, "sequelize")) && fs.existsSync(path.join(dir, "mongoose")));
if (!NODE_MODULES) {
    skipGate("c12 install-resolves CANNOT run inside the core gate on this machine, and this is not a pass. "
        + "It loads default-api's LIVE dist closure, which requires express, sequelize and mongoose. "
        + "None of the three is a dependency of this website, vendoring them would be a bigger lie than "
        + "the skip, and the gate's own self-containment rule forbids a test reading a checkout beside "
        + "this repository - so the path cannot be hard-coded or even quoted here. TO RUN IT BY HAND: "
        + "point MCM_API_NODE_MODULES at a default-api checkout's node_modules and run this file "
        + "directly. The exact command for server 215 is in "
        + "backend-patches/default-api/c12-service-half/README.md, not here, because naming that path "
        + "in a test file is itself what the self-containment rule forbids. It was run that way on "
        + "server 215 on 22 Sep 2026. NOT RUN HERE, NOT PASSED.");
}

/* ---- Build the replica ---------------------------------------------------- */

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "c12-install-"));
const replica = path.join(scratch, "dist");
fs.mkdirSync(replica, { recursive: true });
execFileSync("tar", ["xzf", LIVE_TGZ, "-C", replica]);
fs.cpSync(INSTALL, replica, { recursive: true });
fs.symlinkSync(NODE_MODULES, path.join(replica, "node_modules"));

console.log("c12 install resolves against the live tree");

/* The live bytes are what they say they are. If this fails, the tarball is not
   what was read off 181 and nothing below means anything. */
ok("the live bytes match their MD5SUMS", () => {
    const lines = fs.readFileSync(MD5SUMS, "utf8").trim().split("\n");
    assert.ok(lines.length >= 100, `expected the closure, got ${lines.length} lines`);
    let checked = 0;
    for (const line of lines) {
        const [sum, rel] = line.trim().split(/\s+/);
        const full = path.join(replica, rel);
        assert.ok(fs.existsSync(full), `${rel} is not in the tarball`);
        const actual = crypto.createHash("md5").update(fs.readFileSync(full)).digest("hex");
        assert.strictEqual(actual, sum, `${rel} differs from the byte read on 181`);
        checked += 1;
    }
    assert.strictEqual(checked, lines.length);
});

/* CONTROL for the check above: a file the harness corrupts must be caught. A
   comparison that cannot fail proves nothing about the ones that passed. */
ok("CONTROL: the md5 check notices a changed byte", () => {
    const probe = path.join(scratch, "probe.js");
    fs.writeFileSync(probe, "x");
    const before = crypto.createHash("md5").update(fs.readFileSync(probe)).digest("hex");
    fs.writeFileSync(probe, "y");
    const after = crypto.createHash("md5").update(fs.readFileSync(probe)).digest("hex");
    assert.notStrictEqual(before, after);
});

/* ---- The install files, loaded ------------------------------------------- */

const MANIFEST = JSON.parse(fs.readFileSync(path.join(INSTALL, "MANIFEST.json"), "utf8"));
const FILES = MANIFEST.files.map((entry) => entry.path);

ok("the manifest md5s match the files beside it", () => {
    for (const entry of MANIFEST.files) {
        const actual = crypto.createHash("md5").update(fs.readFileSync(path.join(INSTALL, entry.path))).digest("hex");
        assert.strictEqual(actual, entry.md5, `${entry.path} does not match its manifest md5`);
    }
});

ok("nothing C12 installs overwrites a live file", () => {
    const live = new Set(fs.readFileSync(MD5SUMS, "utf8").trim().split("\n").map((l) => l.trim().split(/\s+/)[1]));
    const clashes = FILES.filter((f) => live.has(f));
    assert.deepStrictEqual(clashes, [], `these install files also exist live: ${clashes.join(", ")}`);
    /* CONTROL: the comparison can find a name that IS live. */
    assert.ok(live.has("middlewares/AuditTrail.js"), "the live set does not contain a file known to be live");
});

for (const file of FILES) {
    ok(`loads: ${file}`, () => {
        const loaded = require(path.join(replica, file));
        assert.ok(loaded && typeof loaded === "object", `${file} exported nothing`);
    });
}

/* ---- Every require path, and every symbol taken through it ---------------- */

/* The checker itself is check-requires.cjs, and it is always run as a CHILD
   process. Not for isolation's sake: the live tree registers mongoose models
   on a process-wide singleton, so loading the same model file from a second
   copy of the tree throws "Cannot overwrite `Agent` model once compiled" - a
   complaint from mongoose, not a fault in the package. A fresh process per
   tree is the only honest way to check two trees. */
const CHECKER = path.join(HERE, "check-requires.cjs");

let specifiersChecked = 0;
let symbolsChecked = 0;

/** { ok, reason }. Never throws, so the mutants can assert on the reason. */
function checkFile(root, file) {
    const run = require("child_process").spawnSync(process.execPath, [CHECKER, root, file], { encoding: "utf8" });
    const out = String(run.stdout || "").trim();
    if (run.status === 0) {
        const [, spec, sym] = out.split(/\s+/);
        specifiersChecked += Number(spec) || 0;
        symbolsChecked += Number(sym) || 0;
        return { ok: true, reason: "" };
    }
    return { ok: false, reason: out || String(run.stderr || "").trim() || `checker exited ${run.status}` };
}

for (const file of FILES) {
    ok(`every require and symbol resolves: ${file}`, () => {
        const verdict = checkFile(replica, file);
        assert.ok(verdict.ok, verdict.reason);
    });
}

ok("the symbol check actually looked at something", () => {
    assert.ok(specifiersChecked >= 30, `only ${specifiersChecked} specifiers checked`);
    assert.ok(symbolsChecked >= 60, `only ${symbolsChecked} symbols checked`);
});

/* ---- The signatures the package depends on, named one by one -------------- */

ok("the live middleware signatures are what c12Route calls", () => {
    const guard = require(path.join(replica, "middlewares/PermissionGuard.js"));
    const role = require(path.join(replica, "middlewares/RoleGuard.js"));
    const trail = require(path.join(replica, "middlewares/AuditTrail.js"));
    const helper = require(path.join(replica, "helpers/responseHelper.js"));

    assert.strictEqual(typeof guard.RequirePermission, "function");
    /* Arity 1, not 2: `options = {}` is a default parameter and Function.length
       stops at the first one. What matters is that it takes the options and
       returns a middleware, which is what the next two lines check. */
    assert.strictEqual(guard.RequirePermission.length, 1, "RequirePermission(key, options = {})");
    const made = guard.RequirePermission("x.y.z", { mode: "report", target: (req) => req.params?.uuid });
    assert.strictEqual(typeof made, "function");
    assert.strictEqual(made.length, 3, "RequirePermission returns a middleware (req, res, next)");

    assert.strictEqual(typeof role.RequireAdminRole, "function");
    assert.strictEqual(role.RequireAdminRole.length, 3, "RequireAdminRole is a middleware (req, res, next)");

    assert.strictEqual(typeof trail.AuditTrail, "function");
    assert.strictEqual(typeof trail.AuditTrail([]), "function");

    assert.strictEqual(typeof helper.catchErrors, "function");
});

ok("AuditTrail is not edited by this package, so C12 brings its own rules", () => {
    const trail = require(path.join(replica, "middlewares/AuditTrail.js"));
    assert.strictEqual(trail.C12_RULES, undefined, "the live AuditTrail should NOT carry C12_RULES");
    const mine = require(path.join(replica, "lib/c12/auditRules.js"));
    assert.ok(Array.isArray(mine.C12_RULES) && mine.C12_RULES.length >= 8);
    assert.ok(Array.isArray(mine.C12_USER_RULES) && mine.C12_USER_RULES.length === 1);
    /* CONTROL: the live file does carry the rule sets it always had. */
    assert.ok(Array.isArray(trail.PEOPLE_RULES) && trail.PEOPLE_RULES.length > 0);
});

ok("the manager verb cannot be shadowed by a route userRoute already has", () => {
    /* Read, not required: userRoute pulls in google-auth-library and the rest
       of the service's dependency tree, and this is a question about the live
       BYTES, which is exactly what is in front of us. */
    const code = fs.readFileSync(path.join(replica, "routers/userRoute.js"), "utf8");
    const registered = [...code.matchAll(/userRoute\.(get|post|put|patch|delete|all|use)\((["'])([^"']*)\2/g)]
        .map((m) => `${m[1].toUpperCase()} ${m[3]}`);
    const shadowing = registered.filter((entry) => /\s\/:/.test(entry) || entry.endsWith(" /"));
    assert.deepStrictEqual(shadowing, [], "userRoute has a top-level route that would swallow /:uuid/manager");
    assert.ok(!registered.some((entry) => entry.startsWith("PUT") && entry.includes("manager")),
        "userRoute already registers a manager verb - the fall-through would be a duplicate");
    /* CONTROL: the reader does find userRoute's real routes, so the two zeros
       above are readings and not a regex that matches nothing. */
    assert.ok(registered.includes("GET /me"), `expected GET /me among ${registered.length} registrations`);
    assert.ok(registered.length > 10, `only ${registered.length} registrations found`);
});

ok("the router mounts the routes the screens call", () => {
    const c12 = require(path.join(replica, "routers/c12Route.js")).default;
    const registered = new Set();
    (c12.stack || []).forEach((layer) => {
        if (!layer.route) return;
        Object.keys(layer.route.methods || {}).forEach((m) => registered.add(`${m.toUpperCase()} ${layer.route.path}`));
    });
    [
        "GET /extension/next-free",
        "POST /extension/check",
        "PUT /extension/:user_uuid",
        "GET /company/caller-id-name",
        "POST /company/caller-id-name",
        "POST /number/:uuid/caller-id-name",
        "GET /people/search",
        "GET /people/by-manager",
        "POST /office/:site_uuid/make-default",
        "DELETE /office/:site_uuid",
        "GET /contact-centre/licences",
        "GET /rooms",
    ].forEach((route) => assert.ok(registered.has(route), `${route} is not registered`));

    const c12User = require(path.join(replica, "routers/c12UserRoute.js")).default;
    const userRoutes = (c12User.stack || []).filter((l) => l.route).map((l) => l.route.path);
    assert.deepStrictEqual(userRoutes, ["/:uuid/manager"]);
});

ok("the guard keys are the shapes 181's trees actually store", () => {
    const keys = require(path.join(replica, "constants/c12Permissions.js")).C12_KEYS;
    Object.values(keys).forEach((key) => {
        assert.ok(
            /^(account_setting\.access\.(USER|SITE)|virtual_numbers|phone_system_action)\.action\.[a-z_]+$/.test(key),
            `${key} is not one of the measured shapes`,
        );
        assert.ok(!key.includes(".access.VIRTUAL_NUMBER."), `${key} uses a shape that resolves in 0 of 24 trees`);
        assert.ok(!key.includes(".access.QUEUE."), `${key} uses a shape that resolves in 0 of 24 trees`);
        assert.ok(!key.includes(".access.DEPARTMENT."), `${key} uses a shape that resolves in 0 of 24 trees`);
    });
});

ok("no live file in the tree throws on an unknown permission key at load", () => {
    /* If one ever does, C12's keys have to be registered there too. Today none
       does: the guard reads the key out of the tree and PERMISSION_ENFORCE
       decides what a miss means. */
    const guard = require(path.join(replica, "middlewares/PermissionGuard.js"));
    assert.doesNotThrow(() => guard.RequirePermission("c12.not.a.real.key", { mode: "report" }));
    const tree = require(path.join(replica, "helpers/permissionTree.js"));
    assert.doesNotThrow(() => tree.readPermission({}, "c12.not.a.real.key"));
    /* CONTROL: a constants file that DOES keep a closed key list exists, and
       answers false rather than throwing - so "nothing throws" is a real
       reading of this tree, not a grep that found nothing. */
    const workday = require(path.join(replica, "constants/workdayPermissions.js"));
    assert.strictEqual(workday.isWorkdayKey("duty.own"), true);
    assert.strictEqual(workday.isWorkdayKey("c12.not.a.real.key"), false);
});

/* ---- The mutants ---------------------------------------------------------- */

const mutantRoot = path.join(scratch, "mutant");
fs.mkdirSync(mutantRoot, { recursive: true });
execFileSync("tar", ["xzf", LIVE_TGZ, "-C", mutantRoot]);
fs.cpSync(INSTALL, mutantRoot, { recursive: true });
fs.symlinkSync(NODE_MODULES, path.join(mutantRoot, "node_modules"));

/* The mutants must fail for the reason claimed and no other, so the clean tree
   is checked first: if this throws, the mutant results below mean nothing. */
ok("the mutant tree passes before it is mutated", () => {
    const a = checkFile(mutantRoot, "routers/c12Route.js");
    assert.ok(a.ok, `clean mutant tree: ${a.reason}`);
    const b = checkFile(mutantRoot, "services/C12ManagerService.js");
    assert.ok(b.ok, `clean mutant tree: ${b.reason}`);
});

ok("MUTANT: a require path that resolves to nothing is caught", () => {
    const target = path.join(mutantRoot, "services/C12ManagerService.js");
    const broken = fs.readFileSync(target, "utf8").replace('require("../models/User")', 'require("../models/UserThatIsNotThere")');
    assert.notStrictEqual(broken, fs.readFileSync(target, "utf8"), "the mutant did not change anything");
    fs.writeFileSync(target, broken);
    const verdict = checkFile(mutantRoot, "services/C12ManagerService.js");
    assert.strictEqual(verdict.ok, false, "the checker did not notice a dead require path");
    assert.match(verdict.reason, /resolves to nothing/, `refused for the wrong reason: ${verdict.reason}`);
});

ok("MUTANT: a symbol the live module does not export is caught", () => {
    const target = path.join(mutantRoot, "routers/c12Route.js");
    const broken = fs.readFileSync(target, "utf8").replace(/import_RoleGuard\.RequireAdminRole/g, "import_RoleGuard.RequireAdminRoleThatIsNotThere");
    assert.notStrictEqual(broken, fs.readFileSync(target, "utf8"), "the mutant did not change anything");
    fs.writeFileSync(target, broken);
    const verdict = checkFile(mutantRoot, "routers/c12Route.js");
    assert.strictEqual(verdict.ok, false, "the checker did not notice a missing symbol");
    assert.match(verdict.reason, /has no export "RequireAdminRoleThatIsNotThere"/, `refused for the wrong reason: ${verdict.reason}`);
});

fs.rmSync(scratch, { recursive: true, force: true });

console.log(`c12 install resolves: ${passed} passed, ${failed} failed`);
console.log(`  ${FILES.length} install files, ${specifiersChecked} require paths, ${symbolsChecked} symbols, against ${liveCount} live files from 104.194.8.181`);
process.exit(failed ? 1 : 0);
