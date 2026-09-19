/* Proof for patch_gateway_disposition_reads.py — the patched routers are LOADED
 * and their route tables read, rather than grepped.
 *
 * A grep proves a line is in a file. This loads the file into a real Express
 * Router with every dependency stubbed, then reads router.stack — so it proves
 * the line registers a route, that the controller method it names exists, and
 * that nothing else in the router was disturbed.
 *
 * Middleware named, so a refusal can never be mistaken for a pass:
 *   /api/campaign/disposition/general-summary         AuthMiddleware, RequirePermission("campaign.action.summary", {mode:"report"})
 *   /api/campaign/disposition/general-single-summary  AuthMiddleware, RequirePermission("campaign.action.summary", {mode:"report"})
 *   /api/campaign/call-script/answers-report          AuthMiddleware, RequirePermission("campaign.action.summary", {mode:"report"})
 *   /api/call-queue/notes-disposition/summary         AuthMiddleware
 * The permission guard runs in shadow mode ({mode:"report"}) on this bundle, the
 * same as every other campaign route, so it reports and does not refuse.
 *
 *   node backend-patches/default-api/disposition-reads/tests/gateway-routes.test.cjs <patched dist root>
 */
const path = require("node:path");
const Module = require("node:module");

const ROOT = process.argv[2];
if (!ROOT) { console.error("usage: gateway-routes.test.cjs <patched default-api dist root>"); process.exit(2); }

let fail = 0;
const ok = (c, m, x) => { console.log((c ? "PASS  " : "FAIL  ") + m + (x && !c ? "  -> " + JSON.stringify(x) : "")); if (!c) fail += 1; };

/* ---------- stub every dependency the two routers pull in ---------- */

const calls = [];
const passthrough = (label) => (...args) => { calls.push({ label, args: args.map((a) => (typeof a === "function" ? "[fn]" : a)) }); return (req, res, next) => next && next(); };

const controllerProxy = (name) => new Proxy({}, {
  get(_t, prop) {
    if (prop === "then") return undefined;
    const fn = function () {};
    Object.defineProperty(fn, "name", { value: `${name}.${String(prop)}` });
    return fn;
  },
});

const STUBS = {
  /* __esModule matters: the routers read this through __importDefault, which
     double-wraps a stub that does not declare itself an ES module — and the
     router then fails to load for a reason unrelated to the patch. */
  "../middlewares/AuthMiddleware": { __esModule: true, default: function AuthMiddleware(req, res, next) { next(); } },
  "../middlewares/PermissionGuard": { RequirePermission: passthrough("RequirePermission") },
  "../middlewares/WorkdayPermissionGuard": new Proxy({}, { get: () => passthrough("Workday") }),
  "../middlewares/PrivateCallAuth": { PrivateCallAuth: (req, res, next) => next() },
  "../middlewares/upload": { upload: { single: () => (req, res, next) => next() } },
  "../helpers/responseHelper": { catchErrors: (fn) => fn },
  "../services/CampaignApiService": { CampaignApiService: { callCampaignApi: async () => ({ data: {} }) }, CampaignApiError: class extends Error {} },
  "../base/ResponseModel": { ResponseModel: class { constructor(o) { Object.assign(this, o); } } },
};

const origResolve = Module._resolveFilename;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  /* Only the files under the dist root being tested are stubbed. Without this
     guard the hook also rewrites express's own internal "./lib/..." requires
     and the router fails to load for a reason that has nothing to do with the
     patch — which is exactly the kind of false failure this suite exists to
     avoid. */
  const fromTarget = parent && parent.filename && parent.filename.startsWith(path.resolve(ROOT));
  if (!fromTarget) return origLoad.call(this, request, parent, isMain);
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) return STUBS[request];
  if (request === "express") return origLoad.call(this, request, parent, isMain);
  if (request.startsWith("../controllers/")) {
    const base = path.basename(request);
    /* Controllers are stubbed as proxies EXCEPT that we assert the real file
       defines the methods the routes name — done separately below. */
    if (base.startsWith("CallQueueControllerNew")) {
      const C = function () { return controllerProxy("callQueue"); };
      return { default: C, __esModule: true };
    }
    return { CampaignController: function () { return controllerProxy("campaign"); } };
  }
  if (request.startsWith("../") || request.startsWith("./")) {
    /* Anything else this router reaches for is inert for the purposes of routing. */
    return new Proxy({}, { get: (t, p) => (p === "default" ? function () { return controllerProxy(String(p)); } : passthrough(String(p))) });
  }
  return origLoad.call(this, request, parent, isMain);
};

function loadRouter(rel) {
  const p = path.join(ROOT, rel);
  delete require.cache[require.resolve(p)];
  const mod = require(p);
  return mod && (mod.default || mod);
}

function paths(router) {
  return (router.stack || [])
    .filter((l) => l.route)
    .map((l) => `${Object.keys(l.route.methods).join(",").toUpperCase()} ${l.route.path}`);
}

let campaignRouter, queueRouter;
try {
  campaignRouter = loadRouter("routers/campaignRoute.js");
  queueRouter = loadRouter("routers/callQueueRoute.js");
} catch (e) {
  console.error("FAIL  a patched router did not load: " + e.message);
  process.exit(1);
} finally {
  Module._load = origLoad;
  Module._resolveFilename = origResolve;
}

const campaignPaths = paths(campaignRouter);
const queuePaths = paths(queueRouter);

/* --- CONTROL first: a route known to be there must be found by this method,
       and an invented one must not. Without this, an absence proves nothing. --- */
ok(campaignPaths.includes("POST /disposition/list"),
  "CONTROL: the route known to work (disposition/list) is found by reading the stack");
ok(!campaignPaths.includes("POST /disposition/not-a-real-route"),
  "CONTROL: an invented route is not found, so a miss below would be real");
ok(queuePaths.includes("POST /notes/list"),
  "CONTROL: the live queue notes read (notes/list) is found by reading the stack");

/* --- the three restored reads --- */
ok(campaignPaths.includes("POST /disposition/general-summary"),
  "CC-2: /disposition/general-summary is registered", campaignPaths.filter((p) => p.includes("disposition")));
ok(campaignPaths.includes("POST /disposition/general-single-summary"),
  "CC-2: /disposition/general-single-summary is registered", campaignPaths.filter((p) => p.includes("disposition")));
ok(queuePaths.includes("POST /notes-disposition/summary"),
  "CC-3: /notes-disposition/summary is registered", queuePaths);
ok(campaignPaths.includes("POST /call-script/answers-report"),
  "CC-14: /call-script/answers-report is registered", campaignPaths.filter((p) => p.includes("call-script")));

/* CC-14's own control: the sibling call-script routes were ALWAYS there. They are
   what proves a call-script line reaches campaign-api perfectly well once it is
   written down — so the report was dead for want of one line, not for want of a
   feature. */
ok(["POST /call-script/list", "POST /call-script/detail", "POST /call-script/upsert", "DELETE /call-script/delete"]
     .every((p) => campaignPaths.includes(p)),
  "CONTROL: the sibling call-script routes are present, so answers-report's absence was the only gap",
  campaignPaths.filter((p) => p.includes("call-script")));

/* --- middleware count: Auth + guard + handler on the campaign routes, Auth + handler on the queue one --- */
const layerFor = (router, p) => (router.stack || []).find((l) => l.route && l.route.path === p);
const stackLen = (router, p) => { const l = layerFor(router, p); return l ? l.route.stack.length : -1; };
ok(stackLen(campaignRouter, "/disposition/general-summary") === stackLen(campaignRouter, "/call/statistics"),
  "the new summary route carries the same number of handlers as an existing guarded route",
  { new: stackLen(campaignRouter, "/disposition/general-summary"), control: stackLen(campaignRouter, "/call/statistics") });
ok(stackLen(queueRouter, "/notes-disposition/summary") === stackLen(queueRouter, "/notes/list"),
  "the new queue route carries the same number of handlers as notes/list",
  { new: stackLen(queueRouter, "/notes-disposition/summary"), control: stackLen(queueRouter, "/notes/list") });

/* --- nothing else moved: every route that was there before is still there --- */
const EXPECTED_CAMPAIGN = [
  "POST /list", "POST /upsert", "POST /detail", "POST /analytics",
  "POST /disposition/upsert", "POST /disposition/list", "DELETE /disposition/delete",
  "POST /call-script/list", "POST /call-script/detail", "POST /notes-disposition/save",
];
const missing = EXPECTED_CAMPAIGN.filter((p) => !campaignPaths.includes(p));
ok(missing.length === 0, "every campaign route that was there before is still there", missing);

/* --- the controller methods the new routes name must exist in the real files --- */
const fs = require("node:fs");
const campaignCtrl = fs.readFileSync(path.join(ROOT, "controllers/Campaign/campaignController.js"), "utf8");
const queueCtrl = fs.readFileSync(path.join(ROOT, "controllers/CallQueue/CallQueueControllerNew.js"), "utf8");
ok(campaignCtrl.includes("this.dispositionGeneralSummary = (request, response)"),
  "campaignController defines dispositionGeneralSummary");
ok(campaignCtrl.includes("this.dispositionGeneralSingleSummary = (request, response)"),
  "campaignController defines dispositionGeneralSingleSummary");
ok(queueCtrl.includes("summaryCallNotesDisposition(request, response) {"),
  "CallQueueControllerNew defines summaryCallNotesDisposition");
ok(campaignCtrl.includes('callCampaignApi("disposition/general-summary", "POST"'),
  "the gateway forwards to campaign-api's disposition/general-summary");
ok(queueCtrl.includes('callCampaignApi("notes-disposition/summary", "POST"'),
  "the gateway forwards to campaign-api's notes-disposition/summary");
ok(campaignCtrl.includes("this.callScriptAnswersReport = (request, response)"),
  "campaignController defines callScriptAnswersReport");
ok(campaignCtrl.includes('callCampaignApi("call-script/answers-report", "POST"'),
  "the gateway forwards to campaign-api's call-script/answers-report");
ok(!campaignCtrl.includes("zzz_not_a_real_marker_mcm"),
  "CONTROL: an invented marker is absent from the controller, so the finds above mean something");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
