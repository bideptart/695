/* node backend-patches/voicemail-transcription/tests/decision.test.cjs
   The rule for whether a mailbox gets voicemail-to-text, run against the
   controller file itself (its requires are stubbed so no database is needed). */
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const orig = Module._load;
Module._load = function (request, ...rest) {
  if (request === "axios") return { default: { post: async () => ({}) } };
  if (request.endsWith("config/database")) return { sequelize: { query: async () => [[]] } };
  if (request.endsWith("models/Company")) return { default: { findOne: async () => null } };
  if (request.endsWith("helpers/CommonHelper")) return { default: { getAiDetails: async () => null } };
  return orig.call(this, request, ...rest);
};
/* The website repo is "type": "module", so a .js here would load as ESM; the
   controller is CommonJS (it is a dist file). Require it under a .cjs name. */
const fs = require("node:fs"); const os = require("node:os");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "vmp-")), "VoicemailProcess.cjs");
fs.copyFileSync(path.join(__dirname, "..", "VoicemailProcess.js"), tmp);
const { voicemailToTextDecision: d } = require(tmp);
Module._load = orig;

const person = (v) => ({ voicemail_pin: { users: [], value: "", voicemail_to_text: v } });
const company = (v, override) => ({ voicemail_pin: { voicemail_to_text: v, override } });
let n = 0;
const check = (name, got, want) => { n += 1; assert.equal(got.on, want, `${name}: ${JSON.stringify(got)}`); };

check("nothing anywhere -> on", d(null, null), true);
check("nothing anywhere (empty objects) -> on", d({}, {}), true);
check("person YES, no company -> on", d(person("YES"), null), true);
check("person NO, no company -> off", d(person("NO"), null), false);
check("person NO, company YES open -> off (person wins when open)", d(person("NO"), company("YES", false)), false);
check("person YES, company NO open -> on (person wins when open)", d(person("YES"), company("NO", false)), true);
check("person unset, company NO open -> off", d(person(undefined), company("NO", false)), false);
check("person unset, company YES open -> on", d(null, company("YES", false)), true);
check("company locked NO beats person YES", d(person("YES"), company("NO", true)), false);
check("company locked YES beats person NO", d(person("NO"), company("YES", true)), true);
check("company locked but unset -> on", d(person("NO"), company(undefined, true)), true);
check("settings as JSON strings", d(JSON.stringify(person("NO")), JSON.stringify(company("YES", true))), true);
check("garbage strings -> on", d("{not json", 12), true);
check("legacy booleans: person false -> off", d(person(false), null), false);
check("legacy booleans: company true locked -> on", d(person("NO"), company(true, true)), true);
assert.equal(d(person("NO"), company("YES", true)).source, "company rule (locked)");
assert.equal(d(person("NO"), null).source, "the person's own switch");
assert.equal(d(null, company("NO", false)).source, "company rule");
assert.equal(d(null, null).source, "default (nothing set)");
console.log(`decision.test: ${n + 4} checks passed`);
