const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const tenant = '11111111-1111-4111-8111-111111111111';
const user = { uuid: '22222222-2222-4222-8222-222222222222', first_name: 'Sajid', last_name: 'Kapadia', profile_version: 3 };
const source = fs.readFileSync(process.argv[2] || `${__dirname}/projection-rollout/ProjectionVerificationService.js`, 'utf8');
const fixture = (options = {}) => {
  const calls = [], requests = [];
  let reads = 0;
  const module = { exports: {} };
  const secret = 'test-only-secret-long-enough';
  const dependencies = {
    crypto,
    fs: { readFileSync: (path) => { assert.equal(path, '/etc/unified/identity-outbox.env'); if (options.noSecret) throw new Error('denied'); return ''; } },
    dotenv: { parse: () => ({ IDENTITY_CONSUMER_SECRET_VIDEO: secret, IDENTITY_CONSUMER_SECRET_CAMPAIGN: secret }) },
    sequelize: { QueryTypes: { SELECT: 'select' } },
    '../config/database': { sequelize: { query: async (sql, config) => {
      assert.match(sql, /company_uuid = \?/); assert.match(sql, /deleted_at is null/); assert.equal(config.replacements.length, 1); calls.push(config.replacements[0]);
      if (sql.includes('count(*)')) return [{ total: options.total ?? 1 }];
      assert.match(sql, /limit 25/);
      reads++;
      return options.empty ? [] : [{ ...user, ...(options.changed && reads > 1 ? { profile_version: 4 } : {}) }];
    } } },
    axios: { post: async (url, body, config) => {
      assert.match(url, /^http:\/\/127\.0\.0\.1:303[14]\/verify\/identity-projections$/);
      assert.equal(config.maxRedirects, 0); assert.equal(config.proxy, false); assert.equal(config.timeout, 5000);
      assert.equal(config.headers['x-unified-signature'], `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`);
      const request = JSON.parse(body); requests.push(request);
      if (options.error) throw new Error('secret SQL database details');
      return { data: { request_id: options.badId ? 'wrong' : request.request_id, checked_users: 1, checked_references: 2, mismatched_profiles: options.badCounts ? 1 : 0, mismatched_references: 0, state: 'matched', raw_secret: 'must not escape', ...options.response } };
    } },
  };
  vm.runInNewContext(source, { exports: module.exports, module, require: (name) => { if (!(name in dependencies)) throw new Error(name); return dependencies[name]; }, Date, Map, Promise, Number, JSON, Buffer });
  return { service: module.exports.default, calls, requests };
};
test('tenant-scoped query, signed loopback probes, bounded sample and redacted result', async () => {
  const f = fixture({ total: 40 }); const result = await f.service.dashboard(tenant);
  assert.equal(result.unverified_users, 39); assert.equal(result.systems.length, 2);
  assert.equal(result.systems.every((s) => s.state === 'matched' && s.runtime_verified === false), true);
  assert.equal(f.calls.every((id) => id === tenant), true);
  assert.equal(f.requests.every((r) => r.tenant_id === tenant), true);
  assert.equal(JSON.stringify(result).includes('Kapadia'), false); assert.equal(JSON.stringify(result).includes('must not escape'), false);
});
test('same tenant cached, different tenant never shares result', async () => {
  const f = fixture(); await f.service.dashboard(tenant); await f.service.dashboard(tenant); assert.equal(f.requests.length, 2);
  await f.service.dashboard(user.uuid); assert.equal(f.requests.length, 4); assert.equal(f.requests[2].tenant_id, user.uuid);
});
for (const options of [{ noSecret: true }, { error: true }, { badId: true }, { badCounts: true }]) test(`unavailable is explicit ${JSON.stringify(options)}`, async () => {
  const result = await fixture(options).service.dashboard(tenant);
  assert.equal(result.systems.every((s) => s.state === 'unavailable'), true); assert.equal(JSON.stringify(result).includes('secret SQL'), false);
});
test('source changed while checking cannot be presented as matched', async () => assert.equal((await fixture({ changed: true }).service.dashboard(tenant)).systems.every((s) => s.state === 'source_changed'), true));
test('empty tenant performs no consumer requests', async () => {
  const f = fixture({ empty: true, total: 0 }); assert.equal((await f.service.dashboard(tenant)).systems[0].state, 'no_users'); assert.equal(f.requests.length, 0);
});
test('invalid tenant performs no database queries', async () => {
  const f = fixture(); assert.equal((await f.service.dashboard('invalid')).state, 'unavailable'); assert.equal(f.calls.length, 0);
});
