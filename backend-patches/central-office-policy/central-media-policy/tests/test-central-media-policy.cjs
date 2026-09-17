"use strict";

const assert = require("node:assert/strict");

const candidateSuffix = process.env.CENTRAL_MEDIA_LIVE === "1" ? "" : ".central-media.candidate";
const callPolicy = require(
  `/var/www/prod/default-api/dist/controllers/CallTranscribe/index${candidateSuffix}.js`,
);
const voicemailPolicy = require(
  `/var/www/prod/default-api/dist/controllers/VoicemailProcess/index${candidateSuffix}.js`,
);
const sitePolicy = require(
  `/var/www/prod/default-api/dist/services/SitePolicyService${candidateSuffix}.js`,
);

const officeHierarchy = (section, value, extra = {}) => ({
  office_policy_versions: { [section]: 3 },
  fields: {
    [section]: {
      value,
      source: extra.source || "office",
      locked_by: extra.locked_by || null,
    },
  },
});

assert.equal(callPolicy.centralToggle(officeHierarchy("transcription", true), "transcription").value, true);
assert.equal(callPolicy.centralToggle(officeHierarchy("transcription", { enabled: false }), "transcription").value, false);
assert.equal(callPolicy.centralToggle({ office_policy_versions: {}, fields: {} }, "transcription"), null);

const legacyLockedOff = voicemailPolicy.voicemailToTextDecision(
  { voicemail_pin: { voicemail_to_text: "YES", voicemail_to_text_chosen: true } },
  { voicemail_pin: { voicemail_to_text: "NO", locked: true } },
);
assert.equal(legacyLockedOff.on, false);
assert.match(legacyLockedOff.source, /company rule/);

const officeWinsSeededNo = voicemailPolicy.voicemailToTextDecision(
  { voicemail_pin: { voicemail_to_text: "NO" } },
  { voicemail_pin: { voicemail_to_text: "YES", apply: true } },
  { voicemail_pin: { voicemail_to_text: "YES", apply: true, locked: false } },
  4,
);
assert.equal(officeWinsSeededNo.on, true);
assert.match(officeWinsSeededNo.source, /central office/);

const personWinsOpenOffice = voicemailPolicy.voicemailToTextDecision(
  { voicemail_pin: { voicemail_to_text: "NO", voicemail_to_text_chosen: true } },
  { voicemail_pin: { voicemail_to_text: "YES", apply: true } },
  { voicemail_pin: { voicemail_to_text: "YES", apply: true, locked: false } },
  5,
);
assert.equal(personWinsOpenOffice.on, false);
assert.match(personWinsOpenOffice.source, /central user/);

const officeLocksPerson = voicemailPolicy.voicemailToTextDecision(
  { voicemail_pin: { voicemail_to_text: "YES", voicemail_to_text_chosen: true } },
  { voicemail_pin: { voicemail_to_text: "YES", apply: true } },
  { voicemail_pin: { voicemail_to_text: "NO", apply: true, locked: true } },
  6,
);
assert.equal(officeLocksPerson.on, false);
assert.match(officeLocksPerson.source, /locked by office/);

assert.deepEqual(
  sitePolicy.sanitizeSectionSettings("voicemail_pin", {
    value: "do-not-copy",
    users: [{ value: "secret-user" }],
    voicemail_to_text: "YES",
    apply: true,
    locked: false,
    override: true,
    unexpected: "remove-me",
  }),
  { voicemail_to_text: "YES", apply: true, locked: false, override: true },
);
assert.deepEqual(
  sitePolicy.sanitizeSectionSettings("recording", { automatic: { enabled: true } }),
  { automatic: { enabled: true } },
);

const responseRecorder = () => ({
  code: 200,
  body: null,
  status(code) {
    this.code = code;
    return this;
  },
  json(body) {
    this.body = body;
    return body;
  },
});

(async () => {
  const invalid = responseRecorder();
  await voicemailPolicy.default.markSeen(
    { body: { company_uuid: "company", extension: "bad-ext", message_ids: [1] } },
    invalid,
  );
  assert.equal(invalid.code, 422);

  const Company = require("/var/www/prod/default-api/dist/models/Company").default;
  const database = require("/var/www/prod/default-api/dist/config/database");
  const originalFindOne = Company.findOne;
  const originalQuery = database.sequelize.query;
  let queryText = "";
  let replacements = null;
  Company.findOne = async () => ({ uuid: "company", db_name: "tenant_safe" });
  database.sequelize.query = async (sql, options) => {
    queryText = sql;
    replacements = options.replacements;
    return [undefined, { affectedRows: 2 }];
  };
  try {
    const valid = responseRecorder();
    await voicemailPolicy.default.markSeen(
      { body: { company_uuid: "company", extension: "1001", message_ids: [8, 8, 9, -1, "bad"] } },
      valid,
    );
    assert.equal(valid.code, 200);
    assert.deepEqual(replacements, { ids: [8, 9], extension: "1001" });
    assert.match(queryText, /vm_target_extension = :extension/);
    assert.match(queryText, /is_voicemail = 1/);
  } finally {
    Company.findOne = originalFindOne;
    database.sequelize.query = originalQuery;
  }

  console.log("central media policy assertions: 18 passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
