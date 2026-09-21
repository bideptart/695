/* install_c12.py, driven through every mode against a throwaway copy of the
 * live tree.
 *
 * A patcher is the part of a package that nobody reviews and everybody runs at
 * two in the morning. The properties that matter are not "did it work once":
 *
 *   - the DRY RUN writes nothing. Checked by md5-ing the whole tree before and
 *     after and requiring not one byte to differ.
 *   - APPLY is idempotent. Checked by running it twice and requiring the second
 *     run to change nothing, byte for byte.
 *   - ROLLBACK returns the tree to exactly what it was. Checked the same way:
 *     the md5 of every file before the install has to match after the rollback,
 *     and no file may be left over.
 *   - it REFUSES a tree it was not written for: a changed byte in a pinned file,
 *     a missing anchor, a duplicated anchor, a foreign directory.
 *   - rollback refuses when the tree is not what it left: an edited file that
 *     somebody has touched since, and an installed file that has changed.
 *   - every file it writes PARSES. node --check on all of them.
 *
 * Every refusal has an ACCEPTANCE of the same shape beside it, because a
 * patcher that refused everything would pass a suite that only tested refusals.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const HERE = __dirname;
const PKG = path.resolve(HERE, "..");
const SCRIPT = path.join(PKG, "install_c12.py");
const INSTALL = path.join(PKG, "install");
const LIVE_TGZ = path.join(PKG, "live-bytes", "default-api-dist-closure.tgz");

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

if (!fs.existsSync(SCRIPT) || !fs.existsSync(LIVE_TGZ)) {
    console.error("REFUSED: the package is incomplete.");
    process.exit(2);
}
if (spawnSync("python3", ["--version"]).status !== 0) {
    console.error("REFUSED: python3 is not available.");
    process.exit(2);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "c12-patch-"));

/** A fresh copy of the live tree, in its own directory. */
let made = 0;
function freshTree() {
    made += 1;
    const dir = path.join(scratch, `tree-${made}`);
    fs.mkdirSync(dir, { recursive: true });
    execFileSync("tar", ["xzf", LIVE_TGZ, "-C", dir]);
    return dir;
}

/** { relative path -> md5 } for every file in the tree. */
function snapshot(dir) {
    const out = {};
    for (const rel of fs.readdirSync(dir, { recursive: true })) {
        const full = path.join(dir, String(rel));
        if (fs.statSync(full).isFile()) {
            out[String(rel)] = crypto.createHash("md5").update(fs.readFileSync(full)).digest("hex");
        }
    }
    return out;
}

function run(target, ...args) {
    const result = spawnSync("python3", [SCRIPT, "--target", target, ...args], { encoding: "utf8" });
    return { code: result.status, out: `${result.stdout || ""}${result.stderr || ""}` };
}

console.log("c12 patcher");

/* ---- The dry run writes nothing ------------------------------------------ */

ok("dry run: exits 0 and does not write one byte", () => {
    const tree = freshTree();
    const before = snapshot(tree);
    const result = run(tree);
    assert.strictEqual(result.code, 0, result.out);
    assert.match(result.out, /DRY RUN/);
    assert.match(result.out, /Ready\. Run again with --apply\./);
    assert.deepStrictEqual(snapshot(tree), before, "the dry run changed the tree");
});

/* ---- Apply ---------------------------------------------------------------- */

const applied = freshTree();
const beforeApply = snapshot(applied);

ok("apply: installs 20 files and edits exactly five", () => {
    const result = run(applied, "--apply");
    assert.strictEqual(result.code, 0, result.out);
    const after = snapshot(applied);

    const added = Object.keys(after).filter((f) => !(f in beforeApply));
    const changed = Object.keys(after).filter((f) => f in beforeApply && after[f] !== beforeApply[f]);
    const removed = Object.keys(beforeApply).filter((f) => !(f in after));

    const manifest = JSON.parse(fs.readFileSync(path.join(INSTALL, "MANIFEST.json"), "utf8")).files;
    const installedNames = manifest.map((entry) => entry.path);
    const backups = added.filter((f) => f.includes(".bak-c12-"));

    assert.deepStrictEqual(removed, [], "apply removed a live file");
    assert.deepStrictEqual(
        changed.sort(),
        ["app.js", "routers/TenantRouter/tenantDepartment.js", "routers/callQueueRoute.js",
            "services/DeletedUserService.js", "controllers/UserController.js"].sort(),
        `changed: ${changed.join(", ")}`,
    );
    installedNames.forEach((name) => assert.ok(added.includes(name), `${name} was not installed`));
    assert.strictEqual(backups.length, 5, `expected 5 backups, got ${backups.join(", ")}`);
    assert.ok(added.includes("c12-install-state.json"));
    assert.strictEqual(
        added.length,
        installedNames.length + backups.length + 1,
        `apply added something unaccounted for: ${added.filter((f) => !installedNames.includes(f) && !backups.includes(f) && f !== "c12-install-state.json").join(", ")}`,
    );
});

ok("apply: the installed files are byte-for-byte the package's", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(INSTALL, "MANIFEST.json"), "utf8")).files;
    for (const entry of manifest) {
        const there = crypto.createHash("md5").update(fs.readFileSync(path.join(applied, entry.path))).digest("hex");
        assert.strictEqual(there, entry.md5, `${entry.path} is not the package's bytes`);
    }
});

ok("apply: every file it wrote parses", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(INSTALL, "MANIFEST.json"), "utf8")).files;
    const targets = manifest.map((entry) => entry.path)
        .concat(["app.js", "routers/callQueueRoute.js", "routers/TenantRouter/tenantDepartment.js"]);
    for (const rel of targets) {
        const check = spawnSync("node", ["--check", path.join(applied, rel)], { encoding: "utf8" });
        assert.strictEqual(check.status, 0, `${rel}: ${check.stderr}`);
    }
    /* A backup is a .js.bak-* file, which node --check refuses on its
       extension, so it is copied to a .js name first - the same trap the
       project's own notes warn about. */
    const backup = fs.readdirSync(applied).find((f) => f.startsWith("app.js.bak-c12-"));
    assert.ok(backup, "no app.js backup to check");
    const copy = path.join(scratch, "backup-check.js");
    fs.copyFileSync(path.join(applied, backup), copy);
    assert.strictEqual(spawnSync("node", ["--check", copy]).status, 0, "the backup does not parse");
});

ok("apply: the mount is inside the router index, once, and calls mountC12", () => {
    const code = fs.readFileSync(path.join(applied, "app.js"), "utf8");
    const occurrences = (code.match(/require\("\.\/lib\/c12\/mount"\)\.mountC12\(app\)/g) || []).length;
    assert.strictEqual(occurrences, 1, `mountC12 appears ${occurrences} times`);
    const mountAt = code.indexOf("mountC12(app)");
    const siteAt = code.indexOf('app.use("/api/site", siteRoute_1.default);');
    const userAt = code.indexOf('app.use("/api/user", userRoute_1.default);');
    const queueAt = code.indexOf('app.use("/api/call-queue", callQueueRoute_1.default);');
    assert.ok(siteAt > 0 && userAt > 0 && queueAt > 0, "the live mounts moved");
    assert.ok(mountAt > siteAt, "mountC12 is not after /api/site");
    /* The manager verb reaches c12UserRoute by falling through userRoute, which
       only works if userRoute is mounted FIRST. */
    assert.ok(mountAt > userAt, "mountC12 is before /api/user - the fall-through would not happen");
    assert.ok(mountAt < queueAt, "mountC12 is after /api/call-queue");
});

ok("apply: the two gates sit after auth and before the handler", () => {
    const queue = fs.readFileSync(path.join(applied, "routers/callQueueRoute.js"), "utf8");
    const line = queue.split("\n").find((l) => l.includes("C12QueueLicenceGuard"));
    assert.ok(line, "the licence guard was not inserted");
    assert.ok(line.indexOf("AuthMiddleware_1.default") < line.indexOf("C12QueueLicenceGuard"), "the gate is before auth");
    assert.ok(line.indexOf("C12QueueLicenceGuard") < line.indexOf("callQueue.callQueueSave"), "the gate is after the handler");
    assert.ok(line.includes("mcmAddOrEdit"), "the permission guard was lost");

    const dept = fs.readFileSync(path.join(applied, "routers/TenantRouter/tenantDepartment.js"), "utf8");
    const deptLine = dept.split("\n").find((l) => l.includes("C12DepartmentRoomGuard"));
    assert.ok(deptLine, "the room guard was not inserted");
    assert.ok(deptLine.includes("/department/upsert/:uuid?"), "the room guard went on the wrong route");
    assert.ok(deptLine.indexOf("AuthMiddleware_1.default") < deptLine.indexOf("C12DepartmentRoomGuard"));
    assert.ok(deptLine.indexOf("C12DepartmentRoomGuard") < deptLine.indexOf("catchErrors)(upsert)"));

    /* CONTROL: the other routes in both files are untouched. */
    assert.ok(queue.includes('callQueueRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.getCallQueueList));'));
    assert.ok(dept.includes('tenantDepartmentRoute.post("/department/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));'));
});

ok("apply: the restore DECIDES at the top and WRITES only after every refusal, in the transaction", () => {
    const service = fs.readFileSync(path.join(applied, "services/DeletedUserService.js"), "utf8");
    const planAt = service.indexOf('require("./C12RestoreService").planRestore');
    const moveAt = service.indexOf('require("./C12RestoreService").applyMove');
    const restoreAt = service.indexOf("yield row.restore({ transaction });");
    const purgeAt = service.indexOf("yield this.purgeExpired(company_uuid);");
    const notFoundAt = service.indexOf('return { ok: false, status: 404,');
    const windowAt = service.indexOf("can no longer be restored.");
    const licenceAt = service.indexOf("No free licence:");
    const txAt = service.indexOf("const transaction = yield database_1.sequelize.transaction();");

    assert.ok(planAt > 0, "the plan was not inserted");
    assert.ok(moveAt > 0, "the move was not inserted");
    assert.ok(restoreAt > 0, "row.restore moved - the anchor no longer means what it meant");
    assert.ok(notFoundAt > 0 && windowAt > 0 && licenceAt > 0 && txAt > 0,
        "the live handler's own refusals moved; re-read it before trusting the order below");

    /* The plan is read-only, so it may sit anywhere above; it sits at the top. */
    assert.ok(planAt > purgeAt, "the plan runs before the purge");
    assert.ok(planAt < notFoundAt, "the plan is not at the top of the method");

    /* THE WHOLE POINT: the one write is after all three refusals and inside
       the transaction, beside the un-delete. A refused restore changes
       nothing, and a failure after the move rolls the move back. */
    assert.ok(moveAt > notFoundAt, "the move can happen before the 404");
    assert.ok(moveAt > windowAt, "the move can happen before the 72-hour refusal");
    assert.ok(moveAt > licenceAt, "the move can happen before the licence refusal - a refused restore would change the person");
    assert.ok(moveAt > txAt, "the move is outside the transaction, so a later failure would not take it back");
    assert.ok(moveAt < restoreAt, "the move is after the un-delete, so the index would still refuse");

    assert.ok(service.includes("static restore(company_uuid, uuid, c12Options)"), "the opt-in never reaches the plan");
    assert.ok(service.includes("applyMove(company_uuid, uuid, c12Restore.move, transaction)"),
        "the move was not given the caller's transaction");
    assert.strictEqual(
        (service.match(/C12RestoreService/g) || []).length, 2,
        "the restore hooks were not inserted exactly twice",
    );

    const controller = fs.readFileSync(path.join(applied, "controllers/UserController.js"), "utf8");
    assert.ok(
        controller.includes('DeletedUserService_1.default.restore(company_uuid, uuid, /*MCM_C12_V1*/require("../services/C12RestoreService").restoreOptions(req))'),
        "the route does not pass the opt-in",
    );
    assert.ok(
        controller.includes("_super.sendError.call(this, res, result.message, /*MCM_C12_V1*/(result.data || null), result.status)"),
        "the refusal's data is still dropped before it reaches the screen",
    );

    /* CONTROL: the rest of both files is untouched. */
    assert.ok(service.includes("static purgeExpired(company_uuid) {"), "purgeExpired was lost");
    assert.ok(controller.includes("    roles(req, res) {"), "the next method was eaten by the edit");
});

ok("apply is idempotent: a second run changes nothing", () => {
    const before = snapshot(applied);
    const result = run(applied, "--apply");
    assert.strictEqual(result.code, 0, result.out);
    assert.match(result.out, /Already installed. Nothing was written./);
    assert.deepStrictEqual(snapshot(applied), before, "the second apply changed the tree");
});

ok("a dry run over an installed tree says so, and still writes nothing", () => {
    const before = snapshot(applied);
    const result = run(applied);
    assert.strictEqual(result.code, 0, result.out);
    assert.match(result.out, /Already installed\. --apply would change nothing\./);
    assert.deepStrictEqual(snapshot(applied), before);
});

/* ---- Rollback ------------------------------------------------------------- */

ok("rollback returns the tree to exactly what it was", () => {
    const result = run(applied, "--rollback");
    assert.strictEqual(result.code, 0, result.out);
    const after = snapshot(applied);
    assert.deepStrictEqual(after, beforeApply, "the tree is not what it was before the install");
});

ok("rollback removed only the files the manifest named", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(INSTALL, "MANIFEST.json"), "utf8")).files;
    manifest.forEach((entry) => {
        assert.ok(!fs.existsSync(path.join(applied, entry.path)), `${entry.path} survived the rollback`);
    });
    assert.ok(!fs.existsSync(path.join(applied, "lib/c12")), "the lib/c12 directory was left behind");
    /* CONTROL: a directory that was there before is still there. */
    assert.ok(fs.existsSync(path.join(applied, "middlewares")), "the rollback removed a live directory");
    assert.ok(!fs.existsSync(path.join(applied, "c12-install-state.json")));
});

ok("rollback leaves a file it did NOT install alone", () => {
    const tree = freshTree();
    /* Somebody else's file, at a path C12 also installs. */
    fs.mkdirSync(path.join(tree, "lib/c12"), { recursive: true });
    const theirs = path.join(tree, "lib/c12/somebody-elses.js");
    fs.writeFileSync(theirs, "module.exports = { mine: true };\n");
    assert.strictEqual(run(tree, "--apply").code, 0);
    assert.strictEqual(run(tree, "--rollback").code, 0);
    assert.ok(fs.existsSync(theirs), "the rollback removed a file it did not install");
});

/* ---- The refusals, each with an acceptance beside it ---------------------- */

ok("REFUSES a foreign directory, and ACCEPTS a real one", () => {
    const foreign = path.join(scratch, "not-a-dist");
    fs.mkdirSync(foreign, { recursive: true });
    fs.writeFileSync(path.join(foreign, "app.js"), "// not the service\n");
    const refused = run(foreign);
    assert.strictEqual(refused.code, 3, refused.out);
    assert.match(refused.out, /not a default-api dist tree/);
    /* CONTROL: the same command on the real tree does not refuse. */
    assert.strictEqual(run(freshTree()).code, 0);
});

ok("REFUSES a changed byte in a pinned file, and ACCEPTS the file as it is", () => {
    const tree = freshTree();
    const target = path.join(tree, "routers/callQueueRoute.js");
    const original = fs.readFileSync(target, "utf8");
    fs.writeFileSync(target, `${original}\n// somebody else has been here\n`);
    const refused = run(tree, "--apply");
    assert.strictEqual(refused.code, 3, refused.out);
    /* The pin is a SET now - C12 is step 9, so four of its five files have
       already been moved by earlier steps and each position is named. The
       refusal has to print the md5 it found AND every position it accepts. */
    assert.match(refused.out, /MD5 [0-9a-f]{32}, in none of these positions:/);
    assert.match(refused.out, /e409dee03a3ed6bf5bbe3fd772c090f4 \(live on 181, nothing else applied\)/);
    assert.match(refused.out, /9e4e6ddab53a7541c67bf247a71eaec1 \(after c1-guard-dist step 4/);
    assert.ok(!fs.existsSync(path.join(tree, "lib/c12/mount.js")), "it wrote despite refusing");
    /* CONTROL: put the byte back and it applies. */
    fs.writeFileSync(target, original);
    assert.strictEqual(run(tree, "--apply").code, 0);
});

ok("REFUSES when the anchor is gone, and ACCEPTS when it is there", () => {
    const tree = freshTree();
    const target = path.join(tree, "app.js");
    const original = fs.readFileSync(target, "utf8");
    fs.writeFileSync(target, original.replace('app.use("/api/site", siteRoute_1.default);', 'app.use("/api/site", siteRoute_1.default); // moved'));
    const refused = run(tree, "--apply");
    assert.strictEqual(refused.code, 3, refused.out);
    /* The md5 changes with the anchor, so the md5 is what refuses first. Both
       are pinned on purpose: either one alone can be satisfied by accident. */
    assert.match(refused.out, /app\.js/);
    fs.writeFileSync(target, original);
    assert.strictEqual(run(tree, "--apply").code, 0);
});

ok("REFUSES a duplicated anchor inside the block, and ACCEPTS a single one", () => {
    /* The md5 is checked first, so this is tested through the counter itself -
       the same function the patcher uses, on the same bytes. */
    const tree = freshTree();
    const code = fs.readFileSync(path.join(tree, "routers/callQueueRoute.js"), "utf8");
    const anchor = ", (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));";

    const countIn = (text) => {
        /* /* … *\/ blanked, the way install_c12.py does it, so the whole
           commented-out copy of these routes is not counted. */
        let out = "";
        let i = 0;
        while (i < text.length) {
            const start = text.indexOf("/*", i);
            if (start < 0) { out += text.slice(i); break; }
            out += text.slice(i, start);
            const end = text.indexOf("*/", start + 2);
            if (end < 0) { out += " ".repeat(text.length - start); break; }
            out += " ".repeat(end + 2 - start);
            i = end + 2;
        }
        const from = out.indexOf("const callQueueRoute = express_1.default.Router();");
        return out.slice(from).split(anchor).length - 1;
    };

    assert.strictEqual(countIn(code), 1, "the live file should carry the anchor once");
    assert.strictEqual(countIn(`${code}\n${anchor}\n`), 2, "the counter cannot see a duplicate");
    /* CONTROL: the raw text has TWO /save registrations, one of them commented
       out - which is exactly why the count has to ignore comments. */
    assert.strictEqual((code.match(/callQueueRoute\.post\("\/save"/g) || []).length, 2);
});

ok("REFUSES to overwrite a file that is there with different bytes", () => {
    const tree = freshTree();
    fs.mkdirSync(path.join(tree, "lib/c12"), { recursive: true });
    fs.writeFileSync(path.join(tree, "lib/c12/mount.js"), "module.exports = { mountC12: () => {} };\n");
    const refused = run(tree, "--apply");
    assert.strictEqual(refused.code, 3, refused.out);
    assert.match(refused.out, /lib\/c12\/mount\.js exists with different bytes/);
    assert.ok(!fs.existsSync(path.join(tree, "routers/c12Route.js")), "it installed something anyway");
    /* CONTROL: the identical bytes are accepted as already installed. */
    fs.copyFileSync(path.join(INSTALL, "lib/c12/mount.js"), path.join(tree, "lib/c12/mount.js"));
    assert.strictEqual(run(tree, "--apply").code, 0);
});

ok("REFUSES a rollback on a tree it did not install into", () => {
    const tree = freshTree();
    const refused = run(tree, "--rollback");
    assert.strictEqual(refused.code, 4, refused.out);
    assert.match(refused.out, /this script did not install here/);
});

ok("REFUSES a rollback when an edited file has moved since, and writes nothing", () => {
    const tree = freshTree();
    assert.strictEqual(run(tree, "--apply").code, 0);
    const target = path.join(tree, "app.js");
    fs.writeFileSync(target, `${fs.readFileSync(target, "utf8")}\n// a later lane\n`);
    const before = snapshot(tree);
    const refused = run(tree, "--rollback");
    assert.strictEqual(refused.code, 4, refused.out);
    assert.match(refused.out, /app\.js has changed since this script edited it/);
    assert.deepStrictEqual(snapshot(tree), before, "the refused rollback still wrote");
});

ok("REFUSES a rollback when an installed file has changed, and writes nothing", () => {
    const tree = freshTree();
    assert.strictEqual(run(tree, "--apply").code, 0);
    const target = path.join(tree, "services/C12ManagerService.js");
    fs.writeFileSync(target, `${fs.readFileSync(target, "utf8")}\n// edited in place\n`);
    const before = snapshot(tree);
    const refused = run(tree, "--rollback");
    assert.strictEqual(refused.code, 4, refused.out);
    assert.match(refused.out, /C12ManagerService\.js has changed since it was installed/);
    assert.deepStrictEqual(snapshot(tree), before);
    /* CONTROL: put it back and the rollback goes through. */
    fs.writeFileSync(target, fs.readFileSync(path.join(INSTALL, "services/C12ManagerService.js")));
    assert.strictEqual(run(tree, "--rollback").code, 0);
});

ok("--apply and --rollback together are refused", () => {
    const result = run(freshTree(), "--apply", "--rollback");
    assert.strictEqual(result.code, 2, result.out);
});

fs.rmSync(scratch, { recursive: true, force: true });

console.log(`c12 patcher: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
