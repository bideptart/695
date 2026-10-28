"use strict";
/* SAFE_EXPIRY: the REAL planInactive / releaseInactiveDID code - the live one
   and the one patch_dist.py writes - run side by side against recording model
   stand-ins.
     off + no licensing company   -> exactly the same calls as the live code
     off + a licensing company    -> that company is never touched
     on                           -> no user / device / number write at all,
                                     one "SAFE_EXPIRY would ..." line */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { LIB } = require("./world.cjs");

const SOURCE = process.env.LICENSING_SOURCE_DIST || "/var/www/prod/default-api/dist";
const NM = process.env.LICENSING_NODE_MODULES || "/var/www/prod/default-api/node_modules";
const have = fs.existsSync(path.join(SOURCE, "controllers/CronController.js")) && fs.existsSync(path.join(NM, "moment"));
const KIT = path.join(__dirname, "..");

function patchedCron() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lic-safe-"));
  for (const f of ["app.js", "controllers/CronController.js", "routers/paymentRoute.js", "routers/userRoute.js", "routers/companyAddonRoute.js", "models/DIDNumber.js",
    "middlewares/AuthMiddleware.js", "middlewares/AdminMiddleware.js", "services/RoleResolverService.js", "services/AdminScopeService.js", "config/database.js"]) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(SOURCE, f), path.join(dir, f));
  }
  execFileSync("python3", [path.join(KIT, "patch_dist.py"), dir]);
  const text = fs.readFileSync(path.join(dir, "controllers/CronController.js"), "utf8");
  fs.rmSync(dir, { recursive: true, force: true });
  return text;
}

const between = (src, a, b) => {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `${a} .. ${b}`);
  return src.slice(i, j);
};

/* The standard TypeScript __awaiter, as at the top of every dist file. */
const __awaiter = function (thisArg, _arguments, P, generator) {
  function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
  return new (P || (P = Promise))(function (resolve, reject) {
    function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
    function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
    function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
    step((generator = generator.apply(thisArg, _arguments || [])).next());
  });
};

function build(src, { companies, licensed = [], dids = {}, users = {} }) {
  const calls = [];
  const logs = [];
  const moment = require(path.join(NM, "moment"));
  const sequelize = require(path.join(NM, "sequelize"));
  const rec = (name) => async (...args) => { calls.push([name, JSON.parse(JSON.stringify(args, (k, v) => (typeof v === "symbol" ? String(v) : v)))]); };
  const models = {
    Company_1: { default: { findAll: async () => companies.map((c) => Object.assign({}, c)) } },
    User_1: { default: { update: rec("User.update"), count: async ({ where }) => users[where.company_uuid] || 0, findOne: async () => null } },
    DeviceSecurityModel_1: { default: { destroy: rec("Device.destroy") } },
    DIDNumber_1: { default: { findAll: async ({ where }) => (dids[where.company_uuid] || []).map((n, k) => ({ uuid: `${where.company_uuid}-${k}`, did_number: n })), count: async ({ where }) => (dids[where.company_uuid] || []).length } },
    CommonHelper_1: { default: { releaseDidForwarding: rec("releaseDidForwarding") } },
  };
  const safe = require(path.join(LIB, "safeExpiry.js"));
  const safeStub = Object.assign({}, safe, { licensingCompanies: async () => new Set(licensed), wouldDeactivate: (U, c) => safe.wouldDeactivate(U, c, (l) => logs.push(l)), wouldRelease: (D, c) => safe.wouldRelease(D, c, (l) => logs.push(l)) });
  const req = (p) => { if (p === "../helpers/licensing/safeExpiry") return safeStub; throw new Error(`unexpected require ${p}`); };
  const quiet = { log: (l) => logs.push(String(l)), error: (l) => logs.push(String(l)) };
  const methods = between(src, "    releaseInactiveDID() {", "    releaseDidNumberWithRetry(") + between(src, "    planInactive() {", "    azureTtsVoices() {");
  const Klass = new Function("__awaiter", "Company_1", "User_1", "DeviceSecurityModel_1", "DIDNumber_1", "CommonHelper_1", "moment_1", "sequelize_1", "require", "console",
    `return class Cron { ${methods} };`)(__awaiter, models.Company_1, models.User_1, models.DeviceSecurityModel_1, models.DIDNumber_1, models.CommonHelper_1, { default: moment }, sequelize, req, quiet);
  return { cron: new Klass(), calls, logs };
}

const world = {
  companies: [{ uuid: "c-old", db_name: "mcm_old" }, { uuid: "c-lic", db_name: "mcm_lic" }],
  dids: { "c-old": ["+1555000001", "+1555000002"], "c-lic": ["+1555000009"] },
  users: { "c-old": 4, "c-lic": 3 },
};

const withEnv = async (v, fn) => {
  const was = process.env.LICENSING_SAFE_EXPIRY;
  if (v === undefined) delete process.env.LICENSING_SAFE_EXPIRY; else process.env.LICENSING_SAFE_EXPIRY = v;
  try { return await fn(); } finally { if (was === undefined) delete process.env.LICENSING_SAFE_EXPIRY; else process.env.LICENSING_SAFE_EXPIRY = was; }
};

test("SAFE_EXPIRY=off with no licensing company: the patched jobs make EXACTLY the live jobs' calls and return the same", { skip: !have && "no source dist" }, async () => {
  const live = fs.readFileSync(path.join(SOURCE, "controllers/CronController.js"), "utf8");
  const patched = patchedCron();
  await withEnv("off", async () => {
    const a = build(live, world);
    const b = build(patched, world);
    const ra = [await a.cron.planInactive(), await a.cron.releaseInactiveDID()];
    const rb = [await b.cron.planInactive(), await b.cron.releaseInactiveDID()];
    assert.deepEqual(rb, ra);
    assert.deepEqual(b.calls, a.calls, "identical writes, in the same order");
    assert.ok(a.calls.some((c) => c[0] === "User.update") && a.calls.some((c) => c[0] === "releaseDidForwarding"), "the live code does write");
    assert.deepEqual(b.logs, a.logs, "identical log lines");
  });
});

test("SAFE_EXPIRY=off: a licensing company is never touched by the old jobs", { skip: !have && "no source dist" }, async () => {
  const patched = patchedCron();
  await withEnv("off", async () => {
    const b = build(patched, Object.assign({ licensed: ["c-lic"] }, world));
    await b.cron.planInactive();
    await b.cron.releaseInactiveDID();
    const touched = JSON.stringify(b.calls);
    assert.ok(touched.includes("c-old"));
    assert.ok(!touched.includes("c-lic") && !touched.includes("mcm_lic"), "nothing for the licensing company");
  });
});

test("SAFE_EXPIRY on (also when unset): no user, device or number write for ANY company; it logs what it would do", { skip: !have && "no source dist" }, async () => {
  const patched = patchedCron();
  for (const v of [undefined, "on", "ON"]) {
    await withEnv(v, async () => {
      const b = build(patched, world);
      assert.equal(await b.cron.planInactive(), "Success");
      assert.equal(await b.cron.releaseInactiveDID(), "Success");
      assert.deepEqual(b.calls, [], `no writes (LICENSING_SAFE_EXPIRY=${v})`);
      assert.ok(b.logs.some((l) => /planInactive SAFE_EXPIRY would deactivate 7 users in 2 companies/.test(l)), b.logs.join("\n"));
      assert.ok(b.logs.some((l) => /releaseInactiveDID SAFE_EXPIRY would release 3 numbers of 2 companies/.test(l)));
    });
  }
});

test("patch_dist adds licensing renew/pay routes to the plan-renewal session allow-list", { skip: !have && "no source dist" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lic-auth-"));
  try {
    for (const f of ["app.js", "controllers/CronController.js", "routers/paymentRoute.js", "routers/userRoute.js", "routers/companyAddonRoute.js", "models/DIDNumber.js",
      "middlewares/AuthMiddleware.js", "middlewares/AdminMiddleware.js", "services/RoleResolverService.js", "services/AdminScopeService.js", "config/database.js"]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(SOURCE, f), path.join(dir, f));
    }
    execFileSync("python3", [path.join(KIT, "patch_dist.py"), dir]);
    const auth = fs.readFileSync(path.join(dir, "middlewares/AuthMiddleware.js"), "utf8");
    for (const r of ["GET:/api/licensing/snapshot", "POST:/api/licensing/renewal/simulate", "POST:/api/licensing/wallet/top-up", "POST:/api/payment/plan-renew"]) assert.ok(auth.includes(`"${r}"`), r);
    execFileSync("node", ["--check", path.join(dir, "middlewares/AuthMiddleware.js")]);
    execFileSync("node", ["--check", path.join(dir, "controllers/CronController.js")]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
