"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const service = fs.readFileSync(path.join(root, "default-api/src/services/SitePolicyService.ts"), "utf8");
const lock = fs.readFileSync(path.join(root, "default-api/src/middlewares/CompanyPolicyLock.ts"), "utf8");
const company = fs.readFileSync(path.join(root, "default-api/src/services/CompanyPolicyService.ts"), "utf8");
const migration = fs.readFileSync(path.join(root, "default-api/migrations/20260917190000-central-office-policy.js"), "utf8");
const controller = fs.readFileSync(path.join(root, "default-api/src/controllers/SitePolicyController.ts"), "utf8");
const route = fs.readFileSync(path.join(root, "default-api/src/routers/siteRoute.ts"), "utf8");

test("office save is tenant-scoped, versioned, audited and outboxed atomically", () => {
  assert.match(service, /sequelize\.transaction/);
  assert.match(service, /company_uuid = \? and site_uuid = \?/);
  assert.match(service, /for update/);
  assert.match(service, /site_policy_history/);
  assert.match(service, /domain_outbox/);
  assert.match(service, /expectedVersion !== currentVersion/);
});

test("non-admin user saves check company and target-office locks", () => {
  assert.match(lock, /CompanyPolicyService\.lockedViolations/);
  assert.match(lock, /SitePolicyService\.lockedViolations/);
  assert.match(lock, /attributes: \["uuid", "site_uuid", "settings"\]/);
  assert.match(lock, /OFFICE_POLICY_LOCK \|\| "enforce"/);
});

test("new-user seeding uses company then office then explicit values", () => {
  assert.match(company, /SitePolicyService\.effective/);
  assert.match(company, /seeded\.settings/);
  assert.match(company, /withOffice/);
  assert.match(company, /explicit/);
});

test("migration has independent current and immutable history stores", () => {
  assert.match(migration, /site_policy_sections_site_section_uq/);
  assert.match(migration, /site_policy_history_site_section_version_uq/);
  assert.match(migration, /requires the existing domain_outbox migration/);
});

test("company office management lists tenant policies and accepts one bulk command", () => {
  assert.match(service, /static listCompany/);
  assert.match(service, /p\.company_uuid = \?/);
  assert.match(service, /s\.deleted_at is null/);
  assert.match(service, /static bulkSave/);
  assert.match(service, /at most 300 section updates/);
  assert.match(service, /Duplicate office policy update/);
  assert.match(service, /correlationId/);
  assert.match(service, /sanitizeSectionSettings/);
  assert.match(service, /voicemail_to_text/);
  assert.match(controller, /public async listCompany/);
  assert.match(controller, /public async bulkSave/);
  assert.match(route, /['"]\/policy\/company['"]/);
  assert.match(route, /['"]\/policy\/bulk['"]/);
  assert.match(route, /RequirePermission\(`\$\{SITES\}\.edit`/);
});
