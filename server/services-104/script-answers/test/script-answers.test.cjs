/* MCM_SCRIPT_ANSWERS_V1 - the patched modules, run on their own with no
 * database:  BUNDLE=<patched index.js> JOI=<path to joi> node --test test/script-answers.test.cjs
 *
 * BUNDLE must already carry the patch (the apply script patches a copy in a
 * temporary folder first and runs this against it). JOI is campaign-api's own
 * joi, so the rule is checked with the version that will enforce it.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const BUNDLE = process.env.BUNDLE;
const JOI = process.env.JOI || "/var/www/prod/campaign-api/node_modules/joi";
if (!BUNDLE) throw new Error("set BUNDLE to the patched bundle");
const text = fs.readFileSync(BUNDLE, "utf8");
const joi = require(JOI);

/* The decoded source of one webpack module, by its id. */
const moduleCode = (id) => {
  const at = text.indexOf(`"${id}"`);
  assert.ok(at >= 0, `module ${id} not in the bundle`);
  const start = text.indexOf('eval("', at) + "eval(".length;
  let j = start + 1;
  while (j < text.length) {
    if (text[j] === "\\") { j += 2; continue; }
    if (text[j] === '"') break;
    j += 1;
  }
  return JSON.parse(text.slice(start, j + 1));
};

const load = (id, modules) => {
  const exports = {};
  const req = (name) => {
    if (!(name in modules)) throw new Error(`unexpected require ${name}`);
    return modules[name];
  };
  /* Same realm as joi, so a regex literal in the rule is a RegExp to joi. */
  const fn = vm.runInThisContext(`(function (exports, __webpack_require__, __unused_webpack_module) {\n${moduleCode(id)}\n})`);
  fn(exports, req, {});
  return exports;
};

test("the bundle carries the mark", () => {
  assert.ok(text.includes("MCM_SCRIPT_ANSWERS_V1"));
});

const note = load("./src/schemas/note.ts", { joi });
const rule = note.notesDispositionSaveValidation;
const base = {
  source: "LEAD",
  contactPhone: "+919004583988",
  sipCallId: "abc",
  disposition: { _id: "d1", disposition: "Sale", name: "Ada Lovelace", extension: "1001", uuid: "u1", createdAt: new Date().toISOString() },
};
const ok = (body) => assert.equal(rule.validate(body, { abortEarly: false }).error, undefined);
const refused = (body, re) => {
  const { error } = rule.validate(body, { abortEarly: false });
  assert.ok(error, "expected a refusal");
  if (re) assert.match(error.details[0].message, re);
};

test("a save without answers is unchanged", () => ok(base));
test("answers and the script id are taken", () =>
  ok({ ...base, script_answers: { renewal_interest: "Yes", csat: 4, consent: true, note: null, empty: "" }, scriptId: "64aa000000000000000000aa" }));
test("an empty script id is taken", () => ok({ ...base, scriptId: "" }));
test("a key that is not a key is refused", () => refused({ ...base, script_answers: { "Bad.Key": "x" } }));
test("a $-key is refused", () => refused({ ...base, script_answers: { $set: "x" } }));
test("an over-long answer is refused", () => refused({ ...base, script_answers: { a: "x".repeat(501) } }));
test("more than 50 answers are refused", () => {
  const many = {};
  for (let i = 0; i < 51; i += 1) many[`q${i}`] = "x";
  refused({ ...base, script_answers: many });
});
test("an object answer is refused", () => refused({ ...base, script_answers: { a: { b: 1 } } }));
test("a script id that is not an id is refused", () => refused({ ...base, scriptId: "not-an-id" }));
test("other unknown keys are still refused", () => refused({ ...base, somethingElse: 1 }, /not allowed/));

/* The repository: what it writes to the call row and to the lead. */
const run = async (requestData) => {
  const writes = { call: null, lead: null };
  const tenantDB = {
    models: {
      call_notes_with_disposition: { findOneAndUpdate: async (_f, update) => { writes.call = update; return {}; } },
      campaign_number: { findOneAndUpdate: async (_f, update) => { writes.lead = update; return {}; } },
    },
  };
  class ObjectId { constructor(v) { this.v = v; } static isValid() { return true; } }
  const mongoose = { __esModule: true, Types: { ObjectId }, default: { Types: { ObjectId } } };
  const repo = load("./src/repositories/CallNotesWithDispositionRepository.ts", {
    "./src/config/DatabaseManager.ts": { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => ({ models: { user_session: {}, LiveCall: { updateOne: async () => ({}) } } }) }) } },
    "./src/exceptions/HttpException.ts": { HttpException: class extends Error { constructor(status, message) { super(message); this.status = status; } } },
    mongoose,
    "./src/repositories/BaseTenantRepository.ts": { BaseTenantRepository: class { static async getTenantDBFromUser() { return tenantDB; } } },
    "./src/nats/NatsController.ts": { NatsController: { publishEvent: () => {} } },
  }).CallNotesWithDispositionRepository;
  await repo.callNoteDispositionSave(requestData, { company_uuid: "c1", extension: "1001", domain: "d" });
  return writes;
};

test("the call row keeps the answers and the script id", async () => {
  const w = await run({ ...base, campaignNumberId: "6acc930f0e3b180eec6a3df0", serviceDetail: { uuid: "c1", type: "PREVIEW" }, script_answers: { renewal_interest: "Yes" }, scriptId: "64aa000000000000000000aa" });
  assert.deepEqual(w.call.$set.script_answers, { renewal_interest: "Yes" });
  assert.equal(w.call.$set.scriptId, "64aa000000000000000000aa");
});
test("the lead gets each answer merged in, not the whole object replaced", async () => {
  const w = await run({ ...base, campaignNumberId: "6acc930f0e3b180eec6a3df0", script_answers: { renewal_interest: "Yes", csat: 4 } });
  assert.equal(w.lead.$set["script_answers.renewal_interest"], "Yes");
  assert.equal(w.lead.$set["script_answers.csat"], 4);
  assert.equal(w.lead.$set.script_answers, undefined);
});
test("a save without answers writes what it always did", async () => {
  const w = await run({ ...base, campaignNumberId: "6acc930f0e3b180eec6a3df0" });
  assert.equal(w.call.$set.script_answers, undefined);
  assert.equal(w.call.$set.scriptId, undefined);
  assert.equal(Object.keys(w.lead.$set).some((k) => k.startsWith("script_answers")), false);
});

test("the lead schema declares script_answers", () => {
  const code = moduleCode("./src/models/CampaignNumberModel.ts");
  assert.match(code, /CampaignNumberSchema\.add\(\{ script_answers: \{ type: Object, default: undefined \} \}\)/);
});
