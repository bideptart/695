#!/usr/bin/env node
/*
 * Tests the two hand-written pieces the bundle patch injects into the LIVE
 * esl-manager bundle (they cannot come from tsc because they need the
 * CallController module's private state):
 *   - CallController.liveSnapshot   (between MCM_SNAPSHOT markers)
 *   - NatsController.resolveDomainFromTrackedCall (MCM_DOMAIN_FALLBACK markers)
 * plus the wiring of the snippet: call-monitor case and the two request/reply
 * subscriptions (MCM_MONITOR_SUBS markers).
 *
 *   node snapshot.bundle.test.cjs <patched bundle copy>
 *
 * The method text is lifted out of the bundle verbatim and evaluated inside a
 * class with fakes for the minified module names it closes over, using a
 * synthetic CHANNEL_ANSWER-style tracked call.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const bundle = fs.readFileSync(process.argv[2], "utf8");
const between = (a, b) => {
  const i = bundle.indexOf(a), j = bundle.indexOf(b);
  assert(i > 0 && j > i, "markers missing: " + a);
  return bundle.slice(i + a.length, j);
};

// --- names the patch substituted into the snapshot method -------------------
const snapshotText = between("/*MCM_SNAPSHOT_START*/", "/*MCM_SNAPSHOT_END*/");
const m = /for\(const\[e,t\]of (\w+)\.entries\(\)\)n\.push\(Object\.assign\(Object\.assign\(\{\},(\w+)\(e,t\)\)/.exec(snapshotText);
assert(m, "snapshot method must iterate the aLegMap and call the payload builder");
const [, ALEG, BUILD] = m;
const storeM = /for\(const e of\((\w+)\.store\.getState\(\)\.bridgeCalls\|\|\[\]\)\)/.exec(snapshotText);
const natsM = /const h=(\w+)\.__mcmMonitor;/.exec(snapshotText);
const eslM = /await (\w+)\.ESLController\.api\("show channels as json"/.exec(snapshotText);
assert(storeM && natsM && eslM, "snapshot method must reference store, nats and esl aliases");
const [STORE, NATS, ESL] = [storeM[1], natsM[1], eslM[1]];
const distinct = new Set([ALEG, BUILD, STORE, NATS, ESL]);
assert.strictEqual(distinct.size, 5, "aliases must be distinct identifiers: " + [...distinct]);

// --- the monitor snippet gives us the real filter/parse helpers ---------------
const snippet = between("/*MCM_MONITOR_SNIPPET_START*/", "/*MCM_MONITOR_SNIPPET_END*/");
const helpers = new vm.Script(snippet + "\n__mcmMonitor;", { filename: "snippet.js" })
  .runInNewContext({ console, t: () => ({ ESLController: {}, fsServer: "fs" }), n: {} });
assert.strictEqual(typeof helpers.filterSnapshotRows, "function");
assert.strictEqual(typeof helpers.parseShowChannels, "function");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U9 = "99999999-9999-4999-8999-999999999999";
const DA = "1787400463485.mycountrymobile.com";
const DB = "1785851118409.mycountrymobile.com";

// synthetic tracked calls as __onChannelCreate/CHANNEL_ANSWER leave them in aLegMap
const aLegMap = new Map([
  [U1, { caller_number: "+15551230000", called_number: "1001", direction: "inbound", call_type: "queue", domain: DA, other_leg_uuid: U2, start_time: "2026-09-10T10:00:00Z", answered_time: "2026-09-10T10:00:05Z", agent_extension: "1001", context_path: ["public", "internal"] }],
  [U9, { caller_number: "+15550000000", called_number: "2002", direction: "inbound", call_type: "direct", domain: DA, other_leg_uuid: "", start_time: "2026-09-10T09:00:00Z", answered_time: "", context_path: ["public"] }], // stale: gone from switch
]);
const buildPayload = (uuid, data, overrides = {}) => ({
  call_uuid: uuid, b_leg_uuid: data.other_leg_uuid || "", caller_number: data.caller_number, called_number: data.called_number,
  direction: data.direction, call_type: data.call_type, domain: data.domain, agent_extension: data.agent_extension || "",
  start_time: data.start_time, answered_time: data.answered_time, ...overrides,
});
const bridgeCalls = [
  { callerUniqueId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", calledUniqueId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", callerUser: "1000", calledUser: "1001", domain: DB, sipCallId: "x" },
];

const mkClass = (showChannelsBody) => {
  const esl = { fsServer: "fs", ESLController: { api: async (cmd) => (cmd === "show channels as json" ? showChannelsBody : "") } };
  const ctx = {
    console,
    [ALEG]: aLegMap, [BUILD]: buildPayload,
    [STORE]: { store: { getState: () => ({ bridgeCalls }) } },
    [NATS]: { __mcmMonitor: helpers },
    [ESL]: esl,
  };
  return new vm.Script("(class X{" + snapshotText + "})", { filename: "snapshot.js" }).runInNewContext(ctx);
};

(async () => {
  const showChannels = JSON.stringify({ row_count: 3, rows: [
    { uuid: U1, call_uuid: U1, name: `sofia/internal/1001_web@${DA}` },
    { uuid: U2, call_uuid: U1, name: "sofia/internal/77701915551230000@38.147.130.91" },
    { uuid: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", call_uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: `sofia/internal/1001_web@${DB}` },
  ] });

  let X = mkClass(showChannels);
  let snap = await X.liveSnapshot({ domain: DA });
  assert.strictEqual(snap.verified, true);
  assert.strictEqual(snap.count, 1, JSON.stringify(snap));
  assert.strictEqual(snap.rows[0].call_uuid, U1);
  assert.strictEqual(snap.rows[0].status, "answered");
  assert.strictEqual(snap.rows[0].b_leg_uuid, U2);
  assert.strictEqual(snap.rows[0].agent_extension, "1001");
  assert.strictEqual(snap.rows[0].source, "tracked");
  console.log("  ok  snapshot: tenant A sees its answered call, not the stale one, not tenant B");

  snap = await X.liveSnapshot({ domain: DB });
  assert.strictEqual(snap.count, 1);
  assert.strictEqual(snap.rows[0].source, "bridge");
  assert.strictEqual(snap.rows[0].call_uuid, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  console.log("  ok  snapshot: tenant B sees its bridgeCalls row, alive via its b-leg");

  X = mkClass("");
  snap = await X.liveSnapshot({ domain: DA });
  assert.strictEqual(snap.verified, false, "switch silent -> unverified");
  assert.strictEqual(snap.count, 2, "unverified keeps every in-domain row");
  console.log("  ok  snapshot: switch not answering -> unverified, rows kept");

  X = mkClass('{"row_count":0,"rows":[]}');
  snap = await X.liveSnapshot({ domain: DA });
  assert.strictEqual(snap.verified, true);
  assert.strictEqual(snap.count, 0, "idle switch -> nothing is live");
  console.log("  ok  snapshot: idle switch -> empty, verified");

  // --- domain fallback in NatsController.publishCallcenterEvents ---------------
  const dom = between("/*MCM_DOMAIN_FALLBACK_START*/", "/*MCM_DOMAIN_FALLBACK_END*/");
  const dm = /const e=(\w+)\.CallController\.getSentimentCallPayload\(/.exec(dom);
  assert(dm, "domain fallback must call CallController.getSentimentCallPayload");
  const CC = dm[1];
  const fake = { CallController: { getSentimentCallPayload: (q) => (q.callUUID === U1 || q.bLegUuid === U2 ? { domain: DA } : q.callUUID === U9 ? { domain: "Unknown" } : null) } };
  const N = new vm.Script("(class N{" + dom + "})", { filename: "domain.js" }).runInNewContext({ [CC]: fake, console });
  assert.strictEqual(N.resolveDomainFromTrackedCall({ type: "call-end", call_uuid: U1 }), DA);
  assert.strictEqual(N.resolveDomainFromTrackedCall({ type: "call-end", b_leg_uuid: U2 }), DA);
  assert.strictEqual(N.resolveDomainFromTrackedCall({ type: "call-end", call_uuid: U9 }), "", "'Unknown' is not a domain");
  assert.strictEqual(N.resolveDomainFromTrackedCall({ type: "call-end" }), "");
  assert.strictEqual(N.resolveDomainFromTrackedCall(null), "");
  console.log("  ok  domain fallback resolves the room for an untracked call-end");
  assert(bundle.includes('i&&(a.sip_call_id=i);a.domain||(a.domain=this.resolveDomainFromTrackedCall(a)||"");'), "fallback must be wired into publishCallcenterEvents");
  console.log("  ok  domain fallback wired before the room is chosen");

  // --- wiring ------------------------------------------------------------------
  assert(bundle.includes('case"call-monitor":__mcmMonitor.MonitorController.monitorCall(n)'), "callfsevents case");
  const subs = between("/*MCM_MONITOR_SUBS_START*/", "/*MCM_MONITOR_SUBS_END*/");
  assert(subs.includes('m.subscribe("callcenter.monitor")') && subs.includes('m.subscribe("callcenter.live.snapshot")'));
  assert(subs.includes("i.CallController.liveSnapshot("));
  assert(subs.includes("e.respond(_.encode({response:n}))"));
  // the subscriptions sit inside init() right before the cacheevents subscription
  assert(bundle.indexOf("/*MCM_MONITOR_SUBS_END*/") < bundle.indexOf('const n=m.subscribe("cacheevents")'));
  assert(bundle.indexOf('const e=m.subscribe("callfsevents")') < bundle.indexOf("/*MCM_MONITOR_SUBS_START*/"));
  console.log("  ok  call-monitor case + callcenter.monitor / callcenter.live.snapshot subscriptions wired");
  assert.strictEqual(bundle.split("/*MCM_MONITOR_SNIPPET_START*/").length, 2, "snippet exactly once");
  console.log("\nall bundle-level checks passed");
})().catch((err) => { console.error("FAIL:", err && err.stack || err); process.exit(1); });
