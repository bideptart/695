'use strict';
/* MCM_CAMPAIGN_CALLBACKS_V1 - the helper's rules and its three routes, against
   fake models. No database, no campaign-api needed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../mcm-campaign-callbacks.cjs');

const NOW = new Date(Date.UTC(2026, 9, 12, 10, 0, 0));
const COMPANY = 'co-1';
const AGENT = { user_uuid: 'u-ka', extension: '1001', role: 'AGENT', company_uuid: COMPANY, first_name: 'Kamran', last_name: 'Ansari' };
const MATE = { user_uuid: 'u-vg', extension: '1002', first_name: 'Vivek', last_name: 'Gupta' };
const BOSS = { user_uuid: 'u-rp', extension: '1003', role: 'MANAGER', company_uuid: COMPANY, first_name: 'Riya', last_name: 'Pandey' };
const NOEXT = { user_uuid: 'u-nx', extension: '', first_name: 'No', last_name: 'Phone' };

/* ---- pure rules ---- */

test('reach: owner and supervisor roles see the company, everyone else their own', () => {
  for (const r of ['ADMIN', 'SUPER-ADMIN', 'super_admin', 'MANAGER', 'SUB-ADMIN', 'sub_admin']) assert.equal(H.reachOf(r), 'company', r);
  for (const r of ['AGENT', 'USER', '', null, 'Team Lead', 'SUPERVISOR']) assert.equal(H.reachOf(r), 'own', String(r));
});

test('an agent may change a callback they own, handed on, or booked for the team - nothing else', () => {
  const me = { user_uuid: 'u-ka', extension: '1001' };
  assert.equal(H.refusalFor('own', { ownerExtension: '1001' }, me), '');
  assert.equal(H.refusalFor('own', { ownerExtension: '1002', callbackPassedBy: 'u-ka' }, me), '');
  assert.equal(H.refusalFor('own', { ownerExtension: null, assignedTo: 'u-ka' }, me), '');
  assert.notEqual(H.refusalFor('own', { ownerExtension: '1002' }, me), '');
  assert.notEqual(H.refusalFor('own', { ownerExtension: null, assignedTo: 'u-vg' }, me), '', 'a pool callback someone else booked');
  assert.notEqual(H.refusalFor('own', { ownerExtension: '1002', assignedTo: 'u-ka' }, me), '', 'assignedTo alone is not ownership');
  assert.equal(H.refusalFor('company', { ownerExtension: '1002' }, me), '');
});

test('an agent with no extension owns nothing by extension', () => {
  assert.notEqual(H.refusalFor('own', { ownerExtension: '' }, { user_uuid: 'u-x', extension: '' }), '');
});

test('times: future, at most 30 days (with an hour of slack), readable', () => {
  assert.ok(H.parseAt(new Date(NOW.getTime() + 3600e3).toISOString(), NOW).at);
  assert.equal(H.parseAt(new Date(NOW.getTime() - 5 * 60e3).toISOString(), NOW).error, 'Pick a time in the future.');
  assert.ok(H.parseAt(new Date(NOW.getTime() - 30e3).toISOString(), NOW).at, 'a few seconds of clock skew is fine');
  assert.equal(H.parseAt(new Date(NOW.getTime() + 32 * 864e5).toISOString(), NOW).error, 'Up to 30 days ahead.');
  assert.equal(H.parseAt('soon', NOW).error, 'That time cannot be read.');
  assert.equal(H.parseAt('', NOW).error, 'That time cannot be read.');
});

test('pass targets: the team, or a campaign member with an extension', () => {
  const campaign = { members: [AGENT, MATE, NOEXT] };
  const lead = { ownerExtension: '1001' };
  assert.deepEqual(H.passTarget('TEAM', campaign, lead), { team: true, extension: null, user_uuid: null, name: null });
  assert.equal(H.passTarget('team', campaign, { ownerExtension: null }).error, 'It is already with the team.');
  const given = H.passTarget('u-vg', campaign, lead);
  assert.equal(given.extension, '1002');
  assert.equal(given.name, 'Vivek Gupta');
  assert.match(H.passTarget('u-zz', campaign, lead).error, /not on this campaign's team/);
  assert.match(H.passTarget('u-nx', campaign, lead).error, /no extension/);
  assert.equal(H.passTarget('u-ka', campaign, lead).error, 'It is already theirs.');
  assert.equal(H.passTarget('', campaign, lead).error, 'Say who should take it.');
});

test('mine: owned, handed on, booked for the team, or the team pool of my campaigns', () => {
  const f = H.mineFilter(COMPANY, { user_uuid: 'u-ka', extension: '1001' }, ['c1']);
  assert.equal(f.company_uuid, COMPANY);
  assert.equal(f.requestStatus, 'CALLBACK_SCHEDULED');
  assert.deepEqual(f.$or[0], { ownerExtension: '1001' });
  assert.deepEqual(f.$or[1], { callbackPassedBy: 'u-ka' });
  assert.equal(f.$or.length, 4);
  const none = H.mineFilter(COMPANY, { user_uuid: '', extension: '' }, []);
  assert.deepEqual(none.$or, [{ _id: null }], 'nobody: matches nothing rather than everything');
});

test('a row names the owner, who booked it and who handed it on', () => {
  const lead = {
    _id: 'l1', campaignId: 'c1', contactName: 'Priya Sharma', contactNumber: '+15550100', startExecutionDate: NOW,
    ownerExtension: '1002', assignedTo: 'u-ka', callbackPassedBy: 'u-ka', totalCallAttempts: 2, remainingCallAttempts: 1,
    notes: [{ note: 'first' }, { note: 'Call me after lunch' }],
    reservedTo: 'u-vg', reservationExpiresAt: new Date(NOW.getTime() + 60e3),
  };
  const row = H.rowOf(lead, { members: [AGENT, MATE] }, NOW);
  assert.equal(row.ownerName, 'Vivek Gupta');
  assert.equal(row.ownerUuid, 'u-vg');
  assert.equal(row.bookedByName, 'Kamran Ansari');
  assert.equal(row.passedByName, 'Kamran Ansari');
  assert.equal(row.note, 'Call me after lunch');
  assert.equal(row.heldBy, 'u-vg');
  assert.equal(row.at, NOW.toISOString());
  const pool = H.rowOf({ ...lead, ownerExtension: null, reservedTo: null }, { members: [] }, NOW);
  assert.equal(pool.ownerName, null);
  assert.equal(pool.heldBy, null);
  const stranger = H.rowOf({ ...lead, ownerExtension: '7777' }, { members: [] }, NOW);
  assert.equal(stranger.ownerName, 'Extension 7777');
});

/* ---- the routes, against fake models ---- */

class FakeId {
  constructor(v) { this.v = String(v); }
  toString() { return this.v; }
  static isValid(v) { return /^[a-f0-9]{24}$/.test(String(v)); }
}
const mongoose = { Types: { ObjectId: FakeId } };
const id = (n) => String(n).padStart(24, '0');

const matches = (doc, filter) => Object.entries(filter).every(([k, cond]) => {
  if (k === '$or') return cond.some((c) => matches(doc, c));
  if (k === '$and') return cond.every((c) => matches(doc, c));
  const val = k === '_id' ? String(doc._id) : doc[k];
  if (cond && typeof cond === 'object' && !(cond instanceof FakeId) && !(cond instanceof Date)) {
    if ('$ne' in cond) return val !== cond.$ne;
    if ('$in' in cond) return cond.$in.map(String).includes(String(val));
    if ('$lte' in cond) return val != null && new Date(val) <= cond.$lte;
    if ('$exists' in cond) return (val !== undefined) === cond.$exists;
  }
  if (cond instanceof FakeId) return String(val) === String(cond);
  if (cond === null) return val === null || val === undefined;
  return val === cond;
});

const fakeModel = (docs) => ({
  docs,
  writes: [],
  find(filter) {
    const rows = docs.filter((d) => matches(d, filter));
    const q = { setOptions: () => q, sort: () => q, limit: () => q, lean: async () => rows };
    return q;
  },
  findOne(filter) {
    return { lean: async () => docs.find((d) => matches(d, filter)) || null };
  },
  async updateOne(filter, update, opts) {
    this.writes.push({ filter, update, opts });
    const doc = docs.find((d) => matches(d, filter));
    if (!doc) return { matchedCount: 0 };
    Object.assign(doc, update.$set || {});
    return { matchedCount: 1 };
  },
});

const C1 = id('c1');
const setup = () => {
  const campaigns = fakeModel([
    { _id: C1, company_uuid: COMPANY, name: 'Renewals Q4', dialMethod: 'PREVIEW', members: [AGENT, MATE, BOSS] },
  ]);
  const leads = fakeModel([
    { _id: id(1), campaignId: C1, company_uuid: COMPANY, requestStatus: 'CALLBACK_SCHEDULED', contactName: 'Mine', ownerExtension: '1001', assignedTo: 'u-ka' },
    { _id: id(2), campaignId: C1, company_uuid: COMPANY, requestStatus: 'CALLBACK_SCHEDULED', contactName: 'Theirs', ownerExtension: '1002', assignedTo: 'u-vg' },
    { _id: id(3), campaignId: C1, company_uuid: COMPANY, requestStatus: 'COMPLETED', contactName: 'Done', ownerExtension: '1001' },
    { _id: id(4), campaignId: C1, company_uuid: 'other', requestStatus: 'CALLBACK_SCHEDULED', contactName: 'Other company', ownerExtension: '1001' },
    { _id: id(5), campaignId: C1, company_uuid: COMPANY, requestStatus: 'CALLBACK_SCHEDULED', contactName: 'Held', ownerExtension: '1001', reservedTo: 'u-vg', reservationExpiresAt: new Date(Date.now() + 60e3) },
  ]);
  // the campaign find for "mine" filters on 'members.user_uuid'
  const origFind = campaigns.find.bind(campaigns);
  campaigns.find = (filter) => {
    if (filter['members.user_uuid']) {
      const rows = campaigns.docs.filter((c) => c.company_uuid === filter.company_uuid && c.members.some((m) => m.user_uuid === filter['members.user_uuid']));
      const q = { lean: async () => rows };
      return q;
    }
    return origFind({ ...filter, _id: { $in: filter._id.$in } });
  };
  const routes = {};
  const router = { post: (p, auth, handler) => { routes[p] = handler; } };
  H.register(router, '/api/v1/campaign/', {
    Auth: () => {},
    mongoose,
    getMainDB: async () => ({ models: { campaign: campaigns } }),
    getTenantDB: async () => ({ models: { campaign_number: leads } }),
  });
  const call = async (name, user, body) => {
    let status = 0;
    let payload = null;
    const res = {
      status(s) { status = s; return res; },
      send(p) { payload = p; return res; },
      json(p) { payload = p; return res; },
    };
    await routes['/api/v1/campaign/callbacks/' + name]({ user, body }, res);
    return { status, payload };
  };
  return { leads, call, routes };
};

test('three routes are registered under the campaign path', () => {
  const { routes } = setup();
  assert.deepEqual(Object.keys(routes).sort(), [
    '/api/v1/campaign/callbacks/list',
    '/api/v1/campaign/callbacks/pass',
    '/api/v1/campaign/callbacks/reschedule',
  ]);
});

test('list: an agent sees their own open callbacks in their company only, and may not ask for the team', async () => {
  const { call } = setup();
  const mine = await call('list', AGENT, { scope: 'mine' });
  assert.equal(mine.status, 200);
  const names = mine.payload.data.result.rows.map((r) => r.contactName).sort();
  assert.deepEqual(names, ['Held', 'Mine']);
  assert.equal(mine.payload.data.result.marker, H.MARK);
  assert.equal(mine.payload.data.result.campaigns[0].members.length, 3);
  const team = await call('list', AGENT, { scope: 'team' });
  assert.equal(team.status, 403);
});

test('list: a supervisor sees the whole company team', async () => {
  const { call } = setup();
  const team = await call('list', BOSS, { scope: 'team' });
  assert.equal(team.status, 200);
  assert.deepEqual(team.payload.data.result.rows.map((r) => r.contactName).sort(), ['Held', 'Mine', 'Theirs']);
});

test('reschedule: moves the dialler time on the lead and clears any reservation', async () => {
  const { call, leads } = setup();
  const at = new Date(Date.now() + 2 * 3600e3).toISOString();
  const r = await call('reschedule', AGENT, { id: id(1), at, note: 'Asked for a later time' });
  assert.equal(r.status, 200);
  const lead = leads.docs.find((d) => d._id === id(1));
  assert.equal(new Date(lead.startExecutionDate).toISOString(), at);
  assert.equal(lead.reservedTo, null);
  assert.equal(lead.callbackLastChange.action, 'moved');
  assert.deepEqual(leads.writes[0].opts, { strict: false });
  assert.equal(leads.writes[0].update.$push.notes.note, 'Callback moved: Asked for a later time');
});

test("reschedule: an agent cannot move someone else's, a closed one, or another company's", async () => {
  const { call } = setup();
  const at = new Date(Date.now() + 3600e3).toISOString();
  assert.equal((await call('reschedule', AGENT, { id: id(2), at })).status, 403);
  assert.equal((await call('reschedule', AGENT, { id: id(3), at })).status, 404);
  assert.equal((await call('reschedule', AGENT, { id: id(4), at })).status, 404);
  assert.equal((await call('reschedule', AGENT, { id: 'nope', at })).status, 422);
  assert.equal((await call('reschedule', AGENT, { id: id(1), at: '2020-01-01T00:00:00Z' })).status, 422);
});

test('reschedule: not while somebody else has the contact on screen', async () => {
  const { call } = setup();
  const r = await call('reschedule', AGENT, { id: id(5), at: new Date(Date.now() + 3600e3).toISOString() });
  assert.equal(r.status, 409);
});

test('reschedule: a supervisor may move anyone\'s', async () => {
  const { call } = setup();
  assert.equal((await call('reschedule', BOSS, { id: id(2), at: new Date(Date.now() + 3600e3).toISOString() })).status, 200);
});

test('pass: to the team clears the owner; to a person sets their extension; records who handed it on', async () => {
  const { call, leads } = setup();
  const toTeam = await call('pass', AGENT, { id: id(1), to: 'TEAM' });
  assert.equal(toTeam.status, 200);
  const lead = leads.docs.find((d) => d._id === id(1));
  assert.equal(lead.ownerExtension, null);
  assert.equal(lead.callbackPassedBy, 'u-ka');
  assert.equal(lead.callbackLastChange.action, 'team');
  // still the passer's to take back
  const back = await call('pass', AGENT, { id: id(1), to: 'u-vg' });
  assert.equal(back.status, 200);
  assert.equal(lead.ownerExtension, '1002');
  assert.equal(lead.assignedTo, 'u-vg');
  assert.equal(back.payload.data.result.name, 'Vivek Gupta');
});

test("pass: an agent cannot hand on someone else's; a supervisor can; outsiders are refused", async () => {
  const { call } = setup();
  assert.equal((await call('pass', AGENT, { id: id(2), to: 'TEAM' })).status, 403);
  assert.equal((await call('pass', BOSS, { id: id(2), to: 'u-zz' })).status, 422);
  assert.equal((await call('pass', BOSS, { id: id(2), to: 'u-ka' })).status, 200);
});
