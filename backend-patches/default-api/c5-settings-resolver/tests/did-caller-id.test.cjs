/* D-5 — number assignment reads the policy before it writes a governed value.
 *
 * REAL, byte for byte: `live/DidController.live.js`, copied off 181 on
 * 21 September 2026 (md5 dc6853b4626485df58c47b2fa57bf53f, 2170 lines), then
 * run through this package's own patcher BY THIS TEST. The code under test is
 * the code that would be deployed.
 *
 * The controller is a 119KB file with thirty-odd requires, so it is not loaded
 * whole. `assignPoolNumberToPerson` and its new `noteLockedCallerIdChange` are
 * cut out of the PATCHED bytes by their exact anchors and evaluated with the
 * handful of names they use bound to stubs. Cutting rather than rewriting is
 * the point: if the patcher stops producing those two functions, the cut fails
 * and so does this test.
 *
 * THE PAIR THAT MATTERS: every "an entry was recorded" case is paired with an
 * identical case where the only difference is the company's lock flag, and with
 * one where the value does not actually change. A recorder that records
 * everything would pass the first and fail the other two.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const PACKAGE = path.dirname(HERE);
const LIVE = path.join(PACKAGE, "live");

/* ---- Build a dist tree, patch it with the real patcher ------------------ */

const root = fs.mkdtempSync(path.join(os.tmpdir(), "c5-did-caller-"));
fs.mkdirSync(path.join(root, "dist", "controllers", "DID"), { recursive: true });
fs.copyFileSync(
  path.join(LIVE, "DidController.live.js"),
  path.join(root, "dist", "controllers", "DID", "DidController.js"),
);

execFileSync(
  "python3",
  [path.join(PACKAGE, "patch_c5_did_caller_id.py"), "--root", root, "--apply"],
  { stdio: "pipe" },
);

const patched = fs.readFileSync(path.join(root, "dist", "controllers", "DID", "DidController.js"), "utf8");
assert.ok(patched.includes("C5_DID_CALLER_ID_POLICY"), "the patcher did not mark the file");
assert.ok(
  patched.includes("assignPoolNumberToPerson(findDid, findUser, sanitizeNumber, type === \"re-assign\", req.auth)"),
  "the single-assignment call site was not given the caller",
);
assert.ok(
  patched.includes("assignPoolNumberToPerson(spareDid, spareUser, spareSanitized, false, req.auth)"),
  "the bulk call site was not given the caller",
);

/* ---- Cut the two functions out of the patched bytes --------------------- */

const cut = (startMarker, endMarker) => {
  const from = patched.indexOf(startMarker);
  assert.ok(from !== -1, `could not find ${startMarker} in the patched file`);
  const to = patched.indexOf(endMarker, from);
  assert.ok(to !== -1, `could not find the end of ${startMarker}`);
  return patched.slice(from, to + endMarker.length);
};

/* One contiguous cut: the patcher writes both functions as one block, so
   cutting them as one is also a check that it still does. */
const blockStart = patched.indexOf("const noteLockedCallerIdChange =");
assert.ok(blockStart !== -1, "the patcher did not write noteLockedCallerIdChange");
const assignStart = patched.indexOf("const assignPoolNumberToPerson = (findDid", blockStart);
assert.ok(assignStart !== -1, "the patcher did not rewrite assignPoolNumberToPerson");
const blockEnd = patched.indexOf("\n});", assignStart);
assert.ok(blockEnd !== -1, "could not find the end of assignPoolNumberToPerson");
const functionsSource = patched.slice(blockStart, blockEnd + "\n});".length);

/* The awaiter helper the compiled file uses, taken from the same file so the
   generator semantics are the real ones. */
const awaiterSource = cut("var __awaiter = (this && this.__awaiter)", "};");

/* ---- The stubs: only the names these two functions touch ---------------- */

let recorded = [];
let policy = null;
let didUpdates = [];
let userUpdates = [];
let readPolicyCalls = 0;

/* The repository's package.json says `"type": "module"`, so a `.js` file inside
   it is read as an ES module. The resolver is CommonJS — it is written for
   default-api's dist, not for this repo — so it is copied to a `.cjs` name to
   be loaded, exactly as tests/parity.test.cjs does. */
const resolverCopy = path.join(root, "settingsResolver.cjs");
fs.copyFileSync(path.join(PACKAGE, "src", "services", "settingsResolver.js"), resolverCopy);
const realResolver = require(resolverCopy);

const sandbox = {
  console,
  Promise,
  String,
  Object,
  Array,
  JSON,
  settingsResolver_1: realResolver,
  CompanyPolicyService_1: {
    default: {
      readPolicy: async () => {
        readPolicyCalls += 1;
        return policy;
      },
    },
  },
  AuditLogService_1: {
    default: {
      record: async (actor, event) => {
        recorded.push({ actor, event });
      },
    },
  },
  DIDNumber_1: { default: { update: async (values, where) => didUpdates.push({ values, where }) } },
  User_1: { default: { update: async (values, where) => userUpdates.push({ values, where }) } },
  defaultInboundRouting: (handling) => handling,
  personHandling: (user) => ({ type: "EXTENSION", value: user.uuid }),
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
/* `const` in a vm script stays in the script's own scope, so the function is
   handed out deliberately rather than read off the context. */
vm.runInContext(
  `${awaiterSource}\n${functionsSource}\nthis.__assign = assignPoolNumberToPerson;\n`,
  sandbox,
);

const assignPoolNumberToPerson = sandbox.__assign;
assert.strictEqual(typeof assignPoolNumberToPerson, "function", "the cut did not produce a function");

/* ---- Fixtures ----------------------------------------------------------- */

const AUTH = { uuid: "admin-1", company_uuid: "co-1", role: "ADMIN" };

const lockedDisplayNumber = (locked) => ({
  source: "company_settings",
  settings: {
    display_number: {
      apply: false,
      locked,
      override: !locked,
      masking: { type: "N", label: "None", value: "" },
    },
  },
});

const person = (callerId) => ({
  uuid: "user-1",
  site_uuid: "site-1",
  caller_id: callerId,
  call_forwarding: { outgoing_calls: { default_caller_id: callerId } },
});

const reset = () => {
  recorded = [];
  didUpdates = [];
  userUpdates = [];
  readPolicyCalls = 0;
};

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
  await check("RECORDED: a locked Default Caller ID changed by a number assignment", async () => {
    policy = lockedDisplayNumber(true);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", true, AUTH);
    assert.strictEqual(recorded.length, 1, `expected one audit entry, got ${recorded.length}`);
    assert.strictEqual(recorded[0].event.action, "number.assign.locked_caller_id");
    assert.strictEqual(recorded[0].event.entity_uuid, "user-1");
    assert.strictEqual(recorded[0].actor.actor_uuid, "admin-1");
    /* JSON, not deepStrictEqual: the object was built inside the vm context and
       so has that context's Object.prototype, not this one's. */
    assert.strictEqual(
      JSON.stringify(recorded[0].event.changes.caller_id),
      JSON.stringify({ from: "+15550000001", to: "+15559999999" }),
    );
    assert.ok(/locked/i.test(recorded[0].event.summary), "the summary does not say the value was locked");
  });

  await check("AND THE WRITE STILL HAPPENS — this is an admin action, not a refusal", async () => {
    policy = lockedDisplayNumber(true);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", true, AUTH);
    assert.strictEqual(userUpdates.length, 1, "the assignment was refused; it must not be");
    assert.strictEqual(userUpdates[0].values.caller_id, "+15559999999");
    assert.strictEqual(
      userUpdates[0].values.call_forwarding.outgoing_calls.default_caller_id,
      "+15559999999",
    );
    assert.strictEqual(didUpdates.length, 1, "the number itself was not assigned");
  });

  await check("CONTROL: the identical assignment with the rule UNLOCKED records nothing", async () => {
    policy = lockedDisplayNumber(false);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", true, AUTH);
    assert.strictEqual(recorded.length, 0, "an unlocked change was recorded as a lock override");
    assert.strictEqual(userUpdates.length, 1, "the unlocked assignment did not happen");
  });

  await check("CONTROL: a locked rule with no ACTUAL change records nothing", async () => {
    policy = lockedDisplayNumber(true);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15559999999"), "+15559999999", true, AUTH);
    assert.strictEqual(recorded.length, 0, "re-assigning the same number was recorded as an override");
  });

  await check("CONTROL: a company with no policy at all records nothing", async () => {
    policy = { source: "none", settings: null };
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", true, AUTH);
    assert.strictEqual(recorded.length, 0);
    assert.strictEqual(userUpdates.length, 1);
  });

  await check("a person who already has a caller id and no force is not touched at all", async () => {
    policy = lockedDisplayNumber(true);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", false, AUTH);
    assert.strictEqual(userUpdates.length, 0, "the caller id was overwritten without being forced");
    assert.strictEqual(recorded.length, 0, "an entry was recorded for a write that never happened");
    assert.strictEqual(readPolicyCalls, 0, "the policy was read for a write that never happens");
  });

  await check("a person with NO caller id gets one, and a lock still records it", async () => {
    policy = lockedDisplayNumber(true);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person(""), "+15559999999", false, AUTH);
    assert.strictEqual(userUpdates.length, 1);
    assert.strictEqual(recorded.length, 1, "filling an empty locked caller id was not recorded");
    assert.strictEqual(
      JSON.stringify(recorded[0].event.changes.caller_id),
      JSON.stringify({ from: null, to: "+15559999999" }),
    );
  });

  await check("a failing policy read never stops the assignment", async () => {
    policy = null;
    sandbox.CompanyPolicyService_1.default.readPolicy = async () => {
      throw new Error("database is down");
    };
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", true, AUTH);
    sandbox.CompanyPolicyService_1.default.readPolicy = async () => {
      readPolicyCalls += 1;
      return policy;
    };
    assert.strictEqual(userUpdates.length, 1, "a logging failure stopped an admin assigning a number");
    assert.strictEqual(recorded.length, 0);
  });

  await check("no caller (an internal call site) is not a crash", async () => {
    policy = lockedDisplayNumber(true);
    await assignPoolNumberToPerson({ uuid: "did-1" }, person("+15550000001"), "+15559999999", true, null);
    assert.strictEqual(userUpdates.length, 1);
    assert.strictEqual(recorded.length, 0, "an entry with no actor was recorded; it would name nobody");
  });

  /* THE DEFECT ITSELF, on the unpatched bytes. If the live code already read
     the policy here, this patch is unexplained. */
  await check("THE DEFECT: the unpatched function has no policy read in it", async () => {
    const live = fs.readFileSync(path.join(LIVE, "DidController.live.js"), "utf8");
    const from = live.indexOf("const assignPoolNumberToPerson =");
    const body = live.slice(from, live.indexOf("\n});", from));
    assert.ok(body.includes("caller_id: sanitizeNumber"), "the control: this really is the function that writes it");
    assert.ok(!/Policy|policy|locked/.test(body), "the live function already consults the policy");
  });

  console.log(`c5 did caller id (real controller on 181 bytes): ${passed} passed, ${failed} failed`);
  fs.rmSync(root, { recursive: true, force: true });
  if (failed > 0) process.exitCode = 1;
};

run().catch((error) => {
  console.error(error);
  fs.rmSync(root, { recursive: true, force: true });
  process.exitCode = 1;
});
