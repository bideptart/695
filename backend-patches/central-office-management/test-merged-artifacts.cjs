"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const read = (name) => fs.readFileSync(path.join(root, "live/default-api", name), "utf8");

const service = read("services/SitePolicyService.js");
const controller = read("controllers/SitePolicyController.js");
const route = read("routers/siteRoute.js");

assert.match(service, /sanitizeSectionSettings/);
assert.match(service, /voicemail_to_text/);
assert.match(service, /SitePolicyService\.listCompany/);
assert.match(service, /SitePolicyService\.bulkSave/);
assert.match(service, /p\.company_uuid = \?/);
assert.match(service, /Duplicate office policy update/);
assert.match(controller, /listCompany\(req, res\)/);
assert.match(controller, /bulkSave\(req, res\)/);
assert.match(controller, /voicemailPinRemind\(req, res\)/);
assert.match(route, /\/policy\/company/);
assert.match(route, /\/policy\/bulk/);
assert.match(route, /\/policy\/voicemail-pin\/remind/);

console.log("central office management artifacts preserve voicemail and add bulk policy controls");

