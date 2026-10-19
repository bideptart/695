"use strict";
/* MCM_MONITOR_RESTORE_V1 (socket part) - runs socket-api's real "call-monitor"
   handler, cut out of a copy of dist/src/index.js (webpack eval bundle), with
   a fake socket and a fake NATS publisher. Nothing real is contacted.
     MCM_SOCKET_ORIGINAL=<unpatched copy>  MCM_SOCKET_PATCHED=<patched copy>
     MCM_ACORN=<path to acorn>  node --test socket.test.cjs */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const acorn = require(process.env.MCM_ACORN || "/opt/esl-manager/node_modules/acorn");
const ORIGINAL = process.env.MCM_SOCKET_ORIGINAL;
const PATCHED = process.env.MCM_SOCKET_PATCHED;
const A = "1785851118409.mycountrymobile.com";
const CUST = "00000000-0000-4000-8000-000000000001";

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  if (visit(node) === false) return;
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c, visit));
    else if (v && typeof v.type === "string") walk(v, visit);
  }
}

function handlerSource(file) {
  const text = fs.readFileSync(file, "utf8");
  let moduleSrc = null;
  walk(acorn.parse(text, { ecmaVersion: "latest" }), (n) => {
    if (moduleSrc) return false;
    if (n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "eval" &&
        n.arguments[0] && typeof n.arguments[0].value === "string" && n.arguments[0].value.includes('socket.on("call-monitor"')) {
      moduleSrc = n.arguments[0].value;
      return false;
    }
    return true;
  });
  if (!moduleSrc) throw new Error("call-monitor handler not found in " + file);
  let handler = null;
  walk(acorn.parse(moduleSrc, { ecmaVersion: "latest", allowReturnOutsideFunction: true }), (n) => {
    if (handler) return false;
    if (n.type === "CallExpression" && n.callee.type === "MemberExpression" && n.callee.property.name === "on" &&
        n.arguments[0] && n.arguments[0].value === "call-monitor") {
      handler = moduleSrc.slice(n.arguments[1].start, n.arguments[1].end);
      return false;
    }
    return true;
  });
  return handler;
}

async function call(file, user, payload) {
  const src = handlerSource(file);
  const published = [];
  const NatsController_1 = {
    NatsController: {
      publishEvent: async (subject, data) => { published.push({ subject, data: JSON.parse(JSON.stringify(data)) }); return { ok: true, mode: "whisper" }; },
    },
  };
  const quiet = { log() {}, warn() {}, error() {} };
  const handler = new Function("socket", "NatsController_1", "console", "return (" + src + ")")({ user }, NatsController_1, quiet);
  let reply;
  await handler({ data: payload }, (r) => { reply = r; });
  return { published, reply };
}

const browser = { code: "*86", call_uuid: CUST, agent_extension: "1000", domain: "evil.example.com", supervisor_extension: "9999", endpoint: "user/9999@evil", fsServer: "x" };

for (const [label, file] of [["original", ORIGINAL], ["patched", PATCHED]]) {
  test(label + ": token values win; call_uuid, agent_extension and code pass through to callcenter.monitor", { skip: !file }, async () => {
    const { published, reply } = await call(file, { domain: A, extension: "2000", uuid: "u-1" }, browser);
    assert.equal(published.length, 1);
    assert.equal(published[0].subject, "callcenter.monitor");
    const d = published[0].data;
    assert.equal(d.domain, A);
    assert.equal(d.supervisor_extension, "2000");
    assert.equal(d.call_uuid, CUST);
    assert.equal(d.agent_extension, "1000");
    assert.equal(d.code, "*86");
    assert.equal(d.type, "call-monitor");
    assert.equal(d.requested_by, "u-1");
    assert.equal(reply.ok, true);
    assert.equal(reply.status, 200);
  });
}

test("original: a token without an extension lets the browser choose the supervisor (the hole)", { skip: !ORIGINAL }, async () => {
  const { published } = await call(ORIGINAL, { domain: A, uuid: "u-1" }, browser);
  assert.equal(published[0].data.supervisor_extension, "9999");
  const noDomain = await call(ORIGINAL, { extension: "2000", uuid: "u-1" }, browser);
  assert.equal(noDomain.published[0].data.domain, "evil.example.com");
});

test("patched: a token without domain or extension is refused and nothing is published", { skip: !PATCHED }, async () => {
  for (const user of [{ domain: A, uuid: "u-1" }, { extension: "2000", uuid: "u-1" }, { type: "transcribe" }, {}]) {
    const { published, reply } = await call(PATCHED, user, browser);
    assert.equal(published.length, 0, JSON.stringify(user));
    assert.equal(reply.ok, false);
    assert.equal(reply.status, 422);
  }
});

test("patched: endpoint and fsServer from the browser are dropped", { skip: !PATCHED }, async () => {
  const { published } = await call(PATCHED, { domain: A, extension: "2000", uuid: "u-1" }, browser);
  assert.equal(published[0].data.endpoint, undefined);
  assert.equal(published[0].data.fsServer, undefined);
});
