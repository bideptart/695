'use strict';
/* MCM_CAMPAIGN_PACING_V2 - the helper's rules, on their own. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const H = require(path.join(__dirname, '..', 'mcm-campaign-pacing-v2.cjs'));

const TODAY_SORT = { startExecutionDate: 1, createdAt: 1, _id: 1 };

test('lead order: missing, blank, unknown and "highest_priority" all keep the sort the dialer always used', () => {
  for (const ds of [undefined, null, {}, { lead_order: '' }, { lead_order: null }, { lead_order: 'random' }, { lead_order: 'highest_priority' }, { lead_order: 42 }]) {
    assert.deepEqual(H.leadSort(ds), TODAY_SORT, JSON.stringify(ds));
    assert.deepEqual(Object.keys(H.leadSort(ds)), Object.keys(TODAY_SORT));
    assert.deepEqual(H.reservedSort(ds), { reservedAt: 1, _id: 1 });
  }
  assert.deepEqual(H.leadSort({ lead_order: 'oldest_due' }), TODAY_SORT);
});

test('lead order: newest and fewest attempts', () => {
  assert.deepEqual(H.leadSort({ lead_order: 'newest' }), { createdAt: -1, _id: -1 });
  assert.deepEqual(H.leadSort({ lead_order: ' NEWEST ' }), { createdAt: -1, _id: -1 });
  assert.deepEqual(H.leadSort({ lead_order: 'fewest_attempts' }), { totalCallAttempts: 1, startExecutionDate: 1, createdAt: 1, _id: 1 });
  // key ORDER is the sort's meaning in Mongo
  assert.deepEqual(Object.keys(H.reservedSort({ lead_order: 'fewest_attempts' })), ['reservedAt', 'totalCallAttempts', 'startExecutionDate', 'createdAt', '_id']);
  assert.deepEqual(Object.keys(H.reservedSort({ lead_order: 'newest' })), ['reservedAt', 'createdAt', '_id']);
});

test('lead sort is a fresh object each time (a caller may not change the table)', () => {
  const a = H.leadSort({ lead_order: 'newest' });
  a.createdAt = 1;
  assert.deepEqual(H.leadSort({ lead_order: 'newest' }), { createdAt: -1, _id: -1 });
});

test('pacing mode: only "fixed" is fixed', () => {
  assert.equal(H.pacingModeOf(undefined), 'adaptive');
  assert.equal(H.pacingModeOf({}), 'adaptive');
  assert.equal(H.pacingModeOf({ pacing_mode: 'adaptive' }), 'adaptive');
  assert.equal(H.pacingModeOf({ pacing_mode: 'other' }), 'adaptive');
  assert.equal(H.pacingModeOf({ pacing_mode: 'FIXED' }), 'fixed');
});

const settings = { maxCallsPerAgent: 2.5, targetAbandonRate: 3 };
const counters = (o) => ({ dialed: 0, answeredLive: 0, abandoned: 0, ...o });

test('adaptive hands the call straight to the engine function, unchanged', () => {
  const seen = [];
  const adaptive = (...args) => { seen.push(args); return { callsPerAgent: 1.7, adjustment: 0.75, connectRateUsed: 0.4 }; };
  const c = counters({ dialed: 20 });
  for (const ds of [undefined, {}, { pacing_mode: 'adaptive' }, { pacing_mode: 'x' }]) {
    assert.deepEqual(H.callsPerAgent(ds, c, settings, 0.8, adaptive), { callsPerAgent: 1.7, adjustment: 0.75, connectRateUsed: 0.4 });
  }
  assert.equal(seen.length, 4);
  assert.deepEqual(seen[0], [c, settings, 0.8]);
});

test('fixed: exactly the ratio, whatever the answer rate', () => {
  const never = () => { throw new Error('adaptive must not run'); };
  const ds = { pacing_mode: 'fixed' };
  assert.equal(H.callsPerAgent(ds, counters({}), settings, 0.8, never).callsPerAgent, 2.5);
  assert.equal(H.callsPerAgent(ds, counters({ dialed: 100, answeredLive: 90 }), settings, 0.8, never).callsPerAgent, 2.5);
  assert.equal(H.callsPerAgent(ds, counters({ dialed: 100, answeredLive: 5 }), settings, 0.6, never).adjustment, 0.6);
});

test('fixed: over the abandon cap -> 1 per agent; back under -> the ratio again', () => {
  const never = () => { throw new Error('adaptive must not run'); };
  const ds = { pacing_mode: 'fixed' };
  const over = H.callsPerAgent(ds, counters({ answeredLive: 40, abandoned: 2 }), settings, 0.8, never); // 5% > 3%
  assert.equal(over.callsPerAgent, 1);
  assert.equal(over.overCap, true);
  assert.equal(H.callsPerAgent(ds, counters({ answeredLive: 100, abandoned: 2 }), settings, 0.8, never).callsPerAgent, 2.5); // 2% < 3%
  // under 5 live answers the rate is not trusted, as in adaptive
  assert.equal(H.callsPerAgent(ds, counters({ answeredLive: 4, abandoned: 3 }), settings, 0.8, never).callsPerAgent, 2.5);
});

test('fixed: ratio clamped 1..15 like the engine', () => {
  const never = () => { throw new Error('no'); };
  assert.equal(H.callsPerAgent({ pacing_mode: 'fixed' }, counters({}), { maxCallsPerAgent: 40, targetAbandonRate: 3 }, 0.8, never).callsPerAgent, 15);
  assert.equal(H.callsPerAgent({ pacing_mode: 'fixed' }, counters({}), { maxCallsPerAgent: 0.2, targetAbandonRate: 3 }, 0.8, never).callsPerAgent, 1);
});

test('predictive floor: kept on adaptive, not applied on fixed', () => {
  assert.equal(H.floorAgents({}, 3), 3);
  assert.equal(H.floorAgents({ pacing_mode: 'fixed' }, 3), undefined);
  assert.equal(H.belowFloor({}, true), true);
  assert.equal(H.belowFloor({ pacing_mode: 'fixed' }, true), false);
});

test('features say what the website may offer', () => {
  const f = H.features();
  assert.equal(f.pacingV2, true);
  assert.equal(f.holdAgent, true);
  assert.deepEqual(f.leadOrders, ['oldest_due', 'newest', 'fewest_attempts']);
  assert.deepEqual(f.pacingModes, ['adaptive', 'fixed']);
});
