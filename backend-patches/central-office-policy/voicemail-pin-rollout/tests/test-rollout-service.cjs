"use strict";

const assert = require("assert");
const fs = require("fs");
const Module = require("module");
const path = require("path");

const originalLoad = Module._load;
const sequelize = {
  query: async () => [],
  transaction: async (fn) => fn({}),
};

Module._load = function mockedLoad(request, parent, isMain) {
  if (request === "axios") return { post: async () => ({ status: 200 }) };
  if (request === "sequelize") return { QueryTypes: { SELECT: "SELECT" } };
  if (request === "uuid") return { v4: () => "00000000-0000-4000-8000-000000000001" };
  if (request === "../config/database") return { sequelize };
  if (request === "./CompanyPolicyService") {
    return { default: { readPolicy: async () => ({ source: "none", settings: {} }) } };
  }
  if (request === "../lib/companySection") return { minPinLengthFrom: () => null };
  return originalLoad.call(this, request, parent, isMain);
};

const servicePath = path.resolve(__dirname, "../live/default-api/services/VoicemailPinRolloutService.js");
// The canonical frontend repository is `type: module`, while this is a copied
// CommonJS runtime artifact. Compile it explicitly as CommonJS so the same test
// runs both beside production and inside the canonical patch bundle.
const candidate = new Module(servicePath, module);
candidate.filename = servicePath;
candidate.paths = Module._nodeModulePaths(path.dirname(servicePath));
candidate._compile(fs.readFileSync(servicePath, "utf8"), servicePath);
const loaded = candidate.exports;
Module._load = originalLoad;

const { toPolicy, summarize, VoicemailPinRolloutError } = loaded;
const Service = loaded.default;

const future = new Date("2035-01-02T00:00:00.000Z");
assert.deepStrictEqual(toPolicy(null, future), {
  required: false,
  enforce_after: null,
  active: false,
  version: 0,
  updated_at: null,
  updated_by: null,
  updated_by_name: null,
});
assert.strictEqual(toPolicy({ required: 1, enforce_after: "2035-01-01T00:00:00Z", version: 3 }, future).active, true);
assert.strictEqual(toPolicy({ required: 1, enforce_after: "2035-01-03T00:00:00Z", version: 3 }, future).active, false);

const adoption = summarize([
  { uuid: "u1", first_name: "Ready", email: "ready@example.com", extension: "100", settings: { voicemail_pin: { value: "123456" } }, site_uuid: "s1", site_name: "Main" },
  { uuid: "u2", first_name: "Missing", email: "missing@example.com", extension: "101", settings: {}, site_uuid: "s1", site_name: "Main" },
  { uuid: "u3", first_name: "Weak", email: "weak@example.com", extension: "102", settings: { voicemail_pin: { value: "1234" } }, site_uuid: null },
], 6, new Date("2035-01-01T00:00:00Z"));
assert.deepStrictEqual(adoption.summary, {
  total: 3,
  configured: 1,
  missing: 1,
  weak: 1,
  reminder_eligible: 2,
  adoption_percent: 33.33,
  minimum_pin_length: 6,
});
assert.ok(adoption.users.every((user) => !("pin" in user) && !("settings" in user)), "report must never expose a PIN");

(async () => {
  const oldStatus = Service.status;
  Service.status = async () => ({ summary: { missing: 1, weak: 1 } });
  await assert.rejects(
    () => Service.savePolicy({ required: true, expectedVersion: 0, auth: {} }),
    (error) => error instanceof VoicemailPinRolloutError && error.status === 409 && /2 active extensions/.test(error.message),
  );
  Service.status = oldStatus;
  console.log("voicemail PIN rollout service tests passed");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
