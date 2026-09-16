/* Unit tests for the plan guard's pure parts and its fail-open rule. No database.
   Run: node test_plan_guard.cjs   (from this directory)
   The helper is copied to a temp dir first: this repo's package.json says "type": "module",
   which would make Node treat the CommonJS helper as ESM if required from here. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const assert = require("assert");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plan-guard-"));
const helper = path.join(tmp, "PlanEntitlementGuard.js");
fs.copyFileSync(path.join(__dirname, "PlanEntitlementGuard.js"), helper);

// Stub the two runtime requires so the helper loads without the app.
const stubs = {
    "./permissionTree": {
        readPermission: (tree, key) => key.split(".").reduce((n, k) => (n && typeof n === "object" && k in n ? n[k] : undefined), tree),
        unwrapPlanFeatures: (src) => {
            let cur = typeof src === "string" ? JSON.parse(src) : (src || {});
            for (let i = 0; i < 3 && cur && "plan_features" in cur; i++) cur = cur.plan_features;
            return cur && typeof cur === "object" ? cur : {};
        },
        permissionMode: (raw) => (String(raw || "").toLowerCase() === "enforce" ? "enforce" : "report"),
        applyMode: (decision, mode, key) => decision.ok ? { pass: true, log: false }
            : mode === "enforce" ? { pass: false, status: 403, body: { success: false, message: decision.message, permission: key } }
            : { pass: true, log: true },
    },
    "../models/Plan": { default: { findOne: async ({ where }) => (where.uuid === "plan-with-tree" ? { features: { plan_features: { campaign: { IS_SHOW: false } } } } : null) } },
};
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
    if (request in stubs) return stubs[request];
    return origLoad.call(this, request, parent, ...rest);
};

const g = require(helper);
let n = 0; const ok = (c, w) => { assert(c, w); n++; };

// keyFor: prefix at a path boundary, longest wins, query string ignored
ok(g.keyFor("/api/campaign/list") === "campaign.IS_SHOW", "campaign");
ok(g.keyFor("/api/campaign") === "campaign.IS_SHOW", "exact prefix");
ok(g.keyFor("/api/campaigns/list") === null, "no boundary -> not matched");
ok(g.keyFor("/api/ai/agents?x=1") === "ai.IS_SHOW", "query ignored");
ok(g.keyFor("/api/v2/ai/chat") === "ai.IS_SHOW", "v2 ai");
ok(g.keyFor("/api/video-meeting/start") === "video.IS_SHOW", "longest prefix video-meeting");
ok(g.keyFor("/api/call-queue/list") === "phone_system_action.access.QUEUE", "queue key");
ok(g.keyFor("/api/user/list") === null, "ungated route");
ok(g.keyFor("/api/calls/hangup") === null, "/api/calls deliberately not gated yet");

// decide: only an explicit false refuses
const T = { campaign: { IS_SHOW: false }, ai: { IS_SHOW: true }, phone_system_action: { access: { QUEUE: 1 } } };
ok(g.decide(T, "ai.IS_SHOW").reason === "granted", "true -> granted");
ok(g.decide(T, "campaign.IS_SHOW").ok === false, "false -> refuse");
ok(g.decide(T, "video.IS_SHOW").reason === "absent", "missing key -> absent, allowed");
ok(g.decide({}, "ai.IS_SHOW").reason === "no_tree", "empty tree -> allowed");
ok(g.decide(null, "ai.IS_SHOW").reason === "no_tree", "null tree -> allowed");

// planEntitlementCheck end to end with a fake req/res
const mkRes = () => { const r = { code: null, body: null }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const warns = []; const origWarn = console.warn; console.warn = (...a) => warns.push(a.join(" "));
(async () => {
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", type: "guest" }, method: "GET", originalUrl: "/api/campaign/list" }, mkRes())) === null, "guest skipped");
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_features: T }, method: "GET", originalUrl: "/api/user/list" }, mkRes())) === null, "ungated");
    warns.length = 0;
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_features: T }, method: "GET", originalUrl: "/api/ai/agents" }, mkRes())) === null && warns.length === 0, "granted is silent");
    delete process.env.PLAN_ENFORCE; warns.length = 0;
    const r1 = mkRes();
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_uuid: "p", uuid: "u", plan_features: T }, method: "POST", originalUrl: "/api/campaign/create?x" }, r1)) === null, "report: allowed");
    ok(warns.length === 1 && warns[0].includes("would have refused") && warns[0].includes('"route":"POST /api/campaign/create"'), "report: logged with route");
    warns.length = 0;
    const wrapped = JSON.stringify({ plan_features: { plan_features: T } });
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_features: wrapped }, method: "GET", originalUrl: "/api/campaign/list" }, mkRes())) === null && warns[0].includes('"source":"company"'), "company map, string + nested");
    warns.length = 0;
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_uuid: "plan-with-tree", plan_features: null }, method: "GET", originalUrl: "/api/campaign/list" }, mkRes())) === null && warns[0].includes('"source":"plan"'), "falls back to the plan's map");
    warns.length = 0;
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_features: T }, method: "GET", originalUrl: "/api/video/list" }, mkRes())) === null && warns[0].includes("not decided"), "absent allowed + logged");
    process.env.PLAN_ENFORCE = "enforce"; warns.length = 0;
    const r2 = mkRes();
    const out = await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_features: T }, method: "GET", originalUrl: "/api/campaign/list" }, r2);
    ok(out === r2 && r2.code === 403 && r2.body.permission === "campaign.IS_SHOW", "enforce: 403");
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_features: T }, method: "GET", originalUrl: "/api/video/list" }, mkRes())) === null, "enforce: absent still allowed");
    delete process.env.PLAN_ENFORCE;
    stubs["../models/Plan"].default.findOne = async () => { throw new Error("db away"); };
    ok((await g.planEntitlementCheck({ auth: { company_uuid: "c", plan_uuid: "zz", plan_features: null }, method: "GET", originalUrl: "/api/campaign/list" }, mkRes())) === null, "lookup failure -> allowed");
    console.warn = origWarn;
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`${n} assertions passed`);
})().catch((e) => { console.warn = origWarn; console.error(e); process.exit(1); });
