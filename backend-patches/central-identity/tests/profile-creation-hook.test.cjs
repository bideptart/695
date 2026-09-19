"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");

test("one User model hook covers every individual creation path", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "profile-creation-hook-test-"));
  const target = path.join(dir, "User.js");
  fs.writeFileSync(target, '\"use strict\";\nexports.default = User;\n');
  const patcher = path.join(root, "patch-profile-creation-hook.cjs");
  execFileSync(process.execPath, [patcher, target]);
  execFileSync(process.execPath, [patcher, target]);
  const output = fs.readFileSync(target, "utf8");
  assert.match(output, /User\.addHook\("afterCreate"/);
  assert.match(output, /recordInitialProfile/);
  assert.match(output, /company_uuid/);
  assert.match(output, /options && options\.transaction/);
  assert.equal((output.match(/CENTRAL_PROFILE_CREATION_V1/g) || []).length, 1);
});
