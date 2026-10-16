#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - route test for a default-api dist COPY.
 *
 * Runs inside a throwaway container with --network none (see check-copies.sh):
 * no database, NATS, S3 or carrier can be reached even by accident.
 *
 * Mounts the REAL routers (mediaRoute, tenantRoute, callQueueRoute, authRoute)
 * and the REAL controllers and PermissionGuard/permissionTree from the copy,
 * on 127.0.0.1:<random>. Stubbed (require.cache) only: AuthMiddleware (the
 * session comes from an x-test-auth header), the media-api / tenant-api /
 * campaign-api clients (they record what they are asked), the role-tree
 * loader (fixed trees per role), the admin-scope lookup, AuditTrail, and the
 * Company / Plan models (fixed rows, so the quota is decidable).
 *
 * usage: default-api-test.cjs <dist copy> --expect patched|unpatched [--mode log|enforce] [--perm-report]
 *   patched:   every assertion must hold
 *   unpatched: the security assertions must FAIL (negative control) - exit 0 when at least one does
 */
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const Module = require("module");

const DIST = path.resolve(process.argv[2] || "");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const EXPECT = arg("--expect", "patched");
const MODE = arg("--mode", "log");
const PERM_REPORT = process.argv.includes("--perm-report");

/* throwaway secrets for this run only; never printed */
process.env.MEDIA_LINK_SECRET = crypto.randomBytes(32).toString("hex");
process.env.PRIVATE_CALL_SECRET = crypto.randomBytes(24).toString("hex");
process.env.JWT_SECRET = crypto.randomBytes(24).toString("hex");
process.env.JWT_VALIDITY = "1h";
process.env.PERMISSION_ENFORCE = "enforce";
process.env.MEDIA_LINK_MODE = MODE;
if (PERM_REPORT) process.env.GREET_PERMISSION_MODE = "report"; else delete process.env.GREET_PERMISSION_MODE;

const express = require("express");

function seed(rel, exports) {
  const abs = require.resolve(path.join(DIST, rel));
  const m = new Module(abs); m.filename = abs; m.loaded = true; m.exports = exports;
  require.cache[abs] = m;
}

/* ---------------- stubs ---------------- */
const calls = { media: [], tenant: [], campaign: [], put: 0 };
let bucketGb = 0.5;
class MediaApiError extends Error { constructor(m, s, svc) { super(m); this.statusCode = s || 500; this.service = svc; } }
let PORT = 0;
seed("services/MediaApiService.js", {
  MediaApiError,
  MediaApiService: {
    callMediaApi: async (endpoint, method, data) => {
      calls.media.push({ endpoint, method });
      if (endpoint === "upload/url") {
        return { status: 200, data: { success: true, data: { result: { url: `http://127.0.0.1:${PORT}/__put`, file_name: (data && data.file_name) || "x.mp3", get_bucket_size: { total_size_gb: bucketGb } } } } };
      }
      return { status: 200, data: { success: true, data: { result: { url: "http://stub.local/presigned", file: Buffer.from("%PDF-1.4 test").toString("base64"), content_type: "application/pdf" } } } };
    },
  },
});
class TenantApiError extends Error { constructor(m, s) { super(m); this.statusCode = s || 500; this.service = "TENANT"; } }
seed("services/TenantApiService.js", {
  TenantApiError,
  TenantApiService: {
    callTenantApi: async (db, endpoint, method, data) => { calls.tenant.push({ endpoint }); return { status: 200, data: { success: true, data: { message: "ok", result: { uuid: "g-1" } } } }; },
    callTenantApiMutiDB: async () => ({ status: 200, data: { success: true } }),
  },
});
class CampaignApiError extends Error { constructor(m, s) { super(m); this.statusCode = s || 500; this.service = "CAMPAIGN"; } }
seed("services/CampaignApiService.js", {
  CampaignApiError,
  CampaignApiService: { callCampaignApi: async (endpoint) => { calls.campaign.push({ endpoint }); return { status: 200, data: { success: true, data: { message: "saved" } } }; } },
});
const authStub = (req, res, next) => {
  const raw = req.headers["x-test-auth"];
  if (!raw) return res.status(401).json({ message: "Authorization header missing" });
  try { req.auth = JSON.parse(raw); } catch (e) { return res.status(401).json({ message: "bad test auth" }); }
  next();
};
authStub.default = authStub; authStub.__esModule = true;
seed("middlewares/AuthMiddleware.js", authStub);
seed("middlewares/AuditTrail.js", new Proxy({}, { get: (t, k) => (k === "AuditTrail" ? () => (req, res, next) => next() : k === "__esModule" ? true : {}) }));

const tree = require(path.join(DIST, "helpers/permissionTree.js"));
const TREES = {
  AGENT: { settings: { action: { greeting: { view: true, add: false, edit: false, delete: false } } }, phone_system_action: { action: { view: true, add: false, edit: false, delete: false } } },
  MANAGER: { settings: { action: { greeting: { view: true, add: true, edit: true, delete: true } } }, phone_system_action: { action: { view: true, add: true, edit: true, delete: true } } },
};
seed("services/PermissionTreeService.js", { __esModule: true, default: {
  decide: async (auth, key, opts) => ({
    decision: tree.evaluatePermission({ systemRole: auth.role, tree: TREES[auth.role] || null, key, isSelf: Boolean(opts && opts.isSelf) }),
    context: { systemRole: auth.role, roleUuid: null, customRoleUuid: null, chosen: { source: "test" } },
  }),
} });
seed("services/AdminScopeService.js", { __esModule: true, default: { decide: async () => ({ decision: { ok: true }, context: {} }) } });
const COMPANY = { uuid: "00000000-0000-4000-8000-000000000000", plan_uuid: "p-1", extra_storage_space: 0, db_name: "tenant_test", status: "active" };
/* the real Sequelize models (other models associate with them), with findOne
   answered from fixed rows - no query can leave the process */
const def = (m) => (m && m.__esModule ? m.default : m);
def(require(path.join(DIST, "models/Company.js"))).findOne = async () => Object.assign({}, COMPANY);
def(require(path.join(DIST, "models/Plan.js"))).findOne = async () => ({ uuid: "p-1", free_storage: 1 });

/* ---------------- app ---------------- */
const app = express();
app.use(express.json({ limit: "5mb" }));
app.put("/__put", (req, res) => { calls.put++; req.resume(); req.on("end", () => res.status(200).end()); });
app.use("/api/media", require(path.join(DIST, "routers/mediaRoute.js")).default);
app.use("/api/tenant", require(path.join(DIST, "routers/tenantRoute.js")).default);
app.use("/api/call-queue", require(path.join(DIST, "routers/callQueueRoute.js")).default);
app.use("/api", require(path.join(DIST, "routers/authRoute.js")).default);
const server = app.listen(0, "127.0.0.1");

function req(method, target, { headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const h = Object.assign({}, headers, data ? { "content-type": "application/json", "content-length": data.length } : {});
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path: target, headers: h }, (res) => {
      let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve({ status: res.statusCode, body: b }));
    });
    r.on("error", () => resolve({ status: 0, body: "" }));
    if (data) r.write(data);
    r.end();
  });
}

/* the signer the services use - loaded from the KIT copy installed in this dist
   (patched) or from the kit lib (unpatched copy has none) */
let L;
try { L = require(path.join(DIST, "helpers/mediaLinkToken.js")); } catch (e) { L = require(path.join(__dirname, "..", "lib", "mediaLinkToken.js")); }
const U = "00000000-0000-4000-8000-000000000000";
const T = "11111111-1111-4111-8111-111111111111";
const FAX = "inbound-mcmprobe-test.pdf";
const VID = "mcmprobe-room_1760600000000.webm";
const link = (type, name, opts) => L.signDirectUrl(`http://h.test/api/media/direct/${U}/${type}/${name}`, Object.assign({ env: process.env }, opts || {})).replace("http://h.test", "");
const session = (role, extra) => JSON.stringify(Object.assign({ uuid: "user-" + role, company_uuid: U, role, type: "user" }, extra || {}));

let pass = 0, fail = 0, secFail = 0;
const lines = [];
const grab = { warn: [] };
const origWarn = console.warn; console.warn = (...a) => { grab.warn.push(a.join(" ")); };
const origLog = console.log;
async function check(name, p, sec) {
  let ok = false, detail = "";
  try { const r = await p(); ok = r.ok; detail = r.detail || ""; } catch (e) { detail = "threw " + e.message; }
  lines.push((ok ? "  ok   " : "  FAIL ") + name.padEnd(64) + detail);
  if (ok) pass++; else { fail++; if (sec) secFail++; }
}
const reachedMedia = async (fn) => { const n = calls.media.length; const r = await fn(); return { r, reached: calls.media.length > n }; };
const isPermRefusal = (r) => r.status === 403 && /"permission"/.test(r.body);

server.on("listening", async () => {
  PORT = server.address().port;
  const enforce = MODE === "enforce";

  /* ---------- Part 1: signed direct links ---------- */
  await check("valid fax link served", async () => { const { r, reached } = await reachedMedia(() => req("GET", link("fax", FAX))); return { ok: r.status === 200 && reached, detail: `-> ${r.status}` }; });
  await check("valid video link served", async () => { const { r, reached } = await reachedMedia(() => req("GET", link("video_recording", VID))); return { ok: r.status === 200 && reached, detail: `-> ${r.status}` }; });
  await check("valid link HEAD served", async () => { const r = await req("HEAD", link("video_recording", VID)); return { ok: r.status === 200, detail: `-> ${r.status}` }; });
  await check(enforce ? "unsigned fax REFUSED (enforce)" : "unsigned fax served + logged (log/grace)", async () => {
    grab.warn.length = 0;
    const { r, reached } = await reachedMedia(() => req("GET", `/api/media/direct/${U}/fax/${FAX}`));
    const logged = grab.warn.some((w) => /\[MEDIA_LINK_UNSIGNED\] type=fax/.test(w) && w.indexOf(FAX) === -1 && w.indexOf(U) === -1);
    return enforce ? { ok: r.status === 401 && !reached, detail: `-> ${r.status}` } : { ok: r.status === 200 && reached && logged, detail: `-> ${r.status}, logged=${logged} (no name/company in the line)` };
  }, true);
  await check(enforce ? "unsigned video REFUSED (enforce)" : "unsigned video served (log/grace)", async () => {
    const { r, reached } = await reachedMedia(() => req("GET", `/api/media/direct/${U}/video_recording/${VID}`));
    return enforce ? { ok: r.status === 401 && !reached, detail: `-> ${r.status}` } : { ok: r.status === 200 && reached, detail: `-> ${r.status}` };
  }, true);
  const refused = async (name, target, hdr) => check(name, async () => {
    const { r, reached } = await reachedMedia(() => req("GET", target, { headers: hdr || {} }));
    return { ok: (r.status === 403 || r.status === 400) && !reached, detail: `-> ${r.status}` };
  }, true);
  const good = link("fax", FAX); const gq = new URL("http://x" + good).searchParams;
  const withQ = (p, exp, sig) => `${p}?exp=${exp}&sig=${sig}`;
  const faxPath = `/api/media/direct/${U}/fax/${FAX}`;
  await refused("expired fax link refused", link("fax", FAX, { now: Date.now() - 25 * 3600 * 1000 }));
  await refused("tampered sig refused", withQ(faxPath, gq.get("exp"), gq.get("sig").replace(/^./, (c) => (c === "0" ? "1" : "0"))));
  await refused("tampered exp refused", withQ(faxPath, String(Number(gq.get("exp")) + 30), gq.get("sig")));
  await refused("wrong company refused (sig for U on T's path)", withQ(`/api/media/direct/${T}/fax/${FAX}`, gq.get("exp"), gq.get("sig")));
  await refused("wrong type refused (fax sig on video path)", withQ(`/api/media/direct/${U}/video_recording/${FAX}`, gq.get("exp"), gq.get("sig")));
  await refused("wrong file refused (sig of one fax on another)", withQ(`/api/media/direct/${U}/fax/inbound-other.pdf`, gq.get("exp"), gq.get("sig")));
  await refused("sig without exp refused", `${faxPath}?sig=${gq.get("sig")}`);
  await refused("duplicate exp refused", `${faxPath}?exp=${gq.get("exp")}&exp=${gq.get("exp")}&sig=${gq.get("sig")}`);
  const farExp = Math.floor(Date.now() / 1000) + 30 * 3600;
  await refused("fax link stretched past 24 h refused", withQ(faxPath, farExp, L.sign({ uuid: U, type: "fax", file_name: FAX, exp: farExp, env: process.env })));
  await check("internal bearer still passes unsigned", async () => {
    const r = await req("GET", faxPath, { headers: { authorization: `Bearer ${process.env.PRIVATE_CALL_SECRET}` } });
    return { ok: r.status === 200, detail: `-> ${r.status}` };
  });
  await check("non-public type (recording) still needs the secret", async () => {
    const { r, reached } = await reachedMedia(() => req("GET", `/api/media/direct/${U}/recording/x.wav`));
    return { ok: r.status === 401 && !reached, detail: `-> ${r.status}` };
  });

  /* ---------- Part 2 D: IVR upsert and queue save ---------- */
  const post = (t, role, body) => req("POST", t, { headers: { "x-test-auth": session(role) }, body: body || {} });
  const permCase = async (name, t, body, verb) => {
    await check(PERM_REPORT ? `D/E ${name}: AGENT let through (report mode)` : `D/E ${name}: AGENT refused`, async () => {
      const r = await (verb === "DELETE" ? req("DELETE", t, { headers: { "x-test-auth": session("AGENT") }, body: body || {} }) : post(t, "AGENT", body));
      return PERM_REPORT ? { ok: !isPermRefusal(r) && grab.warn.some((w) => /would have refused/.test(w)), detail: `-> ${r.status}, "would have refused" logged` } : { ok: isPermRefusal(r), detail: `-> ${r.status}` };
    }, !PERM_REPORT);
    await check(`D/E ${name}: MANAGER passes the guard`, async () => {
      const r = await (verb === "DELETE" ? req("DELETE", t, { headers: { "x-test-auth": session("MANAGER") }, body: body || {} }) : post(t, "MANAGER", body));
      return { ok: !isPermRefusal(r), detail: `-> ${r.status}` };
    });
  };
  await permCase("ivr/upsert edit (uuid)", "/api/tenant/ivr/upsert", { uuid: "ivr-1", name: "Main" });
  await permCase("ivr/upsert add (no uuid)", "/api/tenant/ivr/upsert", { name: "New" });
  await permCase("call-queue/save edit", "/api/call-queue/save", { uuid: "q-1", name: "Q" });
  await permCase("call-queue/save add", "/api/call-queue/save", { name: "Q2" });
  /* ---------- Part 2 E: greeting writes ---------- */
  await permCase("greeting/create", "/api/tenant/greeting/create", { name: "G", filename: "a.mp3", size: 1, duration: 1, type: "greeting" });
  await permCase("greeting/update", "/api/tenant/greeting/update", { greeting_uuid: "g-1", name: "G2" });
  await permCase("greeting/upload-v2 (TTS)", "/api/tenant/greeting/upload-v2", { text: "hello" });
  await permCase("greeting/voice-upload-base64", "/api/tenant/greeting/voice-upload-base64", { audio_base64: Buffer.from("ID3test").toString("base64"), size: 7, duration: 1, name: "B" });
  await permCase("greeting/delete", "/api/tenant/greeting/delete", { uuid: "g-1" }, "DELETE");
  await check("E greeting/list (read) still open to AGENT", async () => { const r = await post("/api/tenant/greeting/list", "AGENT", { page: 1, limit: 10 }); return { ok: !isPermRefusal(r), detail: `-> ${r.status}` }; });
  await check("D/E guest token refused on greeting/create", async () => {
    const r = await req("POST", "/api/tenant/greeting/create", { headers: { "x-test-auth": JSON.stringify({ uuid: "g", type: "guest" }) }, body: {} });
    return { ok: r.status === 401, detail: `-> ${r.status}` };
  }, true);

  /* ---------- Part 2 F: quota on voice-upload-base64 ---------- */
  const b64 = { audio_base64: Buffer.from("ID3 made-up audio").toString("base64"), size: 17, duration: 1, name: "Quota probe", type: "greeting" };
  await check("F over quota: 422, nothing uploaded, nothing recorded", async () => {
    bucketGb = 5; const put0 = calls.put, t0 = calls.tenant.length;
    const r = await post("/api/tenant/greeting/voice-upload-base64", "MANAGER", b64);
    return { ok: r.status === 422 && /Storage limit exceeded/.test(r.body) && calls.put === put0 && calls.tenant.length === t0, detail: `-> ${r.status}, put=${calls.put - put0}, create=${calls.tenant.length - t0}` };
  }, true);
  await check("F under quota: uploaded and recorded (200)", async () => {
    bucketGb = 0.2; const put0 = calls.put, t0 = calls.tenant.length;
    const r = await post("/api/tenant/greeting/voice-upload-base64", "MANAGER", b64);
    return { ok: r.status === 200 && calls.put === put0 + 1 && calls.tenant.length === t0 + 1, detail: `-> ${r.status}, put=${calls.put - put0}, create=${calls.tenant.length - t0}` };
  });

  /* ---------- Part 2 G: ai-bot-login ---------- */
  const bot = (token, headers) => req("POST", "/api/ai-bot-login", { headers: headers || {}, body: { company_uuid: U, token, sessionId: "mcmprobe-session" } });
  await check("G wrong token refused", async () => { const r = await bot("wrong-token"); return { ok: r.status === 403 && !/"token"\s*:\s*"ey/.test(r.body), detail: `-> ${r.status}` }; }, true);
  await check("G right token but via nginx (X-Forwarded-For) refused", async () => { const r = await bot(process.env.PRIVATE_CALL_SECRET, { "x-forwarded-for": "203.0.113.9" }); return { ok: r.status === 403, detail: `-> ${r.status}` }; }, true);
  await check("G right token from loopback still mints (chat-agent shape)", async () => { const r = await bot(process.env.PRIVATE_CALL_SECRET); return { ok: r.status === 200 && /"token"/.test(r.body), detail: `-> ${r.status}` }; });

  server.close();
  console.warn = origWarn;
  origLog(`EXPECT=${EXPECT} MODE=${MODE}${PERM_REPORT ? " GREET_PERMISSION_MODE=report" : ""}`);
  for (const l of lines) origLog(l);
  origLog(`default-api-test result: pass=${pass} fail=${fail} (security assertions failed: ${secFail})`);
  if (EXPECT === "patched") process.exit(fail ? 1 : 0);
  /* unpatched copy: the security assertions must fail (the holes are real) */
  process.exit(secFail > 0 ? 0 : 1);
});
