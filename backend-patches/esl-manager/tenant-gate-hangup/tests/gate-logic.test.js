#!/usr/bin/env node
// Standalone unit test of the EXACT algorithm the patch inserts as
// MCM_TENANT_GATE_V1 — re-implemented verbatim here (not required from the
// patched bundle: this bundle executes real side effects — binds port 5555,
// connects to NATS and ESL — the instant it is require()'d, and safely
// stubbing all of modesl/nats/express/ws to drive it end-to-end is further
// work not done in this pass; that gap is stated in the patcher's own
// docstring, not hidden here). This test proves the DECISION LOGIC only.
"use strict";

async function MCM_TENANT_GATE_V1(payload, eslMod) {
  const mode = (process.env.ESL_TENANT_GATE || "").trim().toLowerCase() === "enforce" ? "enforce" : "report";
  const callerUuid = String((payload && payload.requested_by) || "").trim();
  const targetUuid = String((payload && (payload.uuid || payload.call_uuid || payload.callUuid || payload.uniqueId)) || "").trim();
  let decision = "refuse", rule = "no-caller-identity", owner = "";
  if (callerUuid && targetUuid) {
    try {
      owner = String((eslMod && eslMod.ESLController && await eslMod.ESLController.api("uuid_getvar", `${targetUuid} user_uuid`)) || "").trim();
      if (!owner || owner === "_undef_") { decision = "refuse"; rule = "channel-owner-unknown"; }
      else if (owner === callerUuid) { decision = "allow"; rule = "own-call"; }
      else { decision = "refuse"; rule = "cross-user"; }
    } catch (err) { decision = "refuse"; rule = "esl-lookup-failed"; }
  } else if (!callerUuid) { rule = "no-caller-identity"; }
  else { rule = "no-target-uuid"; }
  const logged = (mode === "report" && decision !== "allow") ? "would-" + decision : decision;
  try { console.error(JSON.stringify({ kind: "esl-tenant-gate", mode, decision: logged, rule, action: payload && payload.type, target_uuid: targetUuid, caller_uuid: callerUuid, channel_user: owner })); } catch (e) {}
  return mode !== "enforce" || decision !== "refuse";
}

// CONTROL: the unpatched bundle's actual dispatch — no gate call at all, so
// every message reaches the switch. Modelled here as "always true, no log".
async function UNPATCHED_DISPATCH() { return true; }

const CHANNELS = { "uuid-a": "A1", "uuid-x": "" }; // uuid-x: no user_uuid on the channel
let dbDown = false;
const fakeEsl = {
  ESLController: {
    api: async (cmd, arg) => {
      if (dbDown) throw new Error("esl down");
      const uuid = String(arg).split(" ")[0];
      return CHANNELS[uuid] || "";
    },
  },
};

let passed = 0, failed = 0;
const errLines = [];
const realErr = console.error;
console.error = (s) => errLines.push(s);
function lastLine() {
  for (let i = errLines.length - 1; i >= 0; i--) {
    try { const d = JSON.parse(errLines[i]); if (d.kind === "esl-tenant-gate") return d; } catch (e) {}
  }
  return null;
}
async function check(name, fn) {
  try {
    const ok = await fn();
    if (ok) { passed++; console.log("  ok   " + name); }
    else { failed++; console.log("  FAIL " + name); }
  } catch (e) {
    failed++; console.log("  FAIL " + name + " threw: " + e.message);
  }
}

(async () => {
  delete process.env.ESL_TENANT_GATE;

  console.log("== REPORT mode (env unset) ==");
  let r = await MCM_TENANT_GATE_V1({ type: "call-hangup", requested_by: "B1", uuid: "uuid-a" }, fakeEsl);
  let d = lastLine();
  await check("cross-user hangup: switch STILL RUNS (returns true) in report mode", () => r === true);
  await check("  ...and logs would-refuse / cross-user", () => d.decision === "would-refuse" && d.rule === "cross-user");
  await check("  ...naming both uuids, never a secret", () => d.caller_uuid === "B1" && d.channel_user === "A1");

  r = await MCM_TENANT_GATE_V1({ type: "call-transfer", requested_by: "A1", uuid: "uuid-a" }, fakeEsl);
  d = lastLine();
  await check("own call (transfer): allow / own-call, no ESL-down risk", () => r === true && d.decision === "allow" && d.rule === "own-call");

  r = await MCM_TENANT_GATE_V1({ type: "park-call", uuid: "uuid-a" }, fakeEsl); // no requested_by — matches the real payload shape
  d = lastLine();
  await check("park-call (no caller identity in the payload today): would-refuse / no-caller-identity, switch still runs", () => r === true && d.decision === "would-refuse" && d.rule === "no-caller-identity");

  r = await MCM_TENANT_GATE_V1({ type: "call-hangup", requested_by: "A1", uuid: "uuid-x" }, fakeEsl);
  d = lastLine();
  await check("target channel has no user_uuid: would-refuse / channel-owner-unknown", () => d.decision === "would-refuse" && d.rule === "channel-owner-unknown");

  dbDown = true;
  r = await MCM_TENANT_GATE_V1({ type: "call-hangup", requested_by: "A1", uuid: "uuid-a" }, fakeEsl);
  d = lastLine();
  await check("ESL lookup fails: would-refuse / esl-lookup-failed, switch still runs (report never blocks)", () => r === true && d.decision === "would-refuse" && d.rule === "esl-lookup-failed");
  dbDown = false;

  console.log("== ENFORCE mode ==");
  process.env.ESL_TENANT_GATE = "enforce";
  r = await MCM_TENANT_GATE_V1({ type: "call-hangup", requested_by: "B1", uuid: "uuid-a" }, fakeEsl);
  d = lastLine();
  await check("cross-user hangup REFUSED (false): the caller loop would `continue`, no dispatch", () => r === false && d.decision === "refuse" && d.rule === "cross-user");

  r = await MCM_TENANT_GATE_V1({ type: "call-transfer", requested_by: "A1", uuid: "uuid-a" }, fakeEsl);
  d = lastLine();
  await check("own-call still allowed (true) in enforce", () => r === true && d.decision === "allow");

  r = await MCM_TENANT_GATE_V1({ type: "park-call", uuid: "uuid-a" }, fakeEsl);
  await check("no-caller-identity REFUSED in enforce (park-call, add/remove-call-conf etc. would ALL stop dispatching)", () => r === false);
  delete process.env.ESL_TENANT_GATE;

  console.log("== CONTROL: the unpatched dispatch ==");
  errLines.length = 0;
  r = await UNPATCHED_DISPATCH();
  await check("unpatched: cross-user hangup dispatches (true) and writes no gate line at all", () => r === true && lastLine() === null);

  console.error = realErr;
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
