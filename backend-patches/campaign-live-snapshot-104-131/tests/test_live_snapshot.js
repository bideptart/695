/* node test_live_snapshot.js <patched dist> <live dist> — staged, node_modules symlinked; only callCampaignApi is stubbed. */
const path = require("path"); const { execFileSync } = require("child_process");
const [pd, ld] = process.argv.slice(2); let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${!c && x !== undefined ? "  -> " + JSON.stringify(x) : ""}`); };
const routesOf = (d) => JSON.parse(execFileSync(process.execPath, ["-e", `const r=require(${JSON.stringify(path.resolve(d, "routers/campaignRoute.js"))});const x=r.default||r;process.stdout.write(JSON.stringify(x.stack.filter(l=>l.route).map(l=>Object.keys(l.route.methods).join(",")+" "+l.route.path)));process.exit(0)`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 }));
(async () => {
  const before = routesOf(ld), after = routesOf(pd);
  t(`all ${before.length} existing campaign routes still registered`, before.every(r => after.includes(r)), before.filter(r => !after.includes(r)));
  t("exactly one route added: post /live/snapshot", JSON.stringify(after.filter(r => !before.includes(r))) === JSON.stringify(["post /live/snapshot"]));
  const CAS = require(path.resolve(pd, "services/CampaignApiService.js")); const calls = [];
  CAS.CampaignApiService.callCampaignApi = async (p, m, d, a) => { calls.push({ p, m, d, a }); return { data: { success: true, data: { result: { campaigns: [] } } } }; };
  const router = require(path.resolve(pd, "routers/campaignRoute.js")).default;
  const layer = router.stack.find(l => l.route && l.route.path === "/live/snapshot");
  t("chain: AuthMiddleware then handler", layer.route.stack.length === 2);
  const h = layer.route.stack[1].handle;
  const res = () => { const r = {}; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; r.send = r.json; return r; };
  const AUTH = { company_uuid: "comp-A" };
  let r = res(); await h({ auth: AUTH, body: { campaign_uuid: "c1" } }, r, () => {});
  t("forwards to campaign-api live/snapshot, POST, body and auth as given", calls[0] && calls[0].p === "live/snapshot" && calls[0].m === "POST" && calls[0].d.campaign_uuid === "c1" && calls[0].a === AUTH, calls[0]);
  t("relays campaign-api's answer with 200", r.code === 200 && r.body.success === true, r);
  CAS.CampaignApiService.callCampaignApi = async () => { throw new CAS.CampaignApiError("Campaign not found", 404); };
  r = res(); await h({ auth: AUTH, body: {} }, r, () => {});
  t("campaign-api's 404 relayed as 404 with its message", r.code === 404 && JSON.stringify(r.body).includes("Campaign not found"), r);
  CAS.CampaignApiService.callCampaignApi = async () => { throw new Error("socket hang up"); };
  r = res(); await h({ auth: AUTH, body: {} }, r, () => {});
  t("a transport failure answers 500, success:false", r.code === 500 && JSON.stringify(r.body).includes("socket hang up"), r);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
