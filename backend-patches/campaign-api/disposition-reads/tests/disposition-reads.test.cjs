/* Proof for patch_disposition_reads.py — the three handlers, run for real.
 *
 * The module is lifted OUT of the patched bundle (not read from the source file)
 * so what is tested is the bytes the patch actually writes. Its four
 * __webpack_require__ dependencies are stubbed; the Mongoose models are stubbed
 * with the queries recorded, so the match/group/project each handler builds can
 * be asserted rather than assumed.
 *
 * Every middleware in front of these routes is named here so a refusal cannot be
 * mistaken for a pass:
 *   - campaign-api mounts them with Auth_1.Auth and NOTHING else. There is no Joi
 *     Validator in front of them (unlike notes/list, which carries
 *     notesListValidation and REQUIRES `phone`). So a 422 from these handlers is
 *     the handler's own refusal, never a validator's.
 *   - Auth populates request.user. The tests set request.user directly, which is
 *     what Auth would have left behind.
 *
 *   node backend-patches/campaign-api/disposition-reads/tests/disposition-reads.test.cjs <patched-bundle.js>
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const BUNDLE = process.argv[2];
if (!BUNDLE) { console.error("usage: disposition-reads.test.cjs <patched bundle>"); process.exit(2); }

let fail = 0;
const ok = (cond, msg, extra) => {
  console.log((cond ? "PASS  " : "FAIL  ") + msg + (extra && !cond ? "  -> " + JSON.stringify(extra) : ""));
  if (!cond) fail += 1;
};

/* ---------- lift the module out of the patched bundle ---------- */

const MODULE_KEY = "./src/services/dispositionReads.ts";
const bundle = fs.readFileSync(BUNDLE, "utf8");
const head = `/***/ "${MODULE_KEY}"\n`;
const i = bundle.indexOf(head);
if (i < 0) { console.error("FAIL  the patched bundle does not contain " + MODULE_KEY); process.exit(1); }
const j = bundle.indexOf("\n\n/***/ },\n\n", i);
const span = bundle.slice(i, j);
const evalMatch = span.match(/eval\(("[\s\S]*")\);/);
if (!evalMatch) { console.error("FAIL  could not read the module body out of the bundle"); process.exit(1); }
const body = JSON.parse(evalMatch[1]);
ok(body.includes("mcm:disposition-reads:v1"), "the lifted module carries the marker");

/* CONTROL: the same lift for a module key that does not exist must find nothing. */
ok(bundle.indexOf('/***/ "./src/services/notARealModule.ts"\n') === -1,
  "CONTROL: an invented module key is absent, so the find above means something");

/* ---------- stubs ---------- */

class ResponseModel {
  constructor({ success = true, data, error, meta }) {
    this.success = success; this.data = data; this.error = error; this.meta = meta;
  }
}
class ObjectId {
  constructor(v) { if (!/^[0-9a-fA-F]{24}$/.test(String(v))) throw new Error("bad ObjectId " + v); this.v = String(v); }
  toString() { return this.v; }
}

let tenantModels = {};
let mainModels = {};
const recorded = [];

const stubRequire = (key) => {
  switch (key) {
    case "mongoose": return { Types: { ObjectId } };
    case "./src/base/ResponseModel.ts": return { ResponseModel };
    case "./src/repositories/BaseTenantRepository.ts":
      return { BaseTenantRepository: { getTenantDBFromUser: async () => ({ models: tenantModels }) } };
    case "./src/config/DatabaseManager.ts":
      return { default: { getInstance: () => ({ getMainDB: async () => ({ models: mainModels }) }) } };
    default: throw new Error("unexpected require: " + key);
  }
};

const exportsObj = {};
const sandbox = {
  exports: exportsObj,
  __webpack_require__: stubRequire,
  console,
  Object, Array, Number, String, Math, Date, Map, Set, RegExp, Promise, JSON, Error,
  Boolean, isNaN, parseInt, parseFloat,
};
vm.createContext(sandbox);
vm.runInContext(body, sandbox, { filename: "dispositionReads.js" });

const { generalSummary, generalSingleSummary, queueWrapupSummary } = exportsObj;
ok(typeof generalSummary === "function", "generalSummary is exported");
ok(typeof generalSingleSummary === "function", "generalSingleSummary is exported");
ok(typeof queueWrapupSummary === "function", "queueWrapupSummary is exported");

/* ---------- a response recorder ---------- */

const mkRes = () => {
  const r = { code: null, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.json = r.send;
  return r;
};

const USER = { company_uuid: "co-1", connectionTenant: "tenant_1", extension: "1001" };
const QUEUE_A = "66e2a1b4c5d6e7f801234567";
const QUEUE_B = "66e2a1b4c5d6e7f8012345aa";

const mkFindChain = (rows) => {
  const chain = {
    sort() { return chain; }, skip() { return chain; }, limit() { return chain; },
    select() { return chain; }, lean: async () => rows,
  };
  return chain;
};

/* =======================================================================
   CC-2  generalSummary
   ======================================================================= */

tenantModels = {
  Disposition: {
    find(match, proj) {
      recorded.push({ model: "Disposition", op: "find", match });
      return mkFindChain([
        { _id: "aaaaaaaaaaaaaaaaaaaaaaa1", disposition: { name: "Interested", description: "wants a call back" }, dispositionType: "AGENT" },
        { _id: "aaaaaaaaaaaaaaaaaaaaaaa2", disposition: { name: "Not interested" }, dispositionType: "AGENT" },
        { _id: "aaaaaaaaaaaaaaaaaaaaaaa3", disposition: { name: "Never used" }, dispositionType: "AGENT" },
      ]);
    },
  },
  campaign_number: {
    async aggregate(pipeline) {
      recorded.push({ model: "campaign_number", op: "aggregate", pipeline });
      return [
        { _id: "Interested", count: 7 },
        { _id: "interested", count: 1 },          // a case variant must fold in
        { _id: "Not interested", count: 3 },
        { _id: "Deleted code", count: 2 },        // no catalogue row any more
        { _id: null, count: 5 },                  // never labelled — must not become a card
      ];
    },
    async countDocuments() { return 0; },
    find() { return mkFindChain([]); },
  },
};

(async () => {
  {
    const res = mkRes();
    await generalSummary({ user: USER, body: {} }, res);
    ok(res.code === 200, "generalSummary answers 200", res.body);
    const rows = res.body && res.body.data && res.body.data.result;
    const by = Object.fromEntries((rows || []).map((r) => [r.dispositionName, r]));
    ok(Array.isArray(rows), "generalSummary returns data.result as an array");
    ok(by["Interested"] && by["Interested"].count === 8,
      "a code's count folds its case variants together (7 + 1 = 8)", by["Interested"]);
    ok(by["Never used"] && by["Never used"].count === 0,
      "a catalogue code nobody used comes back with count 0, so the dropdown lists it", by["Never used"]);
    ok(by["Deleted code"] && by["Deleted code"].count === 2 && by["Deleted code"].dispositionId === null,
      "a code with leads but no catalogue row is still counted, with a null id", by["Deleted code"]);
    ok(!Object.prototype.hasOwnProperty.call(by, "null") && !by[""],
      "unlabelled leads do not become a card");
    ok(rows[0].count >= rows[rows.length - 1].count, "rows are ordered by count, busiest first");
    /* The exact keys the screen reads (src/pages/auto-dialer/disposition-logs/index.tsx). */
    const r0 = rows[0];
    ok("dispositionName" in r0 && "dispositionId" in r0 && "count" in r0 && "agentDisposition" in r0,
      "every row carries dispositionName, dispositionId, count and agentDisposition", Object.keys(r0));
    ok(!("colorCode" in r0.agentDisposition),
      "no colour is invented: the live catalogue schema stores none");
    /* Company scoping actually reached the query. */
    const dispoFind = recorded.find((r) => r.model === "Disposition");
    ok(JSON.stringify(dispoFind.match).includes("co-1"), "the catalogue read is scoped to the caller's company");
    const agg = recorded.find((r) => r.model === "campaign_number" && r.op === "aggregate");
    ok(agg.pipeline[0].$match.company_uuid === "co-1", "the lead count is scoped to the caller's company");
    ok(agg.pipeline[1].$group._id === "$disposition.disposition",
      "the count groups on disposition.disposition, the field the save writes");
  }

  {
    const res = mkRes();
    await generalSummary({ user: USER, body: { filters: [{ key: "dispositionName", value: ["Interested"] }] } }, res);
    const rows = res.body.data.result;
    ok(rows.length === 1 && rows[0].dispositionName === "Interested",
      "a dispositionName filter narrows to that code", rows.map((r) => r.dispositionName));
  }

  {
    const res = mkRes();
    await generalSummary({ user: USER, body: { from: "2026-09-01", to: "2026-08-01" } }, res);
    ok(res.code === 422 && /ends before it starts/i.test(res.body.error.message),
      "a backwards date range is refused BY SHAPE, not just by status", res.body);
  }
  {
    const res = mkRes();
    await generalSummary({ user: USER, body: { campaignId: "not-an-id" } }, res);
    ok(res.code === 422 && /campaign ID is invalid/i.test(res.body.error.message),
      "a malformed campaign id is refused by shape", res.body);
  }
  {
    const res = mkRes();
    await generalSummary({ user: {}, body: {} }, res);
    ok(res.code === 422 && /No company on this session/i.test(res.body.error.message),
      "a session with no company is refused by shape", res.body);
  }

  /* =====================================================================
     CC-2  generalSingleSummary
     ===================================================================== */

  let singleMatch = null;
  tenantModels.campaign_number = {
    async countDocuments(match) { singleMatch = match; return 2; },
    find(match, proj) {
      singleMatch = match;
      return mkFindChain([
        {
          _id: "bbbbbbbbbbbbbbbbbbbbbbb1",
          contactName: "Ada Lovelace", contactNumber: "+15551234567", contactEmail: "ada@example.com",
          startExecutionDate: new Date("2026-09-10T09:00:00Z"),
          requestStatus: "COMPLETED",                       // renamed to callStatus
          disposition: { disposition: "Interested", extension: "1001" },
          totalCallAttempts: 3,                             // renamed to totalAttempts
          remainingCallAttempts: 0,
          sipcallDetail: [{ assignedUser: { first_name: "Bo", last_name: "Ng", extension: "1002" } }],
          campaignId: "cccccccccccccccccccccc11", billSec: 42, duration: 55,
        },
        {
          _id: "bbbbbbbbbbbbbbbbbbbbbbb2",
          contactName: "Grace H", contactNumber: "+15559999999", contactEmail: null,
          startExecutionDate: new Date("2026-09-11T09:00:00Z"),
          requestStatus: "ATTEMPT_LIMIT_EXHAUSTED",
          disposition: { disposition: "Interested" },
          totalCallAttempts: 0, sipcallDetail: null,
        },
      ]);
    },
    async aggregate() { return []; },
  };

  {
    const res = mkRes();
    await generalSingleSummary({ user: USER, body: { page: 1, limit: 10, filters: [{ key: "dispositionName", value: "Interested" }] } }, res);
    ok(res.code === 200, "generalSingleSummary answers 200", res.body);
    const r = res.body.data.result;
    ok(r.totalItems === 2 && r.totalPages === 1 && r.currentPage === 1 && r.limit === 10,
      "the paging envelope is the one TableManager reads", { t: r.totalItems, p: r.totalPages });
    const row = r.rows[0];
    ok(row.callStatus === "COMPLETED",
      "requestStatus is returned as callStatus, the column the table renders", row);
    ok(row.totalAttempts === 3,
      "totalCallAttempts is returned as totalAttempts, the column the table renders", row);
    ok(row.disposition && row.disposition.disposition === "Interested",
      "disposition.disposition is passed through for the Disposition column", row.disposition);
    ok(Array.isArray(r.rows[1].sipcallDetail) && r.rows[1].sipcallDetail.length === 0,
      "a null sipcallDetail becomes an empty array, so the Attempts popover cannot throw");
    ok(Array.isArray(singleMatch["disposition.disposition"].$in) &&
       singleMatch["disposition.disposition"].$in[0] instanceof RegExp,
      "the code is matched case-insensitively on disposition.disposition", String(singleMatch["disposition.disposition"].$in[0]));
    ok(singleMatch.company_uuid === "co-1", "the drill-down is scoped to the caller's company");
  }

  {
    const res = mkRes();
    await generalSingleSummary({ user: USER, body: { page: 1, limit: 10 } }, res);
    ok(res.code === 422 && /Name the disposition/i.test(res.body.error.message),
      "asking for the drill-down with no code named is refused by shape", res.body);
  }

  {
    const res = mkRes();
    await generalSingleSummary({ user: USER, body: { limit: 9999, filters: [{ key: "dispositionName", value: "Interested" }] } }, res);
    ok(res.code === 200 && res.body.data.result.limit === 200,
      "a huge page size is clamped to 200 rather than served", res.body.data.result.limit);
  }

  /* =====================================================================
     CC-3  queueWrapupSummary
     ===================================================================== */

  let notesMatch = null, notesPipeline = null;
  tenantModels.call_notes_with_disposition = {
    async aggregate(pipeline) {
      notesPipeline = pipeline; notesMatch = pipeline[0].$match;
      return [
        { _id: { queue: QUEUE_A, code: "Resolved", extension: "1001" }, count: 4, last_at: new Date("2026-09-18T10:00:00Z"), timed: 0, wrap_seconds_total: 0 },
        { _id: { queue: QUEUE_A, code: "Resolved", extension: "1002" }, count: 2, last_at: new Date("2026-09-18T11:00:00Z"), timed: 0, wrap_seconds_total: 0 },
        { _id: { queue: QUEUE_A, code: "Escalated", extension: "1001" }, count: 1, last_at: new Date("2026-09-17T10:00:00Z"), timed: 0, wrap_seconds_total: 0 },
        { _id: { queue: QUEUE_B, code: null, extension: null }, count: 3, last_at: new Date("2026-09-16T10:00:00Z"), timed: 0, wrap_seconds_total: 0 },
      ];
    },
  };
  mainModels = {
    queues: {
      find(match) {
        return mkFindChain([
          { _id: QUEUE_A, name: "Support", extension: "800" },
          { _id: QUEUE_B, name: "Sales", extension: "801" },
        ]);
      },
    },
  };

  {
    const res = mkRes();
    await queueWrapupSummary({ user: USER, body: { from: "2026-09-01", to: "2026-09-19" } }, res);
    ok(res.code === 200, "queueWrapupSummary answers 200", res.body);
    const r = res.body.data.result;
    const support = r.queues.find((q) => q.queueUuid === QUEUE_A);
    const sales = r.queues.find((q) => q.queueUuid === QUEUE_B);
    ok(support && support.queueName === "Support", "the queue is named from the main database", support && support.queueName);
    ok(support && support.total === 7, "a queue's total is every wrap-up saved on it", support && support.total);
    const resolved = support.codes.find((c) => c.code === "Resolved");
    ok(resolved && resolved.count === 6, "a code's count sums across the agents who chose it", resolved);
    ok(resolved && resolved.by_extension.length === 2 && resolved.by_extension[0].count === 4,
      "the code breaks down by agent extension, busiest first", resolved && resolved.by_extension);
    ok(resolved && resolved.avg_wrap_seconds === null,
      "with no wrap-up timestamps the average is null, NOT 0 — a 0 would read as instant", resolved);
    /* THE control that makes this a real test: a different queue must be untouched. */
    ok(sales && sales.total === 3 && sales.queueName === "Sales",
      "CONTROL: the other queue's figures are separate and unchanged", sales);
    ok(sales.codes[0].code === "No disposition",
      "a wrap-up saved with no code is reported as 'No disposition', not dropped", sales.codes[0]);
    ok(notesMatch.source === "QUEUE", "only queue wrap-ups are read (source: QUEUE)");
    ok(notesMatch.company_uuid === "co-1", "the wrap-up read is scoped to the caller's company");
    ok(notesMatch.createdAt && notesMatch.createdAt.$gte instanceof Date,
      "the date range reaches the query", notesMatch.createdAt);
    ok(r.caveats.some((c) => /wrap_up_start|wrap_time_sec/.test(c)),
      "the reply says out loud that wrap-up durations are not recorded", r.caveats);
    ok(r.caveats.some((c) => /extension only/.test(c)),
      "the reply says out loud that the agent's name and id are dropped on write", r.caveats);
  }

  {
    const res = mkRes();
    await queueWrapupSummary({ user: USER, body: { queueUuid: QUEUE_A } }, res);
    ok(res.code === 200, "narrowing to one queue answers 200", res.body);
    ok(Array.isArray(notesMatch.$or) &&
       notesMatch.$or[0]["serviceDetail.uuid"].$in[0] === QUEUE_A &&
       String(notesMatch.$or[1].queueUuid.$in[0]) === QUEUE_A,
      "one queue is matched on BOTH serviceDetail.uuid (string) and queueUuid (ObjectId)", notesMatch.$or);
  }

  {
    const res = mkRes();
    await queueWrapupSummary({ user: USER, body: { queueUuid: "queue-1" } }, res);
    ok(res.code === 422 && /24-character queue id/i.test(res.body.error.message),
      "a queue id that is not a 24-character id is refused by shape", res.body);
  }

  console.log(fail ? `\n${fail} FAILED` : "\nall passed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });
