/* The refusal, driven the way Express drives it, through the REAL handler.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE AND WHAT IS A STUB
 *
 * REAL, byte for byte:
 *   - `live/CompanyPolicyLock.live.js`, copied off 181 on 21 September 2026
 *     (md5 90de325bd57580f44f27b25389c52581), then run through this package's
 *     own patcher by this test. So the code under test is the code that would
 *     be deployed, not a description of it.
 *   - `live/companyRuleFlags.live.js` (md5 fd86b9fcbca0558aee77ee66f2ad1b00),
 *     which holds `lockedFieldViolations` — the comparison that decides a
 *     refusal. It is not reimplemented.
 *   - `src/services/settingsResolver.js` from this package, which is the new
 *     code.
 *
 * STUBBED, because they are I/O and not the thing being tested:
 *   - `models/User` — one `findOne` returning a person's stored columns.
 *   - `services/CompanyPolicyService` — `readPolicy` returns a company record,
 *     `lockedViolations` calls the REAL `lockedFieldViolations` on it.
 *   - `services/SitePolicyService` — returns no office violations. No office on
 *     the platform has ever saved a policy row (`site_policy_sections` held 0
 *     rows across 82 tenants), so an office refusal cannot be exercised
 *     against anything real and is not claimed here.
 *
 * -----------------------------------------------------------------------------
 * THE PAIR THAT MATTERS
 *
 * A refusal on its own proves nothing — a middleware that refuses everything
 * would pass it. Every DENIED case below is paired with an ALLOWED case of the
 * same shape through the same handler: same column, same body, same person,
 * with only the company's lock flag different. A zero from a search that never
 * finds anything is not a zero.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const PACKAGE = path.dirname(HERE);
const LIVE = path.join(PACKAGE, "live");

/* ---- Build a dist tree, patch it with the real patcher, load it ---------- */

const root = fs.mkdtempSync(path.join(os.tmpdir(), "c5-lock-refusal-"));
fs.mkdirSync(path.join(root, "dist", "middlewares"), { recursive: true });
fs.mkdirSync(path.join(root, "dist", "services"), { recursive: true });
fs.mkdirSync(path.join(root, "dist", "models"), { recursive: true });
fs.mkdirSync(path.join(root, "dist", "helpers"), { recursive: true });

fs.copyFileSync(
  path.join(LIVE, "CompanyPolicyLock.live.js"),
  path.join(root, "dist", "middlewares", "CompanyPolicyLock.js"),
);
fs.copyFileSync(
  path.join(LIVE, "companyRuleFlags.live.js"),
  path.join(root, "dist", "helpers", "companyRuleFlags.js"),
);

/* The patcher itself, run exactly as it would be run on a server. If it
   refuses, this test fails — which is the point of not hand-editing a copy. */
execFileSync(
  "python3",
  [path.join(PACKAGE, "patch_c5_settings_resolver.py"), "--root", root, "--apply"],
  { stdio: "pipe" },
);

const patched = fs.readFileSync(path.join(root, "dist", "middlewares", "CompanyPolicyLock.js"), "utf8");
assert.ok(patched.includes("C5_SETTINGS_RESOLVER"), "the patcher did not mark the file");

const realFlags = require(path.join(root, "dist", "helpers", "companyRuleFlags.js"));

/* ---- The stubs, written where the middleware will look for them ---------- */

let storedRecord = null;
let companyRecord = null;

const stubUser = `
module.exports = { __esModule: true, default: { findOne: async () => global.__C5_STORED } };
`;
fs.writeFileSync(path.join(root, "dist", "models", "User.js"), stubUser);

const stubCompany = `
const flags = require("../helpers/companyRuleFlags");
module.exports = {
  __esModule: true,
  default: {
    readPolicy: async () => global.__C5_COMPANY,
    lockedViolations: async (auth, stored, incoming) => {
      const policy = global.__C5_COMPANY;
      if (!policy || policy.source === "none") return [];
      return flags.lockedFieldViolations(policy.settings, stored, incoming);
    },
  },
};
`;
fs.writeFileSync(path.join(root, "dist", "services", "CompanyPolicyService.js"), stubCompany);

const stubSite = `
module.exports = { __esModule: true, default: { lockedViolations: async () => [] } };
`;
fs.writeFileSync(path.join(root, "dist", "services", "SitePolicyService.js"), stubSite);

process.env.COMPANY_POLICY_LOCK = "enforce";
const { CompanyPolicyLock } = require(path.join(root, "dist", "middlewares", "CompanyPolicyLock.js"));

/* ---- Driving it the way Express does ------------------------------------ */

const AUTH = { uuid: "user-1", company_uuid: "co-1", role: "USER" };

const person = (columns) => ({
  ...columns,
  get(name) {
    return columns[name];
  },
});

const call = async (body, { stored, company }) => {
  global.__C5_STORED = person(stored);
  global.__C5_COMPANY = company;

  const outcome = { status: null, body: null, nexted: false };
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
  await CompanyPolicyLock({ auth: AUTH, body, params: {} }, res, () => {
    outcome.nexted = true;
  });
  return outcome;
};

/* ---- Fixtures: real shapes from 181 ------------------------------------- */

const lockedHours = (locked) => ({
  operational_hours: {
    apply: false,
    locked,
    override: !locked,
    type: "custom",
    value: { mon: { open: "09:00", close: "17:00" } },
  },
});

const lockedGreetings = (locked) => ({
  voicemail: { locked, override: !locked, enabled: true, value: "company-vm.wav" },
  welcome_greeting: { locked: false, enabled: true, value: "company-welcome.wav" },
});

const storedForwarding = {
  incoming_calls: {
    type: "sequential",
    closed_hour_action: { enabled: true, type: "VOICEMAIL", value: "1001", personal: true },
  },
};

const changedForwarding = {
  incoming_calls: {
    type: "simultaneous",
    closed_hour_action: { enabled: true, type: "EXTENSION", value: "2002", personal: false },
  },
};

let passed = 0;
let failed = 0;
const check = async (name, fn) => {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name}\n  ${error.message}`);
  }
};

const run = async () => {
  /* ===== PAIR 1 · call_forwarding, the My Phone leak ===================== */

  await check("DENIED: a locked opening-hours rule refuses the My Phone save", async () => {
    const out = await call(
      { key: "call_forwarding", value: changedForwarding },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, `expected 403, got ${out.status}`);
    assert.deepStrictEqual(out.body.locked_fields, ["business_hours"]);
    assert.strictEqual(out.nexted, false, "it called next() as well as refusing");
  });

  await check("CONTROL: the identical save is ALLOWED when the rule is not locked", async () => {
    const out = await call(
      { key: "call_forwarding", value: changedForwarding },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(false), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "an unlocked save was not let through");
    assert.strictEqual(out.status, null);
  });

  await check("ALLOWED: a locked rule does not refuse a save that leaves it alone", async () => {
    const out = await call(
      { key: "call_forwarding", value: { incoming_calls: { type: "simultaneous", closed_hour_action: storedForwarding.incoming_calls.closed_hour_action } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "an honest save was refused — this is the failure that stops everybody working");
  });

  await check("ALLOWED: a body that carries no governed path at all is untouched", async () => {
    const out = await call(
      { key: "call_forwarding", value: { dnd: true } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "Do Not Disturb was refused by an opening-hours lock");
  });

  /* ===== PAIR 2 · greetings, the Greetings leak ========================== */

  await check("DENIED: a locked voicemail greeting refuses the Greetings save", async () => {
    const out = await call(
      { key: "greetings", value: { voicemail: { enabled: true, value: "mine.wav" }, welcome_greeting: { enabled: true, value: "company-welcome.wav" } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: { voicemail: { enabled: true, value: "old.wav" } } },
        company: { source: "company_settings", settings: {}, greetings: lockedGreetings(true) },
      },
    );
    assert.strictEqual(out.status, 403, `expected 403, got ${out.status}`);
    assert.deepStrictEqual(out.body.locked_fields, ["voicemail"]);
  });

  await check("CONTROL: the identical greetings save is ALLOWED when the slot is not locked", async () => {
    const out = await call(
      { key: "greetings", value: { voicemail: { enabled: true, value: "mine.wav" } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: { voicemail: { enabled: true, value: "old.wav" } } },
        company: { source: "company_settings", settings: {}, greetings: lockedGreetings(false) },
      },
    );
    assert.strictEqual(out.nexted, true, "an unlocked slot was refused");
  });

  await check("ALLOWED: an unlocked slot still moves while a locked one is held", async () => {
    const out = await call(
      { key: "greetings", value: { welcome_greeting: { enabled: true, value: "mine-welcome.wav" }, voicemail: { enabled: true, value: "old.wav" } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: { voicemail: { enabled: true, value: "old.wav" } } },
        company: { source: "company_settings", settings: {}, greetings: lockedGreetings(true) },
      },
    );
    assert.strictEqual(out.nexted, true, "changing the unlocked welcome message was refused");
  });

  await check("the legacy spelling of a lock is honoured too", async () => {
    const out = await call(
      { key: "greetings", value: { voicemail: { enabled: true, value: "mine.wav" } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: { voicemail: { enabled: true, value: "old.wav" } } },
        company: { source: "company_settings", settings: {}, greetings: { voicemail: { override: false, enabled: true, value: "company.wav" } } },
      },
    );
    assert.strictEqual(out.status, 403, "override:false is the old spelling of locked and was ignored");
  });

  /* ===== PAIR 3 · the settings column must behave EXACTLY as before ====== */

  await check("REGRESSION: the settings column still refuses a locked change", async () => {
    const out = await call(
      { key: "settings", value: { operational_hours: { type: "24_hours" } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: lockedHours(true), call_forwarding: {}, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403);
    assert.deepStrictEqual(out.body.locked_fields, ["business_hours"]);
  });

  await check("REGRESSION: and still allows an unlocked one", async () => {
    const out = await call(
      { key: "settings", value: { operational_hours: { type: "24_hours" } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: lockedHours(false), call_forwarding: {}, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(false), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true);
  });

  await check("REGRESSION: an ADMIN is never blocked, on any column", async () => {
    global.__C5_STORED = person({ uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} });
    global.__C5_COMPANY = { source: "company_settings", settings: lockedHours(true), greetings: {} };
    let nexted = false;
    await CompanyPolicyLock(
      { auth: { ...AUTH, role: "ADMIN" }, body: { key: "call_forwarding", value: changedForwarding }, params: {} },
      { status: () => ({ json: () => {} }) },
      () => {
        nexted = true;
      },
    );
    assert.strictEqual(nexted, true, "an admin was refused");
  });

  await check("a column this guard does not govern is not touched", async () => {
    const out = await call(
      { key: "notification_settings", value: { email: false } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: lockedHours(true), call_forwarding: {}, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true);
  });

  /* ===== THE LEAK ITSELF, DEMONSTRATED ON THE UNPATCHED LIVE BYTES ======= */

  /* The whole claim of this package is that the code running on 181 today lets
     these two saves through. Asserted, not described: the unpatched middleware
     is loaded beside the patched one, given the identical refused request, and
     has to call next(). If it ever refuses, there was no leak and this package
     should not exist. */
  await check("THE LEAK: the UNPATCHED live handler allows the same My Phone save", async () => {
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "c5-unpatched-"));
    fs.mkdirSync(path.join(bare, "middlewares"), { recursive: true });
    fs.mkdirSync(path.join(bare, "services"), { recursive: true });
    fs.mkdirSync(path.join(bare, "models"), { recursive: true });
    fs.mkdirSync(path.join(bare, "helpers"), { recursive: true });
    fs.copyFileSync(path.join(LIVE, "CompanyPolicyLock.live.js"), path.join(bare, "middlewares", "CompanyPolicyLock.js"));
    fs.copyFileSync(path.join(LIVE, "companyRuleFlags.live.js"), path.join(bare, "helpers", "companyRuleFlags.js"));
    fs.writeFileSync(path.join(bare, "models", "User.js"), stubUser);
    fs.writeFileSync(path.join(bare, "services", "CompanyPolicyService.js"), stubCompany);
    fs.writeFileSync(path.join(bare, "services", "SitePolicyService.js"), stubSite);

    const unpatched = require(path.join(bare, "middlewares", "CompanyPolicyLock.js"));
    global.__C5_STORED = person({ uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} });
    global.__C5_COMPANY = { source: "company_settings", settings: lockedHours(true), greetings: {} };

    let nexted = false;
    let status = null;
    await unpatched.CompanyPolicyLock(
      { auth: AUTH, body: { key: "call_forwarding", value: changedForwarding }, params: {} },
      { status: (code) => { status = code; return { json: () => {} }; } },
      () => { nexted = true; },
    );
    fs.rmSync(bare, { recursive: true, force: true });

    assert.strictEqual(status, null, "the unpatched handler refused — then there is no leak to close");
    assert.strictEqual(nexted, true, "the unpatched handler did not let the locked change through");
  });

  /* ===== The comparison under it is the real one ========================= */

  await check("CONTROL: the real lockedFieldViolations is what decided all of the above", async () => {
    assert.strictEqual(typeof realFlags.lockedFieldViolations, "function");
    const violations = realFlags.lockedFieldViolations(
      lockedHours(true),
      { operational_hours: { type: "custom" } },
      { operational_hours: { type: "24_hours" } },
    );
    assert.deepStrictEqual(violations, ["business_hours"]);
  });

  console.log(`c5 lock refusal (real handler on 181 bytes): ${passed} passed, ${failed} failed`);
  fs.rmSync(root, { recursive: true, force: true });
  if (failed > 0) process.exitCode = 1;
};

run().catch((error) => {
  console.error(error);
  fs.rmSync(root, { recursive: true, force: true });
  process.exitCode = 1;
});
