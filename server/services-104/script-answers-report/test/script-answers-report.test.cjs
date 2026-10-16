/* MCM_SCRIPT_ANSWERS_REPORT_V1 - the read-back route's rules, with fake
 * models and no database:  node --test test/script-answers-report.test.cjs
 * Optional: BUNDLE=<patched index.js> GATEWAY=<patched campaignRoute.js>
 * also checks the two patched files carry the route.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require(path.join(__dirname, '..', 'mcm-script-answers.cjs'));

const SCRIPT = '64aa000000000000000000aa';
const LEAD = '6ace01d14aa780d3f1bb72be';
const owner = { company_uuid: 'co1', user_uuid: 'u-owner', role: 'ADMIN' };
const manager = { company_uuid: 'co1', user_uuid: 'u-mgr', role: 'MANAGER' };
const agent = { company_uuid: 'co1', user_uuid: 'u-agent', role: 'AGENT' };
const custom = { company_uuid: 'co1', user_uuid: 'u-x', role: 'Team lead (custom)' };

test('owner and supervisor roles read the company, everyone else their own calls', () => {
  assert.equal(H.reachOf('ADMIN'), 'company');
  assert.equal(H.reachOf('SUPER_ADMIN'), 'company');
  assert.equal(H.reachOf('MANAGER'), 'company');
  assert.equal(H.reachOf('SUB-ADMIN'), 'company');
  assert.equal(H.reachOf('AGENT'), 'own');
  assert.equal(H.reachOf('Team lead (custom)'), 'own');
  assert.equal(H.reachOf(undefined), 'own');
});

test('the filter is always the company, always rows with answers', () => {
  const f = H.buildFilter(H.parseQuery({ scriptId: SCRIPT }), owner);
  assert.equal(f.company_uuid, 'co1');
  assert.deepEqual(f.script_answers, { $type: 'object' });
  assert.equal(f.scriptId, SCRIPT);
  assert.equal(f['disposition.uuid'], undefined);
  assert.equal(H.buildFilter(H.parseQuery({ scriptId: SCRIPT }), manager)['disposition.uuid'], undefined);
});

test('an agent (or a custom role) only sees calls they saved', () => {
  assert.equal(H.buildFilter(H.parseQuery({ scriptId: SCRIPT }), agent)['disposition.uuid'], 'u-agent');
  assert.equal(H.buildFilter(H.parseQuery({ scriptId: SCRIPT }), custom)['disposition.uuid'], 'u-x');
});

test('no company, no answers', () => {
  assert.throws(() => H.buildFilter(H.parseQuery({ scriptId: SCRIPT }), { role: 'ADMIN' }), /No company/);
});

test('date range, campaign and its queue, lead, contact and number', () => {
  const f = H.buildFilter(
    H.parseQuery({
      scriptId: SCRIPT,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-13T23:59:59.999Z',
      serviceIds: ['6ace01d14aa780d3f1bb72b2', '6ace01d14aa780d3f1bb72a6'],
      campaignNumberIds: [LEAD],
      contactIds: ['6aa7bccd6f946ddb21ac893f'],
      contactPhones: ['+1 601 555 0123'],
    }),
    owner,
  );
  assert.equal(f.updatedAt.$gte.toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(f.updatedAt.$lte.toISOString(), '2026-10-13T23:59:59.999Z');
  assert.deepEqual(f['serviceDetail.uuid'], { $in: ['6ace01d14aa780d3f1bb72b2', '6ace01d14aa780d3f1bb72a6'] });
  assert.equal(f.$or.length, 3);
  const phones = f.$or[2].contactPhone.$in;
  assert.ok(phones.includes('+16015550123'));
  assert.ok(phones.includes('16015550123'));
});

test('a request must say what to read, and nothing else', () => {
  assert.throws(() => H.parseQuery({}), /Say which script/);
  assert.throws(() => H.parseQuery({ from: '2026-10-01' }), /Say which script/);
  assert.throws(() => H.parseQuery({ scriptId: 'nope' }), /not a script id/);
  assert.throws(() => H.parseQuery({ scriptId: SCRIPT, extra: 1 }), /"extra" is not allowed/);
  assert.throws(() => H.parseQuery({ scriptId: SCRIPT, max_rows: 5000 }), /max_rows/);
  assert.throws(() => H.parseQuery({ scriptId: SCRIPT, from: 'x' }), /not a date/);
  assert.throws(() => H.parseQuery({ scriptId: SCRIPT, from: '2026-10-13', to: '2026-10-01' }), /after/);
  assert.throws(() => H.parseQuery({ campaignNumberIds: ['bad'] }), /not an id/);
  assert.throws(() => H.parseQuery({ campaignNumberIds: { $ne: null } }), /must be a list/);
  assert.equal(H.parseQuery({ scriptId: SCRIPT, userDetail: { a: 1 } }).limit, 500);
});

test('a row: who, when, which campaign, which agent, the outcome and only plain answers', () => {
  const row = H.rowOf({
    _id: 'r1',
    contactName: 'Priya',
    contactPhone: '+16015550123',
    contactId: 'k1',
    campaignNumberId: LEAD,
    source: 'LEAD',
    serviceDetail: { uuid: 'c1', name: 'Test Progressive Campaign', type: 'PROGRESSIVE' },
    disposition: { disposition: 'Interested', name: 'Ada L', extension: '1000', uuid: 'u1', createdAt: '2026-10-13T10:45:53.000Z' },
    scriptId: SCRIPT,
    script_answers: { renewal_interest: 'Yes', seats: 12, ok: true, gone: null, bad: { $where: 1 } },
    updatedAt: new Date('2026-10-13T10:45:54Z'),
  });
  assert.equal(row.at, '2026-10-13T10:45:53.000Z');
  assert.equal(row.service.name, 'Test Progressive Campaign');
  assert.equal(row.agent.extension, '1000');
  assert.equal(row.outcome, 'Interested');
  assert.deepEqual(row.answers, { renewal_interest: 'Yes', seats: 12, ok: true, gone: null });
});

/* The route itself, against a fake router and model. */
const fakeModel = (docs, seen) => ({
  find(filter, projection) {
    seen.filter = filter;
    seen.projection = projection;
    let out = docs.slice();
    return {
      sort() { return this; },
      limit(n) { seen.limit = n; out = out.slice(0, n); return this; },
      lean() { return Promise.resolve(out); },
    };
  },
});
const call = async (user, body, docs) => {
  const routes = {};
  const seen = {};
  H.register(
    { post: (p, auth, fn) => { routes[p] = { auth, fn }; } },
    '/api/v1/campaign/',
    { Auth: 'AUTH', getTenantDB: async () => ({ models: { call_notes_with_disposition: fakeModel(docs, seen) } }) },
  );
  const r = routes['/api/v1/campaign/call-script/answers'];
  assert.ok(r, 'route registered');
  assert.equal(r.auth, 'AUTH', 'behind Auth');
  let status = 200;
  let payload;
  const res = { status(s) { status = s; return this; }, send(b) { payload = b; return this; }, json(b) { payload = b; return this; } };
  await r.fn({ user, body }, res);
  return { status, payload, seen };
};
const doc = (i) => ({ _id: `r${i}`, disposition: { uuid: 'u-agent' }, scriptId: SCRIPT, script_answers: { a: i }, updatedAt: new Date() });

test('the route answers rows newest first and says when it stopped short', async () => {
  const { status, payload, seen } = await call(owner, { scriptId: SCRIPT, max_rows: 2 }, [doc(1), doc(2), doc(3)]);
  assert.equal(status, 200);
  assert.equal(seen.limit, 3);
  assert.equal(payload.data.result.rows.length, 2);
  assert.equal(payload.data.result.truncated, true);
  assert.equal(payload.data.result.reach, 'company');
});

test('the route refuses a bad request with 422 and writes nothing', async () => {
  const { status, payload } = await call(owner, { nope: 1 }, []);
  assert.equal(status, 422);
  assert.match(payload.error.message, /not allowed/);
});

test('an agent through the route is scoped to their own calls', async () => {
  const { seen, payload } = await call(agent, { scriptId: SCRIPT }, [doc(1)]);
  assert.equal(seen.filter['disposition.uuid'], 'u-agent');
  assert.equal(payload.data.result.reach, 'own');
});

test('patched files carry the route (when given)', { skip: !process.env.BUNDLE && !process.env.GATEWAY }, () => {
  if (process.env.BUNDLE) {
    const text = fs.readFileSync(process.env.BUNDLE, 'utf8');
    assert.ok(text.includes(H.MARK));
    assert.ok(text.includes('mcm-script-answers.cjs'));
  }
  if (process.env.GATEWAY) {
    const text = fs.readFileSync(process.env.GATEWAY, 'utf8');
    assert.ok(text.includes(H.MARK));
    assert.ok(text.includes('"/call-script/answers"'));
  }
});
