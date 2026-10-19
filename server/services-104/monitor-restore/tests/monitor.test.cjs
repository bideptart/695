"use strict";
/* MCM_MONITOR_RESTORE_V1 - unit tests for mcm-monitor.cjs with a fake switch
   (ESL) and a fake NATS connection. Nothing real is contacted.
   MCM_MONITOR_MODULE=<path to mcm-monitor.cjs> node --test monitor.test.cjs */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const mod = require(process.env.MCM_MONITOR_MODULE || path.join(__dirname, "..", "mcm-monitor.cjs"));

const A = "1785851118409.mycountrymobile.com";
const B = "1757576519531.mycountrymobile.com";
const U = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

const CUST = U(1), AGENT = U(2);                 // tenant A campaign call, browser agent
const CUST_B = U(3), AGENT_B = U(4);             // tenant B call
const CUST2 = U(5), AGENT2 = U(6);               // tenant A, not yet sharing call_uuid
const HELD_AGENT = U(7), HELD_CUST = U(8);       // tenant A, agent 1003 on hold
const LONE = U(9);                               // tenant A carrier leg, no partner
const LONE_NOPROOF = U(10);                      // carrier leg, no X-Domain
const SPOOF_AGENT = U(11), SPOOF_CUST = U(12);   // presence says A, X-Domain says B
const SUP_CALL = U(13), SUP_PEER = U(14);        // supervisor 2000's own call

function baseChannels() {
  return [
    { uuid: CUST, call_uuid: CUST, name: "sofia/internal/15551234567@38.147.130.91", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "" },
    { uuid: AGENT, call_uuid: CUST, name: "sofia/internal/6u3tr29a72@6u3tr29a72.invalid", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "1000_web@" + A },
    { uuid: CUST_B, call_uuid: CUST_B, name: "sofia/internal/15550000000@38.147.130.91", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "" },
    { uuid: AGENT_B, call_uuid: CUST_B, name: "sofia/internal/abc@abc.invalid", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "1001_web@" + B },
    { uuid: CUST2, call_uuid: CUST2, name: "sofia/internal/15557654321@38.147.130.91", callstate: "ACTIVE", state: "CS_EXECUTE", presence_id: "" },
    { uuid: AGENT2, call_uuid: AGENT2, name: "sofia/internal/qq@qq.invalid", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "" },
    { uuid: HELD_AGENT, call_uuid: HELD_AGENT, name: "sofia/internal/1003@" + A, callstate: "HELD", state: "CS_EXCHANGE_MEDIA", presence_id: "1003@" + A },
    { uuid: HELD_CUST, call_uuid: HELD_AGENT, name: "sofia/internal/15559990000@38.147.130.91", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "" },
    { uuid: LONE, call_uuid: LONE, name: "sofia/internal/15551110000@38.147.130.91", callstate: "ACTIVE", state: "CS_EXECUTE", presence_id: "" },
    { uuid: LONE_NOPROOF, call_uuid: LONE_NOPROOF, name: "sofia/internal/15552220000@38.147.130.91", callstate: "ACTIVE", state: "CS_EXECUTE", presence_id: "" },
    { uuid: SPOOF_CUST, call_uuid: SPOOF_CUST, name: "sofia/internal/15553330000@38.147.130.91", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "" },
    { uuid: SPOOF_AGENT, call_uuid: SPOOF_CUST, name: "sofia/internal/zz@zz.invalid", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "1004_web@" + A },
    { uuid: SUP_CALL, call_uuid: SUP_CALL, name: "sofia/internal/2000@" + A, callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "2000@" + A },
    { uuid: SUP_PEER, call_uuid: SUP_CALL, name: "sofia/internal/15554440000@38.147.130.91", callstate: "ACTIVE", state: "CS_EXCHANGE_MEDIA", presence_id: "" },
  ];
}

function baseVars() {
  return {
    [CUST + " sip_h_X-Domain"]: A,
    [CUST_B + " sip_h_X-Domain"]: B,
    [AGENT_B + " sip_h_X-Domain"]: B,
    [CUST2 + " sip_h_X-Domain"]: A,
    [CUST2 + " bridge_uuid"]: AGENT2,
    [AGENT2 + " dialed_user"]: "1002_web",
    [AGENT2 + " dialed_domain"]: A,
    [HELD_CUST + " sip_h_X-Domain"]: A,
    [LONE + " sip_h_X-Domain"]: A,
    [SPOOF_AGENT + " sip_h_X-Domain"]: B,
  };
}

const REGS = {
  rows: [
    { reg_user: "2000_web", realm: A },
    { reg_user: "2000_p1", realm: A },
    { reg_user: "2000_web", realm: A },
    { reg_user: "20000_web", realm: A },
    { reg_user: "2000_web", realm: B },
    { reg_user: "2000;evil", realm: A },
  ],
};

function fakeSwitch(opts = {}) {
  const channels = opts.channels || baseChannels();
  const vars = Object.assign(baseVars(), opts.vars || {});
  const calls = { api: [], events: [] };
  const ESLController = {
    api: async (cmd, arg, fs) => {
      calls.api.push({ cmd, arg, fs });
      if (opts.hang) return new Promise(() => {});
      if (cmd === "show channels as json") return JSON.stringify({ row_count: channels.length, rows: channels });
      if (cmd === "show registrations as json") return JSON.stringify(opts.regs || REGS);
      if (cmd === "uuid_getvar") return vars[arg] !== undefined ? vars[arg] : "_undef_";
      return "-ERR unknown";
    },
    event: async (ev, cb) => {
      calls.events.push(ev);
      if (opts.notConnected) return false;
      if (cb) cb({ getBody: () => "+OK " + U(99) });
      return true;
    },
  };
  return { esl: { ESLController, fsServer: "fs1" }, calls };
}

const req = (extra) => Object.assign({ domain: A, supervisor_extension: "2000", requested_by: "user-1" }, extra);
const quiet = () => {
  const log = console.log, warn = console.warn;
  console.log = () => {}; console.warn = () => {};
  return () => { console.log = log; console.warn = warn; };
};
async function run(request, opts) {
  const sw = fakeSwitch(opts);
  const restore = quiet();
  try {
    const result = await mod.monitorCall(request, () => sw.esl);
    return { result, calls: sw.calls, arg: sw.calls.events[0] && sw.calls.events[0].arg };
  } finally {
    restore();
  }
}
const varsOf = (arg) => {
  const inside = arg.slice(1, arg.indexOf("}"));
  return Object.fromEntries(inside.split(",").map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)]));
};

test("marker and codes", () => {
  assert.equal(mod.MARK, "MCM_MONITOR_RESTORE_V1");
  assert.equal(mod.resolveMonitorMode("*87"), "listen");
  assert.equal(mod.resolveMonitorMode("*86"), "whisper");
  assert.equal(mod.resolveMonitorMode("*88"), "barge");
  assert.equal(mod.resolveMonitorMode("*89"), "takeover");
  assert.equal(mod.resolveMonitorMode("join"), "barge");
  assert.equal(mod.resolveMonitorMode("intercept"), "takeover");
  assert.equal(mod.resolveMonitorMode("*87" + U(1)), "listen");
  assert.equal(mod.resolveMonitorMode("*85"), null);
  assert.equal(mod.resolveMonitorMode(""), null);
});

test("eavesdrop variables: whisper = MUX_WRITE only (agent hears), barge = both", () => {
  // mod_dptools 1.10.12: whisper_aleg -> 0x1 (mixed into what the target SENDS),
  // whisper_bleg -> 0x2 (mixed into what the target's phone PLAYS).
  assert.deepEqual(mod.MONITOR_MODE_VARS.listen, { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "false", eavesdrop_whisper_bleg: "false" });
  assert.deepEqual(mod.MONITOR_MODE_VARS.whisper, { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "false", eavesdrop_whisper_bleg: "true" });
  assert.deepEqual(mod.MONITOR_MODE_VARS.barge, { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "true", eavesdrop_whisper_bleg: "true" });
});

test("channel parsing: browser leg named by presence_id, carrier leg not a tenant", () => {
  const list = mod.parseShowChannels(JSON.stringify({ rows: baseChannels() }));
  const agent = list.find((c) => c.uuid === AGENT);
  assert.equal(agent.extension, "1000");
  assert.equal(agent.domain, A);
  assert.equal(agent.source, "presence");
  const cust = list.find((c) => c.uuid === CUST);
  assert.equal(cust.extension, "");
  assert.equal(cust.domain, "");
  assert.equal(list.find((c) => c.uuid === HELD_AGENT).source, "name");
  assert.deepEqual(mod.parseShowChannels("-ERR no reply"), []);
  assert.deepEqual(mod.parseShowChannels("{\"row_count\":0}"), []);
  assert.deepEqual(mod.parseShowChannels("not json"), []);
});

test("supervisor devices: only this extension in this realm, deduped, safe names", () => {
  assert.deepEqual(mod.supervisorDevices(JSON.stringify(REGS), "2000", A), ["user/2000_web@" + A, "user/2000_p1@" + A]);
  assert.deepEqual(mod.supervisorDevices("", "2000", A), []);
});

test("listen on the customer's leg (what the campaign board sends) eavesdrops the agent's leg", async () => {
  const { result, arg, calls } = await run(req({ code: "*87", call_uuid: CUST }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.mode, "listen");
  assert.equal(result.target_uuid, AGENT);
  assert.equal(result.agent_extension, "1000");
  assert.equal(result.via_uuid, CUST);
  assert.equal(result.devices, 2);
  assert.ok(arg.endsWith("}user/2000_web@" + A + ",user/2000_p1@" + A + " &eavesdrop(" + AGENT + ")"), arg);
  const v = varsOf(arg);
  assert.equal(v.eavesdrop_whisper_aleg, "false");
  assert.equal(v.eavesdrop_whisper_bleg, "false");
  assert.equal(v.eavesdrop_enable_dtmf, "false");
  assert.equal(v["sip_h_X-Domain"], A);
  assert.equal(v.origination_caller_id_number, "1000");
  assert.equal(calls.events[0].command, "originate");
  assert.equal(calls.events[0].fsServer, "fs1");
  assert.ok(calls.api.every((c) => c.fs === "fs1"));
});

test("whisper with call_uuid + agent_extension: agent hears, customer does not", async () => {
  const { result, arg } = await run(req({ code: "*86", call_uuid: CUST, agent_extension: "1000" }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.mode, "whisper");
  assert.equal(result.code, "*86");
  assert.equal(result.target_uuid, AGENT);
  const v = varsOf(arg);
  assert.equal(v.eavesdrop_whisper_aleg, "false");
  assert.equal(v.eavesdrop_whisper_bleg, "true");
  assert.ok(arg.endsWith(" &eavesdrop(" + AGENT + ")"));
});

test("barge / join: all three hear each other", async () => {
  for (const code of ["*88", "join", "barge"]) {
    const { result, arg } = await run(req({ code, call_uuid: CUST, agent_extension: "1000" }));
    assert.equal(result.ok, true, result.error);
    assert.equal(result.mode, "barge");
    const v = varsOf(arg);
    assert.equal(v.eavesdrop_whisper_aleg, "true");
    assert.equal(v.eavesdrop_whisper_bleg, "true");
  }
});

test("takeover: supervisor bridged to the customer, agent dropped", async () => {
  const { result, arg } = await run(req({ code: "*89", call_uuid: CUST, agent_extension: "1000" }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.mode, "takeover");
  assert.ok(arg.endsWith(" &intercept(-bleg " + AGENT + ")"), arg);
  assert.ok(!/eavesdrop_whisper/.test(arg));
});

test("the agent's leg named directly works too (monitoring pages)", async () => {
  const { result } = await run(req({ mode: "whisper", call_uuid: AGENT }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.target_uuid, AGENT);
  assert.equal(result.via_uuid, "");
});

test("another company's call is refused and nothing is dialled", async () => {
  for (const extra of [{ call_uuid: CUST_B }, { call_uuid: AGENT_B }, { agent_extension: "1001" }, { call_uuid: CUST_B, agent_extension: "1001" }]) {
    for (const code of ["*87", "*86", "*88", "*89"]) {
      const { result, calls } = await run(req(Object.assign({ code }, extra)));
      assert.equal(result.ok, false, JSON.stringify(extra) + code);
      assert.equal(calls.events.length, 0);
    }
  }
});

test("a leg whose X-Domain names another tenant is refused even if presence says ours", async () => {
  const { result, calls } = await run(req({ code: "*86", call_uuid: SPOOF_CUST, agent_extension: "1004" }));
  assert.equal(result.ok, false);
  assert.equal(result.error, "target call not found in your company");
  assert.equal(calls.events.length, 0);
});

test("agent_extension that is not on the named call is refused", async () => {
  const { result, calls } = await run(req({ code: "*86", call_uuid: CUST, agent_extension: "1005" }));
  assert.equal(result.ok, false);
  assert.equal(result.error, "that agent is not on this call");
  assert.equal(calls.events.length, 0);
});

test("partner found through bridge_uuid and named through dialed_user/dialed_domain", async () => {
  const { result, arg } = await run(req({ code: "*86", call_uuid: CUST2 }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.target_uuid, AGENT2);
  assert.equal(result.agent_extension, "1002");
  assert.ok(arg.endsWith(" &eavesdrop(" + AGENT2 + ")"));
});

test("agent_extension alone finds the agent's live leg", async () => {
  const { result } = await run(req({ code: "*88", agent_extension: "1000" }));
  assert.equal(result.ok, true, result.error);
  assert.equal(result.target_uuid, AGENT);
  const r2 = await run(req({ code: "*86", agent_extension: "1002" }));
  assert.equal(r2.result.ok, true, r2.result.error);
  assert.equal(r2.result.target_uuid, AGENT2);
  const r3 = await run(req({ code: "*86", agent_extension: "1999" }));
  assert.equal(r3.result.ok, false);
  assert.equal(r3.result.error, "that agent is not on a call");
});

test("a supervisor cannot monitor their own call", async () => {
  for (const extra of [{ call_uuid: SUP_CALL }, { call_uuid: SUP_PEER }, { agent_extension: "2000" }]) {
    const { result, calls } = await run(req(Object.assign({ code: "*87" }, extra)));
    assert.equal(result.ok, false, JSON.stringify(extra));
    assert.equal(result.error, "you cannot monitor your own call");
    assert.equal(calls.events.length, 0);
  }
});

test("require_held: only a held agent leg can be taken", async () => {
  const ok = await run(req({ mode: "takeover", call_uuid: HELD_AGENT, require_held: true }));
  assert.equal(ok.result.ok, true, ok.result.error);
  assert.ok(ok.arg.endsWith(" &intercept(-bleg " + HELD_AGENT + ")"));
  const no = await run(req({ mode: "takeover", call_uuid: CUST, require_held: true }));
  assert.equal(no.result.ok, false);
  assert.equal(no.result.error, "that call is not on hold");
  assert.equal(no.calls.events.length, 0);
});

test("no agent side: listen falls back to the tenant-proven leg; whisper/barge/takeover refuse", async () => {
  const l = await run(req({ code: "*87", call_uuid: LONE }));
  assert.equal(l.result.ok, true, l.result.error);
  assert.equal(l.result.target_uuid, LONE);
  for (const code of ["*86", "*88", "*89"]) {
    const r = await run(req({ code, call_uuid: LONE }));
    assert.equal(r.result.ok, false);
    assert.match(r.result.error, /agent's side/);
    assert.equal(r.calls.events.length, 0);
  }
  const np = await run(req({ code: "*87", call_uuid: LONE_NOPROOF }));
  assert.equal(np.result.ok, false, "a leg with no tenant proof is refused");
  assert.equal(np.calls.events.length, 0);
});

test("input validation and injection attempts never reach the switch", async () => {
  const bad = [
    [{ code: "*85", call_uuid: CUST }, /mode must be/],
    [{ code: "*87", call_uuid: CUST, domain: "" }, /domain is required/],
    [{ code: "*87", call_uuid: CUST, domain: "38.147.130.91" }, /domain is required/],
    [{ code: "*87", call_uuid: CUST, supervisor_extension: "" }, /supervisor extension/],
    [{ code: "*87", call_uuid: CUST, supervisor_extension: "2000 &hangup" }, /supervisor extension/],
    [{ code: "*87", call_uuid: "not-a-uuid" }, /malformed/],
    [{ code: "*87", call_uuid: CUST + " &bridge(user/1@x)" }, /malformed/],
    [{ code: "*86", call_uuid: CUST, agent_extension: "1000,evil" }, /agent extension is malformed/],
    [{ code: "*87" }, /target uuid or agent extension is required/],
    [{ code: "*87", call_uuid: U(77) }, /not found in your company/],
  ];
  for (const [extra, re] of bad) {
    const { result, calls } = await run(req(extra));
    assert.equal(result.ok, false, JSON.stringify(extra));
    assert.match(result.error, re, JSON.stringify(extra));
    assert.equal(calls.events.length, 0);
    assert.equal(result.marker, "MCM_MONITOR_RESTORE_V1");
  }
});

test("caller-supplied endpoint and fsServer are ignored", async () => {
  const { result, arg, calls } = await run(req({ code: "*87", call_uuid: CUST, endpoint: "user/1000_web@" + A, fsServer: "other" }));
  assert.equal(result.ok, true, result.error);
  assert.ok(!arg.includes("user/1000_web@"), arg);
  assert.equal(calls.events[0].fsServer, "fs1");
  assert.ok(calls.api.every((c) => c.fs === "fs1"));
});

test("no registered device: falls back to the web phone", async () => {
  const { result, arg } = await run(req({ code: "*87", call_uuid: CUST }), { regs: { rows: [] } });
  assert.equal(result.ok, true, result.error);
  assert.ok(arg.includes("}user/2000_web@" + A + " &eavesdrop("), arg);
});

test("switch not connected / no channels / hung ESL are reported, not thrown", async () => {
  const nc = await run(req({ code: "*87", call_uuid: CUST }), { notConnected: true });
  assert.equal(nc.result.ok, false);
  assert.match(nc.result.error, /not connected/);
  const empty = await run(req({ code: "*87", call_uuid: CUST }), { channels: [] });
  assert.equal(empty.result.error, "no live calls on the switch");
  process.env.MCM_MONITOR_API_TIMEOUT_MS = "50";
  try {
    const t0 = Date.now();
    const hung = await run(req({ code: "*87", call_uuid: CUST }), { hang: true });
    assert.equal(hung.result.ok, false);
    assert.ok(Date.now() - t0 < 2000);
  } finally {
    delete process.env.MCM_MONITOR_API_TIMEOUT_MS;
  }
  const none = await mod.monitorCall(req({ code: "*87", call_uuid: CUST }), () => null);
  assert.equal(none.ok, false);
});

/* ── NATS wiring ───────────────────────────────────────────────────────── */
function fakeSub() {
  const queue = [];
  let wake = null;
  return {
    push(m) { queue.push(m); if (wake) { wake(); wake = null; } },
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
const codec = { encode: (o) => Buffer.from(JSON.stringify(o)), decode: (b) => JSON.parse(Buffer.from(b).toString()) };

test("register answers callcenter.monitor once per connection, {response:{...}}", async () => {
  const subs = {};
  const nc = { subscribe: (s) => (subs[s] = subs[s] || []).push(fakeSub()) && subs[s][subs[s].length - 1] };
  const sw = fakeSwitch();
  const restore = quiet();
  try {
    assert.equal(mod.register({ nc, codec, esl: () => sw.esl }), true);
    assert.equal(mod.register({ nc, codec, esl: () => sw.esl }), false);
    assert.equal(subs["callcenter.monitor"].length, 1);
    const replies = [];
    const done = new Promise((resolve) => {
      const respond = (buf) => { replies.push(codec.decode(buf)); if (replies.length === 2) resolve(); };
      subs["callcenter.monitor"][0].push({ data: codec.encode(req({ code: "*86", call_uuid: CUST, agent_extension: "1000" })), respond });
      subs["callcenter.monitor"][0].push({ data: Buffer.from("not json"), respond });
    });
    await done;
    const good = replies.find((r) => r.response.ok);
    const bad = replies.find((r) => !r.response.ok);
    assert.equal(good.response.target_uuid, AGENT);
    assert.equal(good.response.mode, "whisper");
    assert.ok(bad.response.error);
    assert.equal(sw.calls.events.length, 1);
  } finally {
    restore();
  }
  assert.throws(() => mod.register({}), /no NATS connection/);
});
