// Standalone logic test for the identity-building rule this patch inserts:
//   X = K && r.domain ? K + "@" + r.domain : h
// where K = getMeaningfulAgentValue(getHeader(t,"agent_extension")) and h is
// the old (broken) display-name value. Mirrors bridge-failed's own
// extension+"@"+domain construction exactly — same algorithm, tested in
// isolation from the bundle. The REAL bundle is exercised separately in
// wrapup-behavioural.harness.cjs; this file only proves the small pure
// function is correct on its own, including edges the harness doesn't drive.
"use strict";
const assert = require("assert");

function buildIdentity(K, domain, h) {
  return K && domain ? K + "@" + domain : h;
}

let passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ok  ", name); }
  catch (e) { console.log("  FAIL", name, "-", e.message); process.exitCode = 1; }
}

t("extension + domain both present: builds extension@domain", () => {
  assert.strictEqual(buildIdentity("6218", "1789463620315.mycountrymobile.com", "Sanjana Jambhale"),
    "6218@1789463620315.mycountrymobile.com");
});

t("no extension: falls back to the old display-name value (h) unchanged", () => {
  assert.strictEqual(buildIdentity("", "1789463620315.mycountrymobile.com", "Sanjana Jambhale"), "Sanjana Jambhale");
});

t("no domain: falls back to h unchanged", () => {
  assert.strictEqual(buildIdentity("6218", "", "Sanjana Jambhale"), "Sanjana Jambhale");
});

t("neither extension nor domain: falls back to h unchanged (today's only observed shape)", () => {
  assert.strictEqual(buildIdentity("", "", "Sanjana Jambhale"), "Sanjana Jambhale");
});

t("h itself empty and no extension/domain: result is empty, same as before this fix (no new crash)", () => {
  assert.strictEqual(buildIdentity("", "", ""), "");
});

t("extension already contains _web/_hw suffix: getMeaningfulAgentValue's own normalizer strips it before this function sees it (proven by the bridge-failed sibling's identical use of the same helper) — this function itself is suffix-agnostic and just concatenates", () => {
  assert.strictEqual(buildIdentity("6218_web", "d.example.com", "x"), "6218_web@d.example.com");
});

t("matches the bridge-failed sibling's own pattern: extension+\"@\"+domain, byte for byte", () => {
  const K = "1000", domain = "1789463620315.mycountrymobile.com";
  const siblingForm = K + "@" + domain; // bridge-failed: e+"@"+r.domain
  assert.strictEqual(buildIdentity(K, domain, "unused"), siblingForm);
});

console.log(`\n${passed} passed`);
process.exit(process.exitCode || 0);
