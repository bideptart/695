const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TYPE, parseRequest, videoFilters, campaignFilters, verify } = require('../projectionVerification');
const tenant = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const now = Date.now();
const body = { request_id: id, tenant_id: tenant, requested_at: now, users: [{ uuid: id, profile_version: 3, first_name: 'Sajid', last_name: 'Kapadia' }] };
const headers = { 'x-unified-event-id': id, 'x-unified-event-type': TYPE, 'x-unified-delivery-consumer': 'video' };
const parse = (value = body, h = headers, time = now) => parseRequest(Buffer.from(JSON.stringify(value)), h, 'video', time);
test('valid request is normalized without exposing arbitrary fields', () => assert.equal(parse().users[0].displayName, 'Sajid Kapadia'));
for (const [label, value] of Object.entries({ tenant: { ...body, tenant_id: '{$ne:null}' }, expired: { ...body, requested_at: now - 60001 }, future: { ...body, requested_at: now + 60001 }, empty: { ...body, users: [] }, oversized: { ...body, users: Array(26).fill(body.users[0]) }, duplicate: { ...body, users: [body.users[0], body.users[0]] }, version: { ...body, users: [{ ...body.users[0], profile_version: 0 }] }, name: { ...body, users: [{ ...body.users[0], first_name: { $ne: '' } }] } })) test(`rejects ${label}`, () => assert.throws(() => parse(value)));
test('rejects wrong consumer/type/request ID', () => {
  for (const key of Object.keys(headers)) assert.throws(() => parse(body, { ...headers, [key]: 'wrong' }));
});
test('video scopes every collection to tenant and binds invite name to the same internal user', () => {
  const plan = videoFilters(tenant, parse().users[0]);
  for (const [, scope] of plan) assert.equal(scope.companyId, tenant);
  assert.deepEqual(plan[1][2].user_detail.$elemMatch, { userId: id, source: 'INTERNAL', name: { $ne: 'Sajid Kapadia' } });
});
test('campaign agents are restricted to tenant-owned queues and correct user', () => {
  const plan = campaignFilters(tenant, parse().users[0], ['owned-queue']);
  assert.equal(plan[0][1].company_uuid, tenant);
  assert.equal(plan[1][1].company_uuid, tenant);
  assert.deepEqual(plan[2][1], { queue_uuid: { $in: ['owned-queue'] }, 'user_detail.user_uuid': id });
  assert.equal(plan[0][2].members.$elemMatch.user_uuid, id);
});
const fixtures = (overrides = {}, mismatch = 0) => {
  const collection = { countDocuments: async (filter, options) => { assert.equal(options.maxTimeMS, 500); return filter.$and ? mismatch : 2; } };
  return { identity: { findOne: async (filter) => { assert.deepEqual(filter, { tenant_id: tenant, user_uuid: id }); return { profile_version: 3, first_name: 'Sajid', last_name: 'Kapadia', display_name: 'Sajid Kapadia', ...overrides }; } }, meetings: collection, invites: collection, recordings: collection };
};
test('matching sample returns counts but no identities or names', async () => {
  const result = await verify('video', fixtures(), parse());
  assert.equal(result.state, 'matched'); assert.equal(result.checked_references, 6);
  assert.equal(JSON.stringify(result).includes('Kapadia'), false); assert.equal(JSON.stringify(result).includes(tenant), false);
});
test('same-version wrong name is drift, not a false receipt success', async () => assert.equal((await verify('video', fixtures({ first_name: 'Old' }), parse())).state, 'drift'));
test('actual document mismatch is drift despite a matching projection receipt', async () => assert.equal((await verify('video', fixtures({}, 1), parse())).mismatched_references, 3));
test('newer projection is inconclusive, not falsely stale', async () => assert.equal((await verify('video', fixtures({ profile_version: 4 }), parse())).state, 'source_changed'));
test('database failure rejects, never returns a match', async () => {
  const c = fixtures(); c.meetings.countDocuments = async () => { throw new Error('timeout'); };
  await assert.rejects(verify('video', c, parse()));
});
