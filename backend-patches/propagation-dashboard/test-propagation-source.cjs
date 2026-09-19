const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const read = (name) => fs.readFileSync(new URL(name, `file://${__dirname}/`), 'utf8');

test('dashboard query is tenant scoped and bounded', () => {
  const source = read('backend/PropagationAuditService.ts');
  assert.match(source, /where tenant_id = \?/i);
  assert.match(source, /safeDashboardLimit\(limit\)/);
  assert.match(read('backend/propagationHealth.ts'), /Math\.min\(Math\.floor\(number\) \|\| 1, 250\)/);
  assert.match(source, /where company_uuid = \? and deleted_at is null/i);
});

test('coverage names the five central products and does not call absence success', () => {
  const source = read('backend/PropagationAuditService.ts');
  for (const system of ['pbx', 'video', 'campaign', 'ai', 'billing']) {
    assert.match(source, new RegExp(`"${system}"`));
  }
  assert.match(source, /not_connected/);
  assert.match(source, /not_required/);
  assert.match(source, /dead_letter/);
  assert.match(source, /domain_outbox_consumer_registry/);
});

test('dispatchers heartbeat configured consumers even before the first event', () => {
  for (const file of ['backend/IdentityOutboxDispatcher.ts', 'backend/OfficePolicyOutboxDispatcher.ts']) {
    const source = read(file);
    assert.match(source, /insert into domain_outbox_consumer_registry/);
    assert.match(source, /on duplicate key update last_seen_at = now\(\)/);
    assert.match(source, /await registerConsumers\(\)/);
  }
  const migration = read('backend/20260918010000-propagation-consumer-registry.js');
  assert.match(migration, /event_type/);
  assert.match(migration, /consumer_key/);
  assert.match(migration, /unique: true/);
});

test('identity and company profile changes expect all products while office AI has explicit scope', () => {
  const source = read('backend/PropagationAuditService.ts');
  assert.match(source, /identity\.profile\.updated\.v1/);
  assert.match(source, /company\.profile\.updated\.v1/);
  assert.match(source, /section === "transcription" \|\| section === "ai_call_monitoring"/);
  assert.match(source, /\["pbx", "ai"\]/);
});

test('route is authenticated, administrator-only and site-view scoped', () => {
  const route = read('backend/siteRoute.ts');
  assert.match(route, /"\/policy\/propagation"/);
  assert.match(route, /"\/policy\/propagation",\s*auth,\s*RequireAdminRole,/s);
  assert.match(route, /RequirePermission\(`\$\{SITES\}\.view`, shadow\)/);
});

test('frontend retains history and adds delivery evidence, coverage and correlation export', () => {
  const page = read('frontend/company-change-log.tsx');
  const api = read('frontend/propagation-audit-api.ts');
  assert.match(page, /Change and propagation log/);
  assert.match(page, /Central connections/);
  assert.match(page, /Coverage map/);
  assert.match(page, /Configuration history/);
  assert.match(api, /\/api\/site\/policy\/propagation/);
  assert.match(api, /Correlation ID/);
});
