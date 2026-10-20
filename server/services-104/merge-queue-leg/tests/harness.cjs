// Loads the CallController webpack module (id 179) out of an esl-manager
// bundle (lib/index.js or a patched copy) with every dependency faked, so the
// real merge code can be driven: ESL events in, add-call-conf in, and the
// switch commands it sends come out. Nothing connects anywhere.
"use strict";
const fs = require("fs");

function deepStub(name) {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, k) {
      if (k === "then") return undefined;
      if (k === Symbol.toPrimitive) return () => "";
      if (k === "toString" || k === "valueOf") return () => "";
      if (k === "__esModule") return true;
      return deepStub(`${name}.${String(k)}`);
    },
    apply() { return deepStub(`${name}()`); },
    construct() { return deepStub(`new ${name}`); },
  });
}

function withFallback(obj, name) {
  return new Proxy(obj, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "then") return undefined;
      return deepStub(`${name}.${String(k)}`);
    },
  });
}

function extractModule(bundlePath) {
  const acorn = require(process.env.MCM_ACORN || "/opt/esl-manager/node_modules/acorn");
  const s = fs.readFileSync(bundlePath, "utf8");
  const ast = acorn.parse(s, { ecmaVersion: "latest" });
  let found = null;
  const walk = (node) => {
    if (found || !node || typeof node.type !== "string") return;
    if (node.type === "Property" && node.key && (node.key.value === 179 || node.key.name === "179") &&
        node.value && /Function/.test(node.value.type)) {
      found = node.value;
      return;
    }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object" && typeof v.type === "string") walk(v);
    }
  };
  walk(ast);
  if (!found) throw new Error("module 179 not found in " + bundlePath);
  return "(" + s.slice(found.start, found.end) + ")";
}

/**
 * fakeSwitch: { vars: {uuid: {var: value}}, channels: [{uuid,name,presence_id}] }
 * state: { bridgeCalls: [...], conferenceMembers: [...] }
 */
function load(bundlePath, { state, fakeSwitch, quiet = true }) {
  const sent = [];
  const apiCalls = [];
  const logs = [];
  const ESLController = {
    api: async (cmd, arg = "") => {
      apiCalls.push(`${cmd} ${arg}`.trim());
      if (cmd === "uuid_getvar") {
        const [uuid, k] = String(arg).split(/\s+/);
        const v = ((fakeSwitch.vars || {})[uuid] || {})[k];
        return v == null ? "_undef_" : String(v);
      }
      if (cmd === "show" && /^channels as json/.test(arg)) {
        const rows = fakeSwitch.channels || [];
        return JSON.stringify(rows.length ? { row_count: rows.length, rows } : { row_count: 0 });
      }
      if (cmd === "uuid_transfer" || cmd === "uuid_setvar" || cmd === "uuid_kill") {
        sent.push(`${cmd} ${arg}`);
        return "+OK";
      }
      return "";
    },
    event: (ev, cb) => {
      sent.push(`${ev.command} ${ev.arg}`);
      if (typeof cb === "function") cb({ getBody: () => "+OK" });
      return true;
    },
    execute: () => {},
  };
  const deps = {
    96: withFallback({
      store: { getState: () => state, dispatch: () => {}, subscribe: () => () => {} },
      addConf: (p) => ({ type: "addConf", payload: p }),
    }, "store"),
    122: withFallback({ ESLController, fsServer: "fs-test" }, "esl"),
    807: withFallback({ NatsController: withFallback({ publishEvent: () => {} }, "nats") }, "natsmod"),
  };
  const req = (id) => deps[id] || deepStub(`mod${id}`);
  const src = extractModule(bundlePath);
  const origLog = console.log, origWarn = console.warn, origErr = console.error;
  const capture = (...a) => { logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  const mute = () => { console.log = capture; console.warn = capture; console.error = capture; };
  const unmute = () => { console.log = origLog; console.warn = origWarn; console.error = origErr; };
  const exportsObj = {};
  // console stays captured for the life of the test process: the merge code
  // keeps logging after addCallToConf returns (it does not await q).
  if (quiet) mute();
  // eslint-disable-next-line no-eval
  (0, eval)(src).call(exportsObj, { exports: exportsObj }, exportsObj, req);
  const CC = exportsObj.CallController;
  if (!CC) throw new Error("CallController was not exported by module 179");
  const run = async (fn) => fn();
  return {
    CC,
    sent,
    apiCalls,
    logs,
    event: (type, headers) =>
      run(async () => {
        const e = { type, headers: Object.entries(Object.assign({ "Event-Name": type }, headers)).map(([name, value]) => ({ name, value })) };
        try { await CC.eslEvent(e); } catch (err) { logs.push(`eslEvent(${type}) threw: ${err && err.message}`); }
      }),
    merge: (payload) => run(() => CC.addCallToConf(payload)),
    waitFor: async (cond, ms = 5000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (cond()) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      return cond();
    },
    restoreConsole: unmute,
  };
}

module.exports = { load, extractModule };
