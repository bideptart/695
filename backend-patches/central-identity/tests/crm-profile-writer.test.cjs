"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const patcher = fs.readFileSync(path.resolve(__dirname, "../patch-crm-profile-writer.cjs"), "utf8");

test("legacy CRM profile fields use the central writer and tenant scope", () => {
  assert.match(patcher, /writeSelfProfile/);
  assert.match(patcher, /sanitiseSelfProfile/);
  assert.match(patcher, /company_uuid: requestUser\.company_uuid/);
  assert.match(patcher, /x-correlation-id/);
});
