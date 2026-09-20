/* Unit test for the pure half of TS-2: middlewares/CompanySettingsReadGuard.js.
 *
 *   node backend-patches/default-api/tests/company-settings-redaction-test.cjs
 *
 * Runs against the shipped dist middleware with RoleResolverService and
 * helpers/roleGuard stubbed, so it needs no database and no server. It proves
 * the redaction actually removes the secrets AND - the half that matters more -
 * that it leaves alone everything a non-administrator legitimately needs.
 *
 * Every removal assertion is paired with a control, because "the secret is not
 * in the output" also passes when the function returns nothing at all.
 */
const path = require('path');
const Module = require('module');
/* This repository's package.json declares "type": "module", so a .js file
   under it is loaded as ESM and the guard's CommonJS `exports` would be
   undefined. default-api on 181 is CommonJS. Copy the file out of this
   repository's module scope before requiring it, so the test exercises the
   shipped bytes under the module system they actually run under. */
const fs = require('fs');
const os = require('os');
const SHIPPED = path.join(__dirname, '..', 'dist', 'middlewares', 'CompanySettingsReadGuard.js');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-readguard-'));
fs.writeFileSync(path.join(scratch, 'package.json'), '{"type":"commonjs"}');
const GUARD = path.join(scratch, 'CompanySettingsReadGuard.js');
fs.copyFileSync(SHIPPED, GUARD);
console.log('testing the shipped bytes: ' + SHIPPED);
console.log('  md5 ' + require('crypto').createHash('md5').update(fs.readFileSync(SHIPPED)).digest('hex') + '\n');

/* Stub the two modules the guard requires, so this runs with no database. */
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request.endsWith('services/RoleResolverService')) return 'stub:resolver';
  if (request.endsWith('helpers/roleGuard')) return 'stub:roleguard';
  return realResolve.call(this, request, ...rest);
};
require.cache['stub:resolver'] = { id: 'stub:resolver', loaded: true,
  exports: { __esModule: true, default: { resolveCaller: async () => ({ systemRole: 'AGENT' }) } } };
require.cache['stub:roleguard'] = { id: 'stub:roleguard', loaded: true,
  exports: { decideAdminAction: ({ caller }) =>
    caller && caller.systemRole === 'ADMIN' ? { ok: true } : { ok: false, status: 403 } } };

const G = require(GUARD);
const REAL = {
  idle_timeout: { enabled: true, seconds: 900 },
  provisioning: { scim: { enabled: true, token_hash: 'aa11bb22SECRETHASH' } },
  allowed_domains: ['acme.com'],
  ip_allowlist: { entries: ['203.0.113.7'] },
  break_glass: [{ until: '2026-09-30' }],
};
const sections = {
  company_security: { settings: REAL, version: 4, updated_at: '2026-09-19', updated_by: 'u-1', updated_by_name: 'Jo Admin' },
  break_reasons:    { settings: { reasons: ['Lunch'] }, version: 2, updated_by_name: 'Jo Admin' },
};
const out = G.redactSectionsMap(sections, false);
let failures = 0;
const ok = (label, cond) => { if (!cond) failures++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label); };
process.on('exit', () => {
  console.log('\n' + (failures ? failures + ' FAILED' : 'all assertions passed'));
  if (failures) process.exitCode = 1;
});

console.log('--- non-admin list ---');
console.log(JSON.stringify(out, null, 1));
ok('SCIM token hash is gone',        !JSON.stringify(out).includes('SECRETHASH'));
ok('allowed_domains gone',           !JSON.stringify(out).includes('acme.com'));
ok('ip allowlist gone',              !JSON.stringify(out).includes('203.0.113.7'));
ok('break_glass gone',               !JSON.stringify(out).includes('2026-09-30'));
ok('CONTROL idle_timeout kept',      out.company_security.settings.idle_timeout.seconds === 900);
ok('CONTROL version kept',           out.company_security.version === 4);
ok('flagged redacted',               out.company_security.redacted === true);
ok('who-changed-it dropped',         out.company_security.updated_by_name === undefined);
ok('CONTROL break_reasons untouched',out.break_reasons.settings.reasons[0] === 'Lunch' && out.break_reasons.updated_by_name === 'Jo Admin');

console.log('\n--- admin list (control: nothing removed) ---');
const adminOut = G.redactSectionsMap(sections, true);
ok('CONTROL admin still sees the token hash', JSON.stringify(adminOut).includes('SECRETHASH'));

console.log('\n--- policy fold ---');
const pol = G.redactPolicySettings({ company_security: REAL, recording: { on: true } }, false);
ok('policy: secret gone',            !JSON.stringify(pol).includes('SECRETHASH'));
ok('policy: idle_timeout kept',      pol.company_security.idle_timeout.seconds === 900);
ok('CONTROL policy: other section untouched', pol.recording.on === true);

console.log('\n--- stored as a JSON STRING (the other live shape) ---');
const strOut = G.redactSectionsMap({ company_security: { settings: JSON.stringify(REAL) } }, false);
ok('string form: secret gone',       !JSON.stringify(strOut).includes('SECRETHASH'));
ok('string form: idle_timeout kept', strOut.company_security.settings.idle_timeout.seconds === 900);

console.log('\n--- isAdminCaller with an AGENT (stubbed resolver) ---');
G.isAdminCaller({ uuid: 'u-1', company_uuid: 'c-1' }).then(a => {
  ok('AGENT is not an administrator', a === false);
  return G.isAdminCaller(null);
}).then(a => ok('no auth is not an administrator', a === false));
