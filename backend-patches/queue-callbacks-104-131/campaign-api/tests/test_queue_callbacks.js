/* Behaviour test for mcm:queue-callbacks:v1, run against the PATCHED bundle's bytes.
 *
 *   node test_queue_callbacks.js <patched index.js> <campaign-api dir with node_modules>
 *
 * The module under test and its in-bundle dependencies (ResponseModel, BaseController,
 * HttpException, ApiErrors, ...) are loaded out of the bundle itself by a small webpack
 * loader, so what is tested is what ships. mongoose and joi are the real packages from
 * campaign-api's node_modules. Only DatabaseManager is replaced: getMainDB() hands back
 * a fake connection, so no database is contacted and nothing is written anywhere.
 */
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

const [bundlePath, appDir] = process.argv.slice(2);
if (!bundlePath || !appDir) { console.error("usage: node test_queue_callbacks.js <index.js> <campaign-api dir>"); process.exit(2); }
const bundle = fs.readFileSync(bundlePath, "utf8");
const appRequire = createRequire(path.join(appDir, "package.json"));

/* ---- a minimal webpack runtime over the bundle's module map ---- */
const bodyOf = (key) => {
  const head = `/***/ "${key}"\n`;
  const i = bundle.indexOf(head);
  if (i < 0) return null;
  const end = bundle.indexOf("\n/***/ },", i);
  const e = bundle.indexOf("eval(", i);
  return JSON.parse(bundle.slice(e + 5, bundle.lastIndexOf(");", end)));
};
let fakeConn = null;
const stubs = {
  "./src/config/DatabaseManager.ts": { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => fakeConn }) } },
};
const cache = {};
const wreq = (key) => {
  if (stubs[key]) return stubs[key];
  if (cache[key]) return cache[key].exports;
  const module = { exports: {} };
  cache[key] = module;
  if (!key.startsWith("./")) { module.exports = appRequire(key); return module.exports; }
  const body = bodyOf(key);
  if (body == null) throw new Error("module not in bundle: " + key);
  new Function("exports", "__webpack_require__", "module", body).call(module.exports, module.exports, wreq, module);
  return module.exports;
};

/* ---- tiny harness ---- */
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${!cond && extra !== undefined ? "  -> " + JSON.stringify(extra) : ""}`); };
const res = () => { const r = { code: 0, body: null }; r.status = (c) => { r.code = c; return r; }; r.send = (b) => { r.body = JSON.parse(JSON.stringify(b)); return r; }; return r; };
const USER = { company_uuid: "comp-A", user_uuid: "user-9", role: "admin" };

/* a fake model that records what it was asked */
const fakeModel = (rows, opts = {}) => {
  const seen = {};
  return {
    seen,
    find(q) { seen.find = q; if (opts.throwOnFind) throw new Error("boom"); return { sort(s) { seen.sort = s; return { limit(n) { seen.limit = n; return { lean: async () => rows }; } }; } }; },
    async updateOne(filter, update) { seen.filter = filter; seen.update = update; return { matchedCount: opts.matched ?? 0 }; },
  };
};

(async () => {
  const M = wreq("./src/services/queueCallbacks.ts");
  console.log("--- exports ---");
  t("listCallbacks / cancelCallback / validation exported", typeof M.listCallbacks === "function" && typeof M.cancelCallback === "function" && !!M.queueCallbackCancelValidation);

  console.log("--- list ---");
  const now = Math.floor(Date.now() / 1000);
  let model = fakeModel([
    { _id: "cb-000001", queue_id: "q1", queue_name: "Sales", number: "+15550001", caller_name: "Ann", status: "pending", first_seen: now - 120, requested_at: now - 100, position_at_request: 3, attempts: 0, max_attempts: 3 },
    { _id: "cb-000002", queue_id: "q2", queue_name: "Support", number: "+15550002", status: "dialing", first_seen: now - 60 },
  ]);
  fakeConn = { models: { queue_callbacks: model } };
  let r = res(); await M.listCallbacks({ body: {}, user: USER }, r);
  t("200 with success:true", r.code === 200 && r.body.success === true, r);
  t("message is Success", r.body?.data?.message === "Success");
  const result = r.body?.data?.result || {};
  t("count 2, by_queue per queue", result.count === 2 && result.by_queue.q1 === 1 && result.by_queue.q2 === 1, result);
  t("row shape as on 181", JSON.stringify(Object.keys(result.rows[0])) === JSON.stringify(["id","queue_uuid","queue_name","number","caller_name","status","requested_at","first_seen","position_at_request","wait_so_far","holding_for","attempts","max_attempts","next_attempt_at","expires_at","outcome"]), Object.keys(result.rows[0] || {}));
  t("holding_for counts from first_seen", result.rows[0].holding_for >= 120 && result.rows[0].holding_for < 130, result.rows[0].holding_for);
  t("query scoped to caller's company", model.seen.find.company_uuid === "comp-A", model.seen.find);
  t("only open statuses", JSON.stringify(model.seen.find.status) === JSON.stringify({ $in: ["pending", "dialing", "answered"] }));
  t("no queue filter when none given", model.seen.find.queue_id === undefined);
  t("oldest place first, 500 cap", JSON.stringify(model.seen.sort) === JSON.stringify({ first_seen: 1, _id: 1 }) && model.seen.limit === 500);

  model = fakeModel([]); fakeConn = { models: { queue_callbacks: model } };
  r = res(); await M.listCallbacks({ body: { queue_uuid: "  q1 " }, user: USER }, r);
  t("queue_uuid narrows to one queue (trimmed)", model.seen.find.queue_id === "q1", model.seen.find);
  t("empty ledger -> count 0, rows []", r.code === 200 && r.body.data.result.count === 0 && r.body.data.result.rows.length === 0);

  model = fakeModel([], { throwOnFind: true }); fakeConn = { models: { queue_callbacks: model } };
  r = res(); await M.listCallbacks({ body: {}, user: USER }, r);
  t("a database error -> 422 success:false with message", r.code === 422 && r.body.success === false && r.body.error.message === "boom", r);

  console.log("--- cancel ---");
  model = fakeModel([], { matched: 0 }); fakeConn = { models: { queue_callbacks: model } };
  r = res(); await M.cancelCallback({ body: {}, user: USER }, r);
  t("no id -> 422 'A callback id is required.'", r.code === 422 && r.body.error.message === "A callback id is required.", r);
  t("no id -> nothing sent to the database", model.seen.filter === undefined);

  r = res(); await M.cancelCallback({ body: { id: "cb-999999" }, user: USER }, r);
  t("unknown/closed/other company's id -> 404", r.code === 404 && r.body.error.message === "No open callback with that id.", r);
  t("filter: own company + open only", model.seen.filter.company_uuid === "comp-A" && JSON.stringify(model.seen.filter.status) === JSON.stringify({ $in: ["pending", "dialing", "answered"] }), model.seen.filter);

  model = fakeModel([], { matched: 1 }); fakeConn = { models: { queue_callbacks: model } };
  r = res(); await M.cancelCallback({ body: { id: " cb-000001 " }, user: USER }, r);
  t("open id -> 200 {id, status:cancelled}", r.code === 200 && r.body.data.result.id === "cb-000001" && r.body.data.result.status === "cancelled", r);
  const set = model.seen.update && model.seen.update.$set || {};
  t("row kept, marked cancelled by the user", set.status === "cancelled" && set.outcome === "cancelled" && set.by === "user-9" && set.dial_deadline === 0 && set.updated_at > 0, set);

  console.log("--- validation (route middleware) ---");
  const v = (b) => M.queueCallbackCancelValidation.validate(b).error;
  t("missing id refused", !!v({}));
  t("7-char id refused, 8-char accepted", !!v({ id: "1234567" }) && !v({ id: "12345678" }));
  t("65-char id refused", !!v({ id: "x".repeat(65) }));

  console.log("--- model registration on a connection that lacks it ---");
  const mongoose = appRequire("mongoose");
  const conn = mongoose.createConnection(); // never connected: nothing is contacted
  fakeConn = conn;
  const reg = { calls: 0 }; const orig = conn.model.bind(conn);
  conn.model = (...a) => { reg.calls++; return orig(...a); };
  // first use registers it; the query then fails (no connection) and is answered 422, as on 181
  r = res(); await Promise.race([M.listCallbacks({ body: {}, user: USER }, r), new Promise((ok) => setTimeout(ok, 3000))]);
  const m = conn.models.queue_callbacks;
  t("model registered once, on the main connection", reg.calls === 1 && !!m, reg);
  t("collection queue_callbacks, autoIndex off", m && m.collection.collectionName === "queue_callbacks" && m.schema.get("autoIndex") === false);
  r = res(); await Promise.race([M.listCallbacks({ body: {}, user: USER }, r), new Promise((ok) => setTimeout(ok, 3000))]);
  t("second use reuses it (no second registration)", reg.calls === 1, reg);
  await conn.close().catch(() => {});

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });
