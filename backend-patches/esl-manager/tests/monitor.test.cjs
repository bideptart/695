#!/usr/bin/env node
/*
 * Unit tests for supervisor monitoring + live snapshot helpers.
 *
 * Runs against ONE of two builds of the same logic:
 *   node monitor.test.cjs <path to compiled MonitorController.js>   (tsc output)
 *   node monitor.test.cjs --bundle <patched /opt/esl-manager/lib/index.js copy>
 *       (extracts the snippet the patch injected and evaluates it with the
 *        same CommonJS shim the bundle uses)
 * No switch, no NATS: ESLController is a stub that records what it was asked.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Module = require("module");
const vm = require("vm");

const args = process.argv.slice(2);
let mod;
if (args[0] === "--bundle") {
  const bundle = fs.readFileSync(args[1], "utf8");
  const start = bundle.indexOf("/*MCM_MONITOR_SNIPPET_START*/");
  const end = bundle.indexOf("/*MCM_MONITOR_SNIPPET_END*/");
  assert(start > 0 && end > start, "patched bundle must contain the monitor snippet markers");
  const snippet = bundle.slice(start, end);
  // The snippet is `const __mcmMonitor=(function(t){...})(t);` — feed it a
  // fake webpack require that only knows module 535 (ESLController).
  const stub = { ESLController: {}, fsServer: "127.0.0.1" };
  const ctx = { console, require, module: { exports: {} }, process };
  const script = new vm.Script(
    snippet + "\nmodule.exports = __mcmMonitor;",
    { filename: "monitor-snippet.js" },
  );
  const fn = script.runInNewContext({ ...ctx, t: (id) => { assert.strictEqual(id, 535); return stub; } });
  mod = fn;
} else {
  const target = path.resolve(args[0]);
  // Stub the ESLController import before the compiled file is loaded.
  const eslPath = path.join(path.dirname(target), "ESLController.js");
  const resolved = Module._resolveFilename
    ? (() => { try { return require.resolve(eslPath); } catch (e) { return eslPath; } })()
    : eslPath;
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: { ESLController: {}, fsServer: "127.0.0.1" } };
  mod = require(target);
}

const {
  resolveMonitorMode, parseShowChannels, findAgentChannel, buildMonitorOriginate,
  MonitorController, filterSnapshotRows, snapshotStatus, MONITOR_MODE_VARS, normalizeExtension,
} = mod;

let passed = 0;
const t = (name, fn) => { fn(); passed += 1; console.log("  ok  " + name); };
const tAsync = async (name, fn) => { await fn(); passed += 1; console.log("  ok  " + name); };

const U1 = "11111111-1111-4111-8111-111111111111"; // agent 1001 web, domain A (bridged, active)
const U2 = "22222222-2222-4222-8222-222222222222"; // carrier leg, same call as U1
const U3 = "33333333-3333-4333-8333-333333333333"; // agent 2002 desk phone, domain B
const U4 = "44444444-4444-4444-8444-444444444444"; // agent 1001 desk phone, domain A, ringing
const DA = "1787400463485.mycountrymobile.com";
const DB = "1785851118409.mycountrymobile.com";

const showChannels = JSON.stringify({
  row_count: 4,
  rows: [
    { uuid: U1, call_uuid: U1, name: `sofia/internal/1001_web@${DA}`, direction: "inbound", state: "CS_EXECUTE", callstate: "ACTIVE", context: "internal", cid_num: "1001", dest: "+15551230000", accountcode: "c-a" },
    { uuid: U2, call_uuid: U1, name: "sofia/internal/77701915551230000@38.147.130.91", direction: "outbound", state: "CS_EXCHANGE_MEDIA", callstate: "ACTIVE", context: "internal", cid_num: "+12135103420", dest: "77701915551230000", accountcode: "c-a" },
    { uuid: U3, call_uuid: U3, name: `sofia/internal/2002_p1@${DB}:5061`, direction: "inbound", state: "CS_EXECUTE", callstate: "ACTIVE", context: "internal", cid_num: "2002", dest: "1000", accountcode: "c-b" },
    { uuid: U4, call_uuid: U4, name: `sofia/internal/1001_p1@${DA}:5061`, direction: "outbound", state: "CS_CONSUME_MEDIA", callstate: "RINGING", context: "internal", cid_num: "1001", dest: "1001", accountcode: "c-a" },
  ],
});

(async () => {
  console.log("mode mapping");
  t("star codes map to explicit modes", () => {
    assert.strictEqual(resolveMonitorMode("*87"), "listen");
    assert.strictEqual(resolveMonitorMode("*86"), "whisper");
    assert.strictEqual(resolveMonitorMode("*88"), "barge");
    assert.strictEqual(resolveMonitorMode("*89"), "takeover");
    assert.strictEqual(resolveMonitorMode("*86" + U1), "whisper");
  });
  t("names and aliases", () => {
    assert.strictEqual(resolveMonitorMode("Listen"), "listen");
    assert.strictEqual(resolveMonitorMode("BARGE"), "barge");
    assert.strictEqual(resolveMonitorMode("intercept"), "takeover");
    assert.strictEqual(resolveMonitorMode("coach"), "whisper");
    assert.strictEqual(resolveMonitorMode(""), null);
    assert.strictEqual(resolveMonitorMode("*70"), null);
    assert.strictEqual(resolveMonitorMode("dance"), null);
  });
  t("mode -> eavesdrop variables", () => {
    assert.deepEqual(MONITOR_MODE_VARS.listen, { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "false", eavesdrop_whisper_bleg: "false" });
    assert.deepEqual(MONITOR_MODE_VARS.whisper, { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "true", eavesdrop_whisper_bleg: "false" });
    assert.deepEqual(MONITOR_MODE_VARS.barge, { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "true", eavesdrop_whisper_bleg: "true" });
    assert.deepEqual(MONITOR_MODE_VARS.takeover, {});
  });

  console.log("channel list");
  t("parseShowChannels reads domain + extension from the channel name", () => {
    const rows = parseShowChannels(showChannels);
    assert.strictEqual(rows.length, 4);
    assert.strictEqual(rows[0].domain, DA);
    assert.strictEqual(rows[0].extension, "1001");
    assert.strictEqual(rows[1].domain, "38.147.130.91");
    assert.strictEqual(rows[1].extension, "");
    assert.strictEqual(rows[2].domain, DB, "port suffix stripped");
    assert.strictEqual(rows[2].extension, "2002", "_p1 desk login stripped");
    assert.strictEqual(rows[3].extension, "1001");
  });
  t("parseShowChannels never throws", () => {
    assert.deepEqual(parseShowChannels(""), []);
    assert.deepEqual(parseShowChannels("-ERR no"), []);
    assert.deepEqual(parseShowChannels("{not json"), []);
    assert.deepEqual(parseShowChannels('{"row_count":0,"rows":[]}'), []);
    assert.deepEqual(parseShowChannels("0 total."), []);
  });

  console.log("uuid-by-extension resolution + tenant scope");
  const chans = parseShowChannels(showChannels);
  t("by uuid inside own domain", () => {
    assert.strictEqual(findAgentChannel(chans, { uuid: U1, domain: DA }).uuid, U1);
  });
  t("by uuid of another tenant's channel -> null", () => {
    assert.strictEqual(findAgentChannel(chans, { uuid: U3, domain: DA }), null);
    assert.strictEqual(findAgentChannel(chans, { uuid: U1, domain: DB }), null);
  });
  t("carrier leg resolves to its in-domain partner (the agent leg)", () => {
    assert.strictEqual(findAgentChannel(chans, { uuid: U2, domain: DA }).uuid, U1);
    assert.strictEqual(findAgentChannel(chans, { uuid: U2, domain: DB }), null);
  });
  t("by extension picks the answered leg in own domain, not the ringing desk phone", () => {
    assert.strictEqual(findAgentChannel(chans, { extension: "1001", domain: DA }).uuid, U1);
    assert.strictEqual(findAgentChannel(chans, { extension: "1001_web", domain: DA }).uuid, U1);
    assert.strictEqual(findAgentChannel(chans, { extension: "2002", domain: DA }), null);
    assert.strictEqual(findAgentChannel(chans, { extension: "2002", domain: DB }).uuid, U3);
    assert.strictEqual(findAgentChannel(chans, { extension: "9", domain: DA }), null);
  });
  t("no domain -> nothing", () => {
    assert.strictEqual(findAgentChannel(chans, { uuid: U1, domain: "" }), null);
  });

  console.log("ESL command per mode");
  const base = { supervisorExtension: "1000", domain: DA, targetUuid: U1, targetExtension: "1001" };
  t("listen: answered supervisor leg then eavesdrop, DTMF off", () => {
    const o = buildMonitorOriginate({ ...base, mode: "listen" });
    assert.strictEqual(o.command, "originate");
    assert(o.arg.endsWith(`user/1000_web@${DA} &eavesdrop(${U1})`), o.arg);
    assert(o.arg.includes("eavesdrop_enable_dtmf=false"));
    assert(o.arg.includes("eavesdrop_whisper_aleg=false"));
    assert(o.arg.includes("eavesdrop_whisper_bleg=false"));
    assert(o.arg.includes(`sip_h_X-Domain=${DA}`));
    assert(o.arg.includes("origination_caller_id_name=Listen"));
    assert(o.arg.includes("origination_caller_id_number=1001"));
    assert(o.arg.startsWith("{"));
  });
  t("whisper: supervisor heard by the agent leg only", () => {
    const o = buildMonitorOriginate({ ...base, mode: "*86" });
    assert(o.arg.includes("eavesdrop_whisper_aleg=true"));
    assert(o.arg.includes("eavesdrop_whisper_bleg=false"));
    assert(o.arg.includes("origination_caller_id_name=Whisper"));
    assert(o.arg.endsWith(`&eavesdrop(${U1})`));
  });
  t("barge: heard by both", () => {
    const o = buildMonitorOriginate({ ...base, mode: "barge" });
    assert(o.arg.includes("eavesdrop_whisper_aleg=true"));
    assert(o.arg.includes("eavesdrop_whisper_bleg=true"));
  });
  t("takeover: intercept the agent's partner, no eavesdrop vars", () => {
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "takeover" }), /not connected/);
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "takeover", interceptUuid: U1 }), /other party/);
    const o = buildMonitorOriginate({ ...base, mode: "takeover", interceptUuid: U2 });
    assert(o.arg.endsWith(`&intercept(${U2})`), o.arg);
    assert(!o.arg.includes("-bleg"), "originate splits app args on the space; no flag allowed");
    assert(!o.arg.includes("eavesdrop"));
    assert(o.arg.includes("origination_caller_id_name=Takeover"));
  });
  t("endpoint override must be a user in the same domain", () => {
    const o = buildMonitorOriginate({ ...base, mode: "listen", endpoint: `user/1000_p1@${DA}` });
    assert(o.arg.includes(`user/1000_p1@${DA} &eavesdrop`));
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "listen", endpoint: `user/1000_web@${DB}` }));
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "listen", endpoint: `sofia/gateway/x/1000` }));
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "listen", endpoint: `user/1000_web@${DA},sofia/internal/x` }));
  });
  t("rejects malformed inputs before building a command", () => {
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "listen", targetUuid: "abc" }));
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "listen", supervisorExtension: "1000;hangup" }));
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "listen", domain: "a b" }));
    assert.throws(() => buildMonitorOriginate({ ...base, mode: "nope" }));
  });

  console.log("monitorCall end-to-end with a stubbed switch");
  const makeSwitch = (opts = {}) => {
    const calls = { api: [], events: [] };
    const sw = {
      calls,
      api: async (command, arg) => {
        calls.api.push([command, arg]);
        if (command === "show channels as json") return opts.channels === undefined ? showChannels : opts.channels;
        if (command === "uuid_getvar") {
          const [uuid, name] = String(arg).split(" ");
          if (name === "sip_h_X-Domain") {
            if (opts.xDomain !== undefined) return opts.xDomain;
            if (uuid === U1 || uuid === U4) return DA;
            if (uuid === U3) return DB;
            return "_undef_";
          }
          if (name === "bridge_uuid") {
            if (opts.bridgeUuid !== undefined) return opts.bridgeUuid;
            return uuid === U1 ? U2 : "_undef_";
          }
        }
        return "";
      },
      event: async (ev, cb) => { calls.events.push(ev); if (cb) cb({ getBody: () => "+OK Job-UUID: x" }); },
    };
    return sw;
  };
  await tAsync("listen by uuid from the screen -> one originate with eavesdrop", async () => {
    const sw = makeSwitch();
    const r = await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1000", target_uuid: U1, requested_by: "sup-uuid" }, sw);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.mode, "listen");
    assert.strictEqual(r.target_uuid, U1);
    assert.strictEqual(r.target_extension, "1001");
    assert.strictEqual(sw.calls.events.length, 1);
    assert.strictEqual(sw.calls.events[0].command, "originate");
    assert(sw.calls.events[0].arg.endsWith(`&eavesdrop(${U1})`));
    assert(sw.calls.api.some(([c]) => c === "show channels as json"));
    assert(sw.calls.api.some(([c, a]) => c === "uuid_getvar" && a === `${U1} sip_h_X-Domain`));
  });
  await tAsync("whisper by agent extension (no uuid)", async () => {
    const sw = makeSwitch();
    const r = await MonitorController.monitorCall({ mode: "*86", domain: DA, extension: "1000", agent_extension: "1001" }, sw);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.target_uuid, U1);
    assert(sw.calls.events[0].arg.includes("eavesdrop_whisper_aleg=true"));
  });
  await tAsync("cross-tenant uuid is refused and nothing is dialled", async () => {
    const sw = makeSwitch();
    const r = await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1000", target_uuid: U3 }, sw);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(sw.calls.events.length, 0);
  });
  await tAsync("channel name says own domain but X-Domain says another -> refused", async () => {
    const sw = makeSwitch({ xDomain: DB });
    const r = await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1000", target_uuid: U1 }, sw);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(sw.calls.events.length, 0);
  });
  await tAsync("X-Domain unset falls back to the channel name (desk phone leg)", async () => {
    const sw = makeSwitch({ xDomain: "_undef_" });
    const r = await MonitorController.monitorCall({ mode: "barge", domain: DA, supervisor_extension: "1000", target_uuid: U1 }, sw);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
  });
  await tAsync("cannot monitor your own call", async () => {
    const sw = makeSwitch();
    const r = await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1001", target_uuid: U1 }, sw);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(sw.calls.events.length, 0);
  });
  await tAsync("validation: mode / domain / supervisor / target", async () => {
    const sw = makeSwitch();
    assert.strictEqual((await MonitorController.monitorCall({ domain: DA, supervisor_extension: "1000", target_uuid: U1 }, sw)).ok, false);
    assert.strictEqual((await MonitorController.monitorCall({ mode: "listen", supervisor_extension: "1000", target_uuid: U1 }, sw)).ok, false);
    assert.strictEqual((await MonitorController.monitorCall({ mode: "listen", domain: DA, target_uuid: U1 }, sw)).ok, false);
    assert.strictEqual((await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1000" }, sw)).ok, false);
    assert.strictEqual((await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1000", target_uuid: "not-a-uuid" }, sw)).ok, false);
    assert.strictEqual(sw.calls.events.length, 0);
  });
  await tAsync("switch idle or disconnected -> clean error", async () => {
    const sw = makeSwitch({ channels: "" });
    const r = await MonitorController.monitorCall({ mode: "listen", domain: DA, supervisor_extension: "1000", target_uuid: U1 }, sw);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(sw.calls.events.length, 0);
  });

  await tAsync("takeover: resolves the agent's bridge partner and intercepts THAT uuid", async () => {
    const sw = makeSwitch();
    const r = await MonitorController.monitorCall({ mode: "takeover", domain: DA, supervisor_extension: "1002", call_uuid: U1 }, sw);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert(sw.calls.api.some(([c, a]) => c === "uuid_getvar" && a === `${U1} bridge_uuid`));
    assert.strictEqual(sw.calls.events.length, 1);
    assert(sw.calls.events[0].arg.endsWith(`&intercept(${U2})`), sw.calls.events[0].arg);
    assert(!sw.calls.events[0].arg.includes("-bleg"));
  });
  await tAsync("takeover: an agent leg with no bridge partner is refused, nothing originated", async () => {
    const sw = makeSwitch({ bridgeUuid: "_undef_" });
    const r = await MonitorController.monitorCall({ mode: "takeover", domain: DA, supervisor_extension: "1002", call_uuid: U1 }, sw);
    assert.strictEqual(r.ok, false);
    assert(/not connected/.test(r.error), r.error);
    assert.strictEqual(sw.calls.events.length, 0);
  });
  console.log("live snapshot rows");
  t("snapshotStatus from a tracked call", () => {
    assert.strictEqual(snapshotStatus(undefined), "connecting");
    assert.strictEqual(snapshotStatus({ answered_time: "" }), "connecting");
    assert.strictEqual(snapshotStatus({ answered_time: "2026-09-10T10:00:00Z" }), "answered");
    assert.strictEqual(snapshotStatus({ answered_time: "2026-09-10T10:00:00Z", on_hold: true }), "on_hold");
  });
  t("filterSnapshotRows: own domain, alive on the switch, deduped", () => {
    // synthetic CHANNEL_ANSWER-derived rows as CallController would build them
    const rows = [
      { call_uuid: U1, b_leg_uuid: U2, domain: DA, status: "answered", caller_number: "+15551230000", agent_extension: "1001" },
      { call_uuid: U1, b_leg_uuid: U2, domain: DA, status: "answered" }, // duplicate
      { call_uuid: U3, b_leg_uuid: "", domain: DB, status: "answered" },
      { call_uuid: "99999999-9999-4999-8999-999999999999", b_leg_uuid: "", domain: DA, status: "answered" }, // gone from the switch
      { call_uuid: "", domain: DA },
    ];
    const live = [U1, U2, U3, U4];
    const mine = filterSnapshotRows(rows, { domain: DA, liveUuids: live });
    assert.deepEqual(mine.map((r) => r.call_uuid), [U1]);
    const theirs = filterSnapshotRows(rows, { domain: DB, liveUuids: live });
    assert.deepEqual(theirs.map((r) => r.call_uuid), [U3]);
    // no channel list: keep everything in-domain (marked unverified upstream)
    const unverified = filterSnapshotRows(rows, { domain: DA, liveUuids: null });
    assert.deepEqual(unverified.map((r) => r.call_uuid), [U1, "99999999-9999-4999-8999-999999999999"]);
    // row alive only via its b-leg still counts
    const viaB = filterSnapshotRows([{ call_uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", b_leg_uuid: U2, domain: DA }], { domain: DA, liveUuids: [U2] });
    assert.strictEqual(viaB.length, 1);
    // empty switch -> nothing is live
    assert.deepEqual(filterSnapshotRows(rows, { domain: DA, liveUuids: [] }), [rows[0], rows[3]]);
  });
  t("normalizeExtension strips device suffixes", () => {
    assert.strictEqual(normalizeExtension("1000_web"), "1000");
    assert.strictEqual(normalizeExtension("1000_p12"), "1000");
    assert.strictEqual(normalizeExtension("sip:1000@x.y"), "1000");
  });

  console.log(`\nall ${passed} checks passed`);
})().catch((err) => {
  console.error("FAIL:", err && err.stack || err);
  process.exit(1);
});
