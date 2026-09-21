/* The real C12 services, compiled from their real TypeScript and driven.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE AND WHAT IS A STUB
 *
 * REAL: src/services/C12MembershipService.ts, C12ManagerService.ts and
 * C12ExtensionService.ts from the default-api worktree, compiled by esbuild at
 * the moment this test runs. Not a description of them, not a copy - the files
 * that would be deployed. They pull in src/lib/c12/*, which are the byte twins
 * of the tested frontend modules, so the DECISIONS under test are the shipped
 * ones too.
 *
 * STUBBED: the models and the database connection, injected with esbuild
 * `--alias:`. Sequelize, MongoDB and a live tenant database are I/O, and they
 * are not what is being tested. The stub records every write, so a test can
 * assert that a refusal wrote NOTHING - which is the property that matters for
 * a gate.
 *
 * -----------------------------------------------------------------------------
 * EVERY CLAIM IS A PAIR
 *
 * A gate that refuses everything passes a suite that only checks refusals. So
 * every DENIED case has an ALLOWED case of the same shape beside it, through
 * the same function, with one thing different. And the suite ends with a MUTANT
 * run: the same inputs against a build whose decision module has had one rule
 * removed, which must behave the OLD way. If the mutant passes the gate's own
 * assertions, the harness cannot tell the two apart and nothing above is proof.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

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

const esbuild = [
    path.join(REPO, "node_modules/.bin/esbuild"),
    path.join(API, "node_modules/.bin/esbuild"),
].find((p) => fs.existsSync(p));
if (!esbuild) {
    console.error("REFUSED: no esbuild to compile the real services with.");
    process.exit(2);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "c12-drive-"));
const stubs = path.join(scratch, "stubs");
fs.mkdirSync(stubs, { recursive: true });

/* ---- The stubs ----------------------------------------------------------- */

/* One shared mutable world, so a test sets the rows and then reads back what
   the real code wrote. `writes` is the important one: a refusal must leave it
   empty. */
const world = `
global.__C12 = global.__C12 || { users: [], sites: [], companies: [], devices: [], queues: [], ringGroups: [], writes: [] };
const W = global.__C12;
const matches = (row, where) => Object.entries(where || {}).every(([k, v]) => {
  if (v && typeof v === 'object' && !Array.isArray(v)) return true; // Op.* : not modelled
  return String(row[k] ?? '') === String(v ?? '');
});
const model = (name, rows) => ({
  findAll: async (options = {}) => W[rows].filter((r) => matches(r, options.where)),
  findOne: async (options = {}) => W[rows].find((r) => matches(r, options.where)) || null,
  update: async (values, options = {}) => { W.writes.push({ model: name, op: 'update', values, where: options.where }); return [1]; },
  destroy: async (options = {}) => { W.writes.push({ model: name, op: 'destroy', where: options.where }); return 1; },
});
module.exports = { model, W };
`;
fs.writeFileSync(path.join(stubs, "world.js"), world);

const sqlModel = (name, key) => `
const { model } = require(${JSON.stringify(path.join(stubs, "world.js"))});
const m = model(${JSON.stringify(name)}, ${JSON.stringify(key)});
module.exports = { __esModule: true, default: m };
`;
fs.writeFileSync(path.join(stubs, "User.js"), sqlModel("User", "users"));
fs.writeFileSync(path.join(stubs, "Site.js"), sqlModel("Site", "sites"));
fs.writeFileSync(path.join(stubs, "Company.js"), sqlModel("Company", "companies"));
fs.writeFileSync(path.join(stubs, "SipDevice.js"), sqlModel("SipDevice", "devices"));
fs.writeFileSync(path.join(stubs, "CompanyLicense.js"), sqlModel("CompanyLicense", "licences"));

/* Mongo's queue model: a thenable chain, because the real code writes
   `QueueModel.find(q).select(f).lean()`. */
fs.writeFileSync(path.join(stubs, "QueueModel.js"), `
const { W } = require(${JSON.stringify(path.join(stubs, "world.js"))});
const chain = (rows) => ({ select: () => chain(rows), lean: async () => rows, then: (r) => Promise.resolve(rows).then(r) });
const m = {
  find: (q = {}) => chain(W.queues.filter((row) => !q.company_uuid || row.company_uuid === q.company_uuid)),
  findOne: (q = {}) => chain(W.queues.find((row) => !q.company_uuid || row.company_uuid === q.company_uuid) || null),
};
module.exports = { __esModule: true, default: m };
`);

/* The transaction runs the callback. A THROW must not leave a write behind, so
   the stub rolls `writes` back to where it was, exactly as a real rollback
   would - otherwise a test could not tell a refusal from a half-done write. */
fs.writeFileSync(path.join(stubs, "database.js"), `
const { W } = require(${JSON.stringify(path.join(stubs, "world.js"))});
const LOCK = { UPDATE: 'UPDATE' };
const sequelize = {
  transaction: async (fn) => {
    const mark = W.writes.length;
    try { return await fn({ LOCK }); }
    catch (error) { W.writes.length = mark; throw error; }
  },
  query: async (sql) => {
    if (/ring_groups/.test(sql)) return [W.ringGroups];
    if (/company_settings/.test(sql)) return [[]];
    return [[]];
  },
};
module.exports = { sequelize, tenantDb: () => sequelize };
`);

/* Sequelize itself is not stubbed for behaviour - the services only take `Op`
   and the `Transaction` type from it - but bundling the real package drags in
   every dialect it supports, including a postgres one whose dependency is not
   installed. So the package is replaced by the two names that are used. */
fs.writeFileSync(path.join(stubs, "sequelize.js"), `
const Op = new Proxy({}, { get: (_, name) => Symbol.for('Op.' + String(name)) });
class Transaction {}
module.exports = { Op, Transaction, Sequelize: class {}, DataTypes: {} };
`);

/* ---- Compile the real services ------------------------------------------- */

const build = (entry, outfile, extraAlias = []) => {
    execFileSync(esbuild, [
        path.join(API, entry),
        "--bundle", "--platform=node", "--format=cjs", `--outfile=${outfile}`,
        `--alias:@/models/User=${path.join(stubs, "User.js")}`,
        `--alias:@/models/Site=${path.join(stubs, "Site.js")}`,
        `--alias:@/models/Company=${path.join(stubs, "Company.js")}`,
        `--alias:@/models/SipDevice=${path.join(stubs, "SipDevice.js")}`,
        `--alias:@/models/CompanyLicense=${path.join(stubs, "CompanyLicense.js")}`,
        `--alias:@/models/QueueModel=${path.join(stubs, "QueueModel.js")}`,
        `--alias:@/models/DIDNumber=${path.join(stubs, "User.js")}`,
        `--alias:@/config/database=${path.join(stubs, "database.js")}`,
        `--alias:sequelize=${path.join(stubs, "sequelize.js")}`,
        ...extraAlias,
    ], { stdio: "pipe" });
    return require(outfile);
};

let Membership;
let Manager;
let Extension;
let Restore;
try {
    Membership = build("src/services/C12MembershipService.ts", path.join(scratch, "membership.cjs"));
    Manager = build("src/services/C12ManagerService.ts", path.join(scratch, "manager.cjs"));
    Extension = build("src/services/C12ExtensionService.ts", path.join(scratch, "extension.cjs"));
    Restore = build("src/services/C12RestoreService.ts", path.join(scratch, "restore.cjs"));
} catch (error) {
    console.error(`REFUSED: the real services would not compile.\n${error.stderr?.toString() || error.message}`);
    process.exit(2);
}

for (const [name, mod, fn] of [
    ["C12MembershipService", Membership, "checkRoster"],
    ["C12ManagerService", Manager, "setManager"],
    ["C12ExtensionService", Extension, "allocateExtension"],
    ["C12RestoreService", Restore, "planRestore"],
]) {
    if (typeof (mod.default?.[fn] ?? mod[fn]) !== "function") {
        console.error(`REFUSED: compiled ${name}, but ${fn} is not there. Nothing was driven.`);
        process.exit(2);
    }
}

/* The same stubbed sequelize the compiled services were built against, so a
   transaction here is the transaction they would be given. */
const database = require(path.join(stubs, "database.js"));

const membership = Membership.default ?? Membership;
const manager = Manager.default ?? Manager;
const extension = Extension.default ?? Extension;
const restore = Restore.default ?? Restore;

/* ---- Driving ------------------------------------------------------------- */

const CO = "co-1";
const reset = (world) => {
    global.__C12.users = world.users || [];
    global.__C12.sites = world.sites || [];
    global.__C12.companies = world.companies || [{ uuid: CO, licenses: 0, db_name: "mcm_co1" }];
    global.__C12.devices = world.devices || [];
    global.__C12.queues = world.queues || [];
    global.__C12.ringGroups = world.ringGroups || [];
    global.__C12.licences = world.licences || [];
    global.__C12.writes = [];
};
const writes = () => global.__C12.writes;

let passed = 0;
let failed = 0;
let checks = 0;
const check = async (name, fn) => {
    checks += 1;
    try {
        await fn();
        passed += 1;
    } catch (error) {
        failed += 1;
        console.error(`FAIL ${name}\n  ${error.message}`);
    }
};

const person = (uuid, extensionValue, extra = {}) => ({
    uuid, company_uuid: CO, first_name: uuid, last_name: "", email: `${uuid}@x.com`,
    extension: extensionValue, site_uuid: null, status: "ACTIVE", manager_uuid: null, ...extra,
});

const run = async () => {
    /* ===== PAIR 1 - contact-centre licences ============================== */

    await check("DENIED: a sixth person cannot join on five licences", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 5, db_name: "mcm_co1" }],
            queues: [{ _id: "q1", company_uuid: CO, members: [1, 2, 3, 4, 5].map((n) => ({ user_uuid: `u${n}`, email: `u${n}@x.com` })) }],
        });
        const plan = await membership.checkRoster(CO, "q2", ["u1", "u2", "u3", "u4", "u5", "u6"]);
        assert.strictEqual(plan.ok, false, "a sixth seat was allowed on five licences");
        assert.ok(
            /No contact-centre licences left — 5 of 5 in use\./.test(plan.message),
            `the refusal must name the numbers; got: ${plan.message}`,
        );
        assert.strictEqual(plan.code, "NO_LICENCES");
    });

    await check("CONTROL: the identical roster is ALLOWED on six licences", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 6, db_name: "mcm_co1" }],
            queues: [{ _id: "q1", company_uuid: CO, members: [1, 2, 3, 4, 5].map((n) => ({ user_uuid: `u${n}`, email: `u${n}@x.com` })) }],
        });
        const plan = await membership.checkRoster(CO, "q2", ["u1", "u2", "u3", "u4", "u5", "u6"]);
        assert.strictEqual(plan.ok, true, `the same roster was refused with a seat spare: ${plan.message}`);
    });

    await check("ALLOWED: a seat follows the PERSON, so a second queue is free", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 2, db_name: "mcm_co1" }],
            queues: [{ _id: "q1", company_uuid: CO, members: [{ user_uuid: "u1" }, { user_uuid: "u2" }] }],
        });
        const plan = await membership.checkRoster(CO, "q2", ["u1", "u2"]);
        assert.strictEqual(plan.ok, true, "putting the same two people in a second queue charged twice");
    });

    await check("ALLOWED: re-saving a full queue does not charge for its own members", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 2, db_name: "mcm_co1" }],
            queues: [{ _id: "q1", company_uuid: CO, members: [{ user_uuid: "u1" }, { user_uuid: "u2" }] }],
        });
        const plan = await membership.checkRoster(CO, "q1", ["u1", "u2"]);
        assert.strictEqual(plan.ok, true, "a queue could not be re-saved with the people already in it");
    });

    await check("ALLOWED: no ceiling set means no ceiling enforced", async () => {
        reset({ companies: [{ uuid: CO, licenses: 0, db_name: "mcm_co1" }], queues: [] });
        const plan = await membership.checkRoster(CO, null, ["u1", "u2", "u3", "u4", "u5", "u6", "u7"]);
        assert.strictEqual(plan.ok, true, "a company with no licence number set was refused");
    });

    await check("a room phone in a roster holds no licence", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 1, db_name: "mcm_co1" }],
            queues: [{ _id: "q1", company_uuid: CO, members: [{ member_kind: "room", value: "2050", device_uuid: "d1" }] }],
        });
        const plan = await membership.checkRoster(CO, "q2", ["u1"]);
        assert.strictEqual(plan.ok, true, "a room phone was counted as a licensed person");
    });

    /* ===== PAIR 2 - rooms as members ===================================== */

    const ROOMS = [{ uuid: "d1", label: "Boardroom", sip_username: "2050_p1", site_uuid: null, user_uuid: null }];

    await check("DENIED: a room phone cannot be a supervisor", async () => {
        const verdict = membership.checkDepartmentMembers(
            [{ value: "2050", label: "Boardroom", device_uuid: "d1", role: "SUPERVISOR" }],
            null,
            ROOMS,
        );
        assert.strictEqual(verdict.ok, false, "a room was given a supervisor role");
        assert.ok(/room phone/i.test(verdict.message), verdict.message);
    });

    await check("CONTROL: the same room with no role is ALLOWED, and marked as a room", async () => {
        const verdict = membership.checkDepartmentMembers(
            [{ value: "2050", label: "Boardroom", device_uuid: "d1", role: null }],
            null,
            ROOMS,
        );
        assert.strictEqual(verdict.ok, true, `a plain room member was refused: ${verdict.message}`);
        assert.strictEqual(verdict.members[0].member_kind, "room");
        assert.strictEqual(verdict.members[0].device_uuid, "d1");
    });

    await check("CONTROL: a PERSON may be a supervisor through the same call", async () => {
        const verdict = membership.checkDepartmentMembers(
            [{ value: "1001", label: "Ann", user_uuid: "u1", email: "u1@x.com", role: "SUPERVISOR" }],
            null,
            ROOMS,
        );
        assert.strictEqual(verdict.ok, true, `a person was refused a supervisor role: ${verdict.message}`);
    });

    await check("DENIED: a room phone cannot manage a group", async () => {
        const verdict = membership.checkDepartmentMembers([], { value: "2050", device_uuid: "d1" }, ROOMS);
        assert.strictEqual(verdict.ok, false, "a room was made a group manager");
    });

    await check("CONTROL: a person may manage the same group", async () => {
        const verdict = membership.checkDepartmentMembers([], { value: "1001", user_uuid: "u1", email: "u1@x.com" }, ROOMS);
        assert.strictEqual(verdict.ok, true, `a person was refused as group manager: ${verdict.message}`);
    });

    /* ===== PAIR 3 - the manager line, and NOTHING WRITTEN on a refusal === */

    await check("DENIED: a cycle of length 3 is refused, and nothing is written", async () => {
        reset({
            users: [
                person("a", "1001", { manager_uuid: null }),
                person("b", "1002", { manager_uuid: "a" }),
                person("c", "1003", { manager_uuid: "b" }),
            ],
        });
        const result = await manager.setManager(CO, "a", "c");
        assert.strictEqual(result.ok, false, "a -> c -> b -> a was allowed");
        assert.strictEqual(result.code, "CYCLE");
        assert.ok(/loop in the reporting line/i.test(result.message), result.message);
        assert.deepStrictEqual(writes(), [], "a refused manager change still wrote to the database");
    });

    await check("CONTROL: the same chain the other way round IS allowed and IS written", async () => {
        reset({
            users: [
                person("a", "1001", { manager_uuid: null }),
                person("b", "1002", { manager_uuid: "a" }),
                person("c", "1003", { manager_uuid: "b" }),
            ],
        });
        const result = await manager.setManager(CO, "c", "a");
        assert.strictEqual(result.ok, true, `c reporting to a was refused: ${result.message}`);
        assert.strictEqual(writes().length, 1, "the allowed change did not write");
        assert.strictEqual(writes()[0].values.manager_uuid, "a");
    });

    await check("DENIED: nobody is their own manager", async () => {
        reset({ users: [person("a", "1001")] });
        const result = await manager.setManager(CO, "a", "a");
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, "SELF");
        assert.deepStrictEqual(writes(), []);
    });

    await check("DENIED: a suspended person cannot be somebody's manager", async () => {
        reset({ users: [person("a", "1001"), person("b", "1002", { status: "SUSPENDED" })] });
        const result = await manager.setManager(CO, "a", "b");
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, "NOT_USABLE");
        assert.deepStrictEqual(writes(), []);
    });

    await check("CONTROL: the same person ACTIVE may be the manager", async () => {
        reset({ users: [person("a", "1001"), person("b", "1002", { status: "ACTIVE" })] });
        const result = await manager.setManager(CO, "a", "b");
        assert.strictEqual(result.ok, true, `an active manager was refused: ${result.message}`);
        assert.strictEqual(writes().length, 1);
    });

    await check("clearing a manager is always allowed", async () => {
        reset({ users: [person("a", "1001", { manager_uuid: "b" }), person("b", "1002")] });
        const result = await manager.setManager(CO, "a", null);
        assert.strictEqual(result.ok, true, result.message);
        assert.strictEqual(writes()[0].values.manager_uuid, null);
    });

    await check("removing a manager releases their reports and deletes nobody", async () => {
        reset({ users: [person("a", "1001"), person("b", "1002", { manager_uuid: "a" }), person("c", "1003", { manager_uuid: "a" })] });
        const out = await manager.releaseReports(CO, "a");
        assert.strictEqual(out.released, 2);
        assert.strictEqual(writes().length, 1, "it should be one UPDATE, not a row each");
        assert.strictEqual(writes()[0].op, "update", "releasing reports must never be a destroy");
        assert.strictEqual(writes()[0].values.manager_uuid, null);
    });

    await check("the Unassigned bucket never hides anybody", async () => {
        reset({
            users: [
                person("a", "1001"),
                person("b", "1002", { manager_uuid: "a" }),
                person("c", "1003", { manager_uuid: "gone" }),
            ],
        });
        const grouped = await manager.groupsFor(CO);
        const listed = grouped.groups.reduce((sum, group) => sum + group.people.length, 0);
        assert.strictEqual(listed, 3, "somebody vanished from a list that claims to show everybody");
        const unassigned = grouped.groups.find((group) => group.manager_uuid === null);
        assert.ok(unassigned, "there is no Unassigned bucket");
        assert.strictEqual(unassigned.people.length, 2, "the person whose manager has gone is not in it");
    });

    /* ===== PAIR 4 - extensions, and the refusal that names the holder ==== */

    await check("DENIED: an extension in use is refused BY NAME, and nothing is written", async () => {
        reset({ users: [person("a", "2001", { first_name: "Ann", last_name: "Lee" }), person("b", "")] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "2001" });
        assert.strictEqual(result.ok, false, "a taken extension was handed out");
        assert.strictEqual(result.code, "IN_USE");
        assert.ok(/Ann Lee/.test(result.message), `the refusal must name the holder; got: ${result.message}`);
        assert.deepStrictEqual(writes(), [], "a refused allocation still wrote");
    });

    await check("CONTROL: a free extension IS written", async () => {
        reset({ users: [person("a", "2001"), person("b", "")] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "2002" });
        assert.strictEqual(result.ok, true, `a free extension was refused: ${result.message}`);
        assert.strictEqual(writes().length, 1);
        assert.strictEqual(writes()[0].values.extension, "2002");
    });

    await check("DENIED: 911 is refused even when nobody holds it", async () => {
        reset({ users: [person("b", "")] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "911" });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, "RESERVED");
        assert.deepStrictEqual(writes(), []);
    });

    await check("DENIED: 9110 is refused too, because the switch answers 911 first", async () => {
        reset({ users: [person("b", "")] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "9110" });
        assert.strictEqual(result.ok, false, "an extension beginning with an emergency code was handed out");
        assert.strictEqual(result.code, "RESERVED");
    });

    await check("CONTROL: 9210 is fine - it is not the code, it is the prefix rule", async () => {
        reset({ users: [person("b", "")] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "9210" });
        assert.strictEqual(result.ok, true, `9210 was refused: ${result.message}`);
    });

    await check("a room phone holds a number against a person", async () => {
        reset({
            users: [person("b", "")],
            devices: [{ uuid: "d1", company_uuid: CO, sip_username: "2050_p1", user_uuid: null, site_uuid: null }],
        });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "2050" });
        assert.strictEqual(result.ok, false, "a person was given a room phone's extension");
        assert.ok(/room phone/i.test(result.message), result.message);
        assert.deepStrictEqual(writes(), []);
    });

    await check("a contact centre in MongoDB holds a number against a person", async () => {
        reset({ users: [person("b", "")], queues: [{ _id: "q1", company_uuid: CO, name: "Sales", extension: "3000", members: [] }] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "3000" });
        assert.strictEqual(result.ok, false, "the MongoDB queue extensions were not in the uniqueness check");
        assert.ok(/Sales/.test(result.message), result.message);
    });

    await check("a department in the tenant database holds a number too", async () => {
        reset({ users: [person("b", "")], ringGroups: [{ uuid: "g1", name: "Support", extension: "4000" }] });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "4000" });
        assert.strictEqual(result.ok, false, "the tenant ring_groups were not in the uniqueness check");
        assert.ok(/Support/.test(result.message), result.message);
    });

    await check("next-free skips what is taken and what is reserved", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 0, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2099" }],
            sites: [{ uuid: "s1", company_uuid: CO, name: "HQ", extension_prefix: "20" }],
            users: [person("a", "2000"), person("b", "2001")],
        });
        const out = await extension.nextFreeFor(CO, "s1");
        assert.strictEqual(out.extension, "2002", `expected 2002, got ${out.extension}`);
    });

    await check("an office's range refuses a number outside it", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 0, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2999" }],
            sites: [{ uuid: "s1", company_uuid: CO, name: "Mumbai", extension_range_start: "2000", extension_range_end: "2099" }],
            users: [person("b", "", { site_uuid: "s1" })],
        });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "2500", site_uuid: "s1" });
        assert.strictEqual(result.ok, false, "a number outside the office's range was handed out");
        assert.strictEqual(result.code, "OUTSIDE_OFFICE_RANGE");
        assert.ok(/Mumbai/.test(result.message), result.message);
    });

    await check("CONTROL: the same office accepts a number inside its range", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 0, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2999" }],
            sites: [{ uuid: "s1", company_uuid: CO, name: "Mumbai", extension_range_start: "2000", extension_range_end: "2099" }],
            users: [person("b", "", { site_uuid: "s1" })],
        });
        const result = await extension.allocateExtension({ company_uuid: CO, user_uuid: "b", extension: "2050", site_uuid: "s1" });
        assert.strictEqual(result.ok, true, `a number inside the range was refused: ${result.message}`);
    });

    await check("two offices whose slices touch are refused, and both are named", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 0, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2999" }],
            sites: [
                { uuid: "s1", company_uuid: CO, name: "Mumbai", extension_range_start: "2000", extension_range_end: "2099" },
                { uuid: "s2", company_uuid: CO, name: "Delhi", extension_range_start: "2050", extension_range_end: "2149" },
            ],
        });
        const overlaps = await extension.prefixOverlapsFor(CO);
        assert.strictEqual(overlaps.length, 1, `expected one overlap, got ${overlaps.length}`);
        assert.ok(/Mumbai/.test(overlaps[0].message) && /Delhi/.test(overlaps[0].message), overlaps[0].message);
    });

    await check("CONTROL: two offices that do not touch are accepted", async () => {
        reset({
            companies: [{ uuid: CO, licenses: 0, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2999" }],
            sites: [
                { uuid: "s1", company_uuid: CO, name: "Mumbai", extension_range_start: "2000", extension_range_end: "2049" },
                { uuid: "s2", company_uuid: CO, name: "Delhi", extension_range_start: "2050", extension_range_end: "2149" },
            ],
        });
        assert.deepStrictEqual(await extension.prefixOverlapsFor(CO), []);
    });

    /* ===== PAIR - the 72-hour restore, after the index exists ============ */

    /* The soft-deleted row keeps its extension, and the generated column is
       NULL while it is deleted, so the clash is invisible until row.restore()
       makes the column real. Before this guard that came back as a raw
       ER_DUP_ENTRY 500. Every case below is the same call with one thing
       different. */
    const removed = (uuid, extensionValue, extra = {}) =>
        person(uuid, extensionValue, { deleted_at: "2026-09-20 10:00:00", site_uuid: "s1", ...extra });
    const officeWorld = (users) => ({
        companies: [{ uuid: CO, licenses: 9, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2099" }],
        sites: [{ uuid: "s1", company_uuid: CO, name: "HQ", extension_range_start: "2000", extension_range_end: "2099" }],
        users,
    });

    await check("DENIED: restoring somebody whose extension was given away names who has it now", async () => {
        reset(officeWorld([removed("gone", "2001"), person("asha", "2001", { site_uuid: "s1" })]));
        const verdict = await restore.planRestore(CO, "gone", null);
        assert.ok(verdict.refusal, "the restore was allowed onto a number somebody else holds");
        assert.strictEqual(verdict.refusal.status, 409);
        assert.strictEqual(verdict.refusal.code, "EXTENSION_TAKEN_SINCE_REMOVAL");
        assert.ok(/asha/.test(verdict.refusal.message), `the refusal must name the holder; got: ${verdict.refusal.message}`);
        assert.ok(/2001/.test(verdict.refusal.message), "the refusal must name the extension");
        assert.strictEqual(verdict.refusal.data.next_free_extension, "2000", "the next free number was not offered");
        assert.deepStrictEqual(verdict.refusal.data.retry, { use_next_free_extension: true });
        assert.deepStrictEqual(writes(), [], "a refusal wrote something");
    });

    await check("CONTROL: the same restore, with nobody holding the number, is allowed", async () => {
        reset(officeWorld([removed("gone", "2001"), person("asha", "2002", { site_uuid: "s1" })]));
        const verdict = await restore.planRestore(CO, "gone", null);
        assert.deepStrictEqual(verdict, {}, "a free extension was refused");
        assert.deepStrictEqual(writes(), [], "the clear path wrote something");
    });

    await check("CONTROL: the same person, the same taken number, in ANOTHER company is allowed", async () => {
        reset(officeWorld([
            removed("gone", "2001"),
            { ...person("asha", "2001", { site_uuid: "s1" }), company_uuid: "co-2" },
        ]));
        const verdict = await restore.planRestore(CO, "gone", null);
        assert.deepStrictEqual(verdict, {}, "another company's extension blocked the restore");
    });

    /* THE ALL-OR-NOTHING PAIR.
     *
     * The live DeletedUserService.restore refuses on four things in order: the
     * person not being removed (404), the window having closed (410), no free
     * licence (409), and then the unique index itself inside the transaction.
     * The move must survive none of those. So planRestore only DECIDES - it
     * writes nothing even when the offer is taken - and applyMove does the one
     * UPDATE inside the caller's transaction, beside the un-delete.
     *
     * install-patcher.test.cjs is the other half of this proof: it asserts,
     * against the REAL live bytes, that the inserted applyMove sits after the
     * "No free licence" return and inside the try, before row.restore. */

    await check("DENIED: no licence free, offer taken - planning writes NOTHING, "
        + "and the stored extension is byte-identical to before", async () => {
        const world = officeWorld([removed("gone", "2001"), person("asha", "2001", { site_uuid: "s1" })]);
        /* Every licence is taken, which is what DeletedUserService refuses on
           AFTER this plan is made and BEFORE anything is written. */
        world.companies = [{ uuid: CO, licenses: 1, db_name: "mcm_co1", extension_pool_start: "2000", extension_pool_end: "2099" }];
        reset(world);
        const before = JSON.stringify(global.__C12.users.find((u) => u.uuid === "gone"));

        const plan = await restore.planRestore(CO, "gone", { use_next_free_extension: true });
        assert.ok(!plan.refusal, "the plan itself refused; this pair is about what it WRITES");
        assert.deepStrictEqual(plan.move, { from: "2001", to: "2000" }, "no move was planned");

        /* The licence check then refuses and the transaction is never opened. */
        assert.deepStrictEqual(writes(), [], "planning wrote something; a refused restore changed the person");
        assert.strictEqual(
            JSON.stringify(global.__C12.users.find((u) => u.uuid === "gone")), before,
            "the removed person's stored row is not byte-identical to what it was",
        );
    });

    await check("ALLOWED: with a licence free, the move is written once, inside the transaction", async () => {
        reset(officeWorld([removed("gone", "2001"), person("asha", "2001", { site_uuid: "s1" })]));
        const plan = await restore.planRestore(CO, "gone", { use_next_free_extension: true });
        assert.deepStrictEqual(plan.move, { from: "2001", to: "2000" });
        assert.deepStrictEqual(writes(), [], "the plan wrote before the transaction was open");

        await database.sequelize.transaction(async (transaction) => {
            await restore.applyMove(CO, "gone", plan.move, transaction);
        });
        const updates = writes().filter((w) => w.model === "User" && w.op === "update");
        assert.strictEqual(updates.length, 1, "the move did not write exactly once");
        assert.strictEqual(updates[0].values.extension, "2000");
        assert.strictEqual(updates[0].where.uuid, "gone", "the wrong person's extension was moved");
    });

    await check("and a failure AFTER the move takes the move back with it", async () => {
        reset(officeWorld([removed("gone", "2001"), person("asha", "2001", { site_uuid: "s1" })]));
        const plan = await restore.planRestore(CO, "gone", { use_next_free_extension: true });
        let threw = false;
        try {
            await database.sequelize.transaction(async (transaction) => {
                await restore.applyMove(CO, "gone", plan.move, transaction);
                /* Whatever fails next - the unique index, a licence row, the
                   un-delete itself. The move must not outlive it. */
                throw new Error("the un-delete failed");
            });
        } catch (error) {
            threw = true;
        }
        assert.ok(threw, "the transaction swallowed the failure");
        assert.deepStrictEqual(writes(), [], "the move survived a rolled-back transaction");
    });

    await check("DENIED: taking the offer with no free extension left refuses, and plans nothing", async () => {
        const full = [removed("gone", "2001")];
        for (let n = 2000; n <= 2099; n += 1) full.push(person(`u${n}`, String(n), { site_uuid: "s1" }));
        reset(officeWorld(full));
        const verdict = await restore.planRestore(CO, "gone", { use_next_free_extension: true });
        assert.ok(verdict.refusal, "a full office still handed out a number");
        assert.strictEqual(verdict.refusal.code, "NO_FREE_EXTENSION");
        assert.strictEqual(verdict.refusal.data.retry, null, "it offered a retry it cannot honour");
        assert.ok(!verdict.move, "it planned a move it cannot make");
        assert.deepStrictEqual(writes(), [], "a refusal wrote something");
    });

    await check("CONTROL: a person who is not removed at all is not this guard's business", async () => {
        reset(officeWorld([person("here", "2001", { site_uuid: "s1" }), person("asha", "2001", { site_uuid: "s1" })]));
        assert.deepStrictEqual(await restore.planRestore(CO, "here", null), {},
            "the guard pre-empted the 404 the service gives for somebody who was never removed");
    });

    await check("the opt-in is read off the request in the shapes a form sends it", () => {
        assert.strictEqual(restore.restoreOptions({ body: { use_next_free_extension: true } }).use_next_free_extension, true);
        assert.strictEqual(restore.restoreOptions({ body: { use_next_free_extension: "true" } }).use_next_free_extension, true);
        assert.strictEqual(restore.restoreOptions({ body: { extension: "next-free" } }).use_next_free_extension, true);
        /* CONTROL: anything else is not an opt-in, including no body at all. */
        assert.strictEqual(restore.restoreOptions({ body: {} }).use_next_free_extension, false);
        assert.strictEqual(restore.restoreOptions({}).use_next_free_extension, false);
        assert.strictEqual(restore.restoreOptions({ body: { use_next_free_extension: "no" } }).use_next_free_extension, false);
    });

    /* ===== THE MUTANT ==================================================== */

    /* The licence gate, rebuilt against a decision module whose ceiling check
       has been removed - which is what the code did before this lane. It must
       ALLOW the roster the real one refuses. If it refuses too, this harness
       cannot tell the two apart and every DENIED above is worthless. */
    await check("MUTANT: with the ceiling check removed, the refused roster is allowed", async () => {
        const mutantLib = path.join(scratch, "mutant-licences.ts");
        const real = fs.readFileSync(path.join(API, "src/lib/c12/contactCentreLicences.ts"), "utf8");
        const broken = real.replace(
            "if (licensed === null || wouldUse <= licensed) {",
            "if (true) {",
        );
        assert.notStrictEqual(broken, real, "the mutation did not change the module - the anchor has moved");
        fs.writeFileSync(mutantLib, broken);

        const Mutant = build(
            "src/services/C12MembershipService.ts",
            path.join(scratch, "membership-mutant.cjs"),
            [`--alias:@/lib/c12/contactCentreLicences=${mutantLib}`],
        );
        const mutant = Mutant.default ?? Mutant;

        reset({
            companies: [{ uuid: CO, licenses: 5, db_name: "mcm_co1" }],
            queues: [{ _id: "q1", company_uuid: CO, members: [1, 2, 3, 4, 5].map((n) => ({ user_uuid: `u${n}` })) }],
        });
        const plan = await mutant.checkRoster(CO, "q2", ["u1", "u2", "u3", "u4", "u5", "u6"]);
        assert.strictEqual(
            plan.ok,
            true,
            "the mutant refused as well - this harness cannot see the gate, so nothing above is proved",
        );
    });

    if (checks < 37) {
        console.error(`REFUSED: only ${checks} checks ran; this suite cannot have proved anything.`);
        fs.rmSync(scratch, { recursive: true, force: true });
        process.exit(2);
    }
    console.log(`c12 services (real code from ${API}): ${passed} passed, ${failed} failed, ${checks} checks`);
    fs.rmSync(scratch, { recursive: true, force: true });
    if (failed > 0) process.exitCode = 1;
};

run().catch((error) => {
    console.error(error);
    fs.rmSync(scratch, { recursive: true, force: true });
    process.exitCode = 1;
});
