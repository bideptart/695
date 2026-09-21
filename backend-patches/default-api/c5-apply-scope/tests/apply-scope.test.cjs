/* The apply-scope endpoint, driven the way Express drives it.
 *
 * REAL: `src/controllers/CompanyApplyScopeController.js` (the file the patcher
 * installs) and `../c5-settings-resolver/src/services/settingsResolver.js` (the
 * feature table it re-decides from). The route file is patched by the real
 * patcher and asserted, so a patcher that stopped mounting the route fails here.
 *
 * STUBBED, because they are I/O: `models/User`, `config/database` (a
 * transaction that records commit and rollback), `CompanyPolicyService`,
 * `SitePolicyService`, `AuditLogService`.
 *
 * THE FOUR PROPERTIES, each with the control that makes it mean something:
 *
 *   transactional  a failure half way through rolls back and writes nobody —
 *                  paired with a clean run that commits
 *   idempotent     the second run of the same plan writes nothing — paired with
 *                  a first run that writes
 *   safe           a rule the table does not govern, and a person an office
 *                  lock holds, are both dropped — paired with the same request
 *                  succeeding for a reachable person
 *   audited        one entry per run with the counts — paired with a dry run,
 *                  which records none
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const PACKAGE = path.dirname(HERE);
const RESOLVER_PACKAGE = path.join(path.dirname(PACKAGE), "c5-settings-resolver");

/* ---- Build a dist tree and patch the route with the real patcher -------- */

const root = fs.mkdtempSync(path.join(os.tmpdir(), "c5-apply-scope-"));
["routers", "controllers", "services", "models", "config", "helpers", "middlewares"].forEach((dir) =>
  fs.mkdirSync(path.join(root, "dist", dir), { recursive: true }),
);
fs.copyFileSync(
  path.join(PACKAGE, "live", "companySelfRoute.live.js"),
  path.join(root, "dist", "routers", "companySelfRoute.js"),
);
/* The patcher refuses without the resolver, which is the dependency order it
   documents. Installing it here is also the control for that refusal. */
fs.copyFileSync(
  path.join(RESOLVER_PACKAGE, "src", "services", "settingsResolver.js"),
  path.join(root, "dist", "services", "settingsResolver.js"),
);

execFileSync(
  "python3",
  [path.join(PACKAGE, "patch_c5_apply_scope.py"), "--root", root, "--apply"],
  { stdio: "pipe" },
);

const patchedRoute = fs.readFileSync(path.join(root, "dist", "routers", "companySelfRoute.js"), "utf8");
assert.ok(patchedRoute.includes("C5_APPLY_SCOPE"), "the patcher did not mark the route");
assert.ok(
  patchedRoute.includes('companySelfRoute.post("/apply-scope"'),
  "the route was not mounted",
);
assert.ok(
  patchedRoute.includes("RoleGuard_1.RequireAdminRole"),
  "the route lost its admin guard",
);
assert.ok(
  fs.existsSync(path.join(root, "dist", "controllers", "CompanyApplyScopeController.js")),
  "the controller was not installed",
);

/* CONTROL for the dependency refusal: the same patcher on a tree with no
   resolver must refuse, and leave the route alone. */
{
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "c5-apply-scope-bare-"));
  fs.mkdirSync(path.join(bare, "dist", "routers"), { recursive: true });
  fs.copyFileSync(
    path.join(PACKAGE, "live", "companySelfRoute.live.js"),
    path.join(bare, "dist", "routers", "companySelfRoute.js"),
  );
  let refused = false;
  try {
    execFileSync("python3", [path.join(PACKAGE, "patch_c5_apply_scope.py"), "--root", bare, "--apply"], { stdio: "pipe" });
  } catch (error) {
    refused = true;
  }
  const untouched = fs.readFileSync(path.join(bare, "dist", "routers", "companySelfRoute.js"), "utf8");
  fs.rmSync(bare, { recursive: true, force: true });
  assert.ok(refused, "the patcher applied without the resolver it requires");
  assert.ok(!untouched.includes("C5_APPLY_SCOPE"), "a refused run still wrote to the route");
}

/* ---- The stubs ---------------------------------------------------------- */

let stored = {};
let updates = [];
let audits = [];
let committed = 0;
let rolledBack = 0;
let failOnUuid = null;
let companyPolicy = { source: "company_settings", settings: {} };
let officePolicy = { source: "none", settings: null };

const write = (file, body) => fs.writeFileSync(path.join(root, "dist", file), body);

write(
  "models/User.js",
  `module.exports = { __esModule: true, default: {
     findOne: async (q) => global.__AS_STORED[q.where.uuid] && q.where.company_uuid === "co-1" ? global.__AS_STORED[q.where.uuid] : null,
     update: async (values, opts) => {
       if (global.__AS_FAIL === opts.where.uuid) throw new Error("write failed");
       global.__AS_UPDATES.push({ uuid: opts.where.uuid, values });
     },
   } };`,
);
write(
  "config/database.js",
  `module.exports = { sequelize: { transaction: async () => ({
     commit: async () => { global.__AS_COMMITS += 1; },
     rollback: async () => { global.__AS_ROLLBACKS += 1; },
   }) } };`,
);
write(
  "services/CompanyPolicyService.js",
  `module.exports = { __esModule: true, default: { readPolicy: async () => global.__AS_COMPANY } };`,
);
write(
  "services/SitePolicyService.js",
  `module.exports = { __esModule: true, default: { effective: async () => global.__AS_OFFICE } };`,
);
write(
  "services/AuditLogService.js",
  `module.exports = { __esModule: true, default: { record: async (actor, event) => { global.__AS_AUDITS.push({ actor, event }); } } };`,
);

/* `"type": "module"` in this repo's package.json makes a bare `.js` an ES
   module, so the CommonJS dist tree is loaded through a `.cjs` mirror. */
const cjsRoot = path.join(root, "cjs");
const mirror = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const body = fs.readFileSync(from, "utf8").replace(/require\("(\.\.?\/[^"]+)"\)/g, (whole, target) =>
    target.endsWith(".cjs") ? whole : `require("${target}.cjs")`,
  );
  fs.writeFileSync(to, body);
};
[
  ["controllers/CompanyApplyScopeController.js", "controllers/CompanyApplyScopeController.cjs"],
  ["services/settingsResolver.js", "services/settingsResolver.cjs"],
  ["services/CompanyPolicyService.js", "services/CompanyPolicyService.cjs"],
  ["services/SitePolicyService.js", "services/SitePolicyService.cjs"],
  ["services/AuditLogService.js", "services/AuditLogService.cjs"],
  ["models/User.js", "models/User.cjs"],
  ["config/database.js", "config/database.cjs"],
].forEach(([from, to]) => mirror(path.join(root, "dist", from), path.join(cjsRoot, to)));

void Module;
const Controller = require(path.join(cjsRoot, "controllers", "CompanyApplyScopeController.cjs")).default;
const controller = new Controller();

/* ---- Driving it the way Express does ------------------------------------ */

const AUTH = { uuid: "admin-1", company_uuid: "co-1", role: "ADMIN" };

const person = (uuid, settings, siteUuid) => ({
  uuid,
  site_uuid: siteUuid || null,
  settings,
});

const call = async (body, auth = AUTH) => {
  global.__AS_STORED = stored;
  global.__AS_UPDATES = updates;
  global.__AS_AUDITS = audits;
  global.__AS_COMPANY = companyPolicy;
  global.__AS_OFFICE = officePolicy;
  global.__AS_FAIL = failOnUuid;
  global.__AS_COMMITS = committed;
  global.__AS_ROLLBACKS = rolledBack;

  const outcome = { status: null, body: null };
  const res = {
    status(code) {
      outcome.status = code;
      return {
        json(payload) {
          outcome.body = payload;
          return payload;
        },
      };
    },
  };
  await controller.run({ auth, body }, res);
  committed = global.__AS_COMMITS;
  rolledBack = global.__AS_ROLLBACKS;
  return outcome;
};

const reset = () => {
  stored = {
    chose: person("chose", { recording: { automatic: { enabled: false } } }),
    alsoChose: person("alsoChose", { recording: { automatic: { enabled: false } } }),
    inOffice: person("inOffice", { recording: { automatic: { enabled: false } } }, "site-1"),
  };
  updates = [];
  audits = [];
  committed = 0;
  rolledBack = 0;
  failOnUuid = null;
  companyPolicy = { source: "company_settings", settings: {} };
  officePolicy = { source: "none", settings: null };
};

const WANTED = { recording: { automatic: { enabled: true }, apply: true, locked: false } };
const request = (extra) =>
  Object.assign(
    {
      scope: "everyone",
      level: "company",
      fields: ["recording"],
      dry_run: false,
      run_id: "run-1",
      people: [
        { uuid: "chose", settings: WANTED },
        { uuid: "alsoChose", settings: WANTED },
      ],
    },
    extra || {},
  );

let passed = 0;
let failed = 0;
const check = async (name, fn) => {
  reset();
  try {
    await fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}\n  ${error.message}`);
  }
};

const run = async () => {
  /* ===== It works at all ================================================ */

  await check("a run writes the people it was given", async () => {
    const out = await call(request());
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(out.body.data.changed, 2);
    assert.strictEqual(updates.length, 2);
    assert.strictEqual(updates[0].values.settings.recording.automatic.enabled, true);
  });

  await check("and the company's rule flags never land on a person", async () => {
    await call(request());
    assert.strictEqual(updates[0].values.settings.recording.apply, undefined);
    assert.strictEqual(updates[0].values.settings.recording.locked, undefined);
  });

  await check("nothing else on their record is touched", async () => {
    stored.chose = person("chose", {
      recording: { automatic: { enabled: false } },
      voicemail_pin: { value: "4821" },
    });
    await call(request({ people: [{ uuid: "chose", settings: WANTED }] }));
    assert.strictEqual(updates[0].values.settings.voicemail_pin.value, "4821");
  });

  /* ===== TRANSACTIONAL =================================================== */

  await check("TRANSACTIONAL: a clean run commits", async () => {
    await call(request());
    assert.strictEqual(committed, 1, "the run did not commit");
    assert.strictEqual(rolledBack, 0);
  });

  await check("TRANSACTIONAL: a failure half way rolls back and writes nobody", async () => {
    failOnUuid = "alsoChose";
    const out = await call(request());
    assert.strictEqual(out.status, 500);
    assert.strictEqual(rolledBack, 1, "the transaction was not rolled back");
    assert.strictEqual(committed, 0, "a failed run committed");
    assert.ok(/again safely/.test(out.body.message), "the message does not say it is safe to retry");
  });

  await check("TRANSACTIONAL: and no audit entry is written for a run that did not happen", async () => {
    failOnUuid = "alsoChose";
    await call(request());
    assert.strictEqual(audits.length, 0);
  });

  /* ===== IDEMPOTENT ====================================================== */

  await check("IDEMPOTENT: the second run of the same plan writes nothing", async () => {
    const first = await call(request());
    assert.strictEqual(first.body.data.changed, 2, "the first run did not write");

    /* The people now hold what the run wrote, which is the state a repeat
       finds. */
    updates.forEach((update) => {
      stored[update.uuid] = person(update.uuid, update.values.settings);
    });
    updates.length = 0;
    const second = await call(request());
    assert.strictEqual(second.body.data.changed, 0, "the second run wrote again");
    assert.strictEqual(second.body.data.unchanged, 2);
    assert.strictEqual(second.body.data.already_run, true, "a repeat was not reported as one");
    assert.strictEqual(updates.length, 0);
  });

  await check("IDEMPOTENT: and the repeat records no audit entry", async () => {
    stored.chose = person("chose", { recording: { automatic: { enabled: true } } });
    stored.alsoChose = person("alsoChose", { recording: { automatic: { enabled: true } } });
    await call(request());
    assert.strictEqual(audits.length, 0, "a run that changed nobody was recorded as a change");
  });

  /* ===== WHAT IT MUST NOT TOUCH ========================================== */

  await check("SAFE: a rule the feature table does not govern is dropped", async () => {
    const out = await call(request({ fields: ["international_calling"] }));
    assert.strictEqual(out.body.data.fields.length, 0, "international dialling was accepted");
    assert.strictEqual(updates.length, 0);
  });

  await check("SAFE CONTROL: the same request with a governed rule does write", async () => {
    const out = await call(request({ fields: ["recording"] }));
    assert.deepStrictEqual(out.body.data.fields, ["recording"]);
    assert.strictEqual(updates.length, 2);
  });

  await check("SAFE: an invented rule name is dropped", async () => {
    const out = await call(request({ fields: ["recording", "not_a_rule"] }));
    assert.deepStrictEqual(out.body.data.fields, ["recording"]);
  });

  await check("SAFE: a person an OFFICE lock holds is skipped by a COMPANY run", async () => {
    officePolicy = {
      source: "site_policy_sections",
      settings: { recording: { apply: false, locked: true } },
    };
    const out = await call(request({ people: [{ uuid: "inOffice", settings: WANTED }] }));
    assert.strictEqual(out.body.data.skipped, 1, "the office lock was ignored");
    assert.strictEqual(updates.length, 0);
  });

  await check("SAFE CONTROL: with no office lock the same person IS written", async () => {
    const out = await call(request({ people: [{ uuid: "inOffice", settings: WANTED }] }));
    assert.strictEqual(out.body.data.changed, 1);
    assert.strictEqual(updates.length, 1);
  });

  await check("SAFE: a person in another company is not found", async () => {
    const out = await call(request(), { ...AUTH, company_uuid: "co-2" });
    assert.strictEqual(out.body.data.skipped, 2);
    assert.strictEqual(updates.length, 0);
  });

  await check("SAFE: an office whose rules cannot be read is left alone", async () => {
    const realEffective = require(path.join(cjsRoot, "services", "SitePolicyService.cjs")).default.effective;
    require(path.join(cjsRoot, "services", "SitePolicyService.cjs")).default.effective = async () => {
      throw new Error("office store is down");
    };
    const out = await call(request());
    require(path.join(cjsRoot, "services", "SitePolicyService.cjs")).default.effective = realEffective;
    assert.strictEqual(out.body.data.skipped, 2, "a person whose office rules failed to read was written anyway");
    assert.strictEqual(updates.length, 0);
  });

  await check("SAFE: a company whose rules cannot be read stops the whole run", async () => {
    const service = require(path.join(cjsRoot, "services", "CompanyPolicyService.cjs")).default;
    const real = service.readPolicy;
    service.readPolicy = async () => {
      throw new Error("policy store is down");
    };
    const out = await call(request());
    service.readPolicy = real;
    assert.strictEqual(out.status, 503);
    assert.strictEqual(updates.length, 0);
  });

  /* ===== THE MIDDLE ANSWER, AND THE DRY RUN ============================== */

  await check("never_chose writes nothing and says why", async () => {
    const out = await call(request({ scope: "never_chose" }));
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.data.changed, 0);
    assert.strictEqual(updates.length, 0);
    assert.ok(/has not chosen/.test(out.body.message));
  });

  await check("a dry run returns the counts and writes nothing", async () => {
    const out = await call(request({ dry_run: true }));
    assert.strictEqual(out.body.data.changed, 2, "the dry run did not count what a real run would do");
    assert.strictEqual(updates.length, 0, "a dry run wrote");
    assert.strictEqual(committed, 0, "a dry run opened a transaction");
    assert.strictEqual(audits.length, 0, "a dry run was recorded as a change");
  });

  await check("and the dry run's count is the REAL run's count", async () => {
    const dry = await call(request({ dry_run: true }));
    reset();
    const real = await call(request());
    assert.strictEqual(dry.body.data.changed, real.body.data.changed);
  });

  /* ===== AUDITED ========================================================= */

  await check("AUDITED: one entry per run, with the counts and the answer", async () => {
    await call(request());
    assert.strictEqual(audits.length, 1, `expected one entry, got ${audits.length}`);
    assert.strictEqual(audits[0].event.action, "company.apply_scope");
    assert.strictEqual(audits[0].actor.actor_uuid, "admin-1");
    assert.strictEqual(audits[0].event.changes.scope.to, "everyone");
    assert.strictEqual(audits[0].event.changes.people_changed.to, 2);
    assert.strictEqual(audits[0].event.changes.run_id.to, "run-1");
    assert.deepStrictEqual(audits[0].event.changes.people.to, ["chose", "alsoChose"]);
    assert.ok(/2 people/.test(audits[0].event.summary));
  });

  /* ===== Refusals ======================================================== */

  await check("an unknown answer is refused", async () => {
    const out = await call(request({ scope: "somebody_else" }));
    assert.strictEqual(out.status, 400);
    assert.strictEqual(updates.length, 0);
  });

  await check("an unknown level is refused", async () => {
    const out = await call(request({ level: "planet" }));
    assert.strictEqual(out.status, 400);
  });

  await check("a signed-out caller is refused", async () => {
    const out = await call(request(), {});
    assert.strictEqual(out.status, 401);
    assert.strictEqual(updates.length, 0);
  });

  await check("no people is not a crash", async () => {
    const out = await call(request({ people: [] }));
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.data.changed, 0);
  });

  console.log(`c5 apply scope (real controller, real patcher): ${passed} passed, ${failed} failed`);
  fs.rmSync(root, { recursive: true, force: true });
  if (failed > 0) process.exitCode = 1;
};

run().catch((error) => {
  console.error(error);
  fs.rmSync(root, { recursive: true, force: true });
  process.exitCode = 1;
});
