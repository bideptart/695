/* Unit tests for the Sell dial-tier guard. No database, no network.
   Run: node test_dial_tier_guard.cjs   (from this directory)
   Copied to a temp dir first: this repo's package.json says "type": "module". */
const fs = require("fs"); const os = require("os"); const path = require("path"); const assert = require("assert");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dial-tier-"));
fs.copyFileSync(path.join(__dirname, "DialTierGuard.js"), path.join(tmp, "DialTierGuard.js"));
const g = require(path.join(tmp, "DialTierGuard.js"));
let n = 0; const t = (name, cond) => { assert(cond, name); n++; console.log("  PASS", name); };

const tree = (access, show = true) => ({ plan_features: { campaign: { IS_SHOW: show, access } } });
const ESS = tree({ POWER_DIALER: true, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false });
const ADV = tree({ POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: false });
const PRE = tree({ POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: true });
const d = (line, features, mode, storedMode = null) => g.decideDialMode({ line, features, mode, storedMode });

console.log("--- the Sell ladder");
t("Essentials: Preview allowed", d("SELL", ESS, "PREVIEW").ok);
t("Essentials: Inbound allowed", d("SELL", ESS, "INBOUND").ok);
t("Essentials: Progressive refused", !d("SELL", ESS, "PROGRESSIVE").ok);
t("Essentials: Predictive refused", !d("SELL", ESS, "PREDICTIVE").ok);
t("Advanced: Progressive allowed", d("SELL", ADV, "PROGRESSIVE").ok);
t("Advanced: Predictive refused", !d("SELL", ADV, "PREDICTIVE").ok);
t("Premium: everything allowed", ["PREVIEW", "PROGRESSIVE", "PREDICTIVE", "INBOUND"].every((m) => d("SELL", PRE, m).ok));
t("mode is case-insensitive", !d("SELL", ESS, "predictive").ok && d("SELL", ADV, "progressive").ok);
t("the refusal names the plan that has it", /Sell Premium/.test(d("SELL", ADV, "PREDICTIVE").message) && /Sell Advanced or Premium/.test(d("SELL", ESS, "PROGRESSIVE").message));

console.log("--- existing companies are not decided here");
t("business phone plan with flags off: allowed", d("BUSINESS", tree({ POWER_DIALER: false, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false }), "PREDICTIVE").reason === "not_a_sell_plan");
t("Contact centre plan: allowed", d("SUPPORT", ESS, "PREDICTIVE").ok);
t("unknown line (plan not found): allowed", d(undefined, ESS, "PREDICTIVE").ok);
t("older Sell plan with no flags: allowed", d("SELL", {}, "PREDICTIVE").reason === "untiered_plan");
t("older Sell plan with every flag false: allowed", d("SELL", tree({ POWER_DIALER: false, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false }), "PREDICTIVE").ok);
t("flags as strings are not a grant, but also not a tier", d("SELL", tree({ PREDICTIVE_DIALER: "true" }), "PREDICTIVE").reason === "untiered_plan");
t("features stored as a JSON string are read", !d("SELL", JSON.stringify(ESS), "PREDICTIVE").ok);
t("doubly wrapped plan_features are read", !d("SELL", { plan_features: ESS }, "PREDICTIVE").ok);

console.log("--- a campaign that already exists keeps its mode");
t("edit keeping Predictive on Essentials: allowed", d("SELL", ESS, "PREDICTIVE", "PREDICTIVE").reason === "kept_existing_mode");
t("edit switching Preview -> Predictive on Essentials: refused", !d("SELL", ESS, "PREDICTIVE", "PREVIEW").ok);

console.log("--- the middleware");
const mkRes = () => ({ code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const Plan = { findOne: async ({ where }) => ({ "p-ess": { uuid: "p-ess", product_line: "SELL", features: ESS }, "p-biz": { uuid: "p-biz", product_line: "BUSINESS", features: tree({}, false) } })[where.uuid] || null };
let detailCalls = 0;
const svc = (mode, fail = false) => ({ callCampaignApi: async (ep, m, body) => { detailCalls++; if (fail) throw new Error("down"); return { data: { success: true, data: { result: { _id: body.campaignId, dialMethod: mode } } } }; } });
const run = async (body, auth, service = svc("PREVIEW")) => {
  const res = mkRes(); let nexted = false;
  await g.dialTierGuard({ Plan, CampaignApiService: service })({ body, auth }, res, () => { nexted = true; });
  return { nexted, res };
};
const ESS_AUTH = { company_uuid: "c1", plan_uuid: "p-ess", plan_features: ESS };
(async () => {
  let r = await run({ dialMethod: "PREDICTIVE", name: "x" }, ESS_AUTH);
  t("create Predictive on Essentials -> 403", !r.nexted && r.res.code === 403 && r.res.body.code === "DIAL_MODE_NOT_ON_PLAN" && r.res.body.success === false);
  r = await run({ dialMethod: "PREVIEW" }, ESS_AUTH);
  t("create Preview on Essentials -> through", r.nexted);
  detailCalls = 0;
  r = await run({ dialMethod: "PROGRESSIVE" }, { company_uuid: "c1", plan_uuid: "p-ess" });
  t("company carries no map: the plan's is used -> 403", !r.nexted && r.res.code === 403);
  t("a create never asks campaign-api for a stored mode", detailCalls === 0);
  r = await run({ dialMethod: "PREDICTIVE", campaignId: "k1" }, ESS_AUTH, svc("PREDICTIVE"));
  t("edit of an existing Predictive campaign on Essentials -> through", r.nexted);
  r = await run({ dialMethod: "PREDICTIVE", campaignId: "k1" }, ESS_AUTH, svc("PREVIEW"));
  t("edit switching a Preview campaign to Predictive -> 403", !r.nexted && r.res.code === 403);
  r = await run({ dialMethod: "PREDICTIVE", campaignId: "k1" }, ESS_AUTH, svc(null, true));
  t("stored mode unreadable on an edit -> through (fails open)", r.nexted);
  r = await run({ dialMethod: "PREDICTIVE" }, { company_uuid: "c2", plan_uuid: "p-biz" });
  t("business phone company -> through", r.nexted);
  r = await run({ dialMethod: "PREDICTIVE" }, { company_uuid: "c3", plan_uuid: "gone" });
  t("plan not found -> through", r.nexted);
  r = await run({ dialMethod: "PREDICTIVE" }, undefined);
  t("no auth -> through (AuthMiddleware answers that)", r.nexted);
  process.env.DIAL_TIER_ENFORCE = "report";
  r = await run({ dialMethod: "PREDICTIVE" }, ESS_AUTH);
  t("DIAL_TIER_ENFORCE=report -> through", r.nexted);
  delete process.env.DIAL_TIER_ENFORCE;
  const broken = { findOne: async () => { throw new Error("db down"); } };
  const res = mkRes(); let nexted = false;
  await g.dialTierGuard({ Plan: broken, CampaignApiService: svc("PREVIEW") })({ body: { dialMethod: "PREDICTIVE" }, auth: { company_uuid: "c9", plan_uuid: "p-new" } }, res, () => { nexted = true; });
  t("an error inside the check -> through, never a 500", nexted && res.code === null);
  console.log(`\n  ${n} passed, 0 failed`);
})().catch((e) => { console.error("  FAIL", e.message); process.exit(1); });
