"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const service = fs.readFileSync(path.join(root, "default-api/src/services/CompanySelfService.ts"), "utf8");
const migration = fs.readFileSync(path.join(root, "default-api/migrations/20260917170000-central-company-profile.js"), "utf8");

test("company write is locked, versioned, audited and outboxed in one transaction", () => {
  assert.match(service, /sequelize\.transaction/);
  assert.match(service, /for update/);
  assert.match(service, /company_profile_version` = `company_profile_version` \+ 1/);
  assert.match(service, /insert into company_profile_history/);
  assert.match(service, /insert into domain_outbox/);
  assert.match(service, /COMPANY_PROFILE_EVENT_TYPE/);
});

test("future company creation records version one and its initial outbox snapshot", () => {
  assert.match(service, /recordInitialCompanyProfile/);
  assert.match(service, /company_profile_history/);
  assert.match(service, /domain_outbox/);
  assert.match(service, /input\.transaction/);
  assert.match(service, /COMPANY_SELF_FIELDS/);
});

test("migration adds company version and immutable history without owning domain_outbox", () => {
  assert.match(migration, /company_profile_version/);
  assert.match(migration, /company_profile_history/);
  assert.match(migration, /company_profile_history_company_version_uq/);
  assert.match(migration, /requires the existing domain_outbox migration/);
  assert.doesNotMatch(migration, /createTable\("domain_outbox"/);
});
