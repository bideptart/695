#!/usr/bin/env node
/* Call Park, round 4: run a BUILT esl-manager bundle against a fake switch.

     node park_harness.cjs <lib/index.js> <node_modules dir> [--expect-new | --report-only]

   The bundle is copied into a temp directory and loaded with its outside
   world replaced: modesl (the switch), nats, the HTTP/WebSocket servers and
   the speech SDKs are stand-ins; nothing listens on a port, nothing reaches
   the network (fetch is blocked), nothing is written outside the temp dir.
   The fake switch answers the ESL commands Park uses (uuid_getvar,
   show channels, valet_info, uuid_setvar_multi, uuid_transfer, ...) from an
   in-memory table of channels and lots. Park requests arrive on the fake
   NATS subject `callfsevents`, exactly as socket-api sends them.

   Every scenario prints what the bundle did. With --expect-new each result
   is checked against what round 4 must do and the exit code says whether
   all passed; --report-only (used on the RUNNING bundle) just reports, so
   the before/after difference is visible. All numbers, names and domains
   below are made up. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

const [bundle, nodeModules, mode = "--report-only"] = process.argv.slice(2);
if (!bundle || !nodeModules) {
  console.error("usage: park_harness.cjs <lib/index.js> <node_modules> [--expect-new|--report-only]");
  process.exit(2);
}
const expectNew = mode === "--expect-new";

const T1 = "t1.example.test";
const T2 = "t2.example.test";
const now = () => Math.floor(Date.now() / 1000);

/* ---------------------------------------------------------------- switch -- */
const sw = {
  channels: new Map(), // uuid -> vars
  hidden: new Set(), // channels `show channels` does not list (to prove the event path)
  lots: new Map(), // lot -> [{slot, uuid}]
  commands: [],
};
function addChannel(vars) {
  sw.channels.set(vars.uuid, { ...vars });
}
function lotXml(filter) {
  let xml = "<lots>\n";
  for (const [lot, rows] of sw.lots) {
    if (filter && lot !== filter) continue;
    xml += `  <lot name="${lot}">\n`;
    for (const r of rows) xml += `    <extension uuid="${r.uuid}">${r.slot}</extension>\n`;
    xml += "  </lot>\n";
  }
  return xml + "</lots>\n";
}
function api(cmd) {
  sw.commands.push(cmd);
  let m;
  if (cmd === "status") return "UP 0 years";
  if (cmd === "show channels as json") {
    const rows = [...sw.channels.values()]
      .filter((c) => !sw.hidden.has(c.uuid))
      .map((c) => ({ uuid: c.uuid, name: c.channel_name, direction: c.direction, presence_id: c.presence_id || "" }));
    return JSON.stringify(rows.length ? { row_count: rows.length, rows } : { row_count: 0 });
  }
  if (cmd === "show registrations as json") return JSON.stringify({ row_count: 0 });
  if ((m = /^uuid_getvar (\S+) (\S+)$/.exec(cmd))) {
    const ch = sw.channels.get(m[1]);
    if (!ch) return "-ERR No such channel!";
    return ch[m[2]] === undefined ? "_undef_" : String(ch[m[2]]);
  }
  if ((m = /^valet_info ?(.*)$/.exec(cmd))) return lotXml(m[1].trim());
  if ((m = /^uuid_setvar_multi (\S+) (.*)$/.exec(cmd))) {
    const ch = sw.channels.get(m[1]);
    if (!ch) return "-ERR No such channel!";
    for (const pair of m[2].split(";")) {
      const i = pair.indexOf("=");
      if (i > 0) ch[pair.slice(0, i)] = pair.slice(i + 1);
    }
    return "+OK";
  }
  if ((m = /^uuid_setvar (\S+) (\S+)(?: (.*))?$/.exec(cmd))) {
    const ch = sw.channels.get(m[1]);
    if (ch) m[3] === undefined ? delete ch[m[2]] : (ch[m[2]] = m[3]);
    return "+OK";
  }
  if ((m = /^uuid_transfer (\S+) -bleg 'valet_park:(\S+) (.+)' inline$/.exec(cmd))) {
    const leg = sw.channels.get(m[1]);
    const partner = leg && (leg.signal_bond || leg.bridge_uuid);
    if (!partner || !sw.channels.has(partner)) return "-ERR no partner";
    const rows = sw.lots.get(m[2]) || [];
    let slot = /^7[1-9]$/.test(m[3]) ? m[3] : "";
    for (let s = 71; !slot && s <= 79; s++) if (!rows.some((r) => r.slot === String(s))) slot = String(s);
    rows.push({ slot, uuid: partner });
    sw.lots.set(m[2], rows);
    sw.parked = { leg: m[1], partner, lot: m[2], slot };
    return "+OK";
  }
  if (/^uuid_kill /.test(cmd)) return "+OK";
  if (/^uuid_record /.test(cmd)) return "-ERR not recording";
  return "-ERR unknown command";
}

/* ---------------------------------------------------------- stand-ins ---- */
let eslHandler = null;
let eslConnects = 0;
const handlers = {};
class FakeConnection {
  constructor(host, port, password, ready) {
    eslConnects++;
    this.listeners = {};
    setImmediate(() => ready && ready());
  }
  api(cmd, cb) {
    const body = api(cmd);
    setImmediate(() => cb && cb({ getBody: () => body }));
  }
  bgapi(cmd, arg, cb) {
    sw.commands.push(`bgapi ${cmd} ${arg}`);
    setImmediate(() => cb && cb({ getBody: () => "-ERR USER_NOT_REGISTERED" }));
  }
  subscribe(events, cb) {
    sw.subscribed = events.slice();
    setImmediate(() => cb && cb());
  }
  on(name, fn) {
    if (name === "esl::**") eslHandler = fn;
    handlers[name] = fn;
  }
  removeListener() {}
  execute(app, arg, uuid, cb) {
    cb && cb({ getHeader: () => "+OK" });
  }
}
const queues = {};
function subscription(subject) {
  const q = (queues[subject] = queues[subject] || { items: [], wake: null });
  return {
    unsubscribe() {},
    [Symbol.asyncIterator]() {
      return {
        next: () =>
          new Promise((resolve) => {
            const take = () => resolve({ value: q.items.shift(), done: false });
            if (q.items.length) take();
            else q.wake = take;
          }),
      };
    },
  };
}
function publishTo(subject, payload) {
  const q = (queues[subject] = queues[subject] || { items: [], wake: null });
  q.items.push({ data: Buffer.from(JSON.stringify(payload)), respond() {} });
  if (q.wake) {
    const w = q.wake;
    q.wake = null;
    w();
  }
}
const stub = new Proxy(function () {}, {
  get: (_t, k) => (k === "__esModule" ? false : stub),
  apply: () => stub,
  construct: () => stub,
});
const fakes = {
  modesl: { Connection: FakeConnection },
  nats: {
    connect: async () => ({
      subscribe: subscription,
      publish() {},
      request: async () => {
        throw new Error("no responders (harness)");
      },
      closed: () => new Promise(() => {}),
    }),
    JSONCodec: () => ({
      encode: (v) => Buffer.from(JSON.stringify(v)),
      decode: (b) => JSON.parse(Buffer.from(b).toString()),
    }),
    StringCodec: () => ({ encode: (v) => Buffer.from(String(v)), decode: (b) => Buffer.from(b).toString() }),
  },
  dotenv: { config: () => ({}) },
  ws: { WebSocketServer: class { on() {} }, WebSocket: class {} },
  express: Object.assign(() => ({ use() {}, get() {}, post() {}, listen() {} }), { json: () => () => undefined }),
  "@deepgram/sdk": stub,
  "microsoft-cognitiveservices-speech-sdk": stub,
  "@google-cloud/speech": stub,
  "node-vad": stub,
};
const realHttp = require("http");
fakes.http = { ...realHttp, createServer: () => ({ listen() {}, on() {} }) };
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(fakes, request)) return fakes[request];
  return originalLoad.apply(this, arguments);
};
global.fetch = async () => {
  throw new Error("network blocked by the park harness");
};

/* ------------------------------------------------------------- output ---- */
const logs = [];
const keep = (...args) => logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
console.log = keep;
console.info = keep;
console.warn = keep;
console.error = keep;
const out = (line) => process.stdout.write(line + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------- the calls ---- */
const ch = (o) => ({ "sip_h_X-Domain": T1, domain_name: T1, ...o });
function seedCalls() {
  // S1 browser-placed PSTN call
  addChannel(ch({ uuid: "a1000000-0000-4000-8000-000000000001", channel_name: `sofia/internal/1000@${T1}`, direction: "inbound",
    sip_call_id: "jssipcallid0000001", sip_from_user: "1000", presence_id: `1000@${T1}`, destination_number: "+15550100001",
    signal_bond: "b1000000-0000-4000-8000-000000000001", bridge_uuid: "b1000000-0000-4000-8000-000000000001" }));
  addChannel(ch({ uuid: "b1000000-0000-4000-8000-000000000001", channel_name: "sofia/external/+15550100001@carrier.example.test",
    direction: "outbound", sip_call_id: "fs-b1", caller_id_number: "+15550100009", signal_bond: "a1000000-0000-4000-8000-000000000001" }));
  // S2 inbound DID ringing the browser, no X-cid
  addChannel(ch({ uuid: "c2a00000-0000-4000-8000-000000000002", channel_name: "sofia/external/+15550100002@192.0.2.10",
    direction: "inbound", sip_call_id: "carrier-call-2", caller_id_number: "+15550100002", signal_bond: "c2b00000-0000-4000-8000-000000000002" }));
  addChannel(ch({ uuid: "c2b00000-0000-4000-8000-000000000002", channel_name: "sofia/internal/q1w2e3r4@q1w2e3r4.invalid",
    direction: "outbound", sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000c2", dialed_user: "1000_web", presence_id: `1000_web@${T1}`,
    sip_from_user: "+15550100002", signal_bond: "c2a00000-0000-4000-8000-000000000002" }));
  // S3 internal call 1000 -> 5806 (5806 on a desk phone _p1); the caller's leg carries the callee's dialed_user
  addChannel(ch({ uuid: "d3a00000-0000-4000-8000-000000000003", channel_name: `sofia/internal/1000@${T1}`, direction: "inbound",
    sip_call_id: "jssipcallid0000003", sip_from_user: "1000", dialed_user: "5806_web", presence_id: `1000@${T1}`,
    signal_bond: "d3b00000-0000-4000-8000-000000000003" }));
  addChannel(ch({ uuid: "d3b00000-0000-4000-8000-000000000003", channel_name: `sofia/internal/5806_p1@198.51.100.7:5060`,
    direction: "outbound", sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000d3", dialed_user: "5806_p1", presence_id: `5806_p1@${T1}`,
    sip_from_user: "1000", signal_bond: "d3a00000-0000-4000-8000-000000000003" }));
  // S4 campaign call: customer leg and agent leg share the X-cid; the customer leg's own Call-ID IS the X-cid
  addChannel(ch({ uuid: "e4c00000-0000-4000-8000-000000000004", channel_name: "sofia/external/+15550100004@gw.example.test",
    direction: "outbound", sip_call_id: "CAMPAIGNCID4", "sip_h_X-cid": "CAMPAIGNCID4", agent_extension: "1000",
    caller_id_number: "+15550100004", signal_bond: "e4a00000-0000-4000-8000-000000000004" }));
  addChannel(ch({ uuid: "e4a00000-0000-4000-8000-000000000004", channel_name: "sofia/internal/z9y8x7@z9y8x7.invalid",
    direction: "outbound", sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000e4", "sip_h_X-cid": "CAMPAIGNCID4", cc_agent: "1000",
    agent_extension: "1000", sip_from_user: "+15550100004", signal_bond: "e4c00000-0000-4000-8000-000000000004" }));
  // S5 inbound queue call to the browser, no X-cid, no dialed_user / presence (as on 695's queue legs)
  addChannel(ch({ uuid: "f5c00000-0000-4000-8000-000000000005", channel_name: `sofia/internal/2000@${T1}`, direction: "inbound",
    sip_call_id: "jssipcallid0000005", sip_from_user: "2000", signal_bond: "f5a00000-0000-4000-8000-000000000005" }));
  addChannel(ch({ uuid: "f5a00000-0000-4000-8000-000000000005", channel_name: "sofia/internal/m5n6b7@m5n6b7.invalid",
    direction: "outbound", sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000f5", cc_agent: "1000", sip_from_user: "2000",
    signal_bond: "f5c00000-0000-4000-8000-000000000005" }));
  // S8 a call in tenant 2 (cross-tenant attempt)
  addChannel({ uuid: "a8000000-0000-4000-8000-000000000008", channel_name: `sofia/internal/1000@${T2}`, direction: "inbound",
    "sip_h_X-Domain": T2, sip_call_id: "jssipcallid0000008", sip_from_user: "1000",
    signal_bond: "b8000000-0000-4000-8000-000000000008" });
  addChannel({ uuid: "b8000000-0000-4000-8000-000000000008", channel_name: "sofia/external/+15550100008@carrier.example.test",
    direction: "outbound", "sip_h_X-Domain": T2, sip_call_id: "fs-b8", signal_bond: "a8000000-0000-4000-8000-000000000008" });
  // S9 calls already parked when esl-manager (re)starts
  const lot = `park-${T1}`;
  const parked = (uuid, slot, extra) => {
    addChannel(ch({ uuid, channel_name: "sofia/external/+15550100090@carrier.example.test", direction: "inbound", ...extra }));
    sw.lots.set(lot, [...(sw.lots.get(lot) || []), { slot, uuid }]);
  };
  parked("90000000-0000-4000-8000-000000000071", "71", { park_log: `${now() - 60}:71:1000`, park_parked_by: "1000" });
  parked("90000000-0000-4000-8000-000000000072", "72", { park_log: `${now() - 200}:72:1000`, park_parked_by: "1000" });
  parked("90000000-0000-4000-8000-000000000073", "73", {});
  parked("90000000-0000-4000-8000-000000000074", "74", { park_log: `${now() - 470}:74:1000`, park_parked_by: "1000" });
  return [
    { sipCallId: "jssipcallid0000001", xCid: "", callerUniqueId: "a1000000-0000-4000-8000-000000000001", calledUniqueId: "b1000000-0000-4000-8000-000000000001",
      callerchannelName: `sofia/internal/1000@${T1}`, calledchannelName: "sofia/external/+15550100001@carrier.example.test", domain: T1 },
    { sipCallId: "carrier-call-2", xCid: "", callerUniqueId: "c2a00000-0000-4000-8000-000000000002", calledUniqueId: "c2b00000-0000-4000-8000-000000000002",
      callerchannelName: "sofia/external/+15550100002@192.0.2.10", calledchannelName: "sofia/internal/q1w2e3r4@q1w2e3r4.invalid", domain: T1 },
    { sipCallId: "jssipcallid0000003", xCid: "", callerUniqueId: "d3a00000-0000-4000-8000-000000000003", calledUniqueId: "d3b00000-0000-4000-8000-000000000003",
      callerchannelName: `sofia/internal/1000@${T1}`, calledchannelName: "sofia/internal/5806_p1@198.51.100.7:5060", domain: T1 },
    { sipCallId: "CAMPAIGNCID4", xCid: "CAMPAIGNCID4", callerUniqueId: "e4c00000-0000-4000-8000-000000000004", calledUniqueId: "e4a00000-0000-4000-8000-000000000004",
      callerchannelName: "sofia/external/+15550100004@gw.example.test", calledchannelName: "sofia/internal/z9y8x7@z9y8x7.invalid", domain: T1 },
    { sipCallId: "jssipcallid0000005", xCid: "", callerUniqueId: "f5c00000-0000-4000-8000-000000000005", calledUniqueId: "f5a00000-0000-4000-8000-000000000005",
      callerchannelName: `sofia/internal/2000@${T1}`, calledchannelName: "sofia/internal/m5n6b7@m5n6b7.invalid", domain: T1 },
    { sipCallId: "jssipcallid0000008", xCid: "", callerUniqueId: "a8000000-0000-4000-8000-000000000008", calledUniqueId: "b8000000-0000-4000-8000-000000000008",
      callerchannelName: `sofia/internal/1000@${T2}`, calledchannelName: "sofia/external/+15550100008@carrier.example.test", domain: T2 },
  ];
}

function event(type, headers) {
  const list = Object.entries(headers).map(([name, value]) => ({ name, value: String(value) }));
  return { type, headers: list, getHeader: (n) => (headers[n] === undefined ? undefined : String(headers[n])), body: "" };
}

async function park(request) {
  const before = logs.length;
  sw.parked = null;
  publishTo("callfsevents", { type: "park-call", ...request });
  await sleep(250);
  const lines = logs.slice(before).filter((l) => /Park:/.test(l));
  const parked = sw.parked;
  /* empty the slot again, so every scenario starts with free slots */
  if (parked) sw.lots.set(parked.lot, (sw.lots.get(parked.lot) || []).filter((x) => x.uuid !== parked.partner));
  return { parked, lines };
}

/* -------------------------------------------------------------- run ---- */
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "park-harness-"));
  fs.mkdirSync(path.join(dir, "lib"));
  fs.mkdirSync(path.join(dir, "data"));
  fs.copyFileSync(bundle, path.join(dir, "lib/index.js"));
  fs.symlinkSync(path.resolve(nodeModules), path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "data/calls.json"), JSON.stringify({ Calls: seedCalls() }));
  process.env.FSSERVER = "fs-harness";
  process.env.SERVER = "nats://127.0.0.1:1";
  process.env.ESLHOST = "127.0.0.1";
  process.env.ESLPORT = "1";
  process.env.ESLPASSWORD = "harness";
  process.env.PARK_SWEEP_SECONDS = "0";

  require(path.join(dir, "lib/index.js"));
  await sleep(1500); // connect, subscribe, after-connect rebuild

  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok, detail });
    out(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
  };
  const r = (res) => (res.parked ? `parked ${res.parked.partner.slice(0, 4)} via leg ${res.parked.leg.slice(0, 4)}` : "not parked") +
    (res.lines.length ? ` | ${res.lines[res.lines.length - 1].slice(0, 150)}` : "");
  const base = { token_stamped: true, domain: T1 };
  const connectLines = logs.filter((l) => /Park: (leg index|ring-back)/.test(l));

  out(`bundle: ${bundle}`);
  out(`ESL subscription has CHANNEL_DESTROY: ${(sw.subscribed || []).includes("CHANNEL_DESTROY")}`);
  for (const l of connectLines) out(`  log: ${l.slice(0, 160)}`);

  let res;
  res = await park({ ...base, sipCallId: "jssipcallid0000001", conferenceOwner: "1000" });
  check("S1 browser-placed PSTN call, parked by its caller", res.parked && res.parked.partner.startsWith("b100"), r(res));

  res = await park({ ...base, sipCallId: "0f6c2b2e-0000-4000-8000-0000000000c2", conferenceOwner: "1000" });
  check("S2 inbound DID call received in the browser (no X-cid)", res.parked && res.parked.partner.startsWith("c2a0"), r(res));

  res = await park({ ...base, sipCallId: "0f6c2b2e-0000-4000-8000-0000000000d3", conferenceOwner: "5806" });
  check("S3a internal call, parked by the callee (own Call-ID)", res.parked && res.parked.partner.startsWith("d3a0"), r(res));

  res = await park({ ...base, sipCallId: "jssipcallid0000003", conferenceOwner: "1000" });
  check("S3b internal call, parked by the caller", res.parked && res.parked.partner.startsWith("d3b0"), r(res));

  res = await park({ ...base, sipCallId: "jssipcallid0000003", conferenceOwner: "5806" });
  check("S3c wrong-party guard: callee (desk phone _p1) names the CALLER's Call-ID - the caller must be parked, never the callee",
    !res.parked || res.parked.partner.startsWith("d3a0"), r(res));

  res = await park({ ...base, sipCallId: "CAMPAIGNCID4", conferenceOwner: "1000" });
  check("S4 campaign call (shared X-cid; customer leg's Call-ID = X-cid)", res.parked && res.parked.partner.startsWith("e4c0"), r(res));

  res = await park({ ...base, sipCallId: "0f6c2b2e-0000-4000-8000-0000000000f5", conferenceOwner: "1000" });
  check("S5 internal queue call to the browser (cc_agent only)", res.parked && res.parked.partner.startsWith("f5c0"), r(res));

  res = await park({ ...base, sipCallId: "jssipcallid0000001", conferenceOwner: "1000", token_stamped: undefined });
  check("S6 request without token_stamped is refused", !res.parked, r(res));

  res = await park({ ...base, sipCallId: "jssipcallid0000008", conferenceOwner: "1000" });
  check("S7 cross-tenant: tenant-2 call asked for by a tenant-1 login is refused", !res.parked, r(res));

  res = await park({ ...base, domain: "T2.EXAMPLE.TEST.", sipCallId: "jssipcallid0000008", conferenceOwner: "1000" });
  check("S8 tenant compare normalised (case, trailing dot)", res.parked && res.parked.partner.startsWith("b800"), r(res));

  res = await park({ ...base, sipCallId: "0f6c2b2e-0000-4000-8000-0000000000e4", conferenceOwner: "5806" });
  check("S9 somebody else's leg (5806 names 1000's agent leg) is refused", !res.parked, r(res));

  /* S10 event path: a new call the switch's channel list does not show yet */
  addChannel(ch({ uuid: "aa000000-0000-4000-8000-00000000000a", channel_name: `sofia/internal/3000@${T1}`, direction: "inbound",
    sip_call_id: "jssipcallid000000a", sip_from_user: "3000", signal_bond: "ab000000-0000-4000-8000-00000000000a" }));
  addChannel(ch({ uuid: "ab000000-0000-4000-8000-00000000000a", channel_name: "sofia/internal/k1k2k3@k1k2k3.invalid",
    direction: "outbound", sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000ab", dialed_user: "1000_web",
    sip_from_user: "3000", signal_bond: "aa000000-0000-4000-8000-00000000000a" }));
  sw.hidden.add("aa000000-0000-4000-8000-00000000000a");
  sw.hidden.add("ab000000-0000-4000-8000-00000000000a");
  if (eslHandler) {
    eslHandler(event("CHANNEL_CREATE", { "Unique-ID": "ab000000-0000-4000-8000-00000000000a", "Channel-Name": "sofia/internal/k1k2k3@k1k2k3.invalid" }));
    eslHandler(event("CHANNEL_CALLSTATE", { "Unique-ID": "ab000000-0000-4000-8000-00000000000a", "Channel-Name": "sofia/internal/k1k2k3@k1k2k3.invalid",
      "Channel-Call-State": "ACTIVE", variable_sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000ab" }));
  }
  await sleep(300);
  res = await park({ ...base, sipCallId: "0f6c2b2e-0000-4000-8000-0000000000ab", conferenceOwner: "1000" });
  check("S10 leg indexed from ESL events (CHANNEL_CALLSTATE carries the Call-ID)", res.parked && res.parked.partner.startsWith("aa00"), r(res));

  /* S11 CHANNEL_DESTROY removes it */
  addChannel(ch({ uuid: "bb000000-0000-4000-8000-00000000000b", channel_name: "sofia/internal/p0p0p0@p0p0p0.invalid",
    direction: "outbound", sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000bb", dialed_user: "1000_web",
    signal_bond: "aa000000-0000-4000-8000-00000000000a" }));
  sw.hidden.add("bb000000-0000-4000-8000-00000000000b");
  if (eslHandler) {
    eslHandler(event("CHANNEL_ANSWER", { "Unique-ID": "bb000000-0000-4000-8000-00000000000b", "Channel-Name": "sofia/internal/p0p0p0@p0p0p0.invalid",
      variable_sip_call_id: "0f6c2b2e-0000-4000-8000-0000000000bb" }));
    eslHandler(event("CHANNEL_DESTROY", { "Unique-ID": "bb000000-0000-4000-8000-00000000000b" }));
  }
  await sleep(4000); // past the 3 s refresh gap, so a refresh is allowed and still finds nothing
  res = await park({ ...base, sipCallId: "0f6c2b2e-0000-4000-8000-0000000000bb", conferenceOwner: "1000" });
  check("S11 a destroyed leg is gone from the index", !res.parked, r(res));

  /* S12 ring-back timers rebuilt at start, idempotent across a reconnect */
  const scheduledAtStart = connectLines.filter((l) => /ring-back for .* scheduled by connect/.test(l));
  check("S12a start: parked 60 s ago -> attempt 1 in about 60 s",
    scheduledAtStart.some((l) => /0071 .*attempt 1 in (5[89]|6[01])s/.test(l)), scheduledAtStart.map((l) => l.slice(15, 120)).join(" ; ") || "none");
  check("S12b start: parked 200 s ago -> attempt 1 in 5 s", scheduledAtStart.some((l) => /0072 .*attempt 1 in 5s/.test(l)));
  check("S12c start: no park facts (feature code) and past last resort are skipped",
    !scheduledAtStart.some((l) => /007[34] /.test(l)) && connectLines.some((l) => /rebuilt \(connect\): 4 parked, 2 scheduled, 2 skipped/.test(l)));
  const before = logs.length;
  if (handlers["esl::end"]) await handlers["esl::end"]();
  await sleep(1500);
  const again = logs.slice(before).filter((l) => /Park: (leg index|ring-back)/.test(l));
  for (const l of again) out(`  log after reconnect: ${l.slice(0, 160)}`);
  check("S12d reconnect rebuilds the index and schedules nothing twice",
    eslConnects >= 2 && again.some((l) => /leg index rebuilt/.test(l)) && again.some((l) => /rebuilt \(connect\): .* 0 scheduled/.test(l)));

  const failed = results.filter((x) => !x.ok).length;
  out(`${results.length - failed}/${results.length} as round 4 requires`);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(expectNew && failed ? 1 : 0);
})().catch((err) => {
  out(`HARNESS ERROR ${err && err.stack}`);
  process.exit(2);
});
