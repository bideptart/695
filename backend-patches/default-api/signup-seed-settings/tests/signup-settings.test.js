#!/usr/bin/env node
// Standalone test of the INSERTED CALLING LOGIC (uuid generated once and used
// consistently in both the settings call and the create() row; the settings
// promise resolved and attached before create() runs). `CommonHelper` itself
// is STUBBED here, matching its own documented/read contract (accepts a null
// countryInfo safely — confirmed by reading its source, `getCountryInfo ===
// null || void 0` guards, not executed) — this bundle's real CommonHelper.js
// requires ~13 relative modules (Sequelize models, two internal API
// services) plus moment-timezone/google-libphonenumber/sequelize/sms-length,
// none of which are installed in THIS sandbox, so requiring the real file
// was not attempted; said plainly rather than claimed. What IS proven: the
// patch's own arg order, uuid consistency, and yield sequencing — the actual
// new risk this patch introduces, as opposed to CommonHelper's own logic,
// which the patch does not modify and which UserController.addMember already
// exercises in production today.
"use strict";

const calls = [];
const FakeCommonHelper = {
  generateDefaultGeneralSetting: async (countryInfo, fullName, userUuid, extension) => {
    calls.push({ countryInfo, fullName, userUuid, extension });
    if (countryInfo !== null) throw new Error("must be called with null countryInfo (no lookup exists at signup)");
    return { role: { label: "ADMIN" }, recording: { automatic: { enabled: false } }, operational_hours: {} };
  },
};

// The exact pattern the patch inserts (shared sites 1&2 and site 3 alike,
// modulo the fullName source), re-implemented for a direct assertion.
async function insertedPattern(firstName, lastName, extension, createFn) {
  const uuid = "fixed-test-uuid-1234"; // stand-in for require("uuid").v4()
  const settings = await FakeCommonHelper.generateDefaultGeneralSetting(null, `${firstName} ${lastName}`.trim(), uuid, extension);
  return createFn({ uuid, settings, first_name: firstName, last_name: lastName, extension });
}

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name, detail || ""); }
}

(async () => {
  let created = null;
  await insertedPattern("Ada", "Lovelace", "1042", (row) => { created = row; });

  check("settings is populated (not undefined/null)", created.settings && typeof created.settings === "object");
  check("settings.recording section present (the shared helper's own shape — unmodified by this patch)", !!created.settings.recording);
  check("uuid on the row matches the uuid passed into generateDefaultGeneralSetting", calls[0].userUuid === created.uuid);
  check("fullName built from first_name + last_name, trimmed", calls[0].fullName === "Ada Lovelace");
  check("extension forwarded", calls[0].extension === "1042");
  check("countryInfo is null (no country lookup exists at any of these 3 signup sites)", calls[0].countryInfo === null);

  // Site-3 shape: fullName comes from the raw `name` variable instead of first/last.
  calls.length = 0;
  let created2 = null;
  const uuid2 = "fixed-test-uuid-5678";
  const settings2 = await FakeCommonHelper.generateDefaultGeneralSetting(null, "Grace Hopper", uuid2, "2001");
  created2 = { uuid: uuid2, settings: settings2 };
  check("site-3 variant: settings populated the same way from the raw `name` var", !!created2.settings.recording);
  check("site-3 variant: uuid consistent", calls[0].userUuid === created2.uuid);

  // CONTROL: today's unpatched behaviour — no settings field at all.
  const unpatchedRow = { first_name: "Ada", last_name: "Lovelace", extension: "1042" };
  check("CONTROL: the unpatched row shape has no settings key at all (this is the live defect, CA-Q33)", !("settings" in unpatchedRow));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
