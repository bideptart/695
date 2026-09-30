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

  /* ===== PAIR 4 · D-1 · the closed-hours DESTINATION, not only its TYPE ===
   *
   * The fixture in PAIR 1 changes the destination type (VOICEMAIL -> EXTENSION),
   * which is the one change the old projection happened to see. These change
   * only the extension, and only the enabled flag, which are the two the audit
   * proved a locked rule was still letting through. */

  const hoursDestination = (action) => ({
    incoming_calls: { type: "sequential", closed_hour_action: action },
  });
  const storedDestination = { enabled: true, type: "EXTENSION", value: "100", personal: true };

  await check("D-1 DENIED: locked hours, the EXTENSION changes and the type does not", async () => {
    const out = await call(
      { key: "call_forwarding", value: hoursDestination({ ...storedDestination, value: "999" }) },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: hoursDestination(storedDestination), greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, `a changed closed-hours extension was allowed (got ${out.status})`);
    assert.deepStrictEqual(out.body.locked_fields, ["business_hours"]);
  });

  await check("D-1 DENIED: locked hours, the diversion is switched OFF", async () => {
    const out = await call(
      { key: "call_forwarding", value: hoursDestination({ ...storedDestination, enabled: false }) },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: hoursDestination(storedDestination), greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, "switching the closed-hours diversion off was allowed");
  });

  await check("D-1 CONTROL: the same extension change is ALLOWED when the rule is unlocked", async () => {
    const out = await call(
      { key: "call_forwarding", value: hoursDestination({ ...storedDestination, value: "999" }) },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: hoursDestination(storedDestination), greetings: {} },
        company: { source: "company_settings", settings: lockedHours(false), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "an unlocked extension change was refused");
  });

  await check("D-1 CONTROL: the destination TYPE change is still refused", async () => {
    const out = await call(
      { key: "call_forwarding", value: hoursDestination({ ...storedDestination, type: "VOICEMAIL" }) },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: hoursDestination(storedDestination), greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, "the case that always worked stopped working");
  });

  await check("D-1 CONTROL: the same change nested in the SETTINGS column is refused too", async () => {
    const out = await call(
      { key: "settings", value: { operational_hours: { ...lockedHours(true).operational_hours, closed_hour_action: { ...storedDestination, value: "999" } } } },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: { operational_hours: { ...lockedHours(true).operational_hours, closed_hour_action: storedDestination } }, call_forwarding: {}, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, "the settings column stopped seeing it");
  });

  /* ===== PAIR 5 · D-2 · the second write path, with no `key` at all ======
   *
   * `POST /api/user/update/:uuid?` destructures `settings`, `greetings`,
   * `call_forwarding` and `caller_id` straight off the body
   * (UserController.js:1470). No `key`, no `value`. */

  const bodyRoute = (body) => body;

  await check("D-2 DENIED: /user/update with call_forwarding as a plain body field", async () => {
    const out = await call(
      bodyRoute({ first_name: "Sam", call_forwarding: changedForwarding }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, `the second write path is still open (got ${out.status})`);
    assert.deepStrictEqual(out.body.locked_fields, ["business_hours"]);
  });

  await check("D-2 DENIED: /user/update with greetings as a plain body field", async () => {
    const out = await call(
      bodyRoute({ first_name: "Sam", greetings: { voicemail: { enabled: true, value: "mine.wav" } } }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: { voicemail: { enabled: true, value: "old.wav" } } },
        company: { source: "company_settings", settings: {}, greetings: lockedGreetings(true) },
      },
    );
    assert.strictEqual(out.status, 403, "a locked greeting slot went through the body route");
  });

  await check("D-2 DENIED: a body with an honest settings half AND a locked call_forwarding half", async () => {
    const out = await call(
      bodyRoute({ settings: { transcription: true }, call_forwarding: changedForwarding }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, "the body was judged on `settings` alone and the other half was never looked at");
  });

  await check("D-2 CONTROL: the same body with the rule unlocked goes through whole", async () => {
    const out = await call(
      bodyRoute({ settings: { transcription: true }, call_forwarding: changedForwarding }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(false), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "an honest two-column save was refused");
  });

  await check("D-2 CONTROL: a body route carrying nothing governed is untouched", async () => {
    const out = await call(
      bodyRoute({ first_name: "Sam", job_title: "Support" }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
        company: { source: "company_settings", settings: lockedHours(true), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "a name change was refused by an opening-hours lock");
  });

  /* ===== PAIR 6 · D-4 · the Default Caller ID, on both its columns =======
   *
   * One save writes `call_forwarding.outgoing_calls.default_caller_id` AND
   * `users.caller_id` (AuthController.js:4080-4095). `materialDisplayNumber`
   * reads neither, so neither was ever compared. */

  const lockedDisplayNumber = (locked) => ({
    display_number: {
      apply: false,
      locked,
      override: !locked,
      masking: { type: "N", label: "None", value: "" },
      incoming: { label: "Yes", value: true },
    },
  });
  const forwardingWithCallerId = (number) => ({
    incoming_calls: storedForwarding.incoming_calls,
    outgoing_calls: { default_caller_id: number },
  });

  await check("D-4 DENIED: locked display number, the person changes the Default Caller ID", async () => {
    const out = await call(
      { key: "call_forwarding", value: forwardingWithCallerId("+15559999999") },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: forwardingWithCallerId("+15550000001"), greetings: {}, caller_id: "+15550000001" },
        company: { source: "company_settings", settings: lockedDisplayNumber(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, `a locked Default Caller ID was saved (got ${out.status})`);
    assert.deepStrictEqual(out.body.locked_fields, ["display_number"]);
  });

  await check("D-4 CONTROL: the identical save is ALLOWED when display number is unlocked", async () => {
    const out = await call(
      { key: "call_forwarding", value: forwardingWithCallerId("+15559999999") },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: forwardingWithCallerId("+15550000001"), greetings: {}, caller_id: "+15550000001" },
        company: { source: "company_settings", settings: lockedDisplayNumber(false), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "an unlocked caller id change was refused");
  });

  await check("D-4 ALLOWED: the same number spelled differently is not a change", async () => {
    const out = await call(
      { key: "call_forwarding", value: forwardingWithCallerId("+1 (555) 000-0001") },
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: forwardingWithCallerId("+15550000001"), greetings: {}, caller_id: "+15550000001" },
        company: { source: "company_settings", settings: lockedDisplayNumber(true), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "re-sending the stored number in another spelling was refused");
  });

  await check("D-4 DENIED: the users.caller_id column on the body route", async () => {
    const out = await call(
      bodyRoute({ first_name: "Sam", caller_id: "+15559999999" }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: {}, caller_id: "+15550000001" },
        company: { source: "company_settings", settings: lockedDisplayNumber(true), greetings: {} },
      },
    );
    assert.strictEqual(out.status, 403, "the dedicated caller_id column is still unguarded");
    assert.deepStrictEqual(out.body.locked_fields, ["display_number"]);
  });

  await check("D-4 CONTROL: the caller_id column echoed back unchanged is not a change", async () => {
    const out = await call(
      bodyRoute({ first_name: "Sam", caller_id: "+15550000001" }),
      {
        stored: { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: {}, caller_id: "+15550000001" },
        company: { source: "company_settings", settings: lockedDisplayNumber(true), greetings: {} },
      },
    );
    assert.strictEqual(out.nexted, true, "a form echoing the stored caller id back was refused");
  });

  await check("D-4 CONTROL: an ADMIN may still change the locked caller id", async () => {
    global.__C5_STORED = person({ uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: {}, greetings: {}, caller_id: "+15550000001" });
    global.__C5_COMPANY = { source: "company_settings", settings: lockedDisplayNumber(true), greetings: {} };
    let nexted = false;
    await CompanyPolicyLock(
      { auth: { ...AUTH, role: "ADMIN" }, body: { caller_id: "+15559999999" }, params: {} },
      { status: () => ({ json: () => {} }) },
      () => {
        nexted = true;
      },
    );
    assert.strictEqual(nexted, true, "an admin was refused — the admin screens would break");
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

  /* And the three the AUDIT found, on the same unpatched bytes. Each one is a
     save this package now refuses; if the live code already refused it, the
     defect was imaginary and the fix above is unexplained. */
  await check("THE AUDIT'S DEFECTS: the unpatched handler allows all three", async () => {
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "c5-unpatched-2-"));
    ["middlewares", "services", "models", "helpers"].forEach((dir) =>
      fs.mkdirSync(path.join(bare, dir), { recursive: true }),
    );
    fs.copyFileSync(path.join(LIVE, "CompanyPolicyLock.live.js"), path.join(bare, "middlewares", "CompanyPolicyLock.js"));
    fs.copyFileSync(path.join(LIVE, "companyRuleFlags.live.js"), path.join(bare, "helpers", "companyRuleFlags.js"));
    fs.writeFileSync(path.join(bare, "models", "User.js"), stubUser);
    fs.writeFileSync(path.join(bare, "services", "CompanyPolicyService.js"), stubCompany);
    fs.writeFileSync(path.join(bare, "services", "SitePolicyService.js"), stubSite);
    const unpatched = require(path.join(bare, "middlewares", "CompanyPolicyLock.js"));

    const drive = async (body, stored, company) => {
      global.__C5_STORED = person(stored);
      global.__C5_COMPANY = company;
      let status = null;
      await unpatched.CompanyPolicyLock(
        { auth: AUTH, body, params: {} },
        { status: (code) => { status = code; return { json: () => {} }; } },
        () => {},
      );
      return status;
    };

    const d1 = await drive(
      { key: "call_forwarding", value: hoursDestination({ ...storedDestination, value: "999" }) },
      { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: hoursDestination(storedDestination), greetings: {} },
      { source: "company_settings", settings: lockedHours(true), greetings: {} },
    );
    const d2 = await drive(
      { first_name: "Sam", call_forwarding: changedForwarding },
      { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: storedForwarding, greetings: {} },
      { source: "company_settings", settings: lockedHours(true), greetings: {} },
    );
    const d4 = await drive(
      { key: "call_forwarding", value: forwardingWithCallerId("+15559999999") },
      { uuid: "user-1", site_uuid: null, settings: {}, call_forwarding: forwardingWithCallerId("+15550000001"), greetings: {}, caller_id: "+15550000001" },
      { source: "company_settings", settings: lockedDisplayNumber(true), greetings: {} },
    );
    fs.rmSync(bare, { recursive: true, force: true });

    assert.strictEqual(d1, null, "D-1 was never a defect: the live code already refused a changed extension");
    assert.strictEqual(d2, null, "D-2 was never a defect: the live code already judged the body route");
    assert.strictEqual(d4, null, "D-4 was never a defect: the live code already refused the caller id");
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
