/* The installed routes, driven over real HTTP through the real middleware.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE
 *
 * An express app is built from the live tree's own express, the patcher is run
 * against a copy of the live tree, and the routers it installed are mounted the
 * way app.js mounts them. A request then goes over a real socket, through:
 *
 *     the router's AuditTrail   real, from the live bytes
 *     RoleGuard                 real - RoleResolverService, helpers/roleGuard
 *     PermissionGuard           real - PermissionTreeService, AdminScopeService,
 *                               helpers/permissionTree, helpers/adminScope
 *     catchErrors               real
 *     C12StructureController    real
 *     the four C12 services     real
 *     lib/c12/*                 real, the byte twins of the frontend modules
 *
 * WHAT IS STUBBED, AND NOTHING ELSE IS
 *
 *   config/database.js            a transaction that runs its callback
 *   models/*.js                   rows in memory, every write recorded
 *   services/CampaignApiService   records the forward and never makes one
 *   services/TenantApiService     the same
 *   middlewares/AuthMiddleware    sets req.auth from a test header
 *
 * AuthMiddleware is the one that needs saying out loud. It is stubbed not
 * because it is uninteresting but because it is a JWT check, a device-session
 * lookup, an IP allowlist and a plan-entitlement gate, none of which is what
 * these pairs are about - and running it for real would mean minting live
 * tokens. THE GUARDS THAT DECIDE THE PAIRS BELOW - who is an admin, what their
 * role's tree says, whether the person they are editing is at one of their
 * offices - ARE ALL REAL.
 *
 * -----------------------------------------------------------------------------
 * EVERY CLAIM IS A PAIR
 *
 * A gate that refused everything would pass a suite that only checked
 * refusals, so each denial has an allowance of the same shape beside it with
 * exactly one thing different. A refusal must also leave the write log EMPTY,
 * and for the licence gate it must leave campaign-api UNCALLED - the two ways
 * a gate can look right and do nothing.
 *
 * The suite ends with a MUTANT: the licence gate taken out of the router the
 * patcher edited. It must let through the roster the real one refuses. If it
 * did not, this harness could not tell a working gate from an absent one.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const HERE = __dirname;
const PKG = path.resolve(HERE, "..");
const REPO = path.resolve(PKG, "..", "..", "..");
const LIVE_TGZ = path.join(PKG, "live-bytes", "default-api-dist-closure.tgz");
const SCRIPT = path.join(PKG, "install_c12.py");

const refuse = (why) => { console.error(`REFUSED: ${why}`); process.exit(2); };
if (!fs.existsSync(LIVE_TGZ)) refuse("live-bytes/default-api-dist-closure.tgz is missing.");
if (spawnSync("python3", ["--version"]).status !== 0) refuse("python3 is not available.");

/* This one cannot be made self-contained: it loads the LIVE dist closure, which
   requires express, sequelize, mongoose and the rest of default-api's runtime
   dependencies. None of those is a dependency of this website, and vendoring
   them would be a bigger lie than the skip. So: MCM_API_NODE_MODULES is the
   documented, optional pointer at a default-api node_modules, and without it
   this DECLARES a skip that the gate counts and prints (audit D-A7).
   Documented in backend-patches/default-api/c12-service-half/README.md and in
   docs/RELEASE-CANDIDATE-RC2-2026-09-21.md. */
const { skipGate } = require(path.join(REPO, "tests", "gate-skip.cjs"));
/* 22 Sep 2026, re-audit: runnable by hand, not from inside the gate - the
   gate forbids a test reading a checkout beside this repository, and that
   rule is worth more than turning one skip green. See the skip text. */
const NM = [process.env.MCM_API_NODE_MODULES]
    .filter(Boolean).find((dir) => dir && fs.existsSync(path.join(dir, "express")));
if (!NM) {
    skipGate("c12 install-http CANNOT run inside the core gate on this machine, and this is not a pass. "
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

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "c12-http-"));

/* ---- The tree, patched by the real patcher -------------------------------- */

function patchedTree(name) {
    const dir = path.join(scratch, name);
    fs.mkdirSync(dir, { recursive: true });
    execFileSync("tar", ["xzf", LIVE_TGZ, "-C", dir]);
    /* The real packages sit one level UP, so the tree's own node_modules can
       hold shims that node finds first and falls past for everything else. */
    if (!fs.existsSync(path.join(scratch, "node_modules"))) {
        fs.symlinkSync(NM, path.join(scratch, "node_modules"));
    }
    fs.mkdirSync(path.join(dir, "node_modules"), { recursive: true });
    const applied = spawnSync("python3", [SCRIPT, "--target", dir, "--apply"], { encoding: "utf8" });
    if (applied.status !== 0) refuse(`the patcher would not apply: ${applied.stdout}${applied.stderr}`);
    writeStubs(dir);
    return dir;
}

/* A few npm packages the LIVE host has and this machine's checkout does not -
   google-auth-library and friends, reached from userRoute through the sign-in
   controller. They are nowhere near anything C12 does; without them the live
   userRoute cannot even load, and userRoute has to be really mounted because
   the manager verb reaches c12UserRoute by FALLING THROUGH it.
   A shim answers anything asked of it, and the list is discovered rather than
   guessed: require, read the name out of MODULE_NOT_FOUND, shim it, retry. */
const shimmed = [];
function shimPackage(dir, name) {
    const where = path.join(dir, "node_modules", name);
    fs.mkdirSync(where, { recursive: true });
    fs.writeFileSync(path.join(where, "package.json"), JSON.stringify({ name, version: "0.0.0-c12-shim", main: "index.js" }));
    fs.writeFileSync(path.join(where, "index.js"), `
const handler = {
  get: (t, k) => (k === "__esModule" ? false : (k === "default" ? proxy : proxy)),
  apply: () => proxy,
  construct: () => proxy,
};
const proxy = new Proxy(function shim() {}, handler);
module.exports = proxy;
`);
    shimmed.push(name);
}

function requireWithShims(dir, modulePath) {
    for (let attempt = 0; attempt < 25; attempt += 1) {
        try {
            return require(modulePath);
        } catch (error) {
            const match = error && error.code === "MODULE_NOT_FOUND"
                && /Cannot find module '([^']+)'/.exec(String(error.message));
            if (!match || match[1].startsWith(".") || match[1].startsWith("/")) throw error;
            shimPackage(dir, match[1]);
        }
    }
    throw new Error(`gave up shimming for ${modulePath}`);
}

/* ---- The stubs, written into the tree over the live files ----------------- */

/* One shared world per process, reached through a global so the stubs and the
   test see the same rows. `writes` is the important one: a refusal must leave
   it empty, and `forwards` must stay empty when the licence gate refuses. */
const WORLD = `
global.__C12W = global.__C12W || {
  users: [], sites: [], companies: [], companyLicenses: [], didNumbers: [],
  sipDevices: [], roles: [], customRoles: [], roleFeatures: [], plans: [],
  queues: [], ringGroups: [], writes: [], forwards: [],
};
`;

const MODEL = `
const W = global.__C12W;
const { Op } = require("sequelize");
/* Enough of a WHERE to answer what C12 and the two guards ask: equality, and
   the handful of operators they use. Anything unrecognised matches, so a stub
   can never make a filter look stricter than it is. */
const one = (row, key, want) => {
  if (want && typeof want === 'object' && !Array.isArray(want)) {
    for (const sym of Object.getOwnPropertySymbols(want)) {
      const v = want[sym];
      if (sym === Op.ne) { if (String(row[key] ?? '') === String(v ?? '')) return false; }
      else if (sym === Op.not) { if (v === true && row[key] === true) return false; }
      else if (sym === Op.in) { if (!(v || []).map(String).includes(String(row[key] ?? ''))) return false; }
      else if (sym === Op.is) { if (v === null && row[key] != null) return false; }
    }
    return true;
  }
  if (Array.isArray(want)) return want.map(String).includes(String(row[key] ?? ''));
  if (want === null) return row[key] === null || row[key] === undefined;
  return String(row[key] ?? '') === String(want ?? '');
};
const matches = (row, where) => {
  for (const [key, want] of Object.entries(where || {})) {
    if (!one(row, key, want)) return false;
  }
  for (const sym of Object.getOwnPropertySymbols(where || {})) {
    if (sym === Op.or) { if (!(where[sym] || []).some((w) => matches(row, w))) return false; }
    if (sym === Op.and) { if (!(where[sym] || []).every((w) => matches(row, w))) return false; }
  }
  return true;
};
const sequelizeModel = (name, bucket) => ({
  findAll: async (o = {}) => W[bucket].filter((r) => matches(r, o.where)).map((r) => ({ ...r })),
  findOne: async (o = {}) => { const r = W[bucket].find((x) => matches(x, o.where)); return r ? { ...r } : null; },
  count: async (o = {}) => W[bucket].filter((r) => matches(r, o.where)).length,
  update: async (values, o = {}) => {
    W.writes.push({ model: name, op: 'update', values: { ...values }, where: { ...(o.where || {}) } });
    const hit = W[bucket].filter((r) => matches(r, o.where));
    hit.forEach((r) => Object.assign(r, values));
    return [hit.length];
  },
  create: async (values) => { W.writes.push({ model: name, op: 'create', values: { ...values } }); W[bucket].push({ ...values }); return { ...values }; },
  destroy: async (o = {}) => { W.writes.push({ model: name, op: 'destroy', where: { ...(o.where || {}) } }); return 1; },
});
module.exports = { sequelizeModel, matches, W };
`;

/* The models are NOT replaced as files. The live tree's model files declare
   associations between each other - RequestPlan.hasOne(Plan) and so on - and a
   stub file that is not a real Sequelize model makes those throw at load. So
   the real files load, and their QUERY METHODS are replaced in this process
   afterwards. The services hold the same objects, so they see the replacements.

   Every model C12 or either guard reads, and nothing else. */
const IN_MEMORY = {
    "models/User": ["User", "users"],
    "models/Site": ["Site", "sites"],
    "models/Company": ["Company", "companies"],
    "models/CompanyLicense": ["CompanyLicense", "companyLicenses"],
    "models/DIDNumber": ["DIDNumber", "didNumbers"],
    "models/SipDevice": ["SipDevice", "sipDevices"],
    "models/Role": ["Role", "roles"],
    "models/CustomRole": ["CustomRole", "customRoles"],
    "models/RoleFeature": ["RoleFeature", "roleFeatures"],
    "models/Plan": ["Plan", "plans"],
};

function writeStubs(dir) {
    const w = (rel, code) => {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), code);
    };

    w("c12-world.js", WORLD);
    w("c12-model.js", `require("./c12-world");\n${MODEL}`);

    /* A REAL Sequelize, constructed and never connected - the models this tree
       has that C12 does not touch still call Model.init on it, and a plain
       object has no model manager for that. Only `transaction` is replaced, by
       one that simply runs its callback: what the C12 services need from a
       transaction is that the read and the write happen together, and there is
       no second writer here to interleave with. */
    w("config/database.js",
        'const { Sequelize } = require("sequelize");\n'
        + 'const sequelize = new Sequelize("c12_test", "u", "p", { dialect: "mysql", logging: false });\n'
        + 'const { Transaction } = require("sequelize");\n'
        + 'sequelize.transaction = async (fn) => fn({ __fake: true, LOCK: Transaction.LOCK });\n'
        + 'require("../c12-world");\n'
        + 'sequelize.query = async (sql) => {\n'
        + '  if (!/ring_groups/.test(String(sql))) throw new Error("the harness only answers the ring_groups read: " + sql);\n'
        + '  return [global.__C12W.ringGroups.map((r) => ({ ...r })), []];\n'
        + '};\n'
        + 'module.exports = { sequelize, tenantDb: () => sequelize, __esModule: true };\n');

    /* The forward a refusal must never reach. */
    w("services/CampaignApiService.js",
        'require("../c12-world");\nconst W = global.__C12W;\n'
        + 'class CampaignApiError extends Error {}\n'
        + "const CampaignApiService = { callCampaignApi: async (p, m, b) => { W.forwards.push({ service: 'campaign', path: p, method: m, body: b }); return { success: true, data: { forwarded: true } }; } };\n"
        + 'module.exports = { CampaignApiService, CampaignApiError, __esModule: true };\n');
    w("services/TenantApiService.js",
        'require("../c12-world");\nconst W = global.__C12W;\n'
        + 'class TenantApiError extends Error {}\n'
        + "const forward = async (...a) => { W.forwards.push({ service: 'tenant', args: a }); return { success: true, data: {} }; };\n"
        + 'const TenantApiService = { callTenantApi: forward, callTenantApiWithAuth: forward, callTenantApiWithDb: forward };\n'
        + 'module.exports = { TenantApiService, TenantApiError, __esModule: true };\n');

    /* req.auth from a header. See the header of this file for why. */
    w("middlewares/AuthMiddleware.js",
        'const auth = (req, res, next) => {\n'
        + "  const raw = req.headers['x-c12-auth'];\n"
        + "  if (!raw) return res.status(401).json({ success: false, message: 'Un-authenticate or deleted User' });\n"
        + '  req.auth = JSON.parse(String(raw));\n'
        + '  return next();\n'
        + '};\n'
        + 'module.exports = auth; module.exports.default = auth; module.exports.__esModule = true;\n');
}

/** Replace the query methods on the real model objects, in this process. */
function useInMemoryModels(dir) {
    const { sequelizeModel } = require(path.join(dir, "c12-model.js"));
    for (const [rel, [name, bucket]] of Object.entries(IN_MEMORY)) {
        const loaded = requireWithShims(dir, path.join(dir, `${rel}.js`));
        const model = loaded.default || loaded;
        Object.assign(model, sequelizeModel(name, bucket));
    }
    /* The contact centres live in MongoDB, so this is a mongoose shape and not
       a sequelize one: .find().select().lean(). */
    const queues = requireWithShims(dir, path.join(dir, "models/QueueModel.js"));
    const Queue = queues.default || queues;
    const W = global.__C12W;
    const chain = (rows) => ({ select: () => chain(rows), lean: async () => rows.map((r) => ({ ...r })) });
    Queue.find = (q = {}) => chain(W.queues.filter((r) => !q.company_uuid || r.company_uuid === q.company_uuid));
}

/* ---- The app, mounted the way app.js mounts it ---------------------------- */

function buildApp(dir) {
    require(path.join(dir, "c12-world.js"));
    useInMemoryModels(dir);
    const express = require(path.join(scratch, "node_modules/express"));
    const app = express();
    app.use(express.json());
    /* EXACTLY the order the patcher produces in app.js: userRoute first, then
       mountC12, then the two routers whose registrations it edited. */
    app.use("/api/user", requireWithShims(dir, path.join(dir, "routers/userRoute.js")).default);
    requireWithShims(dir, path.join(dir, "lib/c12/mount.js")).mountC12(app);
    app.use("/api/call-queue", requireWithShims(dir, path.join(dir, "routers/callQueueRoute.js")).default);
    /* tenantRoute does `tenantRoute.use(tenantDepartment)` and nothing else
       for these paths, so mounting the department sub-router straight at
       /api/tenant gives the identical URLs without dragging in the whole
       tenant surface. The paths are the sub-router's own, unchanged. */
    app.use("/api/tenant", requireWithShims(dir, path.join(dir, "routers/TenantRouter/tenantDepartment.js")).default);
    return app;
}

function listen(app) {
    const server = http.createServer(app);
    return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function request(server, method, url, auth, body) {
    const options = {
        host: "127.0.0.1",
        port: server.address().port,
        method,
        path: url,
        headers: { "x-c12-auth": JSON.stringify(auth), "content-type": "application/json" },
    };
    return new Promise((resolve, reject) => {
        const req = http.request(options, (res) => {
            let text = "";
            res.on("data", (chunk) => { text += chunk; });
            res.on("end", () => {
                let json = null;
                try { json = JSON.parse(text); } catch { json = null; }
                resolve({ status: res.statusCode, body: json, text });
            });
        });
        req.on("error", reject);
        if (body !== undefined) req.write(JSON.stringify(body));
        req.end();
    });
}

/* ---- The world these pairs happen in -------------------------------------- */

/* The two offices. Real UUID shapes, because helpers/adminScope rejects a
   scope entry that is not one - `cleanUuidList` drops anything that does not
   look like a uuid, so "site-london" would read as an EMPTY scope and every
   scope check would fire. That is the live rule, not a harness quirk.
      1111… = London (the default office)   2222… = Leeds */
const OWNER = { uuid: "u-owner", company_uuid: "co-1", role: "ADMIN", db_name: "tenant_1", domain: "d", extension: "1000", first_name: "Olive", last_name: "Owner" };
const OFFICE_ADMIN = { uuid: "u-oadmin", company_uuid: "co-1", role: "SUB-ADMIN", db_name: "tenant_1", domain: "d", extension: "1001", first_name: "Sam", last_name: "Site" };

function resetWorld(W) {
    W.users.length = 0; W.sites.length = 0; W.companies.length = 0;
    W.companyLicenses.length = 0; W.didNumbers.length = 0; W.sipDevices.length = 0;
    W.roles.length = 0; W.customRoles.length = 0; W.roleFeatures.length = 0;
    W.plans.length = 0; W.queues.length = 0; W.writes.length = 0; W.forwards.length = 0;

    W.companies.push({ uuid: "co-1", name: "Acme", db_name: "tenant_1", caller_id_name: null, licenses: 2, plan_uuid: "plan-1", extension_pool_start: "1000", extension_pool_end: "1999" });
    /* One namespace: a DEPARTMENT in the tenant database and a CONTACT
       CENTRE in MongoDB hold extensions too, and a person may not be given
       either of them. */
    W.ringGroups.push({ uuid: "rg-support", name: "Support desk", extension: "1500" });
    W.queues.push({ _id: "q-sales", company_uuid: "co-1", name: "Sales queue", extension: "1600", members: [] });
    W.sites.push({ uuid: "11111111-1111-4111-8111-111111111111", company_uuid: "co-1", name: "London", is_default: "1", deleted_at: null, extension_prefix: null });
    W.sites.push({ uuid: "22222222-2222-4222-8222-222222222222", company_uuid: "co-1", name: "Leeds", is_default: "0", deleted_at: null, extension_prefix: null });

    /* The owner, the office admin, and three ordinary people. Ada is at London
       and holds 1200; Ben is at Leeds; Cara is at Leeds too. */
    W.users.push({ ...OWNER, status: "ACTIVE", site_uuid: "11111111-1111-4111-8111-111111111111", manager_uuid: null, role_uuid: "role-admin", custom_role_uuid: null, email: "olive@acme.test", deleted_at: null });
    W.users.push({ ...OFFICE_ADMIN, status: "ACTIVE", site_uuid: "22222222-2222-4222-8222-222222222222", manager_uuid: null, role_uuid: "role-subadmin", custom_role_uuid: null, email: "sam@acme.test", deleted_at: null });
    W.users.push({ uuid: "u-ada", company_uuid: "co-1", first_name: "Ada", last_name: "Adams", email: "ada@acme.test", status: "ACTIVE", extension: "1200", site_uuid: "11111111-1111-4111-8111-111111111111", manager_uuid: null, role_uuid: "role-agent", deleted_at: null });
    W.users.push({ uuid: "u-ben", company_uuid: "co-1", first_name: "Ben", last_name: "Brown", email: "ben@acme.test", status: "ACTIVE", extension: "1300", site_uuid: "22222222-2222-4222-8222-222222222222", manager_uuid: null, role_uuid: "role-agent", deleted_at: null });
    W.users.push({ uuid: "u-cara", company_uuid: "co-1", first_name: "Cara", last_name: "Clark", email: "cara@acme.test", status: "ACTIVE", extension: "1400", site_uuid: "22222222-2222-4222-8222-222222222222", manager_uuid: null, role_uuid: "role-agent", deleted_at: null });

    W.roles.push({ uuid: "role-admin", name: "ADMIN", role: "ADMIN" });
    W.roles.push({ uuid: "role-subadmin", name: "SUB-ADMIN", role: "SUB-ADMIN" });
    W.roles.push({ uuid: "role-agent", name: "AGENT", role: "AGENT" });
    W.plans.push({ uuid: "plan-1", name: "Business" });

    /* A tree in the majority shape measured on 181: account_setting wrapped in
       `access`. The office admin may edit people and sites. */
    const tree = {
        plan_features: {
            account_setting: { access: { USER: { action: { view: true, edit: true, add: true, delete: true } }, SITE: { action: { view: true, edit: true, delete: true } } } },
            virtual_numbers: { action: { update_forwarding: true, assign_number: true } },
            phone_system_action: { action: { view: true, edit: true, add: true, delete: true } },
        },
    };
    W.roleFeatures.push({ uuid: "rf-1", role_uuid: "role-subadmin", plan_uuid: "plan-1", permission: tree });
    W.roleFeatures.push({ uuid: "rf-2", role_uuid: "role-agent", plan_uuid: "plan-1", permission: tree });

    W.sipDevices.push({ uuid: "dev-boardroom", company_uuid: "co-1", sip_username: "2050_p1", label: "Boardroom", site_uuid: "11111111-1111-4111-8111-111111111111", user_uuid: null });
    W.sipDevices.push({ uuid: "dev-ada", company_uuid: "co-1", sip_username: "1200_p1", label: "Ada's desk", site_uuid: "11111111-1111-4111-8111-111111111111", user_uuid: "u-ada" });

    W.didNumbers.push({ uuid: "did-1", company_uuid: "co-1", did_number: "441234567890", caller_id_name: null, deleted_at: null });
}

/* ---- Run -------------------------------------------------------------------- */

let passed = 0;
let failed = 0;
const results = [];
async function pair(label, fn) {
    try {
        await fn();
        passed += 1;
        results.push(`  ok   ${label}`);
    } catch (error) {
        failed += 1;
        results.push(`  FAIL ${label}: ${error && error.message}`);
    }
}

(async () => {
    console.log("c12 routes over HTTP, through the real middleware");

    const dir = patchedTree("tree");
    const W = require(path.join(dir, "c12-world.js")) || global.__C12W;
    require(path.join(dir, "c12-world.js"));
    const world = global.__C12W;

    const app = buildApp(dir);
    const server = await listen(app);
    const call = (method, url, auth, body) => request(server, method, url, auth, body);

    const noWrites = (message) => assert.strictEqual(world.writes.length, 0, `${message} - but ${JSON.stringify(world.writes)}`);

    /* ---- 0. the chain itself is real ------------------------------------- */

    await pair("PAIR: no token is 401, a token gets past auth", async () => {
        const anonymous = await new Promise((resolve, reject) => {
            const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "GET", path: "/api/c12/rooms" }, (res) => {
                res.resume();
                res.on("end", () => resolve({ status: res.statusCode }));
            });
            req.on("error", reject);
            req.end();
        });
        assert.strictEqual(anonymous.status, 401, "an unauthenticated request was let through");
        resetWorld(world);
        const signedIn = await call("GET", "/api/c12/rooms", OWNER);
        assert.strictEqual(signedIn.status, 200, JSON.stringify(signedIn.body));
    });

    await pair("PAIR: an AGENT is refused by RoleGuard, the owner is not", async () => {
        resetWorld(world);
        const agent = { uuid: "u-ada", company_uuid: "co-1", role: "AGENT", db_name: "tenant_1" };
        const refused = await call("PUT", "/api/c12/extension/u-ben", agent, { extension: "1502" });
        assert.strictEqual(refused.status, 403, `an agent reached the handler: ${JSON.stringify(refused.body)}`);
        noWrites("RoleGuard refused and something was still written");
        const allowed = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "1502" });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
    });

    /* ---- 1. extensions ---------------------------------------------------- */

    await pair("PAIR 1: a duplicate extension across two offices is 409 and NAMES the holder; a free one is 200", async () => {
        resetWorld(world);
        /* Ada is at London on 1200. Ben is at Leeds. Giving Ben 1200 is one
           company, one namespace, two offices. */
        const refused = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "1200", site_uuid: "22222222-2222-4222-8222-222222222222" });
        assert.strictEqual(refused.status, 409, `expected 409, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        assert.strictEqual(refused.body.data.code, "IN_USE");
        assert.match(refused.body.message, /Ada Adams/, `the refusal does not name the holder: ${refused.body.message}`);
        noWrites("the duplicate was refused and something was still written");

        const allowed = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "1201", site_uuid: "22222222-2222-4222-8222-222222222222" });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
        const write = world.writes.find((w) => w.model === "User" && w.values.extension === "1201");
        assert.ok(write, `1201 was not written: ${JSON.stringify(world.writes)}`);
        assert.strictEqual(write.where.uuid, "u-ben");
    });

    await pair("PAIR 2: a reserved code is refused; the number beside it saves", async () => {
        resetWorld(world);
        const refused = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "911" });
        assert.strictEqual(refused.status, 422, `expected 422, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        assert.strictEqual(refused.body.data.code, "RESERVED");
        noWrites("a reserved code was refused and something was still written");

        /* 9110 too - a code that STARTS with an emergency number is as
           dangerous as the code itself. */
        const alsoRefused = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "9110" });
        assert.strictEqual(alsoRefused.status, 422, JSON.stringify(alsoRefused.body));
        assert.strictEqual(alsoRefused.body.data.code, "RESERVED");

        /* CONTROL: 9210 is not a reserved code and nothing holds it. */
        world.companies[0].extension_pool_start = "1000";
        world.companies[0].extension_pool_end = "9999";
        const allowed = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "9210" });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
    });

    await pair("PAIR 2b: a DEPARTMENT and a CONTACT CENTRE extension are refused by name; a free one saves", async () => {
        resetWorld(world);
        /* The three live in three different databases - people in MySQL,
           departments in the tenant database, contact centres in MongoDB - and
           share ONE namespace. If only the person check fires, the other two
           reads are silently failing and the allocator is guessing. */
        const department = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "1500" });
        assert.strictEqual(department.status, 409, `expected 409, got ${department.status}: ${JSON.stringify(department.body)}`);
        assert.match(department.body.message, /Support desk/, `the refusal does not name the department: ${department.body.message}`);
        noWrites("the department's extension was refused and something was still written");

        const contactCentre = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "1600" });
        assert.strictEqual(contactCentre.status, 409, `expected 409, got ${contactCentre.status}: ${JSON.stringify(contactCentre.body)}`);
        assert.match(contactCentre.body.message, /Sales queue/, `the refusal does not name the contact centre: ${contactCentre.body.message}`);
        noWrites("the contact centre's extension was refused and something was still written");

        /* CONTROL: a number held by nothing, in the same range. */
        const allowed = await call("PUT", "/api/c12/extension/u-ben", OWNER, { extension: "1501" });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
    });

    /* ---- 3 and 4. the manager line ---------------------------------------- */

    await pair("PAIR 3: a manager cycle is 409 and names the loop; the same chain the other way is 200", async () => {
        resetWorld(world);
        /* Build Ada -> Ben -> Cara, then try to make Cara report to Ada. */
        assert.strictEqual((await call("PUT", "/api/user/u-ada/manager", OWNER, { manager_uuid: "u-ben" })).status, 200);
        assert.strictEqual((await call("PUT", "/api/user/u-ben/manager", OWNER, { manager_uuid: "u-cara" })).status, 200);
        world.writes.length = 0;

        const refused = await call("PUT", "/api/user/u-cara/manager", OWNER, { manager_uuid: "u-ada" });
        assert.strictEqual(refused.status, 409, `expected 409, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        assert.strictEqual(refused.body.data.code, "CYCLE");
        assert.match(refused.body.message, /loop in the reporting line/);
        assert.match(refused.body.message, /Ada Adams/, `the refusal does not name the loop: ${refused.body.message}`);
        noWrites("the cycle was refused and something was still written");

        /* CONTROL: the same three people, the other way round. */
        resetWorld(world);
        assert.strictEqual((await call("PUT", "/api/user/u-cara/manager", OWNER, { manager_uuid: "u-ben" })).status, 200);
        const allowed = await call("PUT", "/api/user/u-ben/manager", OWNER, { manager_uuid: "u-ada" });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));

        /* Nothing else on the record moved. That is the whole reason this is
           not a field on /api/user/update. */
        const write = world.writes.find((w) => w.model === "User" && w.op === "update" && "manager_uuid" in w.values);
        assert.deepStrictEqual(Object.keys(write.values), ["manager_uuid"], `the write carried more than the manager: ${JSON.stringify(write.values)}`);
    });

    await pair("PAIR 4: an office admin reaching OUTSIDE their office is caught by the scope check; INSIDE it is not", async () => {
        resetWorld(world);
        /* THE GUARDS SHIP IN SHADOW. Every C12 route passes { mode: "report" },
           the way every other guarded router in this service does, so a scope
           refusal LOGS rather than refuses. Asserting a 403 here would be
           asserting something this package does not do - so what is asserted
           is the line an auditor reads on 181, which is the same evidence
           live pair 10 in the README asks for.

           Sam is a MANAGER at Leeds. effectiveScope gives a MANAGER with no
           stored scope their own location, so Sam reaches Leeds and not
           London. Ada is at London; Cara is at Leeds. */
        const manager = { ...OFFICE_ADMIN, role: "MANAGER" };
        const row = world.users.find((u) => u.uuid === "u-oadmin");
        row.role = "MANAGER";
        /* The scope an office admin is really configured with, in the place
           AdminScopeService reads it: settings.admin_scope on their own row,
           not the session. */
        row.settings = JSON.stringify({ admin_scope: { level: "location", location_uuids: ["22222222-2222-4222-8222-222222222222"] } });

        const lines = [];
        const realWarn = console.warn;
        console.warn = (...args) => { lines.push(args.map(String).join(" ")); };
        let outside;
        let inside;
        try {
            outside = await call("PUT", "/api/user/u-ada/manager", manager, { manager_uuid: "u-ben" });
            inside = await call("PUT", "/api/user/u-cara/manager", manager, { manager_uuid: "u-ben" });
        } finally {
            console.warn = realWarn;
        }

        const scopeLines = lines.filter((l) => l.includes("permissionGuard: report mode, would have refused") && l.includes('"reason":"scope"'));
        const aboutAda = scopeLines.filter((l) => l.includes("u-ada"));
        const aboutCara = scopeLines.filter((l) => l.includes("u-cara"));

        assert.strictEqual(aboutAda.length, 1,
            `the scope check did not fire for a person at another office. Lines seen: ${JSON.stringify(lines)}`);
        assert.match(aboutAda[0], /"scope_level":"location"/);
        assert.match(aboutAda[0], /"scope_source":"stored"/, "the fixture's scope was not the one read");
        assert.match(aboutAda[0], /"target_site":"11111111-1111-4111-8111-111111111111"/);
        /* CONTROL: the same verb, the same caller, a person at THEIR office.
           No line at all - which is what makes the line above a reading. */
        assert.deepStrictEqual(aboutCara, [],
            `the scope check fired for somebody at the caller's own office: ${JSON.stringify(aboutCara)}`);

        /* In report mode both go through, and both really write. */
        assert.strictEqual(outside.status, 200, JSON.stringify(outside.body));
        assert.strictEqual(inside.status, 200, JSON.stringify(inside.body));
    });

    /* ---- 5. the caller-ID name -------------------------------------------- */

    await pair("PAIR 5: a caller-ID name with & or 16 characters is 422; a valid one is 200 and lands in companies.caller_id_name", async () => {
        resetWorld(world);
        const ampersand = await call("POST", "/api/c12/company/caller-id-name", OWNER, { name: "Smith & Sons" });
        assert.strictEqual(ampersand.status, 422, `expected 422, got ${ampersand.status}: ${JSON.stringify(ampersand.body)}`);
        noWrites("the & was refused and something was still written");

        const tooLong = await call("POST", "/api/c12/company/caller-id-name", OWNER, { name: "ABCDEFGHIJKLMNOP" });
        assert.strictEqual(String("ABCDEFGHIJKLMNOP").length, 16);
        assert.strictEqual(tooLong.status, 422, `expected 422, got ${tooLong.status}: ${JSON.stringify(tooLong.body)}`);
        noWrites("the 16th character was refused and something was still written");

        /* CONTROL: 15 characters, no punctuation the dialplan cannot carry. */
        const allowed = await call("POST", "/api/c12/company/caller-id-name", OWNER, { name: "Acme Telecom UK" });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));

        /* The column the SWITCH reads. fs-xml-api's c12_caller_id_name.py says
           `SELECT caller_id_name FROM companies WHERE uuid = %s`, so a name
           saved anywhere else would never reach a call. */
        const switchPackage = fs.readFileSync(
            path.join(REPO, "backend-patches/fs-xml-api/c12-caller-id-name/c12_caller_id_name.py"), "utf8");
        assert.match(switchPackage, /SELECT caller_id_name FROM companies WHERE uuid/,
            "the switch package no longer reads companies.caller_id_name - this assertion is stale");
        const write = world.writes.find((w) => w.model === "Company" && w.op === "update");
        assert.ok(write, `nothing was written to companies: ${JSON.stringify(world.writes)}`);
        assert.ok("caller_id_name" in write.values,
            `the name did not go into companies.caller_id_name: ${JSON.stringify(write.values)}`);
        assert.strictEqual(write.values.caller_id_name, "Acme Telecom UK");
        assert.strictEqual(write.where.uuid, "co-1");
    });

    /* ---- 6. the default office -------------------------------------------- */

    await pair("PAIR 6: un-flagging the default office with no successor is 409; with one it is 200", async () => {
        resetWorld(world);
        const refused = await call("DELETE", "/api/c12/office/11111111-1111-4111-8111-111111111111", OWNER);
        assert.strictEqual(refused.status, 409, `expected 409, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        assert.ok(["NO_SUCCESSOR", "IS_DEFAULT"].includes(refused.body.data.code), refused.body.data.code);
        noWrites("the default office was refused and something was still written");

        const allowed = await call("DELETE", "/api/c12/office/11111111-1111-4111-8111-111111111111?successor=22222222-2222-4222-8222-222222222222", OWNER);
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
        /* The successor becomes the default in the SAME reading - there is no
           moment where the company has none. */
        const leeds = world.sites.find((s) => s.uuid === "22222222-2222-4222-8222-222222222222");
        assert.ok(["1", 1, true, "true"].includes(leeds.is_default), `Leeds is not the default: ${leeds.is_default}`);
    });

    /* ---- 7. contact-centre licences --------------------------------------- */

    await pair("PAIR 7: over the licence ceiling is refused with the exact sentence and NOTHING is forwarded; a free seat forwards", async () => {
        resetWorld(world);
        /* Two licences, two people already seated in another queue. */
        world.companies[0].licenses = 2;
        world.queues.length = 0;
        world.queues.push({ _id: "q-sales", company_uuid: "co-1", members: [{ user_uuid: "u-ada" }, { user_uuid: "u-ben" }] });

        const refused = await call("POST", "/api/call-queue/save", OWNER, {
            uuid: "q-support", name: "Support", members: [{ user_uuid: "u-cara", extension: "1400" }],
        });
        assert.strictEqual(refused.status, 422, `expected the guard's 422, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        /* The sentence the spec names, word for word, is the start of it. What
           follows is the module's own "Adding 1 more would need 3." - kept,
           because an admin who is told the ceiling still has to be told how
           far over it they are. Both are asserted so neither can drift. */
        assert.ok(refused.body.message.startsWith("No contact-centre licences left — 2 of 2 in use."),
            `the sentence is not the one named: ${JSON.stringify(refused.body.message)}`);
        assert.strictEqual(refused.body.message,
            "No contact-centre licences left — 2 of 2 in use. Adding 1 more would need 3.",
            `the whole sentence has drifted: ${JSON.stringify(refused.body.message)}`);
        assert.strictEqual(world.forwards.length, 0,
            `the refusal still forwarded to campaign-api: ${JSON.stringify(world.forwards)}`);

        /* CONTROL: buy a third licence, save the identical roster. */
        world.companies[0].licenses = 3;
        const allowed = await call("POST", "/api/call-queue/save", OWNER, {
            uuid: "q-support", name: "Support", members: [{ user_uuid: "u-cara", extension: "1400" }],
        });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
        assert.strictEqual(world.forwards.length, 1, "the allowed roster was not forwarded");
        assert.strictEqual(world.forwards[0].path, "queue/upsert");

        /* SECOND CONTROL: a seat follows the PERSON. The same two people in a
           second queue cost nothing, even back at two licences. */
        world.companies[0].licenses = 2;
        world.forwards.length = 0;
        const sameSeats = await call("POST", "/api/call-queue/save", OWNER, {
            uuid: "q-second", name: "Second", members: [{ user_uuid: "u-ada" }, { user_uuid: "u-ben" }],
        });
        assert.strictEqual(sameSeats.status, 200, `a seat did not follow the person: ${JSON.stringify(sameSeats.body)}`);
        assert.strictEqual(world.forwards.length, 1);
    });

    /* ---- 8. rooms as department members ------------------------------------ */

    await pair("PAIR 8: a room with an authority role is 422; the same room as an ordinary member is 200", async () => {
        resetWorld(world);
        const room = { value: "2050", label: "Boardroom", device_uuid: "dev-boardroom" };

        const refused = await call("POST", "/api/tenant/department/upsert/dept-1", OWNER, {
            name: "Sales", site: { uuid: "11111111-1111-4111-8111-111111111111" },
            members: [{ ...room, role: "SUPERVISOR" }],
        });
        assert.strictEqual(refused.status, 422, `expected 422, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        assert.match(refused.body.message, /Boardroom/, `the refusal does not name the room: ${refused.body.message}`);
        assert.strictEqual(world.forwards.length, 0, "the refusal still forwarded to tenant-api");

        /* CONTROL: the same room, in the same department, with no authority. */
        const allowed = await call("POST", "/api/tenant/department/upsert/dept-1", OWNER, {
            name: "Sales", site: { uuid: "11111111-1111-4111-8111-111111111111" },
            members: [{ ...room, role: "OPERATOR" }],
        });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));

        /* SECOND CONTROL: a PERSON may hold the role the room could not. */
        const person = await call("POST", "/api/tenant/department/upsert/dept-1", OWNER, {
            name: "Sales", site: { uuid: "11111111-1111-4111-8111-111111111111" },
            members: [{ value: "1200", label: "Ada Adams", user_uuid: "u-ada", email: "ada@acme.test", role: "SUPERVISOR" }],
        });
        assert.strictEqual(person.status, 200, `a person was refused the role: ${JSON.stringify(person.body)}`);
    });

    await pair("PAIR 9: a room cannot manage a group; a person can", async () => {
        resetWorld(world);
        const refused = await call("POST", "/api/tenant/department/upsert/dept-1", OWNER, {
            name: "Sales", site: { uuid: "11111111-1111-4111-8111-111111111111" }, members: [],
            manager: { value: "2050", label: "Boardroom", device_uuid: "dev-boardroom" },
        });
        assert.strictEqual(refused.status, 422, `expected 422, got ${refused.status}: ${JSON.stringify(refused.body)}`);
        assert.match(refused.body.message, /cannot manage a group/);

        const allowed = await call("POST", "/api/tenant/department/upsert/dept-1", OWNER, {
            name: "Sales", site: { uuid: "11111111-1111-4111-8111-111111111111" }, members: [],
            manager: { value: "1200", label: "Ada Adams", user_uuid: "u-ada", email: "ada@acme.test" },
        });
        assert.strictEqual(allowed.status, 200, JSON.stringify(allowed.body));
    });

    /* ---- 10. the picker the screens need ----------------------------------- */

    await pair("PAIR 10: the manager search offers nobody the save would refuse, and always the current manager", async () => {
        resetWorld(world);
        assert.strictEqual((await call("PUT", "/api/user/u-ada/manager", OWNER, { manager_uuid: "u-ben" })).status, 200);

        const listed = await call("GET", "/api/c12/people/search?person=u-ada&q=", OWNER);
        assert.strictEqual(listed.status, 200, JSON.stringify(listed.body));
        const candidates = listed.body.data.result.candidates;
        assert.ok(Array.isArray(candidates) && candidates.length > 0, JSON.stringify(listed.body));
        assert.ok(!candidates.some((c) => c.uuid === "u-ada"), "the picker offered the person themselves");
        assert.strictEqual(candidates[0].uuid, "u-ben", "the current manager is not first");
        assert.strictEqual(candidates[0].is_current, true);

        /* Everybody offered must really be acceptable to the save. */
        for (const candidate of candidates) {
            const tried = await call("PUT", "/api/user/u-ada/manager", OWNER, { manager_uuid: candidate.uuid });
            assert.strictEqual(tried.status, 200, `the picker offered ${candidate.name}, which the save refused: ${JSON.stringify(tried.body)}`);
        }

        /* CONTROL: the search really narrows. */
        const narrowed = await call("GET", "/api/c12/people/search?person=u-ada&q=cara", OWNER);
        const names = narrowed.body.data.result.candidates.map((c) => c.name);
        assert.ok(names.includes("Cara Clark"), `the search lost Cara: ${names.join(", ")}`);
        assert.ok(!names.includes("Olive Owner"), `the search did not narrow: ${names.join(", ")}`);
    });

    await new Promise((resolve) => server.close(resolve));

    /* ---- The mutant --------------------------------------------------------- */

    await pair("MUTANT: with the licence gate taken out, the refused roster goes through", async () => {
        const mutantDir = patchedTree("mutant");
        const routerPath = path.join(mutantDir, "routers/callQueueRoute.js");
        const code = fs.readFileSync(routerPath, "utf8");
        const without = code.replace(
            /\/\*MCM_C12_V1\*\/require\("\.\.\/middlewares\/C12MembershipGuards"\)\.C12QueueLicenceGuard, /,
            "");
        assert.notStrictEqual(without, code, "the mutant removed nothing - the gate is not where this test thinks");
        fs.writeFileSync(routerPath, without);

        /* A fresh process, because the first tree's modules are cached and
           mongoose will not register a model twice. */
        const driver = path.join(scratch, "mutant-driver.cjs");
        fs.writeFileSync(driver, `
const http = require("http");
const path = require("path");
const dir = ${JSON.stringify(mutantDir)};
require(path.join(dir, "c12-world.js"));
const W = global.__C12W;
const express = require(${JSON.stringify(path.join(scratch, "node_modules/express"))});
const app = express();
app.use(express.json());
app.use("/api/call-queue", require(path.join(dir, "routers/callQueueRoute.js")).default);
W.companies.push({ uuid: "co-1", licenses: 2 });
W.queues.push({ _id: "q-sales", company_uuid: "co-1", members: [{ user_uuid: "u-ada" }, { user_uuid: "u-ben" }] });
const server = http.createServer(app).listen(0, "127.0.0.1", () => {
  const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST", path: "/api/call-queue/save",
    headers: { "content-type": "application/json", "x-c12-auth": JSON.stringify({ uuid: "u-owner", company_uuid: "co-1", role: "ADMIN" }) } }, (res) => {
    let text = ""; res.on("data", (c) => { text += c; });
    res.on("end", () => { console.log(JSON.stringify({ status: res.statusCode, forwards: W.forwards.length })); server.close(); });
  });
  req.write(JSON.stringify({ uuid: "q-support", name: "Support", members: [{ user_uuid: "u-cara", extension: "1400" }] }));
  req.end();
});
`);
        const run = spawnSync(process.execPath, [driver], { encoding: "utf8" });
        assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
        const answer = JSON.parse(run.stdout.trim().split("\n").pop());
        assert.strictEqual(answer.status, 200, `the mutant still refused - this harness cannot see the gate: ${JSON.stringify(answer)}`);
        assert.strictEqual(answer.forwards, 1, "the mutant refused to forward, so the gate was not what was removed");
    });

    results.forEach((line) => console.log(line));
    fs.rmSync(scratch, { recursive: true, force: true });
    console.log(`c12 routes over HTTP: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
})().catch((error) => {
    console.error(`REFUSED: the harness could not run: ${error && error.stack}`);
    process.exit(2);
});
