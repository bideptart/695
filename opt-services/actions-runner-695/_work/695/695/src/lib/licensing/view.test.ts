import test from 'node:test';
import assert from 'node:assert/strict';
import { deltaLabel, errorText, fmtDay, fmtDayShort, nameFromEmail, ownPlanCta, parseInvitees, seatSummary, type FeatureDiff } from './view';
import type { LicensingSnapshot, Seat } from './types';
import type { PricingPlan } from './rules';

const plan = (uuid: string, month: number, year: number | null, extra: Partial<PricingPlan> = {}): PricingPlan => ({
  uuid,
  plan_name: uuid,
  cost: [{ type: 'MONTHLY', original_price: month }, ...(year === null ? [] : [{ type: 'YEARLY', original_price: year }])],
  ...extra,
});

test('dates read as day month year', () => {
  assert.equal(fmtDay('2026-11-14'), '14 Nov 2026');
  assert.equal(fmtDayShort('2026-11-04'), '4 Nov');
  assert.equal(fmtDay(null), '');
});

test('invitees: names, emails, duplicates and bad lines', () => {
  const r = parseInvitees('Ann Lee <ann@x.com>\nbob.stone@x.com\nANN@x.com\nnot an email\nCy, cy@x.org');
  assert.deepEqual(r.people, [
    { name: 'Ann Lee', email: 'ann@x.com' },
    { name: 'Bob Stone', email: 'bob.stone@x.com' },
    { name: 'Cy', email: 'cy@x.org' },
  ]);
  assert.deepEqual(r.bad, ['not an email']);
  assert.equal(nameFromEmail('a_b@x.com'), 'A B');
});

test('own plan button words', () => {
  const std = plan('std', 20, 204);
  const pro = plan('pro', 32, 326);
  const talk = plan('ult', 0, null, { billing_model: 'QUOTE' });
  assert.equal(ownPlanCta(std, pro, 'MONTHLY', 'MONTHLY').label, 'Upgrade');
  assert.equal(ownPlanCta(pro, std, 'MONTHLY', 'MONTHLY').label, 'Downgrade');
  assert.equal(ownPlanCta(pro, pro, 'MONTHLY', 'MONTHLY').label, 'Current plan');
  assert.equal(ownPlanCta(pro, pro, 'YEARLY', 'MONTHLY').label, 'Switch to annual billing');
  assert.equal(ownPlanCta(pro, talk, 'MONTHLY', 'MONTHLY').label, 'Talk to sales');
  assert.equal(ownPlanCta(talk, pro, 'MONTHLY', 'MONTHLY').label, 'Change plan');
});

test('seat summary counts', () => {
  const seat = (id: string, status: Seat['status'], personId: string | null): Seat => ({
    id, personId, planUuid: 'p', status, boughtAt: '2026-10-01', assignedAt: null, invitedEmail: null, scheduled: null, addonIds: [], history: [],
  });
  const s = {
    org: { ownerPersonId: 'o' },
    seats: [seat('1', 'assigned', 'o'), seat('2', 'assigned', 'a'), seat('3', 'invited', null), seat('4', 'unassigned', null), seat('5', 'revoked', null)],
  } as unknown as LicensingSnapshot;
  const x = seatSummary(s);
  assert.deepEqual(x, { yours: 1, others: 3, total: 4, assigned: 2, pending: 1, available: 1, used: 3, pct: 75 });
});

test('errors say what to do', () => {
  assert.match(errorText({ ok: false, code: 'short_credits', message: 'The wallet has $5.00; this change needs $32.00.' }), /Add credits/);
  assert.match(errorText({ ok: false, code: 'error', message: '' }), /Nothing was charged/);
  assert.equal(deltaLabel(1300), '+$13.00 a month');
  const d: FeatureDiff = { gains: [], losses: [] };
  assert.equal(d.gains.length, 0);
});

import { payState } from './view';

test('payState: enough credits, short with auto top-up off, short with it on', () => {
  const mk = (bal: number, auto: boolean, src: 'credits' | 'card' = 'credits') =>
    ({
      wallet: { balanceCents: bal, topUpSteps: [5000, 10000], autoTopUp: { on: auto, belowCents: 1000, addCents: 10000 } },
      settings: { pay: { renewal: 'card', seat: src, plan_change: src, addon: 'credits' } },
    }) as unknown as LicensingSnapshot;
  const ok = payState(mk(23500, false), 'plan_change', 4500);
  assert.equal(ok.blocked, false);
  assert.equal(ok.balanceAfterCents, 19000);
  const short = payState(mk(1000, false), 'plan_change', 4500);
  assert.equal(short.blocked, true);
  assert.equal(short.topUpCents, 5000);
  const auto = payState(mk(1000, true), 'plan_change', 4500);
  assert.equal(auto.blocked, false);
  assert.equal(auto.autoRefillCents, 10000);
  assert.equal(auto.balanceAfterCents, 6500);
  assert.equal(payState(mk(0, false, 'card'), 'plan_change', 4500).pay.source, 'card');
});

test('subscriptionHistory: changes only, newest first, scheduled ones say when they take effect', async () => {
  const { subscriptionHistory } = await import('./view');
  const { createMemoryApi } = await import('./memory-api');
  const { GUIDE_ADDONS, GUIDE_PLANS } = await import('./seed');
  const api = createMemoryApi({ plans: GUIDE_PLANS, addonCatalogue: GUIDE_ADDONS, storage: null });
  const s = await api.load('org-1001');
  const rows = subscriptionHistory(s);
  assert.ok(rows.length >= 3);
  assert.ok(rows.every((r) => r.type !== 'Renewal'));
  assert.deepEqual(rows.map((r) => r.requested), [...rows.map((r) => r.requested)].sort().reverse());
  assert.ok(rows.some((r) => r.type === 'Licences' && r.impactCents !== null));
});
