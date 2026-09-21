/* The apply-scope endpoint and its undo, driven the way Express drives them.
 *
 * REAL: `src/controllers/CompanyApplyScopeController.js` (the file the patcher
 * installs) and `../c5-settings-resolver/src/services/settingsResolver.js` (the
 * feature table it re-decides from). The route file is patched by the real
 * patcher and asserted, so a patcher that stopped mounting a route, or stopped
 * mounting a guard, fails here.
 *
 * STUBBED, because they are I/O: `models/User`, `models/ApplyScopeRun`,
 * `config/database` (a transaction that records commit and rollback),
 * `CompanyPolicyService`, `SitePolicyService`, `AuditLogService`,
 * `AdminScopeService`.
 *
 * WHAT THE RE-AUDIT FOUND, and what each is paired with here:
 *
 *   R-5 HIGH   the push wrote the value the BROWSER sent. Now the body may not
 *              carry a value at all, and the case that proves it is the
 *              re-auditor's own: a request that tries to smuggle
 *              {value:"none", sneaked:"yes"} past a company record saying
 *              {value:"all"}. Paired with the same run succeeding and writing
 *              the COMPANY's value.
 *   R-4 HIGH   an office admin whose own site was A changed a person in site B.
 *              Now the server builds the target set. Paired both ways: the
 *              siteA person IS changed in the same run the siteB person is not.
 *   R-6        "everyone" could not be undone. Round trip, plus the person who
 *              chose again in between and must be left alone.
 *   R-8        the count included people a write cannot reach. Paired with the
 *              excluded buckets being reported separately, and with the server
 *              refusing a count that no longer matches what was approved.
 *   R-7        `skipped` conflated three things and `already_run` lied. Each
 *              bucket is asserted separately, and the nothing-to-do path is
 *              required NOT to claim `already_run`.
 *
 * And the four original properties, each still with its control:
 * transactional, idempotent by content, safe (a rule the table does not govern
 * is refused), audited (one entry per run; a dry run records none).
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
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
assert.ok(patchedRoute.includes('companySelfRoute.post("/apply-scope"'), "the route was not mounted");
assert.ok(patchedRoute.includes('companySelfRoute.post("/apply-scope/undo"'), "R-6: the undo route was not mounted");
/* R-5: the same guards as the company-settings save. Each asserted by name, on
   BOTH routes, because a guard that quietly stops being mounted is exactly the
   shape of defect this package keeps finding. */
["/apply-scope", "/apply-scope/undo"].forEach((route) => {
  const line = patchedRoute.split("\n").find((l) => l.includes(`post("${route}"`));
  assert.ok(line, `${route} is not mounted`);
  assert.ok(line.includes("AuthMiddleware_1.default"), `${route} lost its auth guard`);
  assert.ok(line.includes("RoleGuard_1.RequireAdminRole"), `${route} lost its admin guard`);
  assert.ok(line.includes("RequirePermission"), `${route} lost the section's permission key`);
  assert.ok(line.includes("account_setting.access.SITE.action.edit"), `${route} uses the wrong permission key`);
  assert.ok(line.includes("CompanyPolicyLock_1.CompanyPolicyLock"), `${route} lost CompanyPolicyLock`);
});
/* CONTROL: the assertions above can fail. The sibling route, untouched by this
   patcher, carries auth and the admin role and NOT the other two — so a check
   that passed on every line would be checking nothing. */
{
  const sibling = patchedRoute.split("\n").find((l) => l.includes('post("/self/update"'));
  assert.ok(sibling && sibling.includes("AuthMiddleware_1.default"), "the control line is not what it was");
  assert.ok(!sibling.includes("CompanyPolicyLock"), "CONTROL: every line carries the lock, so the check means nothing");
}
assert.ok(
  fs.existsSync(path.join(root, "dist", "controllers", "CompanyApplyScopeController.js")),
  "the controller was not installed",
);
assert.ok(
  fs.existsSync(path.join(root, "dist", "models", "ApplyScopeRun.js")),
  "R-6: the snapshot model was not installed",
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

const write = (file, body) => fs.writeFileSync(path.join(root, "dist", file), body);

write(
  "models/User.js",
  `module.exports = { __esModule: true, default: {
     findAll: async (q) => global.__AS_LIST(q),
     findOne: async (q) => global.__AS_ONE(q),
     update: async (values, opts) => {
       if (global.__AS_FAIL === opts.where.uuid) throw new Error("write failed");
       global.__AS_UPDATES.push({ uuid: opts.where.uuid, values });
       global.__AS_APPLY(opts.where.uuid, values);
     },
   } };`,
);
write(
  "models/ApplyScopeRun.js",
  `module.exports = { __esModule: true, default: {
     create: async (row) => { global.__AS_RUNS.push(row); return row; },
     findOne: async (q) => global.__AS_RUNS.find((r) => r.run_id === q.where.run_id && r.company_uuid === q.where.company_uuid) || null,
     update: async (values, opts) => { const r = global.__AS_RUNS.find((x) => x.run_id === opts.where.run_id); if (r) Object.assign(r, values); },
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
  `module.exports = { __esModule: true, default: { effective: async (c, site) => global.__AS_OFFICE(site) } };`,
);
write(
  "services/AuditLogService.js",
  `module.exports = { __esModule: true, default: { record: async (actor, event) => { global.__AS_AUDITS.push({ actor, event }); } } };`,
);
write(
  "services/AdminScopeService.js",
  `module.exports = { __esModule: true, default: { scopeFilterFor: async () => global.__AS_SCOPE } };`,
);
write(
  "helpers/auditRedaction.js",
  `const SECRET_KEY = /pass|secret|token|otp|pin|cvv|cvc|card/i;
   const visit = (v) => {
     if (v === null || typeof v !== "object") return v;
     if (Array.isArray(v)) return v.map(visit);
     const out = {};
     for (const k of Object.keys(v)) out[k] = SECRET_KEY.test(k) ? "[hidden]" : visit(v[k]);
     return out;
   };
   module.exports = { redactAuditValue: visit };`,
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
  ["services/AdminScopeService.js", "services/AdminScopeService.cjs"],
  ["helpers/auditRedaction.js", "helpers/auditRedaction.cjs"],
  ["models/User.js", "models/User.cjs"],
  ["models/ApplyScopeRun.js", "models/ApplyScopeRun.cjs"],
  ["config/database.js", "config/database.cjs"],
].forEach(([from, to]) => mirror(path.join(root, "dist", from), path.join(cjsRoot, to)));

const Controller = require(path.join(cjsRoot, "controllers", "CompanyApplyScopeController.cjs")).default;
const controller = new Controller();

/* ---- The world ---------------------------------------------------------- */

const OWNER = { uuid: "owner-1", company_uuid: "co-1", role: "ADMIN" };
const SITE_A_ADMIN = { uuid: "admin-a", company_uuid: "co-1", role: "ADMIN" };

let directory = [];
let updates = [];
let audits = [];
let runs = [];
let committed = 0;
let rolledBack = 0;
let failOnUuid = null;
let scopeAnswer = { filter: { kind: "all" } };
let companyPolicy = null;
let officePolicies = {};

const person = (uuid, recordingEnabled, siteUuid, status) => ({
  uuid,
  company_uuid: "co-1",
  site_uuid: siteUuid === undefined ? null : siteUuid,
  status: status || "ACTIVE",
  settings: recordingEnabled === undefined ? {} : { recording: { automatic: { value: "all", enabled: recordingEnabled } } },
});

/* The stub directory answers a `where` the way sequelize would: an exact match
   on every key given, with an array meaning "one of". */
const matches = (row, where) =>
  Object.keys(where).every((key) => {
    const wanted = where[key];
    if (Array.isArray(wanted)) return wanted.indexOf(row[key]) !== -1;
    return row[key] === wanted;
  });

const call = async (method, body, auth = OWNER) => {
  global.__AS_UPDATES = updates;
  global.__AS_AUDITS = audits;
  global.__AS_RUNS = runs;
  global.__AS_COMPANY = companyPolicy;
  global.__AS_OFFICE = (site) => officePolicies[site] || { source: "none", settings: null };
  global.__AS_FAIL = failOnUuid;
  global.__AS_COMMITS = committed;
  global.__AS_ROLLBACKS = rolledBack;
  global.__AS_SCOPE = scopeAnswer;
  global.__AS_LIST = (q) => directory.filter((row) => matches(row, q.where));
  global.__AS_ONE = (q) => directory.find((row) => matches(row, q.where)) || null;
  /* Writes land back in the directory, so a second call sees the first one's
     work. That is what makes the idempotence and undo cases real rather than
     staged. */
  global.__AS_APPLY = (uuid, values) => {
    const row = directory.find((r) => r.uuid === uuid);
    if (row) row.settings = values.settings;
  };

  const outcome = { status: null, body: null };
  const res = {
    status(code) {
      outcome.status = code;
      return { json(payload) { outcome.body = payload; return payload; } };
    },
  };
  await controller[method]({ auth, body }, res);
  committed = global.__AS_COMMITS;
  rolledBack = global.__AS_ROLLBACKS;
  return outcome;
};

const reset = () => {
  directory = [
    person("chose", false),
    person("alsoChose", false),
  ];
  updates = [];
  audits = [];
  runs = [];
  committed = 0;
  rolledBack = 0;
  failOnUuid = null;
  scopeAnswer = { filter: { kind: "all" } };
  /* The COMPANY's own record. Everything the endpoint writes has to come from
     here, and every case below reads it back to prove that. */
  companyPolicy = {
    source: "company_settings",
    settings: { recording: { automatic: { value: "all", enabled: true }, apply: true, locked: false } },
  };
  officePolicies = {};
};

const request = (extra) =>
  Object.assign({ scope: "everyone", level: "company", feature: "recording", dry_run: false, run_id: "run-1" }, extra || {});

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
  /* ===== It works at all, and writes the COMPANY's value ================= */

  await check("a run writes the company's own value to everybody who differs", async () => {
    const out = await call("run", request());
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(out.body.data.changed, 2);
    assert.strictEqual(updates.length, 2);
    assert.strictEqual(updates[0].values.settings.recording.automatic.enabled, true);
    assert.strictEqual(updates[0].values.settings.recording.automatic.value, "all");
  });

  await check("and the company's rule flags never land on a person", async () => {
    await call("run", request());
    assert.strictEqual(updates[0].values.settings.recording.apply, undefined);
    assert.strictEqual(updates[0].values.settings.recording.locked, undefined);
  });

  /* ===== R-5 (HIGH) — the request names a rule, it never carries one ===== */

  await check("R-5: the re-auditor's own smuggled payload is REFUSED, not written", async () => {
    const out = await call("run", request({
      /* Exactly the shape the re-audit landed on a colleague's record. */
      people: [{ uuid: "chose", settings: { recording: { automatic: { value: "none", enabled: true } }, sneaked: "yes" } }],
    }));
    assert.strictEqual(out.status, 422, JSON.stringify(out.body));
    assert.ok(/should not/.test(out.body.message), out.body.message);
    assert.strictEqual(updates.length, 0, "a refused request still wrote somebody");
  });

  await check("R-5: CONTROL — the same run without the smuggled key succeeds", async () => {
    const out = await call("run", request());
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 2);
  });

  await check("R-5: ANY unknown body key is refused, not quietly ignored", async () => {
    for (const key of ["settings", "fields", "value", "anything_at_all"]) {
      const out = await call("run", request({ [key]: "x" }));
      assert.strictEqual(out.status, 422, `${key} was not refused: ${JSON.stringify(out.body)}`);
      assert.ok(out.body.message.includes(key), out.body.message);
    }
  });

  await check("R-5: the value written is re-read from the company record, whatever the browser thinks", async () => {
    companyPolicy.settings.recording.automatic = { value: "internal_only", enabled: true };
    await call("run", request());
    assert.strictEqual(updates[0].values.settings.recording.automatic.value, "internal_only");
  });

  await check("R-5: a rule with no saved value is a 409, not an invented write", async () => {
    companyPolicy = { source: "company_settings", settings: {} };
    const out = await call("run", request());
    assert.strictEqual(out.status, 409, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
  });

  await check("R-5: no saved rule at all is a 409", async () => {
    companyPolicy = { source: "none", settings: null };
    const out = await call("run", request());
    assert.strictEqual(out.status, 409);
    assert.strictEqual(updates.length, 0);
  });

  await check("R-5: an unknown feature key is 422", async () => {
    const out = await call("run", request({ feature: "not_a_feature" }));
    assert.strictEqual(out.status, 422, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
  });

  await check("R-5: a person-only feature is 422 — international dialling", async () => {
    const out = await call("run", request({ feature: "international_calling" }));
    assert.strictEqual(out.status, 422, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
  });

  await check("R-5: a feature the LEVEL may not govern is 422 — regional at an office", async () => {
    scopeAnswer = { filter: { kind: "all" } };
    const out = await call("run", request({ level: "office", office_uuid: "site-a", feature: "regional" }));
    assert.strictEqual(out.status, 422, JSON.stringify(out.body));
  });

  await check("R-5: CONTROL — regional at COMPANY is accepted, so the 422 above is about the level", async () => {
    companyPolicy.settings.regional = { timezone: "Asia/Kolkata", apply: true };
    const out = await call("run", request({ feature: "regional" }));
    assert.notStrictEqual(out.status, 422, JSON.stringify(out.body));
  });

  await check("R-5: a company run may not name an office, and an office run must", async () => {
    assert.strictEqual((await call("run", request({ office_uuid: "site-a" }))).status, 422);
    assert.strictEqual((await call("run", request({ level: "office" }))).status, 400);
  });

  /* ===== R-4 (HIGH) — the server builds the target set =================== */

  await check("R-4: a siteA admin's office run changes the siteA person and NOT the siteB one", async () => {
    directory = [person("pA", false, "site-a"), person("pB", false, "site-b")];
    scopeAnswer = { filter: { kind: "sites", site_uuids: ["site-a"] } };
    /* An OFFICE run reads the OFFICE's own saved rule, not the company's. */
    officePolicies["site-a"] = { source: "site_policy", settings: { recording: { automatic: { value: "all", enabled: true }, apply: true } } };
    const out = await call("run", request({ level: "office", office_uuid: "site-a" }), SITE_A_ADMIN);
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    const touched = updates.map((u) => u.uuid);
    assert.deepStrictEqual(touched, ["pA"], `touched ${JSON.stringify(touched)}`);
    assert.strictEqual(out.body.data.changed, 1);
  });

  await check("R-4: and that same admin cannot run against siteB at all", async () => {
    directory = [person("pA", false, "site-a"), person("pB", false, "site-b")];
    scopeAnswer = { filter: { kind: "sites", site_uuids: ["site-a"] } };
    const out = await call("run", request({ level: "office", office_uuid: "site-b" }), SITE_A_ADMIN);
    assert.strictEqual(out.status, 403, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
  });

  await check("R-4: nor a company-wide one", async () => {
    scopeAnswer = { filter: { kind: "sites", site_uuids: ["site-a"] } };
    const out = await call("run", request(), SITE_A_ADMIN);
    assert.strictEqual(out.status, 403, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
  });

  await check("R-4: a company-wide admin's OFFICE run is allowed — 200", async () => {
    directory = [person("pA", false, "site-a"), person("pB", false, "site-b")];
    scopeAnswer = { filter: { kind: "all" } };
    /* An OFFICE run reads the OFFICE's own saved rule, not the company's. */
    officePolicies["site-a"] = { source: "site_policy", settings: { recording: { automatic: { value: "all", enabled: true }, apply: true } } };
    const out = await call("run", request({ level: "office", office_uuid: "site-a" }));
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.deepStrictEqual(updates.map((u) => u.uuid), ["pA"]);
  });

  await check("R-4: a scope that covers nobody is a refusal, not an empty run", async () => {
    scopeAnswer = { filter: { kind: "none" } };
    const out = await call("run", request());
    assert.strictEqual(out.status, 403, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
  });

  await check("R-4: a group admin — scoped to named people — cannot run either level", async () => {
    scopeAnswer = { filter: { kind: "users", user_uuids: ["chose"] } };
    assert.strictEqual((await call("run", request())).status, 403);
    assert.strictEqual((await call("run", request({ level: "office", office_uuid: "site-a" }))).status, 403);
    assert.strictEqual(updates.length, 0);
  });

  await check("R-4: a person with NO office is never swept into an office run", async () => {
    directory = [person("homeless", false, null), person("pA", false, "site-a")];
    scopeAnswer = { filter: { kind: "all" } };
    /* An OFFICE run reads the OFFICE's own saved rule, not the company's. */
    officePolicies["site-a"] = { source: "site_policy", settings: { recording: { automatic: { value: "all", enabled: true }, apply: true } } };
    await call("run", request({ level: "office", office_uuid: "site-a" }));
    assert.deepStrictEqual(updates.map((u) => u.uuid), ["pA"]);
  });

  await check("R-4: a person in another tenant is never in the set", async () => {
    directory = [person("mine", false), Object.assign(person("theirs", false), { company_uuid: "co-2" })];
    await call("run", request());
    assert.deepStrictEqual(updates.map((u) => u.uuid), ["mine"]);
  });

  /* ===== R-8 — the count is what will be written ========================= */

  await check("R-8: suspended, inactive and never-accepted people are NOT counted as changed", async () => {
    directory = [
      person("active", false),
      person("invited", false, null, "PENDING"),
      person("suspended", false, null, "SUSPENDED"),
      person("inactive", false, null, "INACTIVE"),
    ];
    const out = await call("run", request({ dry_run: true }));
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(out.body.data.would_change, 1, JSON.stringify(out.body.data));
    assert.deepStrictEqual(out.body.data.excluded, { invited: 1, suspended: 1, inactive: 1, other: 0 });
  });

  await check("R-8: and the excluded ones are described in words the screen can use", async () => {
    directory = [person("active", false), person("invited", false, null, "PENDING")];
    const out = await call("run", request({ dry_run: true }));
    assert.ok(/1 invited person will follow this when they join/.test(out.body.data.excluded_note),
      JSON.stringify(out.body.data.excluded_note));
  });

  await check("R-8: CONTROL — with everybody active, nothing is excluded and the count is everybody", async () => {
    directory = [person("a", false), person("b", false), person("c", false)];
    const out = await call("run", request({ dry_run: true }));
    assert.strictEqual(out.body.data.would_change, 3);
    assert.strictEqual(out.body.data.excluded_note, null);
  });

  await check("R-8: the server re-counts and REFUSES a count that no longer matches — 409", async () => {
    directory = [person("a", false), person("b", false)];
    const out = await call("run", request({ expected: { changed: 5 } }));
    assert.strictEqual(out.status, 409, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 0);
    assert.ok(/2 people would be changed, not 5/.test(out.body.message), out.body.message);
  });

  await check("R-8: CONTROL — the right count is accepted and written", async () => {
    directory = [person("a", false), person("b", false)];
    const out = await call("run", request({ expected: { changed: 2 } }));
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(updates.length, 2);
  });

  await check("R-8: the count the admin types is the WRITTEN count, not the directory size", async () => {
    directory = [
      person("differs", false),
      person("alreadyHasIt", true),
      person("invited", false, null, "PENDING"),
    ];
    const dry = await call("run", request({ dry_run: true }));
    assert.strictEqual(dry.body.data.would_change, 1);
    /* And typing that same 1 is accepted, which is the round trip that matters. */
    const real = await call("run", request({ expected: { changed: 1 } }));
    assert.strictEqual(real.status, 200, JSON.stringify(real.body));
    assert.strictEqual(real.body.data.changed, 1);
  });

  /* ===== R-7 — the buckets, and `already_run` ============================ */

  await check("R-7: a person an office lock holds has their OWN bucket", async () => {
    directory = [person("free", false, "site-a"), person("held", false, "site-b")];
    officePolicies["site-b"] = { source: "site_policy", settings: { recording: { locked: true } } };
    const out = await call("run", request());
    assert.strictEqual(out.body.data.changed, 1);
    assert.strictEqual(out.body.data.locked_elsewhere, 1);
    assert.strictEqual(out.body.data.excluded.other, 0, "an office lock was filed as an exclusion");
  });

  await check("R-7: the nothing-to-do path does NOT claim already_run", async () => {
    directory = [];
    const out = await call("run", request());
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(out.body.data.already_run, false, "already_run was claimed having looked at nobody");
  });

  await check("R-7: CONTROL — a genuine repeat DOES claim already_run", async () => {
    await call("run", request());
    const second = await call("run", request());
    assert.strictEqual(second.body.data.changed, 0);
    assert.strictEqual(second.body.data.already_run, true, JSON.stringify(second.body.data));
  });

  await check("R-7: a run whose feature is not governed never claims already_run", async () => {
    const out = await call("run", request({ feature: "not_a_feature" }));
    assert.strictEqual(out.status, 422);
    assert.ok(!out.body.data || out.body.data.already_run !== true);
  });

  /* ===== R-6 — "everyone" can be undone ================================== */

  await check("R-6: the run records what each person held BEFORE", async () => {
    directory = [person("chose", false)];
    await call("run", request());
    assert.strictEqual(runs.length, 1, "no snapshot row was written");
    assert.strictEqual(runs[0].run_id, "run-1");
    assert.strictEqual(runs[0].snapshot.length, 1);
    assert.strictEqual(runs[0].snapshot[0].from.automatic.enabled, false, JSON.stringify(runs[0].snapshot[0]));
  });

  await check("R-6: and the audit entry's `from` is no longer null by construction", async () => {
    directory = [person("chose", false)];
    await call("run", request());
    const entry = audits.find((a) => a.event.action === "company.apply_scope");
    assert.ok(entry, "no audit entry");
    assert.ok(entry.event.changes.previous_values, "no previous values recorded");
    assert.strictEqual(entry.event.changes.previous_values.to.length, 1);
  });

  await check("R-6: THE ROUND TRIP — undo puts the person back exactly", async () => {
    directory = [person("chose", false)];
    await call("run", request());
    assert.strictEqual(directory[0].settings.recording.automatic.enabled, true, "the run did not take effect");
    const out = await call("undo", { run_id: "run-1" });
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(out.body.data.restored, 1);
    assert.strictEqual(directory[0].settings.recording.automatic.enabled, false, "the undo did not put it back");
  });

  await check("R-6: somebody who has CHOSEN AGAIN since is left alone and reported", async () => {
    directory = [person("chose", false), person("alsoChose", false)];
    await call("run", request());
    /* One of them changes their mind after the run. */
    directory[1].settings = { recording: { automatic: { value: "all", enabled: false } } };
    const out = await call("undo", { run_id: "run-1" });
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    assert.strictEqual(out.body.data.restored, 1, JSON.stringify(out.body.data));
    assert.strictEqual(out.body.data.changed_since, 1);
    assert.deepStrictEqual(out.body.data.changed_since_uuids, ["alsoChose"]);
    assert.ok(/chosen again/.test(out.body.data.note), out.body.data.note);
  });

  await check("R-6: a person who had NEVER chosen is put back to having no choice", async () => {
    directory = [Object.assign(person("blank"), { settings: {} })];
    await call("run", request());
    assert.strictEqual(directory[0].settings.recording.automatic.enabled, true);
    await call("undo", { run_id: "run-1" });
    assert.strictEqual(directory[0].settings.recording, undefined,
      `the key survived: ${JSON.stringify(directory[0].settings)}`);
  });

  await check("R-6: undo is dry-runnable and writes nothing", async () => {
    directory = [person("chose", false)];
    await call("run", request());
    const before = JSON.stringify(directory[0].settings);
    const out = await call("undo", { run_id: "run-1", dry_run: true });
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.data.would_restore, 1);
    assert.strictEqual(out.body.data.restored, 0);
    assert.strictEqual(JSON.stringify(directory[0].settings), before);
  });

  await check("R-6: undo carries the same guards — a siteA admin cannot undo a company run", async () => {
    directory = [person("chose", false)];
    await call("run", request());
    scopeAnswer = { filter: { kind: "sites", site_uuids: ["site-a"] } };
    const out = await call("undo", { run_id: "run-1" }, SITE_A_ADMIN);
    assert.strictEqual(out.status, 403, JSON.stringify(out.body));
    assert.strictEqual(directory[0].settings.recording.automatic.enabled, true, "a refused undo still wrote");
  });

  await check("R-6: an unknown run is a 404, and an unknown body key a 422", async () => {
    assert.strictEqual((await call("undo", { run_id: "nope" })).status, 404);
    assert.strictEqual((await call("undo", { run_id: "run-1", people: [] })).status, 422);
  });

  await check("R-6: the undo is audited, with the people it left alone", async () => {
    directory = [person("chose", false)];
    await call("run", request());
    await call("undo", { run_id: "run-1" });
    const entry = audits.find((a) => a.event.action === "company.apply_scope.undo");
    assert.ok(entry, "the undo recorded nothing");
    assert.strictEqual(entry.event.changes.people_restored.to, 1);
  });

  /* ===== The four original properties, still ============================= */

  await check("the middle answer writes nothing and says so", async () => {
    const out = await call("run", request({ scope: "never_chose" }));
    assert.strictEqual(out.status, 200);
    assert.strictEqual(updates.length, 0);
    assert.strictEqual(out.body.data.changed, 0);
  });

  await check("but a caller who may not do this is refused whichever answer they pick", async () => {
    scopeAnswer = { filter: { kind: "none" } };
    assert.strictEqual((await call("run", request({ scope: "never_chose" }))).status, 403);
  });

  await check("new people: nobody who already exists is written", async () => {
    const out = await call("run", request({ scope: "new_people" }));
    assert.strictEqual(updates.length, 0);
    assert.strictEqual(out.body.data.changed, 0);
    assert.strictEqual(out.body.data.pinned_only, 2, JSON.stringify(out.body.data));
  });

  await check("a dry run writes nobody and records no audit entry", async () => {
    const out = await call("run", request({ dry_run: true }));
    assert.strictEqual(updates.length, 0);
    assert.strictEqual(audits.length, 0);
    assert.strictEqual(out.body.data.would_change, 2);
    assert.strictEqual(runs.length, 0);
  });

  await check("CONTROL: the same run for real does write and does record", async () => {
    await call("run", request());
    assert.strictEqual(updates.length, 2);
    assert.strictEqual(audits.length, 1);
  });

  await check("idempotent by content: the second run of the same plan writes nothing", async () => {
    await call("run", request());
    const before = updates.length;
    await call("run", request({ run_id: "run-2" }));
    assert.strictEqual(updates.length, before, "the second run wrote again");
  });

  await check("transactional: a failure half way rolls back and commits nothing", async () => {
    failOnUuid = "alsoChose";
    const out = await call("run", request());
    assert.strictEqual(out.status, 500, JSON.stringify(out.body));
    assert.strictEqual(rolledBack, 1);
    assert.strictEqual(committed, 0);
  });

  await check("CONTROL: the same run with nothing failing commits once", async () => {
    const out = await call("run", request());
    assert.strictEqual(out.status, 200);
    assert.strictEqual(committed, 1);
    assert.strictEqual(rolledBack, 0);
  });

  await check("one audit entry per run, with the counts", async () => {
    await call("run", request());
    assert.strictEqual(audits.length, 1);
    assert.strictEqual(audits[0].event.changes.people_changed.to, 2);
    assert.strictEqual(audits[0].event.changes.scope.to, "everyone");
  });

  await check("the signed-out case is 401, before anything is read", async () => {
    const out = await call("run", request(), { uuid: "x", role: "ADMIN" });
    assert.strictEqual(out.status, 401);
    assert.strictEqual(updates.length, 0);
  });

  console.log(`c5 apply scope: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
  fs.rmSync(root, { recursive: true, force: true });
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
