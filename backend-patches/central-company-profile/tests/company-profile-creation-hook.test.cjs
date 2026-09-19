"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");

test("one Company model hook covers every creation path and keeps its transaction", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "company-creation-hook-test-"));
  const target = path.join(dir, "Company.js");
  fs.writeFileSync(target, '\"use strict\";\nexports.default = Company;\n');
  const patcher = path.join(root, "patch-company-profile-creation-hook.cjs");
  execFileSync(process.execPath, [patcher, target]);
  execFileSync(process.execPath, [patcher, target]);
  const output = fs.readFileSync(target, "utf8");
  assert.match(output, /Company\.addHook\("afterCreate"/);
  assert.match(output, /recordInitialCompanyProfile/);
  assert.match(output, /options && options\.transaction/);
  assert.equal((output.match(/CENTRAL_COMPANY_PROFILE_CREATION_V1/g) || []).length, 1);
});
