/* Proof for patch_disposition_agent_name.py — CC-13, run against real bytes.
 *
 * The mapping code is lifted OUT of the patched bundle, not typed again here, so
 * what is tested is what the patch actually writes. It is then run through the
 * real mongoose schema cast, because the whole defect is a cast that silently
 * removes keys — a test that stops before the cast proves nothing. (An earlier
 * attempt at this defect reported "nothing is dropped" for exactly that reason.)
 *
 * Every middleware in front of the route under test, named so a refusal cannot be
 * mistaken for a pass:
 *   - default-api  POST /api/call-queue/notes-disposition/save
 *                  -> AuthMiddleware -> catchErrors -> saveCallNotesDisposition,
 *                     which forwards the body verbatim. No Joi at the gateway.
 *   - campaign-api POST /api/campaign/notes-disposition/save
 *                  -> Auth_1.Auth
 *                  -> Validator(notesDispositionSaveValidation, 'body')
 *                  -> asyncHandler(callNoteDispositionSave)
 *     `Auth` reads the x-user-* headers the gateway sets and leaves req.user.
 *     `Validator` awaits schema.validateAsync and DISCARDS the result, so Joi can
 *     reject a request but never rewrites the body the handler sees.
 *   - The handler is the code under test.
 *
 * usage:
 *   node disposition-agent-name.test.cjs <patched-bundle.js> [<unpatched-bundle.js>]
 *
 * Passing the unpatched bundle as the second argument turns on the before/after
 * control: the SAME assertions must FAIL against it. Without that, a passing test
 * could just mean the assertions are too weak to see the defect at all.
 */
const fs = require("node:fs");

const PATCHED = process.argv[2];
const UNPATCHED = process.argv[3];
if (!PATCHED) {
  console.error("usage: disposition-agent-name.test.cjs <patched bundle> [unpatched bundle]");
  process.exit(2);
}

const MONGOOSE_PATH = process.env.MONGOOSE_PATH
  || "/home/ucaas/UCAAS/mcm-repos/campaign-api/node_modules/mongoose";
const JOI_PATH = process.env.JOI_PATH
  || "/home/ucaas/UCAAS/mcm-repos/campaign-api/node_modules/joi";

const mongoose = require(MONGOOSE_PATH);
const Joi = require(JOI_PATH);
const { Schema } = mongoose;

let fail = 0;
const ok = (cond, msg, extra) => {
  console.log((cond ? "PASS  " : "FAIL  ") + msg + (extra !== undefined && !cond ? "  -> " + JSON.stringify(extra) : ""));
  if (!cond) fail += 1;
};
console.log("mongoose " + require(MONGOOSE_PATH + "/package.json").version
  + "   joi " + require(JOI_PATH + "/package.json").version);

const MARK = "mcm:disposition-agent-name:v1";
const MODULE_KEY = "./src/repositories/CallNotesWithDispositionRepository.ts";
const TAIL = "let notesDispositionUpdate = {";

/* ---------- lift the module, then the inserted block, out of the bundle ------ */

function liftModule(bundlePath) {
  const bundle = fs.readFileSync(bundlePath, "utf8");
  const head = `/***/ "${MODULE_KEY}"\n`;
  const i = bundle.indexOf(head);
  if (i < 0) throw new Error("bundle does not contain " + MODULE_KEY);
  const j = bundle.indexOf("\n\n/***/ },\n\n", i);
  const span = bundle.slice(i, j);
  const m = span.match(/eval\(("[\s\S]*")\);/);
  if (!m) throw new Error("could not read the module body out of " + bundlePath);
  return { bundle, body: JSON.parse(m[1]) };
}

const patched = liftModule(PATCHED);
ok(patched.body.includes(MARK), "the lifted repository module carries the marker");

/* CONTROL: the same lift for a module key that does not exist must find nothing,
   so the find above is a real find and not an artefact of a loose search. */
let invented = false;
try { liftModule.call(null, PATCHED); invented = patched.bundle.indexOf('/***/ "./src/repositories/NotARealRepository.ts"\n') !== -1; } catch (e) { invented = false; }
ok(invented === false, "CONTROL: an invented module key is absent from the bundle");

/* CONTROL: the campaign_number write is untouched — this patch must not change
   the shape stored on the lead row, whose readers expect `name`. */
ok(patched.body.includes("campaignSavePayload.disposition = requestData?.disposition || null;"),
  "CONTROL: campaign_number still receives the payload's disposition unchanged");
ok((patched.body.match(/namedDisposition/g) || []).length === 2,
  "the mapped value appears exactly twice: its declaration, and the ONE field it feeds",
  (patched.body.match(/namedDisposition/g) || []).length);

function liftBlock(body) {
  const start = body.indexOf("/* " + MARK);
  const end = body.indexOf(TAIL, start);
  if (start < 0 || end < 0) return null;
  return body.slice(start, end);
}

const block = liftBlock(patched.body);
ok(block !== null, "the inserted mapping block was found in the patched module");

/* The two lines immediately after the block must be the field assignment, so the
   mapped value is genuinely what gets written and not a variable nothing reads. */
const after = patched.body.slice(patched.body.indexOf(TAIL, patched.body.indexOf(MARK)), patched.body.indexOf(TAIL, patched.body.indexOf(MARK)) + 140);
ok(/let notesDispositionUpdate = \{\s*\n\s*company_uuid: userData\.company_uuid,\s*\n\s*disposition: namedDisposition,/.test(after),
  "the update object's `disposition` field is fed by the mapped value", after);

/* Run the lifted block for real. */
function mapper(blockText) {
  // eslint-disable-next-line no-new-func
  return new Function("requestData", "userData", blockText + "\n;return namedDisposition;");
}
const mapDisposition = block ? mapper(block) : null;

/* ---------- the real schema, transcribed from the running bundle on 181 ------ */

const AgentDispositionSchema = new Schema({
  _id: { type: String, required: true },
  disposition: { type: String, required: true },
  fullName: { type: String, required: true },
  extension: { type: String, required: true },
  user_uuid: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});
const CallNotesWithDispositionSchema = new Schema({
  company_uuid: { type: String, default: null },
  contactId: { type: Schema.Types.ObjectId, default: null },
  sipCallId: { type: String, default: null },
  queueUuid: { type: Schema.Types.ObjectId, default: null },
  source: { type: String, enum: ["CALL", "LEAD", "CONTACT", "QUEUE"], default: "CALL" },
  serviceDetail: { type: Object, default: {} },
  contactName: { type: String, default: null },
  contactPhone: { type: String, default: null },
  disposition: { type: AgentDispositionSchema, default: null },
  wrap_up_start_time: { type: Date, default: null },
  wrap_up_end_time: { type: Date, default: null },
}, { timestamps: true, strict: false });
const Notes = mongoose.model("call_notes_with_disposition", CallNotesWithDispositionSchema);

/* The write the repository performs, cast exactly as mongoose casts it. */
function castWrite(disposition, { contactId = "66f0aa11bb22cc33dd44ee55", sipCallId = "call-A" } = {}) {
  const q = Notes.findOneAndUpdate(
    { contactPhone: "+15551234567", sipCallId },
    {
      $set: {
        company_uuid: "co-1", disposition, source: "QUEUE", contactId,
        queueUuid: "66f0aa11bb22cc33dd44ee55",
        wrap_up_start_time: null, wrap_up_end_time: null,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  q._castUpdate(q.getUpdate(), false);
  const out = q._castUpdate(q.getUpdate(), false);
  const d = out && out.$set && out.$set.disposition;
  return d ? (d.toObject ? d.toObject() : d) : d;
}

/* CONTROL: the cast must genuinely be running. An impossible ObjectId must throw.
   Without this, every "the key survived" result below could be the cast never
   happening — which is exactly how this defect was once mis-reported as absent. */
let castRan = false;
try { castWrite({ disposition: "x", name: "y", extension: "1", uuid: "u", _id: "66f0aa11bb22cc33dd44ee55" }, { contactId: "definitely-not-an-objectid" }); }
catch (e) { castRan = e && e.name === "CastError"; }
ok(castRan, "CONTROL: an impossible ObjectId throws CastError, so the cast is really running");

/* ---------- the case that matters ---------- */

const AGENT = {
  company_uuid: "co-1",
  user_uuid: "c0ffee00-1111-2222-3333-444455556666",
  first_name: "Ada", last_name: "Lovelace",
  username: "ada", email: "ada@example.com",
  extension: "1001", role: "AGENT",
};
const wirePayload = {
  disposition: {
    disposition: "Interested",
    name: "Ada Lovelace",
    extension: "1001",
    uuid: "c0ffee00-1111-2222-3333-444455556666",
    createdAt: new Date("2026-09-20T03:00:00.000Z").toISOString(),
    _id: "66f0aa11bb22cc33dd44ee55",
  },
  source: "QUEUE",
};

if (mapDisposition) {
  const mapped = mapDisposition(wirePayload, AGENT);
  const stored = castWrite(mapped);

  ok(stored && stored.fullName === "Ada Lovelace",
    "a wrap-up saved WITH a name still has that name after the cast", stored);
  ok(stored && stored.user_uuid === "c0ffee00-1111-2222-3333-444455556666",
    "the agent's id survives the cast", stored);
  ok(stored && stored.extension === "1001",
    "CONTROL: the extension, which always survived, still does", stored);
  ok(stored && stored.disposition === "Interested",
    "CONTROL: the wrap-up code itself is unchanged", stored);

  /* The payload is not mutated: the wire object the rest of the method uses —
     including the campaign_number write — must be exactly what arrived. */
  ok(wirePayload.disposition.fullName === undefined && wirePayload.disposition.name === "Ada Lovelace",
    "the incoming payload is not mutated, so the lead-row write is unaffected",
    wirePayload.disposition);

  /* A client that already speaks the schema's names is a no-op. */
  const already = mapDisposition({
    disposition: {
      disposition: "Interested", fullName: "Grace Hopper", extension: "1002",
      user_uuid: "abc", createdAt: new Date().toISOString(), _id: "66f0aa11bb22cc33dd44ee55",
    },
  }, AGENT);
  ok(already.fullName === "Grace Hopper" && already.user_uuid === "abc",
    "a payload already using the schema's names passes through untouched", already);

  /* A payload with no name at all falls back to the authenticated caller. */
  const anon = mapDisposition({
    disposition: {
      disposition: "Interested", extension: "1001",
      createdAt: new Date().toISOString(), _id: "66f0aa11bb22cc33dd44ee55",
    },
  }, AGENT);
  ok(anon.fullName === "Ada Lovelace" && anon.user_uuid === AGENT.user_uuid,
    "with no name in the payload, the authenticated caller is used", anon);

  /* A save with no disposition at all (a note-only save) behaves as before. */
  ok(mapDisposition({ note: { note: "hello" } }, AGENT) === undefined,
    "a save carrying no disposition is unchanged (undefined in, undefined out)");
  ok(mapDisposition({ disposition: null }, AGENT) === null,
    "a null disposition is unchanged");

  /* ---------- the untouched-control: a DIFFERENT call ---------- */
  const otherCall = {
    disposition: "Not interested", name: "Grace Hopper", extension: "1002",
    uuid: "deadbeef-0000-1111-2222-333344445555",
    createdAt: new Date("2026-09-20T02:00:00.000Z").toISOString(),
    _id: "66f0aa11bb22cc33dd44ee66",
  };
  const otherBefore = JSON.stringify(otherCall);
  const otherStored = castWrite(mapDisposition({ disposition: otherCall }, AGENT), { sipCallId: "call-B" });
  ok(JSON.stringify(otherCall) === otherBefore,
    "CONTROL: a second, different call's payload is not touched by the first");
  ok(otherStored.fullName === "Grace Hopper" && otherStored.extension === "1002",
    "CONTROL: the second call keeps its OWN agent, not the first call's", otherStored);
  ok(otherStored.disposition === "Not interested",
    "CONTROL: the second call keeps its own wrap-up code", otherStored);
}

/* ---------- the wire contract is unchanged ---------- */

const userDetailSchema = Joi.object().unknown(true).optional();
const notesDispositionSaveValidation = Joi.object().options({ abortEarly: false }).keys({
  contactId: Joi.string().allow(null, ""),
  queueUuid: Joi.string().allow(null, ""),
  sipCallId: Joi.string().allow(null, "").optional(),
  contactName: Joi.string().allow(null, ""),
  campaignNumberId: Joi.string().allow(null, ""),
  contactPhone: Joi.string().allow(null, "").optional(),
  source: Joi.string().required(),
  wrap_time_sec: Joi.number().allow(null, "").optional(),
  serviceDetail: Joi.object({
    name: Joi.string().allow(null, "").optional(),
    type: Joi.string().allow(null, "").optional(),
    uuid: Joi.string().allow(null, "").optional(),
  }).allow(null).optional(),
  disposition: Joi.object({
    _id: Joi.string().required(),
    disposition: Joi.string().required(),
    name: Joi.string().required(),
    extension: Joi.string().required(),
    uuid: Joi.string().required(),
    createdAt: Joi.date().iso().required(),
  }),
  userDetail: userDetailSchema,
}).options({ abortEarly: false });

const body = {
  contactName: "", contactPhone: "+15551234567", sipCallId: "call-A", source: "QUEUE",
  serviceDetail: { name: "Support", type: "QUEUE", uuid: "66f0aa11bb22cc33dd44ee55" },
  wrap_time_sec: 12, queueUuid: "66f0aa11bb22cc33dd44ee55",
  disposition: wirePayload.disposition,
};
ok(!notesDispositionSaveValidation.validate(body).error,
  "the live browser's payload still passes the validator untouched by this patch");
ok(!!notesDispositionSaveValidation.validate({ ...body, zzznotafield: 1 }).error,
  "CONTROL: an invented key IS rejected, so the pass above means something");
const renamedErr = notesDispositionSaveValidation.validate({
  ...body,
  disposition: {
    disposition: "Interested", fullName: "Ada Lovelace", extension: "1001",
    user_uuid: "u", createdAt: new Date().toISOString(), _id: "66f0aa11bb22cc33dd44ee55",
  },
}).error;
ok(!!renamedErr && /fullName.*not allowed/.test(renamedErr.message),
  "WHY THE BROWSER WAS NOT CHANGED: sending the schema's names is rejected 422 by the live validator",
  renamedErr && renamedErr.message);

/* ---------- before/after control against the UNPATCHED bundle ---------- */

if (UNPATCHED) {
  const before = liftModule(UNPATCHED);
  ok(!before.body.includes(MARK), "CONTROL: the unpatched bundle has no marker");
  ok(before.body.includes("disposition: requestData.disposition,"),
    "CONTROL: the unpatched bundle writes the payload straight through");
  const storedBefore = castWrite(wirePayload.disposition);
  ok(storedBefore && storedBefore.fullName === undefined,
    "CONTROL: WITHOUT the patch the agent's name is lost — the defect is real and this test can see it",
    storedBefore);
  ok(storedBefore && storedBefore.extension === "1001",
    "CONTROL: without the patch the extension still survives, so the loss is specific",
    storedBefore);
} else {
  console.log("NOTE  no unpatched bundle given — the before/after control did not run.");
}

console.log(fail === 0 ? "\nALL CHECKS PASSED" : `\n${fail} CHECK(S) FAILED`);
process.exit(fail === 0 ? 0 : 1);
