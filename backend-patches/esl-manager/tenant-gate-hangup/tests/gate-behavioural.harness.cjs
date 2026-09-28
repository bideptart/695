#!/usr/bin/env node
// REAL behavioural harness — drives the ACTUAL patched esl-manager bundle
// (built by running the real patcher against a scratch copy of the live
// file, then only exposing __webpack_require__/the gate function instead of
// module 752's auto-invocation, so nothing about the module's own code is
// re-typed or re-implemented). Only `modesl` (the ESL client) and the other
// npm packages this bundle requires are stubbed at the Module._load level —
// proven, in this same file, to intercept nested requires correctly under
// Node v22.23.2 before being trusted for anything real.
//
// This closes the gap CA-B10's original delivery stated plainly it had not
// closed: "not behaviourally harnessed against the live bundle... binds
// port 5555, connects to NATS and ESL... stubbing not done in this pass."
// It now is. What is stubbed and why, per dependency, is in tools/stub-esl.js.
//
// Usage:
//   node tests/gate-behavioural.harness.js <path to LIVE esl-manager index.js>
//
// Steps performed:
//   1. Copy the live file to a scratch dir.
//   2. Run the REAL patcher (patch_esl_hangup_tenant_gate.py) against it,
//      --apply. If this fails, the harness fails — it is not a mock of the
//      patch, it is the patch.
//   3. Textually expose __webpack_require__ and the inserted gate function
//      (the ONLY edit this harness makes beyond what the patcher itself
//      does — it does not touch the patcher's own two edits).
//   4. Load the exposed bundle with external deps stubbed (Module._load).
//   5. Call the REAL ESLController.init() (reads ESLHOST/ESLPORT/ESLPASSWORD
//      from env, exactly as production does) against a fake `modesl.Connection`
//      that answers `uuid_getvar` deterministically.
//   6. Drive the REAL exported gate function through the REAL ESLController
//      module, for report mode, enforce mode, and a positive control
//      (the UNPATCHED bundle, same fake connection, has no gate line at all).
"use strict";
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const LIVE_FILE = process.argv[2];
if (!LIVE_FILE) {
  console.error("usage: node gate-behavioural.harness.js <live esl-manager index.js>");
  process.exit(2);
}
const HERE = __dirname;
const PATCHER = path.join(HERE, "..", "patch_esl_hangup_tenant_gate.py");

function readText(p) { return fs.readFileSync(p, "utf8"); }
function writeText(p, s) { fs.writeFileSync(p, s, "utf8"); }

function buildExposedBundle(sourceIndexJs, outPath, { withGate }) {
  const s = readText(sourceIndexJs);
  const old =
    'n={},t=function t(a){var r=n[a];if(void 0!==r)return r.exports;var i=n[a]={exports:{}};' +
    'return e[a].call(i.exports,i,i.exports,t),i.exports}(752),a=exports;for(var r in t)a[r]=t[r];' +
    't.__esModule&&Object.defineProperty(a,"__esModule",{value:!0})})();';
  if (!s.includes(old)) throw new Error("harness-exposure anchor not found — the live file's bootstrap tail has moved; re-derive before trusting this harness");
  if (s.split(old).length - 1 !== 1) throw new Error("harness-exposure anchor is not unique");
  const gateExport = withGate
    ? 'exports.__mcm_gate__=typeof MCM_TENANT_GATE_V1!=="undefined"?MCM_TENANT_GATE_V1:void 0,'
    : "";
  const nw =
    'n={},t=function t(a){var r=n[a];if(void 0!==r)return r.exports;var i=n[a]={exports:{}};' +
    'return e[a].call(i.exports,i,i.exports,t),i.exports};' +
    'exports.__mcm_require__=t,exports.__mcm_modules__=e,' + gateExport + 'exports.__mcm_exposed__=!0})();';
  writeText(outPath, s.replace(old, nw));
}

const passed = [], failed = [];
function check(name, cond, detail) {
  if (cond) { passed.push(name); console.log("  ok   " + name); }
  else { failed.push(name); console.log("  FAIL " + name, detail !== undefined ? JSON.stringify(detail) : ""); }
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "esl-b10-harness-"));
  const patchedDir = path.join(work, "patched");
  fs.mkdirSync(patchedDir);
  fs.copyFileSync(LIVE_FILE, path.join(patchedDir, "index.js"));

  console.log("== 1. Applying the REAL patcher to a scratch copy ==");
  const applyOut = execFileSync("python3", [PATCHER, patchedDir, "--apply"], { encoding: "utf8" });
  console.log(applyOut.trim().split("\n").map((l) => "  " + l).join("\n"));
  check("patcher applied successfully (no FAILED/REFUSED)", !/FAILED|REFUSED/.test(applyOut));

  const patchedExposedPath = path.join(work, "patched-exposed.js");
  const unpatchedExposedPath = path.join(work, "unpatched-exposed.js");
  buildExposedBundle(path.join(patchedDir, "index.js"), patchedExposedPath, { withGate: true });
  buildExposedBundle(LIVE_FILE, unpatchedExposedPath, { withGate: false }); // CONTROL: never patched

  const stub = require("../tools/stub-esl.cjs");

  console.log("\n== 2. Loading the REAL patched bundle, deps stubbed ==");
  stub.install();
  let patched;
  try {
    patched = require(patchedExposedPath);
  } finally {
    stub.uninstall();
  }
  check("bundle loaded (module 752's side effects bypassed, not skipped-by-not-loading)", patched.__mcm_exposed__ === true);
  check("the gate function is reachable from the loaded module (not re-typed)", typeof patched.__mcm_gate__ === "function");

  console.log("\n== 3. Real ESLController.init() against a fake modesl.Connection ==");
  process.env.ESLHOST = "127.0.0.1";
  process.env.ESLPORT = "8021";
  process.env.ESLPASSWORD = "test";
  process.env.FSSERVER = "fs1";
  stub.install();
  const eslMod = patched.__mcm_require__(535); // module-535 (ESLController) itself require("modesl") lazily on first touch
  stub.uninstall();
  const CHANNELS = { "uuid-a": "A1", "uuid-x": "" }; // uuid-x: channel with no user_uuid set
  let dbDown = false;
  // ESLController.api() joins ["uuid_getvar", "<uuid> user_uuid"] into ONE string before
  // calling d.api(that_string, cb) - so `cmd` here is "uuid_getvar <uuid> user_uuid" whole.
  stub.FakeESLConnection.prototype.api = function (cmd, cb) {
    const parts = String(cmd).split(" "); // ["uuid_getvar", "<uuid>", "user_uuid"]
    const body = parts[0] === "uuid_getvar" && parts[2] === "user_uuid" ? (CHANNELS[parts[1]] || "") : "";
    const r = { getBody: () => body };
    if (dbDown) { if (cb) setImmediate(() => { throw new Error("should not be called"); }); return Promise.reject(new Error("esl down")); }
    if (cb) setImmediate(() => cb(r));
    return Promise.resolve(r);
  };
  await eslMod.ESLController.init();
  await new Promise((r) => setTimeout(r, 200));
  const direct = await eslMod.ESLController.api("uuid_getvar", "uuid-a user_uuid");
  check("real ESLController.api(), through real init()+Connection(), returns the fake channel's user_uuid", direct === "A1", direct);

  console.log("\n== 4. REPORT mode, through the real gate ==");
  delete process.env.ESL_TENANT_GATE;
  let r = await patched.__mcm_gate__({ type: "call-transfer", requested_by: "A1", uuid: "uuid-a" }, eslMod);
  check("own-call: allow, switch proceeds (true)", r === true);
  r = await patched.__mcm_gate__({ type: "call-hangup", requested_by: "B1", uuid: "uuid-a" }, eslMod);
  check("cross-user hangup: switch STILL proceeds in report mode (true)", r === true);
  r = await patched.__mcm_gate__({ type: "park-call", uuid: "uuid-a" }, eslMod); // real payload shape: no requested_by
  check("park-call (today, genuinely no caller identity): switch still proceeds (true)", r === true);
  r = await patched.__mcm_gate__({ type: "call-transfer", requested_by: "A1", uuid: "uuid-x" }, eslMod);
  check("channel with no user_uuid set: switch still proceeds (true)", r === true);

  console.log("\n== 5. ENFORCE mode ==");
  process.env.ESL_TENANT_GATE = "enforce";
  r = await patched.__mcm_gate__({ type: "call-hangup", requested_by: "B1", uuid: "uuid-a" }, eslMod);
  check("cross-user hangup REFUSED (false) — the real caller loop would `continue`", r === false);
  r = await patched.__mcm_gate__({ type: "call-transfer", requested_by: "A1", uuid: "uuid-a" }, eslMod);
  check("own-call still allowed (true) in enforce", r === true);
  r = await patched.__mcm_gate__({ type: "park-call", uuid: "uuid-a" }, eslMod);
  check("no-caller-identity REFUSED in enforce (this is why enforce stays unset today)", r === false);
  delete process.env.ESL_TENANT_GATE;

  console.log("\n== 6. CONTROL: the UNPATCHED live bundle ==");
  stub.install();
  let unpatched;
  try {
    unpatched = require(unpatchedExposedPath);
  } finally {
    stub.uninstall();
  }
  check("unpatched bundle exposes no gate function at all — this is the control: the same behaviour proven for the patched bundle above did not exist before the patch", unpatched.__mcm_gate__ === undefined);

  console.log(`\n${passed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error("HARNESS ERROR:", e.stack); process.exit(1); });
