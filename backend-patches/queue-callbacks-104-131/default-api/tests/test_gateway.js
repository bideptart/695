/* Behaviour test for the default-api half of mcm:queue-callbacks:v1.
 *
 *   node test_gateway.js <patched dist> <unpatched dist>
 *
 * Loads the patched router and controller from a STAGED copy of dist (node_modules
 * symlinked), the way the server loads them. The only thing replaced is
 * CampaignApiService.callCampaignApi — so nothing is sent to campaign-api — and the
 * test drives the real route handlers end to end through the real catchErrors.
 * The unpatched router is loaded in a child process to prove no route was lost.
 */
const path = require("path");
const { execFileSync } = require("child_process");
const [patchedDist, liveDist] = process.argv.slice(2);

let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${!cond && extra !== undefined ? "  -> " + JSON.stringify(extra) : ""}`); };

const routesOf = (dist) => JSON.parse(execFileSync(process.execPath, ["-e", `
  const r = require(${JSON.stringify(path.join(path.resolve(dist), "routers/callQueueRoute.js"))});
  const router = r.default || r;
  const out = router.stack.filter(l => l.route).map(l => Object.keys(l.route.methods).join(",") + " " + l.route.path);
  process.stdout.write(JSON.stringify(out)); process.exit(0);`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 }));

(async () => {
  console.log("--- routes: nothing lost, two added ---");
  const before = routesOf(liveDist), after = routesOf(patchedDist);
  const lost = before.filter(r => !after.includes(r)), added = after.filter(r => !before.includes(r));
  t(`every one of the ${before.length} existing routes still registered`, lost.length === 0, lost);
  t("exactly the two new routes added", JSON.stringify(added.sort()) === JSON.stringify(["post /callbacks/cancel", "post /callbacks/list"]), added);
  const iInv = after.indexOf("post /queue-involvement"), iList = after.indexOf("post /callbacks/list");
  t("placed right after /queue-involvement, as on 181", iList === iInv + 1, { iInv, iList });

  console.log("--- controller instance ---");
  const CAS = require(path.join(path.resolve(patchedDist), "services/CampaignApiService.js"));
  const calls = [];
  CAS.CampaignApiService.callCampaignApi = async (p, method, data, auth) => { calls.push({ p, method, data, auth }); return { data: { success: true, data: { message: "Success", result: { count: 0, by_queue: {}, rows: [] } } } }; };
  const Ctl = require(path.join(path.resolve(patchedDist), "controllers/CallQueue/CallQueueControllerNew.js")).default;
  const inst = new Ctl();
  t("instance has listQueueCallbacks / cancelQueueCallback", typeof inst.listQueueCallbacks === "function" && typeof inst.cancelQueueCallback === "function");
  t("forwardToCampaignApi (this host's own) is untouched and still there", typeof inst.forwardToCampaignApi === "function");

  const res = () => { const r = { code: 0, body: null }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; r.send = r.json; return r; };
  const AUTH = { company_uuid: "comp-A", user_uuid: "user-9" };

  console.log("--- through the real routes (catchErrors included) ---");
  const router = require(path.join(path.resolve(patchedDist), "routers/callQueueRoute.js")).default;
  const handlerFor = (p) => { const l = router.stack.find(x => x.route && x.route.path === p); return l.route.stack[l.route.stack.length - 1].handle; };
  const mids = (p) => router.stack.find(x => x.route && x.route.path === p).route.stack.map(s => s.name);
  t("list: AuthMiddleware then handler (same chain as 181)", mids("/callbacks/list").length === 2, mids("/callbacks/list"));
  t("cancel: AuthMiddleware then handler (same chain as 181)", mids("/callbacks/cancel").length === 2, mids("/callbacks/cancel"));

  let r = res(); await handlerFor("/callbacks/list")({ auth: AUTH, body: { queue_uuid: "q1" } }, r, (e) => { r.err = e; });
  t("list forwards to campaign-api queue/callbacks/list, POST, body as given", calls[0] && calls[0].p === "queue/callbacks/list" && calls[0].method === "POST" && calls[0].data.queue_uuid === "q1", calls[0]);
  t("list passes the caller's auth through", calls[0] && calls[0].auth === AUTH);
  t("list relays campaign-api's answer with 200", r.code === 200 && r.body.success === true, r);

  r = res(); await handlerFor("/callbacks/cancel")({ auth: AUTH, body: { id: "cb-000001" } }, r, (e) => { r.err = e; });
  t("cancel forwards to queue/callbacks/cancel", calls[1] && calls[1].p === "queue/callbacks/cancel" && calls[1].data.id === "cb-000001", calls[1]);

  CAS.CampaignApiService.callCampaignApi = async () => { throw new CAS.CampaignApiError("No open callback with that id.", 404, "campaign-api"); };
  r = res(); await handlerFor("/callbacks/cancel")({ auth: AUTH, body: { id: "cb-999999" } }, r, (e) => { r.err = e; });
  t("campaign-api's 404 is relayed as 404 with its message", r.code === 404 && JSON.stringify(r.body).includes("No open callback with that id."), r);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(2); });
