#!/usr/bin/env node
/* Unit tests for LegIndex.ts (pure parts and the index itself).

     node legindex.test.cjs <LegIndex.ts> <typescript module dir>

   The TypeScript file is transpiled in memory (no type check: the build's
   own webpack run does the same) and loaded as a CommonJS module. Leg
   variables below copy the SHAPE of real 695 CDRs (15 Oct 2026); every value
   is made up. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const Module = require("module");
const path = require("path");

const [source, tsDir] = process.argv.slice(2);
if (!source || !tsDir) {
  console.error("usage: legindex.test.cjs <LegIndex.ts> <typescript dir>");
  process.exit(2);
}
const ts = require(tsDir);
const js = ts.transpileModule(fs.readFileSync(source, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 },
}).outputText;
const mod = new Module(source);
mod.filename = source;
mod.paths = [];
mod._compile(js, source);
const L = mod.exports;

let passed = 0;
const failures = [];
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`ok   ${name}`);
    })
    .catch((err) => {
      failures.push(name);
      console.log(`FAIL ${name}: ${err.message}`);
    });
}

(async () => {
  await test("one suffix normaliser: _web, _hw, _pN, nothing else", () => {
    assert.strictEqual(L.stripUserSuffix("1000_web"), "1000");
    assert.strictEqual(L.stripUserSuffix(" 1000_hw "), "1000");
    assert.strictEqual(L.stripUserSuffix("1000_p12"), "1000");
    assert.strictEqual(L.stripUserSuffix("1000_px"), "1000_px");
    assert.strictEqual(L.stripUserSuffix("web_1000"), "web_1000");
    assert.strictEqual(L.stripUserSuffix(null), "");
  });

  await test("userPart / hostPart read every spelling the switch uses", () => {
    assert.strictEqual(L.userPart("sofia/internal/1000@t1.example.test"), "1000");
    assert.strictEqual(L.userPart("5806_web%40t1.example.test"), "5806");
    assert.strictEqual(L.userPart("sip:1000_p2@t1.example.test"), "1000");
    assert.strictEqual(L.hostPart("1000_web%40t1.example.test"), "t1.example.test");
    assert.strictEqual(L.hostPart("1000"), "");
  });

  await test("tenant compare: case, :port and trailing dot do not matter", () => {
    assert.strictEqual(L.normalizeDomain("T1.Example.TEST.:5060"), "t1.example.test");
    assert.strictEqual(L.normalizeDomain("t1.example.test:5060"), "t1.example.test");
    assert.strictEqual(L.normalizeDomain(" t1.example.test. "), "t1.example.test");
    assert.notStrictEqual(L.normalizeDomain("t1.example.test"), L.normalizeDomain("t2.example.test"));
  });

  await test("side test: /<ext>(_web|_hw|_pN)?@ and nothing longer", () => {
    assert.ok(L.isOwnersChannel("sofia/internal/1000@t1.example.test", "1000"));
    assert.ok(L.isOwnersChannel("sofia/internal/1000_web@t1.example.test", "1000"));
    assert.ok(L.isOwnersChannel("sofia/internal/1000_p3@198.51.100.7:5060", "1000_web"));
    assert.ok(L.isOwnersChannel("sofia/internal/1000%40t1.example.test", "1000"));
    assert.ok(!L.isOwnersChannel("sofia/internal/10000@t1.example.test", "1000"));
    assert.ok(!L.isOwnersChannel("sofia/internal/21000@t1.example.test", "1000"));
    assert.ok(!L.isOwnersChannel("sofia/internal/1000@t1.example.test", ""));
    assert.ok(L.isBrowserChannel("sofia/internal/q1w2@q1w2.invalid"));
    assert.ok(!L.isBrowserChannel("sofia/internal/1000@t1.example.test"));
  });

  await test("own identity: browser leg the phone opened = its From user", () => {
    const id = L.ownIdentity({ direction: "inbound", channel_name: "sofia/internal/1000%40t1.example.test",
      sip_from_user: "1000", presence_id: "1000%40t1.example.test" });
    assert.deepStrictEqual(id, { user: "1000", from: "sip_from_user" });
  });

  await test("own identity: caller's leg that carries the CALLEE's dialed_user is still the caller's", () => {
    const id = L.ownIdentity({ direction: "inbound", channel_name: "sofia/internal/1000@t1.example.test",
      sip_from_user: "1000", dialed_user: "5806_web", presence_id: "5806_web@t1.example.test" });
    assert.strictEqual(id.user, "1000");
  });

  await test("own identity: leg towards the browser = dialed user, never sip_from_user (the caller)", () => {
    const id = L.ownIdentity({ direction: "outbound", channel_name: "sofia/internal/mpz9%40mpz9.invalid",
      sip_from_user: "1000", dialed_user: "5806_web", presence_id: "5806_web%40t1.example.test" });
    assert.deepStrictEqual(id, { user: "5806", from: "dialed_user" });
    const none = L.ownIdentity({ direction: "outbound", channel_name: "sofia/internal/mpz9@mpz9.invalid", sip_from_user: "1000" });
    assert.strictEqual(none.user, "");
  });

  await test("own identity: queue / campaign leg to the browser = its agent", () => {
    const id = L.ownIdentity({ direction: "outbound", channel_name: "sofia/internal/o2yy%40o2yy.invalid",
      sip_from_user: "%2B15550100004", cc_agent: "8706", agent_extension: "8706" });
    assert.deepStrictEqual(id, { user: "8706", from: "cc_agent" });
  });

  await test("own identity: the CUSTOMER's leg naming an agent is nobody's (not user-facing)", () => {
    const id = L.ownIdentity({ direction: "outbound", channel_name: "sofia/external/+15550100004@gw.example.test",
      agent_extension: "1000", cc_agent: "1000" });
    assert.strictEqual(id.user, "");
  });

  await test("ring-back plan after a restart", () => {
    const t = { timeout: 120, retry: 60, ring: 25, attempts: 4, lastResort: 430 };
    assert.deepStrictEqual(L.returnPlan(0, t), { attempt: 1, delay: 120 });
    assert.deepStrictEqual(L.returnPlan(60, t), { attempt: 1, delay: 60 });
    assert.deepStrictEqual(L.returnPlan(120, t), { attempt: 1, delay: 5 });
    assert.deepStrictEqual(L.returnPlan(210, t), { attempt: 2, delay: 5 });
    assert.deepStrictEqual(L.returnPlan(380, t), { attempt: 4, delay: 5 });
    assert.deepStrictEqual(L.returnPlan(400, t), { attempt: 4, delay: 5 }); // 30 s left: one ring still fits
    assert.strictEqual(L.returnPlan(410, t), null); // last resort in 20 s: leave it to the switch
    assert.strictEqual(L.returnPlan(470, t), null);
    assert.deepStrictEqual(L.returnPlan(-5, t), { attempt: 1, delay: 120 });
    assert.deepStrictEqual(L.returnPlan(NaN, t), { attempt: 1, delay: 120 });
  });

  await test("valet_info: every lot, both tag shapes", () => {
    const xml = `<lots>
  <lot name="park-t1.example.test">
    <extension uuid="u1">71</extension>
    <extension name="73" uuid="u3"/>
  </lot>
  <lot name="park-t2.example.test"><extension uuid="u9">71</extension></lot>
  <lot name="empty"></lot>
</lots>`;
    assert.deepStrictEqual(L.parseValetLots(xml), [
      { lot: "park-t1.example.test", slot: "71", uuid: "u1" },
      { lot: "park-t1.example.test", slot: "73", uuid: "u3" },
      { lot: "park-t2.example.test", slot: "71", uuid: "u9" },
    ]);
    assert.deepStrictEqual(L.parseValetLots(""), []);
  });

  const ev = (type, h) => ({ type, getHeader: (n) => h[n] });
  await test("index: Call-ID from a later event; X-cid shared; loopback Call-ID ignored; DESTROY removes", () => {
    const I = L.LegIndex;
    I.observe(ev("CHANNEL_CREATE", { "Unique-ID": "agent", "Channel-Name": "sofia/internal/z9@z9.invalid", "variable_sip_h_X-cid": "CID" }));
    I.observe(ev("CHANNEL_CREATE", { "Unique-ID": "cust", "Channel-Name": "sofia/external/+1555@gw", variable_sip_call_id: "CID@gw", "variable_sip_h_X-cid": "CID" }));
    I.observe(ev("CHANNEL_CALLSTATE", { "Unique-ID": "agent", "Channel-Name": "sofia/internal/z9@z9.invalid", variable_sip_call_id: "own-agent" }));
    I.observe(ev("CHANNEL_CREATE", { "Unique-ID": "loop", "Channel-Name": "loopback/1000-a", variable_sip_call_id: "own-agent" }));
    assert.deepStrictEqual(I.candidates("own-agent", "1000"), [{ uuid: "agent", via: "index:call-id+.invalid" }]);
    // the customer's own Call-ID equals the X-cid: it fails the side test and is never offered
    assert.deepStrictEqual(I.candidates("CID", "1000"), [{ uuid: "agent", via: "index:x-cid+.invalid" }]);
    I.observe(ev("CHANNEL_CALLSTATE", { "Unique-ID": "agent", "Channel-Call-State": "HANGUP", variable_sip_call_id: "other" }));
    assert.deepStrictEqual(I.candidates("own-agent", "1000").map((c) => c.uuid), ["agent"]);
    I.observe(ev("CHANNEL_DESTROY", { "Unique-ID": "agent" }));
    assert.deepStrictEqual(I.candidates("own-agent", "1000"), []);
    assert.deepStrictEqual(I.candidates("CID", "1000"), []);
    I.observe(ev("CHANNEL_DESTROY", { "Unique-ID": "cust" }));
    I.observe(ev("CHANNEL_DESTROY", { "Unique-ID": "loop" }));
  });

  await test("index rebuild: reads the switch, drops what is gone, keeps the index if the switch is silent", async () => {
    const I = L.LegIndex;
    I.remember("gone", "old-call", "", "sofia/internal/1000@t1.example.test", Date.now() - 60000);
    const vars = { a: { sip_call_id: "callid-a", "sip_h_X-cid": "_undef_" }, b: { sip_call_id: "-ERR No such channel!" } };
    const api = async (cmd, arg) => {
      if (cmd === "show") return JSON.stringify({ row_count: 2, rows: [
        { uuid: "a", name: "sofia/internal/1000@t1.example.test" }, { uuid: "b", name: "sofia/internal/x@x.invalid" }] });
      const [uuid, name] = String(arg).split(" ");
      return (vars[uuid] || {})[name] || "_undef_";
    };
    const r = await I.rebuild(api);
    assert.deepStrictEqual(r, { legs: 2, callIds: 1 });
    assert.deepStrictEqual(I.candidates("callid-a", "1000"), [{ uuid: "a", via: "index:call-id+owner" }]);
    assert.deepStrictEqual(I.candidates("old-call", "1000"), []);
    assert.strictEqual(await I.rebuild(async () => ""), null);
    assert.deepStrictEqual(I.candidates("callid-a", "1000").length, 1);
    assert.strictEqual(await I.refreshIfStale(api, 60000), false); // just rebuilt
  });

  console.log(`${passed}/${passed + failures.length} passed`);
  process.exit(failures.length ? 1 : 0);
})();
