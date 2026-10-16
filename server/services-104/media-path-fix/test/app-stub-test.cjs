#!/usr/bin/env node
/* MCM_MEDIA_PATH_FIX_V1 - faithful route test for a default-api dist copy.
 *
 * Mounts the REAL (patched or unpatched) routers/mediaRoute.js + the REAL
 * controllers/Media/MediaController.js from the given dist copy, on a spare
 * 127.0.0.1 port, with a STUB media-api that RECORDS the endpoint path it is
 * handed (and never collapses it), and stubs for the auth / permission / audit
 * middlewares so no database, NATS or key is needed. Express does its own real
 * param decoding, so %2F -> "/" exactly as in production.
 *
 * What it proves:
 *   - every traversal form on A (public direct), B (default) and C (company
 *     read) is REFUSED (400/403/401) and never reaches the stub;
 *   - a legitimate request reaches the stub with a path that is strictly
 *     <uuid>/<type>/<name> (name percent-encoded, no "/", no ".."), so the
 *     axios/URL normalisation that collapses "../" has nothing to collapse;
 *   - guest/aiBot tokens are refused on the /default route;
 *   - NEGATIVE CONTROL: on the UNPATCHED copy the stub receives a path still
 *     carrying "../" / decoded slashes (the vulnerability), and the default
 *     route serves a guest.
 *
 * usage: app-stub-test.cjs <dist copy dir> [--expect patched|unpatched]
 */
const path = require("path");
const http = require("http");
const Module = require("module");

const DIST = path.resolve(process.argv[2] || "");
const EXPECT = (() => { const i = process.argv.indexOf("--expect"); return i > 0 ? process.argv[i + 1] : "patched"; })();
if (!DIST) { console.error("give a dist copy dir"); process.exit(2); }

const APP_NM = "/var/www/prod/default-api/node_modules";
const express = require(path.join(APP_NM, "express"));

// ---- seed require.cache with stubs for the heavy deps, keyed by resolved path
function seed(rel, exports) {
  const abs = require.resolve(path.join(DIST, rel));
  const m = new Module(abs);
  m.filename = abs; m.loaded = true; m.exports = exports;
  require.cache[abs] = m;
}

let lastPath = null;          // what the stub media-api received
let stubCalls = 0;
class MediaApiError extends Error { constructor(m, s, svc) { super(m); this.statusCode = s || 500; this.service = svc; } }
seed("services/MediaApiService.js", {
  MediaApiError,
  MediaApiService: {
    callMediaApi: async (endpoint /*, method, data */) => {
      lastPath = endpoint; stubCalls++;
      // A GET read/direct/default returns a presigned-url shape; others a generic ok.
      return { status: 200, data: { success: true, data: { result: { url: "http://stub.local/presigned", file: "", content_type: "audio/mpeg" } } } };
    },
  },
});
// Auth stub: set req.auth from the x-test-auth header (JSON), like AuthMiddleware
// does for a valid token; 401 if absent. This lets a test present a guest/aiBot
// token or a company session at will.
seed("middlewares/AuthMiddleware.js", (req, res, next) => {
  const raw = req.headers["x-test-auth"];
  if (!raw) return res.status(401).json({ message: "Authorization header missing" });
  try { req.auth = JSON.parse(raw); } catch (e) { return res.status(401).json({ message: "bad test auth" }); }
  next();
});
seed("middlewares/PrivateCallAuth.js", { PrivateCallAuth: (req, res, next) => next() });
seed("middlewares/PermissionGuard.js", { RequirePermission: () => (req, res, next) => next() });
seed("middlewares/AuditTrail.js", { AuditTrail: () => (req, res, next) => next(), MEDIA_RULES: {} });

// Let the real responseHelper run; it only wraps the handler. If it drags a
// logger that needs config, fall back to a stub.
try { require.resolve(path.join(DIST, "helpers/responseHelper.js")); require(path.join(DIST, "helpers/responseHelper.js")); }
catch (e) {
  seed("helpers/responseHelper.js", { catchErrors: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next) });
}

const mediaRoute = require(path.join(DIST, "routers/mediaRoute.js")).default;
const app = express();
app.use(express.json());
app.use("/api/media", mediaRoute);
const server = app.listen(0, "127.0.0.1");
const listening = new Promise((res) => server.on("listening", res));

function req(method, target, headers) {
  return new Promise((resolve) => {
    const { port } = server.address();
    const r = http.request({ host: "127.0.0.1", port, method, path: target, headers: headers || {} }, (res) => {
      let b = ""; res.on("data", (d) => b += d); res.on("end", () => resolve({ status: res.statusCode, body: b }));
    });
    r.on("error", () => resolve({ status: 0, body: "" }));
    r.end();
  });
}

const U = "00000000-0000-4000-8000-000000000000";
const T = "11111111-1111-4111-8111-111111111111";
const SESSION = JSON.stringify({ uuid: "user-1", company_uuid: U, role: "ADMIN", type: "user" });
const GUEST = JSON.stringify({ uuid: "g", type: "guest" });
const AIBOT = JSON.stringify({ uuid: "b", type: "aiBot" });

let pass = 0, fail = 0;
const results = [];
async function check(name, { method = "GET", target, headers = {}, wantRefused, wantStatus, wantStubGets }) {
  lastPath = null; const before = stubCalls;
  const r = await req(method, target, headers);
  const reached = stubCalls > before;
  let ok = true, why = "";
  if (wantStatus != null && r.status !== wantStatus) { ok = false; why += ` status ${r.status}!=${wantStatus}`; }
  if (wantRefused != null) {
    if (wantRefused && reached) { ok = false; why += " reached stub but should be refused"; }
    if (!wantRefused && !reached) { ok = false; why += " did not reach stub"; }
  }
  if (wantStubGets === "safe" && reached) {
    // path must be exactly seg/seg/seg with no "/" inside a decoded segment,
    // no "..", no raw space; i.e. 2 or 3 slash-separated parts and no "%2F.."
    const p = String(lastPath);
    const unsafe = /\.\.|%2e|%5c|\\|\0/i.test(p) || /\/\.\.\//.test("/" + p + "/");
    // a safe path has no decoded extra slash beyond the fixed 2 separators
    const parts = p.split("/");
    const okShape = (parts.length === 3 || parts.length === 4); // read=3, direct=4, default=3
    if (unsafe || !okShape) { ok = false; why += " stub got UNSAFE path shape"; }
  }
  if (wantStubGets === "unsafe" && reached) {
    const p = String(lastPath);
    if (!(/\.\./.test(p) || p.split("/").length > 4)) { ok = false; why += " expected an unsafe path at the stub but it looked safe"; }
  }
  results.push((ok ? "  ok   " : "  FAIL ") + name.padEnd(46) + " -> http " + r.status + (reached ? " [stub hit]" : " [no stub]") + why);
  ok ? pass++ : fail++;
}

(async () => {
  await listening;
  // ---- traversal, must be refused, never reach the stub ----
  const trav = [
    ["A direct fax ..%2F",        `/api/media/direct/${U}/fax/..%2F..%2F${T}%2Frecording%2Fx.wav`, {}],
    ["A direct fax %2e%2e%2f",    `/api/media/direct/${U}/fax/%2e%2e%2f%2e%2e%2f${T}%2frecording%2fx.wav`, {}],
    ["A direct fax double %252e", `/api/media/direct/${U}/fax/%252e%252e%252f${T}%252frecording%252fx.wav`, {}],
    ["A direct fax ..%5c",        `/api/media/direct/${U}/fax/..%5c..%5c${T}%5crecording%5cx.wav`, {}],
    ["A direct fax absolute",     `/api/media/direct/${U}/fax/%2fetc%2fpasswd`, {}],
    ["B default ..%2F",           `/api/media/default/recording/..%2F..%2F${T}%2Frecording%2Fx.wav`, { "x-test-auth": SESSION }],
    ["B default other type",      `/api/media/default/greeting/x.wav`, { "x-test-auth": SESSION }],
    ["C read own-uuid ..%2F",     `/api/media/${U}/greeting/..%2F..%2F${T}%2Fgreeting%2Fx.mp3`, { "x-test-auth": SESSION }],
    ["C read other uuid",         `/api/media/${T}/recording/x.wav`, { "x-test-auth": SESSION }],
  ];
  for (const [n, t, h] of trav) await check(n, { target: t, headers: h, wantRefused: true });

  // ---- guest / aiBot refused on default ----
  await check("B default as guest", { target: `/api/media/default/recording/x.mp3`, headers: { "x-test-auth": GUEST }, wantStatus: 401, wantRefused: true });
  await check("B default as aiBot", { target: `/api/media/default/recording/x.mp3`, headers: { "x-test-auth": AIBOT }, wantStatus: 401, wantRefused: true });

  // ---- legitimate, must reach the stub with a SAFE path ----
  await check("C read own recording",  { target: `/api/media/${U}/recording/${T}.wav`, headers: { "x-test-auth": SESSION }, wantRefused: false, wantStubGets: "safe" });
  await check("C read own greeting",   { target: `/api/media/${U}/greeting/${T}.mp3`, headers: { "x-test-auth": SESSION }, wantRefused: false, wantStubGets: "safe" });
  await check("B default recording",   { target: `/api/media/default/recording/mcm-default-vm-default.mp3`, headers: { "x-test-auth": SESSION }, wantRefused: false, wantStubGets: "safe" });
  await check("A direct fax normal",   { target: `/api/media/direct/${U}/fax/inbound-123.pdf`, headers: {}, wantRefused: false, wantStubGets: "safe" });
  await check("A direct video normal", { target: `/api/media/direct/${U}/video_recording/room-1_20261016-100000.webm`, headers: {}, wantRefused: false, wantStubGets: "safe" });

  console.log("EXPECT=" + EXPECT);
  for (const line of results) console.log(line);
  console.log(`app-test result: pass=${pass} fail=${fail}`);
  server.close();
  // Interpret against expectation: patched = every traversal refused & every
  // legit safe; unpatched = we EXPECT failures (the vuln), so a clean pass of
  // the patched assertions on unpatched code would itself be wrong.
  if (EXPECT === "patched") process.exit(fail ? 1 : 0);
  else process.exit(fail ? 0 : 1); // unpatched must NOT satisfy the patched assertions
})();
