/* 30 Oct 2026 - Change plan (item 6) and "What's included" per role (item 7),
   run on the REAL 695 plan records (public /api/plan/list, 14 rows, kept in the
   kit as server/services-104/licensing/test/fixtures/plans-695.json). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { classifyChange, quotePlanChange, seatPrice, type PricingPlan } from './rules';
import { errorText, featuresOf, myPlanOf, payState, planChangeState } from './view';
import type { LicensingSnapshot, Role, Seat } from './types';

const REAL: PricingPlan[] = JSON.parse(readFileSync('server/services-104/licensing/test/fixtures/plans-695.json', 'utf8'));
const P = (name: string): PricingPlan => {
  const p = REAL.find((x) => x.plan_name === name);
  if (!p) throw new Error(`no plan ${name}`);
  return p;
};
const ULT = P('Ultimate');
const STD = P('Business phone Standard');
const PRO = P('Business phone Pro');
const SELL = P('Sell Essentials');
const SUP_ADV = P('Support Advanced');

/* What the server's scope sends a role without showPrices (licensingService
   scopeSnapshot noMoney): no cost, no money columns, price_free. */
const stripped = (p: PricingPlan): PricingPlan => {
  const c = { ...p, cost: [], price_free: false } as PricingPlan & Record<string, unknown>;
  for (const k of ['credits', 'per_gb_price', 'tollfree_rates', 'ai_call_rate', 'ai_message_rate']) delete c[k];
  return c;
};

const seat = (id: string, personId: string | null, planUuid: string): Seat => ({
  id, personId, planUuid, status: personId ? 'assigned' : 'unassigned', boughtAt: '2026-09-14', assignedAt: personId ? '2026-09-14T00:00:00.000Z' : null,
  invitedEmail: null, scheduled: null, addonIds: [], history: [],
});

const snapshot = (o: { role?: Role; me?: string; main?: string; rita?: string; wallet?: number; state?: LicensingSnapshot['org']['state']; showPrices?: boolean } = {}): LicensingSnapshot => {
  const main = o.main ?? ULT.uuid;
  const showPrices = o.showPrices ?? (o.role ?? 'owner') === 'owner';
  return {
    today: '2026-10-14',
    me: { personId: o.me ?? 'maya', role: o.role ?? 'owner' },
    org: { id: 'org', code: 'ORG-1', name: 'Acme', ownerPersonId: 'maya', state: o.state ?? 'active', subscribed: true, taxRate: 0, createdAt: '2026-01-01' },
    subscription: { id: 'SUB-1', cycle: 'MONTHLY', renewal: '2026-11-14', cancelAtRenewal: false, trial: null, mainPlanUuid: main, pendingCycle: null },
    settings: { upgradeCharge: 'full_price', pay: { renewal: 'card', seat: 'credits', plan_change: 'credits', addon: 'credits' }, trialDays: 14, trialPlanUuids: [] },
    plans: showPrices ? REAL : REAL.map(stripped),
    locations: [{ id: 'ny', name: 'New York', address: '', region: 'NY', timezone: 'America/New_York', adminPersonId: 'daniel', active: true }],
    groups: [{ id: 'g1', locationId: '', name: 'Tier 1' }],
    people: [
      { id: 'maya', name: 'Maya', email: 'maya@x.test', role: 'owner', locationId: 'ny', groupId: null },
      { id: 'daniel', name: 'Daniel', email: 'daniel@x.test', role: 'location_admin', locationId: 'ny', groupId: null },
      { id: 'noah', name: 'Noah', email: 'noah@x.test', role: 'group_admin', locationId: 'ny', groupId: 'g1' },
      { id: 'rita', name: 'Rita', email: 'rita@x.test', role: 'agent', locationId: 'ny', groupId: 'g1' },
    ],
    seats: [seat('s-maya', 'maya', main), seat('s-daniel', 'daniel', main), seat('s-noah', 'noah', SELL.uuid), seat('s-rita', 'rita', o.rita ?? main), seat('s-free', null, main)],
    addonCatalogue: [],
    heldAddons: [],
    wallet: { balanceCents: o.wallet ?? 23500, autoTopUp: { on: false, belowCents: 0, addCents: 0 }, topUpSteps: [5000, 10000] },
    cards: [],
    orders: [], payments: [], invoices: [], walletEntries: [], activity: [], salesRequests: [],
    showPrices,
  } as unknown as LicensingSnapshot;
};
const ritaSeat = (s: LicensingSnapshot) => s.seats.find((x) => x.id === 's-rita') ?? null;

/* ------------------------------------------------------------------ item 6 */

test('6: real records - Ultimate is unpriced; moves from it are from_unpriced (scheduled, $0), to it unpriced', () => {
  assert.equal(seatPrice(ULT, 'MONTHLY'), null);
  assert.equal(seatPrice(ULT, 'YEARLY'), null);
  for (const to of REAL.filter((p) => p.uuid !== ULT.uuid && !(Number(p.sales_led) === 1))) {
    assert.equal(classifyChange(ULT, to, 'MONTHLY'), 'from_unpriced', to.plan_name);
    const q = quotePlanChange({ from: ULT, to, cycle: 'MONTHLY', when: 'now', today: '2026-10-14', renewal: '2026-11-14', policy: { upgradeCharge: 'full_price', pay: { renewal: 'card', seat: 'credits', plan_change: 'credits', addon: 'credits' }, taxRate: 0, trialDays: 14 } });
    assert.ok(q, to.plan_name);
    assert.deepEqual([q.scheduled, q.effective, q.charge.totalCents, q.oldPeriodCents], [true, '2026-11-14', 0, null]);
  }
  assert.equal(classifyChange(STD, ULT, 'MONTHLY'), 'unpriced');
  assert.equal(classifyChange(STD, PRO, 'MONTHLY'), 'upgrade');
  assert.equal(classifyChange(PRO, STD, 'MONTHLY'), 'downgrade');
  assert.equal(classifyChange(STD, SUP_ADV, 'MONTHLY'), 'sales');
});

test('6: dialog state - a seat on Ultimate can be moved (button on, schedule, nothing charged)', () => {
  const s = snapshot();
  const st = planChangeState(s, ritaSeat(s), PRO.uuid, 'now');
  assert.equal(st.usable, true, st.reason ?? '');
  assert.equal(st.reason, null);
  assert.deepEqual([st.quote?.kind, st.quote?.scheduled, st.quote?.charge.totalCents], ['from_unpriced', true, 0]);
  /* nothing chosen yet: no reason shown, button off */
  const none = planChangeState(s, ritaSeat(s), null, 'now');
  assert.deepEqual([none.usable, none.reason], [false, null]);
});

test('6: dialog state - every refusal has words', () => {
  const s = snapshot({ main: STD.uuid });
  const toUlt = planChangeState(s, ritaSeat(s), ULT.uuid, 'now');
  assert.equal(toUlt.usable, false);
  assert.match(toUlt.reason ?? '', /Ultimate has no price on the monthly billing cycle/);
  const sales = planChangeState(s, ritaSeat(s), SUP_ADV.uuid, 'now');
  assert.match(sales.reason ?? '', /sold through sales/);
  const same = planChangeState(s, ritaSeat(s), STD.uuid, 'now');
  assert.match(same.reason ?? '', /already on Business phone Standard/);
  const hold = snapshot({ main: STD.uuid, state: 'hold' });
  assert.match(planChangeState(hold, ritaSeat(hold), PRO.uuid, 'now').reason ?? '', /past due/);
  const la = snapshot({ main: STD.uuid, role: 'location_admin', me: 'daniel' });
  assert.match(planChangeState(la, ritaSeat(la), PRO.uuid, 'now').reason ?? '', /Only the Account Owner/);
  const gone = planChangeState(s, null, PRO.uuid, 'now');
  assert.match(gone.reason ?? '', /could not be found/);
});

test('6: upgrade now charges the full price from credits; a short wallet is blocked and the message points to Add credits', () => {
  const s = snapshot({ main: STD.uuid });
  const st = planChangeState(s, ritaSeat(s), PRO.uuid, 'now');
  assert.deepEqual([st.usable, st.quote?.kind, st.quote?.charge.totalCents], [true, 'upgrade', 3200]);
  assert.equal(payState(s, 'plan_change', 3200).blocked, false);
  const short = snapshot({ main: STD.uuid, wallet: 1000 });
  const ps = payState(short, 'plan_change', 3200);
  assert.equal(ps.blocked, true);
  assert.equal(ps.pay.cardCents, 0, 'never moved to the card');
  const msg = errorText({ ok: false, code: 'short_credits', message: 'The wallet has $10.00; this change needs $32.00. Add credits under Billing › Credit & payment, then try again.' });
  assert.equal((msg.match(/Add credits/g) ?? []).length, 1, 'said once');
  assert.match(errorText({ ok: false, code: 'short_credits', message: 'The wallet has $10.00.' }), /Add credits under Billing › Credit & payment/);
  /* a downgrade, whatever "when" says: scheduled, nothing charged */
  const down = planChangeState(snapshot({ main: PRO.uuid }), ritaSeat(snapshot({ main: PRO.uuid })), STD.uuid, 'now');
  assert.deepEqual([down.usable, down.quote?.scheduled, down.quote?.charge.totalCents], [true, true, 0]);
});

test('6: a seat whose plan is no longer listed still moves, at the renewal', () => {
  const s = snapshot({ main: STD.uuid, rita: 'plan-retired-0001' });
  const st = planChangeState(s, ritaSeat(s), PRO.uuid, 'now');
  assert.equal(st.from?.plan_name, 'its current plan');
  assert.deepEqual([st.usable, st.quote?.kind, st.quote?.scheduled], [true, 'from_unpriced', true]);
});

/* ------------------------------------------------------------------ item 7 */

test('7: the capability list is the same for the owner and for a role without prices, for every real plan', () => {
  for (const p of REAL) {
    const own = featuresOf(p);
    assert.deepEqual(featuresOf(stripped(p)), own, p.plan_name);
    assert.ok(own.length > 1, `${p.plan_name}: more than the one generic line`);
    assert.ok(!own.some((l) => /\$/.test(l) && /credit/i.test(l)), `${p.plan_name}: no money line`);
  }
  assert.deepEqual(featuresOf(STD), STD.pricing_bullets);
  /* Ultimate has no pricing_bullets: the lines come from its allowances */
  const ult = featuresOf(stripped(ULT));
  assert.ok(ult.includes('Unlimited calling in Canada and United States, per seat'), ult.join(' | '));
  assert.ok(ult.includes('1,000 texts a month, per seat'));
  assert.ok(ult.includes('4 phone numbers included'));
  assert.ok(ult.includes('100 GB recording storage'));
});

test('7: each role sees THEIR plan: owner and Location Admin the main plan, Group Admin and Agent their own seat (else the main plan)', () => {
  const lines = (role: Role, me: string, rita?: string) => {
    const s = snapshot({ role, me, main: STD.uuid, rita });
    const plan = myPlanOf(s);
    return { name: plan?.plan_name, lines: plan ? featuresOf(plan) : [] };
  };
  const owner = lines('owner', 'maya');
  assert.equal(owner.name, 'Business phone Standard');
  assert.deepEqual(lines('location_admin', 'daniel'), owner);
  const ga = lines('group_admin', 'noah');
  assert.equal(ga.name, 'Sell Essentials');
  assert.deepEqual(ga.lines, SELL.pricing_bullets);
  assert.deepEqual(lines('agent', 'rita', PRO.uuid), { name: 'Business phone Pro', lines: PRO.pricing_bullets });
  /* an agent with no seat falls back to the main plan */
  const s = snapshot({ role: 'agent', me: 'rita', main: STD.uuid });
  s.seats = s.seats.filter((x) => x.personId !== 'rita');
  assert.equal(myPlanOf(s)?.plan_name, 'Business phone Standard');
});
