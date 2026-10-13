'use strict';
/* MCM_DIALER_READY_AGENTS_V1 - the helper's rules, against fake models. No database, no switch. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../mcm-ready-agents.cjs');

const NOW = Date.UTC(2026, 9, 13, 10, 45, 0);
const NOW_SEC = Math.floor(NOW / 1000);
const DOMAIN = '1787400463485.mycountrymobile.com';
const CQ = 'q-campaign';
const OQ = 'q-sales';

const row = (uuid, ext, queue, status, extra = {}) => ({
  _id: `${queue}-${ext}-${Math.random()}`,
  queue_uuid: queue,
  name: `${ext}@${DOMAIN}`,
  status,
  state: status === 'Logged Out' ? 'Logged Out' : 'Waiting',
  user_detail: { user_uuid: uuid, extension: ext, name: `Agent ${ext}` },
  ...extra,
});

/* A tiny stand-in for the mongoose models the helper reads. */
const fakeModels = ({ roster = [], agentRows = [], queues = [{ _id: CQ, company_uuid: 'co' }, { _id: OQ, company_uuid: 'co' }], throwRoster = false, throwAgents = false } = {}) => {
  const q = (list) => ({ select() { return this; }, lean: async () => list });
  return {
    campaign_event_logs: {
      find: (filter) => {
        if (throwRoster) throw new Error('not authorised');
        return q(roster.filter((d) => d.campaignDetail.campaignId === filter['campaignDetail.campaignId']));
      },
    },
    queues: { find: (filter) => q(queues.filter((x) => x.company_uuid === filter.company_uuid)) },
    Agent: {
      find: (filter) => {
        if (throwAgents) throw new Error('refused');
        const ids = filter.queue_uuid.$in.map(String);
        const uuids = filter['user_detail.user_uuid'].$in;
        return q(agentRows.filter((r) => ids.includes(String(r.queue_uuid)) && uuids.includes(r.user_detail.user_uuid)));
      },
    },
  };
};

const campaignState = (mode = 'PROGRESSIVE', calls = [], wrap = 0) => ({
  campaignId: 'c1',
  campaign: { _id: 'c1', dialMethod: mode, company_uuid: 'co', dialerSetting: { wrapup_time: wrap } },
  liveCalls: () => calls,
});

const rosterOf = (...uuids) => [{ campaignDetail: { campaignId: 'c1' }, userDetail: uuids.map((u) => ({ user_uuid: u })) }];

const quiet = async (fn) => {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
};

const verdicts = async ({ mode, roster, agentRows, campaignRows, calls, wrap, busy = new Set(), ...rest }) =>
  quiet(async () => {
    H._reset();
    const models = fakeModels({ roster, agentRows, ...rest });
    const ctx = await H.readyContext({ models, state: campaignState(mode, calls, wrap), queue: { _id: CQ }, rows: campaignRows, now: NOW });
    return campaignRows.map((r) => H.gate(ctx, r, busy.has(r.user_detail.extension)));
  });

test('13 Oct: two members, campaign rows Available, nobody joined and both off duty -> nobody is free', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 3600 });
  const c2 = row('u2', '7242', CQ, 'Available', { last_status_change: NOW_SEC - 3600 });
  const agentRows = [c1, c2, row('u1', '1000', OQ, 'Logged Out', { last_status_change: NOW_SEC - 60 }), row('u2', '7242', OQ, 'Logged Out', { last_status_change: NOW_SEC - 60 })];
  const v = await verdicts({ roster: [], agentRows, campaignRows: [c1, c2] });
  assert.deepEqual(v.map((x) => x && x.duty), ['offline', 'offline']);
  assert.match(v[0].why, /has not joined/);
});

test('joined but off duty as the portal shows (newest row Logged Out) -> not free', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 3600 });
  const agentRows = [c1, row('u1', '1000', OQ, 'Logged Out', { last_status_change: NOW_SEC - 60 })];
  const [v] = await verdicts({ roster: rosterOf('u1'), agentRows, campaignRows: [c1] });
  assert.equal(v.duty, 'offline');
  assert.match(v.why, /off duty/);
});

test('joined and on duty on every row -> passes (the engine rules decide the rest)', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 60 });
  const agentRows = [c1, row('u1', '1000', OQ, 'Available', { last_status_change: NOW_SEC - 60 })];
  const [v] = await verdicts({ roster: rosterOf('u1'), agentRows, campaignRows: [c1] });
  assert.equal(v, null);
});

test('rows disagree: the newest row wins, exactly as the portal chip', async () => {
  const c1 = row('u1', '1000', CQ, 'Logged Out', { last_status_change: NOW_SEC - 600 });
  const agentRows = [c1, row('u1', '1000', OQ, 'Available', { last_status_change: NOW_SEC - 30 })];
  const [v] = await verdicts({ roster: rosterOf('u1'), agentRows, campaignRows: [c1] });
  assert.equal(v, null, 'newest says on duty');
  const d = H.personDuty(agentRows);
  assert.equal(d.duty, 'on_duty');
});

test('on a break, stopped for missed calls, or a parked break -> not free', async () => {
  const mk = (extra, other) => {
    const c = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 600, ...extra });
    return { c, rows: [c, row('u1', '1000', OQ, other || 'Available', { last_status_change: NOW_SEC - 30, ...extra })] };
  };
  let t = mk({}, 'On Break');
  assert.equal((await verdicts({ roster: rosterOf('u1'), agentRows: t.rows, campaignRows: [t.c] }))[0].duty, 'break');
  t = mk({ no_answer_count: 3, max_no_answer: 3 });
  assert.match((await verdicts({ roster: rosterOf('u1'), agentRows: t.rows, campaignRows: [t.c] }))[0].why, /missed calls/);
  t = mk({ pending_duty: { duty: 'off_duty' } });
  assert.equal((await verdicts({ roster: rosterOf('u1'), agentRows: t.rows, campaignRows: [t.c] }))[0].duty, 'offline');
});

test('on a call or ringing on ANOTHER queue -> on_call; a stale ring is ignored', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 600 });
  let other = row('u1', '1000', OQ, 'Available', { state: 'In a queue call', last_status_change: NOW_SEC - 30 });
  assert.equal((await verdicts({ roster: rosterOf('u1'), agentRows: [c1, other], campaignRows: [c1] }))[0].duty, 'on_call');
  other = row('u1', '1000', OQ, 'Available', { state: 'Receiving', last_status_change: NOW_SEC - 10 });
  assert.equal((await verdicts({ roster: rosterOf('u1'), agentRows: [c1, other], campaignRows: [c1] }))[0].duty, 'on_call');
  other = row('u1', '1000', OQ, 'Available', { state: 'Receiving', last_status_change: NOW_SEC - 3600 });
  assert.equal((await verdicts({ roster: rosterOf('u1'), agentRows: [c1, other], campaignRows: [c1] }))[0], null);
});

test('wrap-up: from any row, and from a call the engine saw end', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 600 });
  let other = row('u1', '1000', OQ, 'Available', { last_status_change: NOW_SEC - 600, last_bridge_end: NOW_SEC - 5 });
  let [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1, other], campaignRows: [c1], wrap: 30 });
  assert.equal(v.duty, 'wrap_up');
  assert.equal(v.freeInSec, 25);
  other = row('u1', '1000', OQ, 'Available', { last_status_change: NOW_SEC - 600, last_bridge_end: NOW_SEC - 40 });
  [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1, other], campaignRows: [c1], wrap: 30 });
  assert.equal(v, null, 'wrap-up over');
  const calls = [{ status: 'ended', bridgedAt: NOW - 60000, endedAt: NOW - 10000, agentExtension: '1000' }];
  [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1], campaignRows: [c1], wrap: 30, calls });
  assert.equal(v.duty, 'wrap_up', 'the row never got last_bridge_end, the engine saw the call end');
  [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1], campaignRows: [c1], wrap: 0, calls });
  assert.equal(v, null, 'no wrap-up configured');
});

test('fail safe: roster or duty unreadable -> nobody is free', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 60 });
  let [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1], campaignRows: [c1], throwRoster: true });
  assert.equal(v.duty, 'offline');
  assert.match(v.why, /roster could not be read/);
  [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1], campaignRows: [c1], throwAgents: true });
  assert.equal(v.duty, 'offline');
  assert.match(v.why, /duty could not be read/);
  const noUuid = { ...c1, user_detail: { extension: '1000' } };
  [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1], campaignRows: [noUuid] });
  assert.equal(v.duty, 'offline');
});

test('a company id that matches no queue still reads the campaign row itself', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 60 });
  const [v] = await verdicts({ roster: rosterOf('u1'), agentRows: [c1], campaignRows: [c1], queues: [] });
  assert.equal(v, null);
});

test('several roster rows for one campaign: a person on any of them is joined', async () => {
  const c1 = row('u1', '1000', CQ, 'Available', { last_status_change: NOW_SEC - 60 });
  const roster = [
    { campaignDetail: { campaignId: 'c1' }, userDetail: [{ user_uuid: 'u2' }] },
    { campaignDetail: { campaignId: 'c1' }, userDetail: [{ user_uuid: 'u1' }] },
    { campaignDetail: { campaignId: 'other' }, userDetail: [{ user_uuid: 'u3' }] },
  ];
  const [v] = await verdicts({ roster, agentRows: [c1], campaignRows: [c1] });
  assert.equal(v, null);
});

test('Inbound and Preview campaigns are not gated', async () => {
  const c1 = row('u1', '1000', CQ, 'Available');
  for (const mode of ['INBOUND', 'PREVIEW']) {
    const [v] = await verdicts({ mode, roster: [], agentRows: [c1], campaignRows: [c1] });
    assert.equal(v, null, mode);
  }
});

test('one seat per person: duplicate Agent rows collapse to the first', () => {
  const a = row('u1', '1000', CQ, 'Available');
  const b = row('u1', '1000', CQ, 'Available');
  const c = row('u2', '7242', CQ, 'Available');
  assert.deepEqual(H.onePerPerson([a, b, c]), [a, c]);
});

test('the local dutyOfRow reads statuses as the portal does', () => {
  const of = (status, state) => H.localDutyOfRow({ status, state });
  assert.equal(of('Available', 'Waiting'), 'on_duty');
  assert.equal(of('Available (On Demand)', 'Waiting'), 'on_duty');
  assert.equal(of('On Break', 'Idle'), 'on_break');
  assert.equal(of('Logged Out', 'Logged Out'), 'off_duty');
  assert.equal(of('Available', 'Logged Out'), 'off_duty');
  assert.equal(of('In a queue call', 'In a queue call'), 'on_duty');
  assert.equal(of('', ''), 'off_duty');
});
