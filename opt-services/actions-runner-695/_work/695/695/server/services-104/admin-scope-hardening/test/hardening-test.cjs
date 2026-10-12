#!/usr/bin/env node
/* Admin scope hardening, against a PATCHED COPY of default-api's dist.
 *
 *     node test/hardening-test.cjs <patched dist dir>      (exit 0 = pass)
 *
 * Pure parts only: nothing here opens a database or a port. */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dist = path.resolve(process.argv[2] || '');
const MARK = 'MCM_ADMIN_SCOPE_HARDENING_V1';
let checks = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, `${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
};
const read = (rel) => fs.readFileSync(path.join(dist, rel), 'utf8');

/* ---- the helper ---------------------------------------------------------- */
const { keepStoredPrivileged, PRIVILEGED_SETTINGS_KEYS } = require(path.join(dist, 'helpers/settingsPrivilege695.js'));
const stored = {
  role: { label: 'MANAGER', value: 'r1' },
  admin_scope: { level: 'location', location_uuids: ['11111111-1111-4111-8111-111111111111'], group_uuids: [], granted_by: 'owner', granted_at: '2026-10-12T00:00:00Z' },
  voicemail_pin: { value: '' },
};
const attack = {
  role: { label: 'ADMIN', value: 'x' },
  admin_scope: { level: 'company', location_uuids: [], group_uuids: [], granted_by: 'me', granted_at: '2026-10-12T00:00:00Z' },
  is_account_owner: true,
  voicemail_pin: { value: '' },
  recording: { enabled: true },
};
const kept = keepStoredPrivileged(stored, attack);
ok('H1 a self-written company scope is replaced by the stored one', kept.admin_scope, stored.admin_scope);
ok('H2 the role label stays the stored one', kept.role, stored.role);
ok('H3 an owner flag nobody stored is dropped', 'is_account_owner' in kept, false);
ok('H4 an ordinary setting still saves', kept.recording, { enabled: true });
ok('H5 strings in, objects out, both sides', keepStoredPrivileged(JSON.stringify(stored), JSON.stringify(attack)).admin_scope, stored.admin_scope);
ok('H6 nothing stored and no scope sent: no scope appears', 'admin_scope' in keepStoredPrivileged({}, { recording: {} }), false);
ok('H7 the list covers the scope and the owner flag', ['admin_scope', 'is_account_owner', 'role'].every((k) => PRIVILEGED_SETTINGS_KEYS.includes(k)), true);
ok('H8 CONTROL voicemail_pin is not privileged (a person sets their own)', PRIVILEGED_SETTINGS_KEYS.includes('voicemail_pin'), false);

/* ---- reading a stored scope ---------------------------------------------- */
const scopeLib = require(path.join(dist, 'helpers/adminScope.js'));
ok('R1 a scope without provenance is not read', scopeLib.scopeFromSettings({ admin_scope: { level: 'company', location_uuids: [], group_uuids: [] } }), null);
ok('R2 a scope with only one half of provenance is not read', scopeLib.scopeFromSettings({ admin_scope: { level: 'company', granted_by: 'x' } }), null);
ok('R3 a scope the scope route wrote is read', scopeLib.scopeFromSettings({ admin_scope: { level: 'location', location_uuids: ['11111111-1111-4111-8111-111111111111'], granted_by: 'o', granted_at: 't' } }), { level: 'location', location_uuids: ['11111111-1111-4111-8111-111111111111'], group_uuids: [] });
ok('R4 the same from a JSON string', scopeLib.scopeFromSettings(JSON.stringify({ admin_scope: { level: 'group', group_uuids: ['22222222-2222-4222-8222-222222222222'], granted_by: 'o', granted_at: 't' } })), { level: 'group', location_uuids: [], group_uuids: ['22222222-2222-4222-8222-222222222222'] });
ok('R5 nothing at all is still null', scopeLib.scopeFromSettings(null), null);

/* The point of R1: a location admin who writes "company" into their own blob
   is read with their role default, not company-wide. */
if (typeof scopeLib.effectiveScope === 'function') {
  const selfWritten = scopeLib.scopeFromSettings({ admin_scope: { level: 'company', location_uuids: [], group_uuids: [] } });
  ok('R6 so the self-written scope falls back to nothing stored', selfWritten, null);
}

/* ---- the edits are where they should be ---------------------------------- */
const c12 = read('routers/c12Route.js');
ok('E1 extension change runs the enforced scope check', /RequireInScope\)\(c12Permissions_1\.C12_KEYS\.extension_edit/.test(c12), true);
ok('E2 and no longer asks the scope question in report mode', /extension_edit, Object\.assign\(Object\.assign\(\{\}, shadow\), \{ target/.test(c12), false);
const c12u = read('routers/c12UserRoute.js');
ok('E3 manager change runs the enforced scope check', /RequireInScope\)\(c12Permissions_1\.C12_KEYS\.manager_edit/.test(c12u), true);
const uc = read('controllers/UserController.js');
ok('E4 the People list filters by scope when the admin screen asks', uc.includes('scopeFilterFor(req.auth)') && uc.includes('req.body.admin_view) === true'), true);
ok('E5 the person save keeps stored privileged keys', uc.includes('keepStoredPrivileged)(getUser.settings, parsedSettings)'), true);
ok('E6 a new person keeps the generated privileged keys', uc.includes('keepStoredPrivileged)(generatedSettings695, defaultGeneralSetting)'), true);
const ac = read('controllers/AuthController.js');
ok('E7 the self-service settings save keeps stored privileged keys', ac.includes('if (key === "settings") {') && ac.includes('keepStoredPrivileged)(checkUserExist'), true);
const svc = read('services/AdminScopeService.js');
ok('E8 the scope route stamps who granted it', svc.includes('granted_by: callerUuid, granted_at: new Date().toISOString()'), true);
ok('E9 the call-blocking reach reads the trusted scope', read('lib/blockReach.js').includes('scopeFromSettings(settings)'), true);
ok('E10 every changed file carries the marker', ['routers/c12Route.js', 'routers/c12UserRoute.js', 'controllers/UserController.js', 'controllers/AuthController.js', 'services/AdminScopeService.js', 'helpers/adminScope.js', 'lib/blockReach.js'].every((rel) => read(rel).includes(MARK)), true);

console.log(`admin-scope-hardening: ${checks} passed, 0 failed`);
