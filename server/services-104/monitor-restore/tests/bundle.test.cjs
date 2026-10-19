"use strict";
/* MCM_MONITOR_RESTORE_V1 - wiring test on a PATCHED COPY of esl-manager's
   lib/index.js. The NatsController webpack module is cut out of the bundle
   (acorn), evaluated with fake NATS / ESL modules, and NatsController.init()
   is run: it must subscribe callcenter.monitor and answer through the real
   insertions (t(<esl id>) getter, connection g, codec m). Nothing real is
   contacted; the rest of the bundle never runs.
     MCM_PATCHED_BUNDLE=<patched copy>  MCM_ORIGINAL_BUNDLE=<unpatched copy>
     MCM_MONITOR_MODULE=<mcm-monitor.cjs>  MCM_ACORN=<path to acorn>
     node --test bundle.test.cjs */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const acorn = require(process.env.MCM_ACORN || "/opt/esl-manager/node_modules/acorn");
const PATCHED = process.env.MCM_PATCHED_BUNDLE;
const ORIGINAL = process.env.MCM_ORIGINAL_BUNDLE;
const MONITOR = process.env.MCM_MONITOR_MODULE;

const A = "1785851118409.mycountrymobile.com";
const CUST = "00000000-0000-4000-8000-000000000001";
const AGENT = "00000000-0000-4000-8000-000000000002";

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  if (visit(node) === false) return;
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c, visit));
    else if (v && typeof v.type === "string") walk(v, visit);
  }
}

/** Source of the webpack module function that defines NatsController. */
function natsModuleSource(file) {
  const text = fs.readFileSync(file, "utf8");
  const ast = acorn.parse(text, { ecmaVersion: "latest", sourceType: "script" });
  let found = null;
  walk(ast, (node) => {
    if (found) return false;
    if (node.type === "Property" && node.value && /Function/.test(node.value.type)) {
      const src = text.slice(node.value.start, node.value.end);
      if (src.includes("n.NatsController=void 0") && src.length < 200000) {
        found = { id: String(node.key.value != null ? node.key.value : node.key.name), src };
        return false;
      }
    }
    return true;
  });
  if (!found) throw new Error("NatsController module not found in " + file);
  return found;
}

function fakeSub() {
  const queue = [];
  let wake = null;
  return {
    push(m) { queue.push(m); if (wake) { wake(); wake = null; } },
    unsubscribe() {},
    [Symbol.asyncIterator]() {
      return {
        next: async () => {
          while (!queue.length) await new Promise((r) => (wake = r));
          return { value: queue.shift(), done: false };
        },
        return: async () => ({ done: true }),
      };
    },
  };
}

function boot(file) {
  const { src } = natsModuleSource(file);
  const subs = {};
  const events = [];
  const nc = {
    subscribe: (s) => { const sub = fakeSub(); (subs[s] = subs[s] || []).push(sub); return sub; },
    publish: () => {},
    closed: () => new Promise(() => {}),
  };
  const codec = { encode: (o) => Buffer.from(JSON.stringify(o)), decode: (b) => JSON.parse(Buffer.from(b).toString()) };
  const channels = [
    { uuid: CUST, call_uuid: CUST, name: "sofia/internal/15551234567@38.147.130.91", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA" },
    { uuid: AGENT, call_uuid: CUST, name: "sofia/internal/6u3tr29a72@6u3tr29a72.invalid", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "1000_web@" + A },
  ];
  const eslModule = {
    fsServer: "fs-test",
    ESLController: {
      api: async (cmd, arg) => {
        if (cmd === "show channels as json") return JSON.stringify({ rows: channels });
        if (cmd === "show registrations as json") return JSON.stringify({ rows: [{ reg_user: "2000_web", realm: A }] });
        if (cmd === "uuid_getvar") return arg === CUST + " sip_h_X-Domain" ? A : "_undef_";
        return "";
      },
      event: async (ev, cb) => { events.push(ev); if (cb) cb({ getBody: () => "+OK" }); return true; },
    },
  };
  const stub = () => new Proxy(function () {}, { get: (t, k) => (k === "then" ? undefined : stub()), apply: () => stub() });
  const required = [];
  const webpackRequire = (id) => {
    required.push(String(id));
    if (String(id) === "653") return { connect: async () => nc, JSONCodec: () => codec };
    if (String(id) === "122") return eslModule;
    return stub();
  };
  const nodeRequire = (name) => (name === "./mcm-monitor.cjs" ? require(MONITOR) : require(name));
  // eslint-disable-next-line no-new-func
  const factory = new Function("require", "return (" + src + ")")(nodeRequire);
  const module = { exports: {} };
  factory.call(undefined, module, module.exports, webpackRequire);
  return { NatsController: module.exports.NatsController, subs, events, codec, required };
}

const settle = async (cond) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

test("original bundle: callcenter.monitor is NOT subscribed (the bug)", { skip: !ORIGINAL }, async () => {
  const log = console.log; console.log = () => {};
  try {
    const b = boot(ORIGINAL);
    b.NatsController.init();
    await settle(() => b.subs["cacheevents"]);
    assert.ok(b.subs["callfsevents"], "callfsevents subscribed");
    assert.ok(b.subs["callcenter.park.lots"], "park lots subscribed");
    assert.equal(b.subs["callcenter.monitor"], undefined);
  } finally {
    console.log = log;
  }
});

test("patched bundle: init() subscribes callcenter.monitor and answers through the real wiring", async () => {
  const log = console.log, warn = console.warn;
  const lines = [];
  console.log = (...a) => lines.push(a.join(" ")); console.warn = (...a) => lines.push(a.join(" "));
  try {
    const b = boot(PATCHED);
    b.NatsController.init();
    await settle(() => b.subs["callcenter.monitor"] && b.subs["cacheevents"]);
    assert.equal((b.subs["callcenter.monitor"] || []).length, 1, "one callcenter.monitor subscription");
    for (const s of ["callfsevents", "callcenter.park.lots", "cacheevents", "transcript.request", "campaign-system-events-response"]) {
      assert.equal((b.subs[s] || []).length, 1, s + " still subscribed once");
    }
    assert.ok(lines.some((l) => l.includes("[MCM_MONITOR_RESTORE_V1] answering callcenter.monitor")), "startup line logged");
    assert.ok(!lines.some((l) => l.includes("monitor responder not registered")), lines.join("\n"));
    const reply = await new Promise((resolve) => {
      b.subs["callcenter.monitor"][0].push({
        data: b.codec.encode({ code: "*86", call_uuid: CUST, agent_extension: "1000", domain: A, supervisor_extension: "2000", type: "call-monitor" }),
        respond: (buf) => resolve(b.codec.decode(buf)),
      });
    });
    assert.equal(reply.response.ok, true, JSON.stringify(reply));
    assert.equal(reply.response.target_uuid, AGENT);
    assert.equal(b.events.length, 1);
    assert.equal(b.events[0].fsServer, "fs-test", "ESL module reached through t(<esl id>)");
    assert.ok(b.events[0].arg.includes("eavesdrop_whisper_bleg=true"));
    assert.ok(b.events[0].arg.endsWith("user/2000_web@" + A + " &eavesdrop(" + AGENT + ")"));
    assert.ok(b.required.includes("122"));
  } finally {
    console.log = log; console.warn = warn;
  }
});

test("patched bundle: a missing mcm-monitor.cjs only logs a warning, the other subscriptions still run", async () => {
  const log = console.log, warn = console.warn;
  const lines = [];
  console.log = (...a) => lines.push(a.join(" ")); console.warn = (...a) => lines.push(a.join(" "));
  const saved = process.env.MCM_MONITOR_MODULE;
  try {
    const { src } = natsModuleSource(PATCHED);
    const subs = {};
    const nc = { subscribe: (s) => { const x = fakeSub(); (subs[s] = subs[s] || []).push(x); return x; }, publish() {}, closed: () => new Promise(() => {}) };
    const codec = { encode: (o) => Buffer.from(JSON.stringify(o)), decode: (x) => JSON.parse(String(x)) };
    const stub = () => new Proxy(function () {}, { get: (t, k) => (k === "then" ? undefined : stub()), apply: () => stub() });
    const wr = (id) => (String(id) === "653" ? { connect: async () => nc, JSONCodec: () => codec } : stub());
    const nodeRequire = (name) => { if (name === "./mcm-monitor.cjs") throw new Error("Cannot find module './mcm-monitor.cjs'"); return require(name); };
    const factory = new Function("require", "return (" + src + ")")(nodeRequire);
    const m = { exports: {} };
    factory.call(undefined, m, m.exports, wr);
    m.exports.NatsController.init();
    await settle(() => subs["campaign-system-events-response"]);
    assert.equal(subs["callcenter.monitor"], undefined);
    assert.equal((subs["cacheevents"] || []).length, 1);
    assert.equal((subs["campaign-system-events-response"] || []).length, 1);
    assert.ok(lines.some((l) => l.includes("monitor responder not registered")));
  } finally {
    console.log = log; console.warn = warn;
    process.env.MCM_MONITOR_MODULE = saved;
  }
});
