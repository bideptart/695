'use strict';
/* MCM_CAMPAIGN_TEAM_LEADS_V1 - the helper on its own (no bundle needed). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDb } = require('./fake-db.cjs');
const H = require('../mcm-campaign-team-leads.cjs');

const { dayIn, startOfDayIn, fileNameOf, phoneVariants, countDncNumbers, normalizeMember, pickRow, parseAt, roleColumnOf } = H._internals;

test('days: the campaign zone decides the day; start of today in a zone', () => {
  const at = new Date('2026-10-19T02:30:00Z');
  assert.equal(dayIn('America/New_York', at), '2026-10-18');
  assert.equal(dayIn('Asia/Kolkata', at), '2026-10-19');
  assert.equal(dayIn('Not/AZone', at), '2026-10-19', 'an unknown zone falls back to UTC');
  assert.equal(startOfDayIn('America/New_York', at).toISOString(), '2026-10-18T04:00:00.000Z');
  assert.equal(startOfDayIn('Asia/Kolkata', at).toISOString(), '2026-10-18T18:30:00.000Z');
  assert.equal(startOfDayIn('UTC', at).toISOString(), '2026-10-19T00:00:00.000Z');
  assert.equal(startOfDayIn('Europe/London', new Date('2026-07-01T12:00:00Z')).toISOString(), '2026-06-30T23:00:00.000Z');
});

test('noteSkip: ignores a call it cannot place, counts once per lead / reason / day, never throws', async () => {
  H._reset();
  const db = makeDb(['compliance_skips', 'compliance_counters']);
  db.colls.compliance_skips.unique = ['campaignId', 'leadId', 'day', 'reason'];
  const get = async () => db;
  assert.equal(H.noteSkip('martians', { campaignId: 'c', company_uuid: 'co', leadId: 'l' }, get), false);
  assert.equal(H.noteSkip('dnc', { campaignId: '', company_uuid: 'co', leadId: 'l' }, get), false);
  assert.equal(H.noteSkip('dnc', { campaignId: 'c', company_uuid: 'co', leadId: 'l' }, null), false);
  assert.equal(H.noteSkip('dnc', null, get), false);
  const ctx = { campaignId: 'c1', company_uuid: 'co', leadId: 'l1', timezone: 'UTC' };
  assert.equal(H.noteSkip('dnc', ctx, get), true);
  assert.equal(H.noteSkip('dnc', ctx, get), false, 'the same lead again: not even a database call');
  H.noteSkip('hours', ctx, get);
  H.noteSkip('dnc', { ...ctx, leadId: 'l2' }, get);
  await H.flush();
  assert.equal(db.colls.compliance_skips.docs.length, 3);
  const c = db.colls.compliance_counters.docs[0];
  assert.deepEqual([c.dncBlocked, c.outsideHours, c.heldNoConsent || 0], [2, 1, 0]);
  /* another process already counted it: the upsert finds the row, the counter is not raised */
  H._reset();
  H.noteSkip('dnc', ctx, get);
  await H.flush();
  assert.equal(db.colls.compliance_counters.docs[0].dncBlocked, 2);
  /* a site without the zone uses the one learnt from another site */
  H._reset();
  H.noteSkip('dnc', { campaignId: 'c9', company_uuid: 'co', leadId: 'x', timezone: 'Pacific/Kiritimati' }, get);
  H.noteSkip('hours', { campaignId: 'c9', company_uuid: 'co', leadId: 'y' }, get);
  await H.flush();
  const days = db.colls.compliance_skips.docs.filter((d) => d.campaignId === 'c9').map((d) => d.day);
  assert.equal(days[0], days[1]);
  /* indexes are asked for once per process */
  const idx = db.colls.compliance_skips.indexes.map((i) => i.opts.name);
  assert.ok(idx.includes('mcm_skip_once_per_day') && idx.includes('mcm_skip_ttl_40d'));
  assert.equal(db.colls.compliance_skips.indexes.find((i) => i.opts.name === 'mcm_skip_ttl_40d').opts.expireAfterSeconds, 40 * 86400);
  /* a getter that throws: still false/true without throwing, warning logged */
  H._reset();
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    assert.equal(H.noteSkip('dnc', ctx, () => { throw new Error('no db'); }), true);
    await H.flush();
  } finally {
    console.error = orig;
  }
  assert.ok(errors.some((e) => /no db/.test(e)));
});

test('complianceSkips: company and window scoped; a read failure leaves the report as it was', async () => {
  H._reset();
  const db = makeDb(['compliance_counters', 'campaign']);
  db.colls.compliance_counters.docs.push(
    { company_uuid: 'co', campaignId: '6c0000000000000000000001', day: '2026-10-10', outsideHours: 1, heldNoConsent: 2, dncBlocked: 3 },
    { company_uuid: 'co', campaignId: '6c0000000000000000000001', day: '2026-10-12', outsideHours: 1 },
    { company_uuid: 'co', campaignId: '6c0000000000000000000001', day: '2026-09-01', outsideHours: 100 },
    { company_uuid: 'other', campaignId: '6c0000000000000000000009', day: '2026-10-10', dncBlocked: 100 },
  );
  db.colls.campaign.docs.push({ _id: '6c0000000000000000000001', company_uuid: 'co', name: 'Spring' });
  const totals = { calls: 1 };
  const out = await H.complianceSkips({ from: '2026-10-01', to: '2026-10-19', totals }, { company_uuid: 'co' }, async () => db);
  assert.deepEqual(totals, { calls: 1, outsideHours: 2, heldNoConsent: 2, dncBlocked: 3 });
  assert.deepEqual(out.byCampaign.map((x) => [x.campaignName, x.outsideHours]), [['Spring', 2]]);
  assert.deepEqual(out.skipsByDay.map((x) => x.day), ['2026-10-12', '2026-10-10']);
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    const t2 = { calls: 1 };
    const bad = await H.complianceSkips({ from: '2026-10-01', to: '2026-10-19', totals: t2 }, { company_uuid: 'co' }, async () => { throw new Error('down'); });
    assert.deepEqual(bad, { skips: null, byCampaign: [], skipsByDay: [] });
    assert.deepEqual(t2, { calls: 1 });
  } finally {
    console.error = orig;
  }
});

test('import helpers: file name, number variants, do-not-call count (lapsed entries do not count)', async () => {
  assert.equal(fileNameOf('/x/tmp/1760000000000_October leads.csv'), 'October leads.csv');
  assert.equal(fileNameOf('plain.csv'), 'plain.csv');
  assert.ok(phoneVariants('+1 (415) 555-0101').includes('+14155550101'));
  assert.deepEqual(phoneVariants('12'), []);
  const db = makeDb(['dnc_numbers']);
  db.colls.dnc_numbers.docs.push(
    { company_uuid: 'co', phone: '+14155550101' },
    { company_uuid: null, phone: '4155550102' },
    { company_uuid: 'other', phone: '+14155550103' },
    { company_uuid: 'co', phone: '+14155550104', expiresAt: new Date(Date.now() - 1000) },
  );
  assert.equal(await countDncNumbers(db.collection('dnc_numbers'), ['+14155550101', '+14155550102', '+14155550103', '+14155550104', '+14155550105'], 'co'), 2);
  assert.equal(await countDncNumbers(null, ['+1'], 'co'), 0);
  assert.equal(await H.logContactImport({ userData: {} }, {}), null, 'no company: nothing written');
});

test('small rules: roles, member shape, which number of a contact, callback times', () => {
  assert.deepEqual(['ADMIN', 'super_admin', 'MANAGER', 'SUB-ADMIN', 'AGENT', 'custom', ''].map(roleColumnOf), ['ADMIN', 'ADMIN', 'SUPERVISOR', 'SUPERVISOR', 'AGENT', 'AGENT', 'AGENT']);
  const m = normalizeMember({ uuid: 'u1', extension: 1001, first_name: ' Ann ', password: 'x' }, 'co');
  assert.deepEqual([m.user_uuid, m.extension, m.first_name, m.company_uuid, 'password' in m], ['u1', '1001', 'Ann', 'co', false]);
  const r = pickRow([
    { _id: 'a', requestStatus: 'COMPLETED' },
    { _id: 'b', requestStatus: 'SCHEDULED', isDnc: true },
    { _id: 'c', requestStatus: 'SCHEDULED', isDnc: false, startExecutionDate: new Date(Date.now() + 1000) },
    { _id: 'd', requestStatus: 'CALLBACK_SCHEDULED', isDnc: false, startExecutionDate: new Date(Date.now() - 1000) },
  ]);
  assert.equal(r._id, 'd');
  const now = new Date();
  assert.ok(parseAt(new Date(now.getTime() + 3600000).toISOString(), now).at);
  assert.match(parseAt('yesterday', now).error, /cannot be read/);
  assert.match(parseAt(new Date(now.getTime() - 3600000).toISOString(), now).error, /future/);
  assert.match(parseAt(new Date(now.getTime() + 40 * 86400000).toISOString(), now).error, /30 days/);
});

test('every route has a policy and only lead/campaign-state is open to agents', () => {
  const routes = Object.keys(H.POLICY);
  assert.equal(routes.length, 10);
  assert.deepEqual(routes.filter((r) => H.POLICY[r] !== 'supervisor'), ['lead/campaign-state']);
  const seen = [];
  const router = { post: (p) => seen.push(p) };
  H.register(router, '/api/v1/campaign/', { Auth: () => {}, mongoose: { Types: { ObjectId: function ObjectId() {} } }, getMainDB: async () => null, getTenantDB: async () => null });
  assert.deepEqual(seen.map((p) => p.replace('/api/v1/campaign/', '')).sort(), routes.slice().sort());
});
