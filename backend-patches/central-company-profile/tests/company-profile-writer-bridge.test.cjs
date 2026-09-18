"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const patcher = fs.readFileSync(path.join(root, "patch-company-profile-writer.cjs"), "utf8");

const legacyBlock = `const Company_1 = __importDefault(require("../../models/Company"));
            const data = {
                name,
                address,
                city,
                state,
                country,
                postal_code,
                plan_features,
                allow_country,
            };
            if (uuid) {
                const company = yield Company_1.default.update(data, { where: { uuid } });
                if (company[0] == 0) {
                    return this.sendError(res, \`Company not found\`, null, 422);
                }
            }
            else {
                // await Company.create(data)
            }
`;

const buildPatchedFixture = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "company-writer-bridge-test-"));
  const target = path.join(dir, "CompanyController.js");
  fs.writeFileSync(target, legacyBlock);
  execFileSync(process.execPath, [path.join(root, "patch-company-profile-writer.cjs"), target]);
  return fs.readFileSync(target, "utf8");
};

test("legacy admin company profile changes are routed through the central writer", () => {
  const output = buildPatchedFixture();
  assert.match(output, /CompanySelfService/);
  assert.match(output, /writeSelfCompany/);
  assert.match(output, /sanitiseCompanySelf/);
  assert.match(output, /x-correlation-id/);
  assert.doesNotMatch(output, /Company_1\.default\.update\(data/);
});

test("non-profile operational fields stay separate from the profile event", () => {
  assert.match(patcher, /operationalData\.plan_features/);
  assert.match(patcher, /operationalData\.allow_country/);
  assert.doesNotMatch(patcher, /suppliedProfileValues[^;]*plan_features/);
  assert.doesNotMatch(patcher, /suppliedProfileValues[^;]*allow_country/);
});
