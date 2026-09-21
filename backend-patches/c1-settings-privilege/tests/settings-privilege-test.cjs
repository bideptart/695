#!/usr/bin/env node
/* D-1 harness: drives the REAL live update handler, patched, under a require shim. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const PKG = path.dirname(HERE);
const LIVE = process.env.MCM_LIVE_DIST || path.join(PKG, "live-bytes");
const PATCHER = path.join(PKG, "apply-settings-privilege.sh");

let pass = 0;
const failures = [];
function check(name, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (ok) { pass++; console.log(`  ok    ${name}`); }
    else { failures.push(name); console.log(`  FAIL  ${name}\n          got  ${JSON.stringify(got)}\n          want ${JSON.stringify(want)}`); }
}
function checkTrue(name, got) { check(name, got === true, true); }

/* ------------------------------------------------------------------ */
/* Build a patched dist from the real live bytes, in a temp directory  */
/* ------------------------------------------------------------------ */

const work = fs.mkdtempSync(path.join(os.tmpdir(), "mcm-d1-"));
process.on("exit", () => { try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {} });

fs.mkdirSync(path.join(work, "controllers"), { recursive: true });
fs.mkdirSync(path.join(work, "helpers"), { recursive: true });

for (const f of ["controllers/UserController.js", "controllers/AuthController.js", "helpers/roleGuard.js"]) {
    const src = path.join(LIVE, f);
    if (!fs.existsSync(src)) {
        console.error(`MISSING live bytes: ${src}`);
        console.error("Set MCM_LIVE_DIST to a directory holding the real live dist files, or populate " + LIVE);
        process.exit(2);
    }
    fs.copyFileSync(src, path.join(work, f));
}

/* The live md5s this harness is written against - a foreign file must not pass silently. */
const crypto = require("crypto");
const md5 = (p) => crypto.createHash("md5").update(fs.readFileSync(p)).digest("hex");
const LIVE_MD5 = {
    "controllers/UserController.js": "b346ec0601c72e79bf94fdd17a98aa4d",
    "controllers/AuthController.js": "52f2989ae5e68be2928e9f9cf4ca008e",
    "helpers/roleGuard.js": "c48a5f7f1438d4fe1100d6f9854d250d",
};

console.log("\n== 0. the bytes under test are the real live bytes ==");
for (const [f, want] of Object.entries(LIVE_MD5)) check(`live md5 ${f}`, md5(path.join(work, f)), want);

console.log("\n== 1. the patcher applies to them ==");
const MUTANT = process.env.MCM_D1_MUTANT === "1";
const applied = execFileSync("bash", [PATCHER, "--apply"], { env: { ...process.env, MCM_DIST: work }, encoding: "utf8" });
if (MUTANT) {
    /* Break the strip in the INSTALLED helper the patched handler will load. */
    const p = path.join(work, "helpers/settingsPrivilege.js");
    const before = fs.readFileSync(p, "utf8");
    const after = before.replace("if (isPrivileged(key)) {", "if (false) {");
    if (after === before) { console.error("MUTANT: could not mutate the helper"); process.exit(3); }
    fs.writeFileSync(p, after);
    console.log("  (MUTANT build: the strip has been removed)");
}
checkTrue("patcher reported APPLIED", /APPLIED\. marker=MCM_SETTINGS_PRIVILEGE_V1/.test(applied));
checkTrue("marker is in UserController", fs.readFileSync(path.join(work, "controllers/UserController.js"), "utf8").includes("MCM_SETTINGS_PRIVILEGE_V1"));
checkTrue("marker is in AuthController", fs.readFileSync(path.join(work, "controllers/AuthController.js"), "utf8").includes("MCM_SETTINGS_PRIVILEGE_V1"));

/* ------------------------------------------------------------------ */
/* The require shim                                                    */
/* ------------------------------------------------------------------ */

/* Anything not named here becomes a permissive stub: the handler reaches a
   great deal of the platform and none of it is what D-1 is about. */
const REAL = ["../helpers/settingsPrivilege", "../utils/request", "../helpers/roleGuard"];

const captured = { userUpdate: [], authUpdate: [] };
let storedRow = null;

function permissive(name) {
    const fn = function () { return Promise.resolve(null); };
    return new Proxy(fn, {
        get(t, prop) {
            if (prop === "then") return undefined;
            if (prop === "default") return permissive(name + ".default");
            if (prop === "__esModule") return true;
            return permissive(`${name}.${String(prop)}`);
        },
        apply() { return Promise.resolve(null); },
        construct() { return permissive(name + "()"); },
    });
}

function makeUserModel(sink) {
    const model = {
        findOne: () => Promise.resolve(storedRow),
        findAll: () => Promise.resolve([]),
        update: (payload) => { sink.push(JSON.parse(JSON.stringify(payload))); return Promise.resolve([1]); },
        bulkCreate: () => Promise.resolve([]),
    };
    return { __esModule: true, default: model, ...model };
}

function installShim(distDir, sink) {
    const origLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        const fromDist = parent && parent.filename && parent.filename.startsWith(distDir);
        if (!fromDist) return origLoad.apply(this, arguments);

        if (request === "../models/User") return makeUserModel(sink);
        /* Faithful enough to let the real roleGuard decide: same person, no role change asked for. */
        if (request === "../services/RoleResolverService") {
            const svc = {
                resolveCaller: (auth) => Promise.resolve({ uuid: auth.uuid, systemRole: "MANAGER", status: "ACTIVE" }),
                resolveIdentity: (row) => Promise.resolve({ uuid: row.uuid, systemRole: "MANAGER", status: "ACTIVE" }),
                resolveRequestedRole: () => Promise.resolve({ ok: true, role: null }),
            };
            return { __esModule: true, default: svc };
        }
        if (REAL.includes(request)) {
            const resolved = path.join(distDir, request.replace(/^\.\.\//, "") + ".js");
            if (fs.existsSync(resolved)) return origLoad.call(this, resolved, parent, isMain);
        }
        if (request === "./BaseController") {
            class Base {
                sendError(res, message, data, status) { res.__sent = { kind: "error", message, status: status || 400 }; return res.__sent; }
                sendSuccess(res, message, data) { res.__sent = { kind: "success", message, data }; return res.__sent; }
            }
            return { __esModule: true, default: Base };
        }
        if (request === "sequelize" || request === "moment" || request === "fs" || request === "bcryptjs" || request === "crypto") {
            try { return origLoad.apply(this, arguments); } catch (e) { return permissive(request); }
        }
        return permissive(request);
    };
    return () => { Module._load = origLoad; };
}

/* `../utils/request` getString must be real: the handler reads req.params through it. */
const utilsDir = path.join(work, "utils");
fs.mkdirSync(utilsDir, { recursive: true });
fs.writeFileSync(path.join(utilsDir, "request.js"), 'exports.getString=(v)=>v===undefined||v===null?"":String(v);\nexports.getNumber=(v)=>Number(v)||0;\n');

/* ------------------------------------------------------------------ */
/* Drive the real handler                                              */
/* ------------------------------------------------------------------ */

function fakeRes() { const res = { __sent: null }; res.status = () => res; res.json = (b) => { res.__sent = b; return res; }; return res; }

async function driveUserUpdate({ callerUuid, targetUuid, stored, body }) {
    const sink = [];
    storedRow = { uuid: targetUuid, settings: stored, notification_settings: {}, role: "MANAGER", role_uuid: null, custom_role_uuid: null };
    const restore = installShim(work, sink);
    let controllerPath = path.join(work, "controllers/UserController.js");
    delete require.cache[controllerPath];
    try {
        const mod = require(controllerPath);
        const Ctl = mod.default || mod;
        const instance = new Ctl();
        const req = { params: { uuid: targetUuid }, auth: { uuid: callerUuid, company_uuid: "co-1" }, body, header: () => undefined };
        await instance.update(req, fakeRes());
    } catch (err) {
        /* The handler reaches stubbed platform code after the settings decision;
           what it does beyond the write we capture is not this test's business. */
        if (process.env.MCM_D1_DEBUG) console.error(err);
    } finally { restore(); delete require.cache[controllerPath]; }
    return sink;
}

function settingsOf(sink) {
    for (const payload of sink) {
        if (payload && Object.prototype.hasOwnProperty.call(payload, "settings")) {
            const v = payload.settings;
            return typeof v === "string" ? JSON.parse(v) : v;
        }
    }
    return null;
}

(async () => {
    const SELF = "11111111-1111-1111-1111-111111111111";

    console.log("\n== 2. a MANAGER writing their OWN settings cannot grant themselves a scope ==");
    let sink = await driveUserUpdate({
        callerUuid: SELF, targetUuid: SELF,
        stored: { ringtone: "old", international_calling: { value: true } },
        body: { settings: { admin_scope: { level: "company" }, ringtone: "new" } },
    });
    let saved = settingsOf(sink);
    checkTrue("User.update was reached", saved !== null);
    check("admin_scope did NOT reach the stored record", saved && saved.admin_scope, undefined);
    /* THE CONTROL: the rest of the blob must still save, or a missing key proves nothing. */
    check("CONTROL the benign key the same request sent DID save", saved && saved.ringtone, "new");
    /* Live replaces the whole blob with what the client sent. That is unchanged:
       a stored key the client did not resend is still dropped, exactly as today.
       The ONLY difference this patch makes is the privileged keys. */
    check("CONTROL unchanged behaviour: an unsent stored key is still dropped", saved && saved.international_calling, undefined);

    console.log("\n== 3. an existing granted scope is PRESERVED, not wiped, by a self-edit ==");
    const granted = { level: "location", location_uuids: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01"], group_uuids: [], granted_by: "owner-1", granted_at: "2026-09-21T00:00:00.000Z" };
    sink = await driveUserUpdate({
        callerUuid: SELF, targetUuid: SELF,
        stored: { admin_scope: granted, ringtone: "old" },
        body: { settings: { admin_scope: { level: "company" }, ringtone: "new" } },
    });
    saved = settingsOf(sink);
    check("the STORED scope is what is written back", saved && saved.admin_scope, granted);
    check("CONTROL the benign key still saved", saved && saved.ringtone, "new");

    console.log("\n== 4. every other privileged key is stripped too ==");
    sink = await driveUserUpdate({
        callerUuid: SELF, targetUuid: SELF,
        stored: { scim_external_id: "idp-abc", ringtone: "old" },
        body: { settings: { role: { label: "ADMIN", value: "x" }, is_admin: true, is_account_owner: true, admin_office_ids: "ALL", scim_external_id: "hijacked", ringtone: "new" } },
    });
    saved = settingsOf(sink);
    check("role stripped", saved && saved.role, undefined);
    check("is_admin stripped", saved && saved.is_admin, undefined);
    check("is_account_owner stripped", saved && saved.is_account_owner, undefined);
    check("admin_office_ids stripped", saved && saved.admin_office_ids, undefined);
    check("scim_external_id kept at its STORED value, not the client's", saved && saved.scim_external_id, "idp-abc");
    check("CONTROL benign key saved", saved && saved.ringtone, "new");

    console.log("\n== 5. a JSON-STRING settings body is handled the same way ==");
    sink = await driveUserUpdate({
        callerUuid: SELF, targetUuid: SELF,
        stored: { ringtone: "old" },
        body: { settings: JSON.stringify({ admin_scope: { level: "company" }, ringtone: "new" }) },
    });
    saved = settingsOf(sink);
    check("admin_scope stripped from a string body", saved && saved.admin_scope, undefined);
    check("CONTROL benign key saved from a string body", saved && saved.ringtone, "new");

    /* ---------------------------------------------------------------- */
    console.log("\n== 6. the compiled helper itself, on the other writers ==");
    const helper = require(path.join(work, "helpers/settingsPrivilege.js"));

    const m = helper.mergeSettings({ stored: { admin_scope: granted }, incoming: { admin_scope: { level: "company" }, away: true } });
    check("mergeSettings strips and preserves", [m.stripped, m.value.admin_scope, m.value.away], [["admin_scope"], granted, true]);

    const s = helper.stripPrivileged({ admin_scope: { level: "company" }, vm_setting: 1 });
    check("stripPrivileged (add-member: no stored record to preserve from)", [s.stripped, s.object], [["admin_scope"], { vm_setting: 1 }]);

    check("voicemail_pin is deliberately NOT privileged", helper.PRIVILEGED_KEY_NAMES.includes("voicemail_pin"), false);
    check("CONTROL admin_scope IS privileged", helper.PRIVILEGED_KEY_NAMES.includes("admin_scope"), true);

    check("a scope with no provenance is not believed", helper.scopeHasProvenance({ level: "company" }), false);
    check("CONTROL a stamped scope is believed", helper.scopeHasProvenance(granted), true);
    const stamped = helper.stampScopeProvenance({ level: "group", group_uuids: [] }, "owner-9");
    check("stampScopeProvenance sets granted_by", stamped.granted_by, "owner-9");
    checkTrue("stampScopeProvenance sets granted_at", typeof stamped.granted_at === "string" && stamped.granted_at.length > 0);

    /* ---------------------------------------------------------------- */
    console.log("\n== 7. MUTANT: this same suite, with the strip removed, must FAIL ==");
    if (MUTANT) {
        console.log("  (this IS the mutant run - skipping the self-spawn)");
    } else {
        const { spawnSync } = require("child_process");
        const run = spawnSync(process.execPath, [__filename], { env: { ...process.env, MCM_D1_MUTANT: "1" }, encoding: "utf8" });
        checkTrue("the mutant run exits non-zero (the suite CAN fail)", run.status !== 0);
        checkTrue("the mutant run fails on the admin_scope assertion", /FAIL {2}admin_scope did NOT reach the stored record/.test(run.stdout || ""));
    }

    /* ---------------------------------------------------------------- */
    console.log("\n== 8. the patcher rolls back cleanly ==");
    const rolled = execFileSync("bash", [PATCHER, "--rollback"], { env: { ...process.env, MCM_DIST: work }, encoding: "utf8" });
    checkTrue("rollback reported complete", /ROLLBACK COMPLETE/.test(rolled));
    for (const [f, want] of Object.entries(LIVE_MD5)) check(`md5 back to the live bytes: ${f}`, md5(path.join(work, f)), want);

    console.log("\n== 9. the patcher refuses a file it was not written for ==");
    const foreign = fs.mkdtempSync(path.join(os.tmpdir(), "mcm-d1-foreign-"));
    fs.mkdirSync(path.join(foreign, "controllers"), { recursive: true });
    for (const f of ["controllers/UserController.js", "controllers/AuthController.js"]) fs.copyFileSync(path.join(LIVE, f), path.join(foreign, f));
    const target = path.join(foreign, "controllers/UserController.js");
    fs.appendFileSync(target, "\n// a byte that is not the live file\n");
    const before = md5(target);
    const res = require("child_process").spawnSync("bash", [PATCHER, "--apply"], { env: { ...process.env, MCM_DIST: foreign }, encoding: "utf8" });
    checkTrue("it exits non-zero on a foreign file", res.status !== 0);
    checkTrue("and says REFUSED with both md5s", /REFUSED:.*md5 is .*expected/.test(res.stderr || res.stdout || ""));
    check("and writes nothing", md5(target), before);
    checkTrue("and installs no helper", !fs.existsSync(path.join(foreign, "helpers/settingsPrivilege.js")));
    fs.rmSync(foreign, { recursive: true, force: true });

    console.log(`\n${pass} checks passed, ${failures.length} failed`);
    if (failures.length) { console.log("failed:"); failures.forEach((f) => console.log("  - " + f)); process.exit(1); }
    process.exit(0);
})();
