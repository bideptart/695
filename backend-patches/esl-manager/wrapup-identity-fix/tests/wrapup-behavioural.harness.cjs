#!/usr/bin/env node
// REAL behavioural harness for the wrap-up identity fix — reuses CA-B10's
// proven technique (../tenant-gate-hangup/tools/stub-esl.cjs's Module._load
// stubbing, and the same textual bootstrap-tail exposure of
// __webpack_require__/__webpack_modules__, applied here to a DIFFERENT anchor
// since this fix's own module is not the bootstrap module) rather than
// re-implementing a new harness scheme or hand-tracing the fix's correctness.
//
// Drives the ACTUAL patched (or unpatched, for the control) esl-manager
// bundle's real `CallCenterController.eslCallcenterQueueEvent()` — the real
// method containing the `agent-wrapup-required` switch case — with a
// synthetic raw ESL event shaped like the real one (headers array), through
// the bundle's own real getHeadersMap/getHeader/getMeaningfulAgentValue/
// buildNormalizedQueueBaseEvent/resolveDomain, all unmodified. Only two
// externals are stubbed: `fetch` (global, captured) so setAgentWrappingUp's
// real HTTP call is observed without hitting a real :9006, and the Node
// module loader for esl-manager's own npm deps (via CA-B10's stub-esl.cjs),
// so requiring the bundle doesn't bind port 5555 or connect to NATS/ESL.
//
// Usage:
//   node tests/wrapup-behavioural.harness.cjs <path to LIVE esl-manager index.js>
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const LIVE_FILE = process.argv[2];
if (!LIVE_FILE) {
  console.error("usage: node wrapup-behavioural.harness.cjs <live esl-manager index.js>");
  process.exit(2);
}
const HERE = __dirname;
const PATCHER = path.join(HERE, "..", "patch_wrapup_identity_fix.py");
const STUB = require(path.join(HERE, "..", "..", "tenant-gate-hangup", "tools", "stub-esl.cjs"));

function readText(p) { return fs.readFileSync(p, "utf8"); }
function writeText(p, s) { fs.writeFileSync(p, s, "utf8"); }

// Same exposure anchor CA-B10's harness uses — the bootstrap tail is common
// to both bundles (patched or not by either fix; the two edits are in a
// disjoint region, proven separately in README.md's order-independence test),
// so this is the identical, unmodified technique, not a new one.
function buildExposedBundle(sourceIndexJs, outPath) {
  const s = readText(sourceIndexJs);
  const old =
    'n={},t=function t(a){var r=n[a];if(void 0!==r)return r.exports;var i=n[a]={exports:{}};' +
    'return e[a].call(i.exports,i,i.exports,t),i.exports}(752),a=exports;for(var r in t)a[r]=t[r];' +
    't.__esModule&&Object.defineProperty(a,"__esModule",{value:!0})})();';
  if (!s.includes(old)) throw new Error("harness-exposure anchor not found — bootstrap tail moved; re-derive before trusting this harness");
  if (s.split(old).length - 1 !== 1) throw new Error("harness-exposure anchor is not unique");
  const nw =
    'n={},t=function t(a){var r=n[a];if(void 0!==r)return r.exports;var i=n[a]={exports:{}};' +
    'return e[a].call(i.exports,i,i.exports,t),i.exports};' +
    'exports.__mcm_require__=t,exports.__mcm_modules__=e,exports.__mcm_exposed__=!0})();';
  writeText(outPath, s.replace(old, nw));
}

const passed = [], failed = [];
function check(name, cond, detail) {
  if (cond) { passed.push(name); console.log("  ok   " + name); }
  else { failed.push(name); console.log("  FAIL " + name, detail !== undefined ? JSON.stringify(detail) : ""); }
}

function makeEvent(headers) {
  return { headers: Object.entries(headers).map(([name, value]) => ({ name, value: String(value) })) };
}

function withCapturedConsole(fn) {
  const lines = [];
  const origLog = console.log, origWarn = console.warn, origErr = console.error;
  console.log = (...a) => { lines.push(["log", a.map(String).join(" ")]); origLog(...a); };
  console.warn = (...a) => { lines.push(["warn", a.map(String).join(" ")]); origWarn(...a); };
  console.error = (...a) => { lines.push(["error", a.map(String).join(" ")]); origErr(...a); };
  return fn().finally(() => { console.log = origLog; console.warn = origWarn; console.error = origErr; }).then((r) => ({ result: r, lines }));
}

function withCapturedFetch(fn) {
  const calls = [];
  const origFetch = global.fetch;
  global.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : undefined });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  return fn().finally(() => { global.fetch = origFetch; }).then((r) => ({ result: r, calls }));
}

// The exact raw ESL headers a real bridged queue call carries on wrap-up,
// per callcenter-queue.lua's stamp_queue_bridge_vars(): agent_name is the
// DISPLAY name (the bug's real, dated input — "Sanjana Jambhale", the exact
// value from the traced 2026-09-28 incident), agent_extension is the real
// bare extension, domain is present as its own header (resolveDomain's
// simplest match path).
function wrapupHeaders() {
  return {
    callcenter_event_type: "agent-wrapup-required",
    agent_name: "Sanjana Jambhale",
    agent_display_name: "Sanjana Jambhale",
    agent_extension: "6218",
    domain: "1789463620315.mycountrymobile.com",
    queue: "support-queue",
    wrapup_duration: "15",
    cc_cause: "answered",
    channel_uuid: "chan-uuid-1",
    call_uuid: "call-uuid-1",
    sip_call_id: "sipcall-1",
  };
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "esl-wrapup-harness-"));
  const patchedDir = path.join(work, "patched");
  fs.mkdirSync(patchedDir);
  fs.copyFileSync(LIVE_FILE, path.join(patchedDir, "index.js"));

  console.log("== 1. Applying the REAL patcher to a scratch copy ==");
  const applyOut = execFileSync("python3", [PATCHER, patchedDir, "--apply"], { encoding: "utf8" });
  console.log(applyOut.trim().split("\n").map((l) => "  " + l).join("\n"));
  check("patcher applied successfully (no FAILED/REFUSED)", !/FAILED|REFUSED/.test(applyOut));

  const patchedExposedPath = path.join(work, "patched-exposed.js");
  const unpatchedExposedPath = path.join(work, "unpatched-exposed.js");
  buildExposedBundle(path.join(patchedDir, "index.js"), patchedExposedPath);
  buildExposedBundle(LIVE_FILE, unpatchedExposedPath); // CONTROL: never patched, straight from the live file

  console.log("\n== 2. CONTROL: the UNPATCHED live bundle, real code, real bug ==");
  STUB.install();
  let unpatched, ccc0;
  try {
    unpatched = require(unpatchedExposedPath);
    // module 693 is lazily instantiated on first __mcm_require__(693) call
    // (webpack module factories only run once required) — that instantiation
    // itself does nested require()s of esl-manager's own npm deps, so the
    // stub must still be installed at THIS call, not just at the top-level
    // require() above.
    ccc0 = unpatched.__mcm_require__(693).CallCenterController;
  } finally { STUB.uninstall(); }
  check("unpatched bundle loaded", unpatched.__mcm_exposed__ === true);
  check("CallCenterController reachable from the unpatched bundle (not re-typed)", typeof ccc0.eslCallcenterQueueEvent === "function");

  const controlRun = await withCapturedFetch(() =>
    withCapturedConsole(() => ccc0.eslCallcenterQueueEvent(makeEvent(wrapupHeaders())))
  );
  const controlLines = controlRun.result.lines.map((l) => l[1]).join("\n");
  check(
    "CONTROL reproduces the real, dated bug: 'Invalid agent name format: Sanjana Jambhale' logged by the REAL setAgentWrappingUp",
    controlLines.includes("Invalid agent name format: Sanjana Jambhale"),
    controlLines
  );
  check("CONTROL: setAgentWrappingUp never reaches fetch (returns before the HTTP call, exactly as the real incident showed — wrap-up never enforced)", controlRun.calls.length === 0, controlRun.calls);

  console.log("\n== 3. PATCHED bundle, same synthetic event ==");
  STUB.install();
  let patched, ccc1;
  try {
    patched = require(patchedExposedPath);
    ccc1 = patched.__mcm_require__(693).CallCenterController;
  } finally { STUB.uninstall(); }
  check("patched bundle loaded", patched.__mcm_exposed__ === true);

  const patchedRun = await withCapturedFetch(() =>
    withCapturedConsole(() => ccc1.eslCallcenterQueueEvent(makeEvent(wrapupHeaders())))
  );
  const patchedLines = patchedRun.result.lines.map((l) => l[1]).join("\n");
  check("PATCHED: no 'Invalid agent name format' anymore", !patchedLines.includes("Invalid agent name format"), patchedLines);
  const fetchCalls = patchedRun.calls.filter((c) => c.url.includes("wrapup-start"));
  check("PATCHED: setAgentWrappingUp's real fetch to :9006/wrapup-start now fires", fetchCalls.length === 1, patchedRun.calls);
  if (fetchCalls.length === 1) {
    const body = fetchCalls[0].body;
    check("PATCHED: wrapup-start body carries the real extension (6218), not the display name", body.extension === "6218", body);
    check("PATCHED: wrapup-start body carries the real domain", body.domain === "1789463620315.mycountrymobile.com", body);
    check("PATCHED: wrapup_duration threaded through unchanged", body.wrapup_duration === 15, body);
  }

  console.log("\n== 4. PATCHED: display-purposed fields are UNCHANGED — this fix does not touch them ==");
  check(
    "the published event's agentName is still the display name (C), not the extension — the console/event-facing half was correct before and stays correct",
    patchedLines.includes("Agent wrap-up required: Sanjana Jambhale"),
    patchedLines
  );

  console.log("\n== 5. Edge case: no agent_extension header at all (today's only-ever-seen shape, before this fix existed) ==");
  const noExtHeaders = wrapupHeaders();
  delete noExtHeaders.agent_extension;
  STUB.install();
  let patched2, ccc2;
  try {
    patched2 = require(patchedExposedPath);
    ccc2 = patched2.__mcm_require__(693).CallCenterController;
  } finally { STUB.uninstall(); }
  const fallbackRun = await withCapturedFetch(() =>
    withCapturedConsole(() => ccc2.eslCallcenterQueueEvent(makeEvent(noExtHeaders)))
  );
  const fallbackLines = fallbackRun.result.lines.map((l) => l[1]).join("\n");
  check(
    "no-extension edge case: falls back to old (still-broken) behaviour rather than crashing or inventing an identity — same failure as before this fix, not a new one",
    fallbackLines.includes("Invalid agent name format: Sanjana Jambhale"),
    fallbackLines
  );

  console.log(`\n${passed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error("HARNESS ERROR:", e.stack); process.exit(1); });
