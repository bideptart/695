import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addonRows,
  billingHistory,
  billingSubTabIds,
  normaliseRecords,
  EMPTY_PEOPLE_FILTER,
  filterPersonRows,
  inventoryByPlan,
  locationErrors,
  locationRows,
  nextBill,
  personRows,
  scopedSeats,
  seatCounts,
  type LocationDraft,
} from './scope';
import type { LicensingSnapshot, Person, Seat } from './types';
import type { PricingPlan } from './rules';

const plan = (uuid: string, name: string, month: number): PricingPlan => ({ uuid, plan_name: name, cost: [{ type: 'MONTHLY', original_price: month }] });
const std = plan('std', 'Standard', 20);
const pro = plan('pro', 'Pro', 32);

const person = (id: string, loc: string, role: Person['role'] = 'agent', groupId: string | null = null): Person => ({ id, name: id.toUpperCase(), email: `${id}@x.example`, role, locationId: loc, groupId });
const seat = (id: string, personId: string | null, planUuid: string, status: Seat['status'], extra: Partial<Seat> = {}): Seat => ({
  id, personId, planUuid, status, boughtAt: '2026-09-01', assignedAt: null, invitedEmail: null, scheduled: null, addonIds: [], history: [], ...extra,
});

const snap = (over: Partial<LicensingSnapshot> = {}): LicensingSnapshot => ({
  today: '2026-10-14',
  me: { personId: 'owner', role: 'owner' },
  org: { id: 'o', code: 'O', name: 'Org', ownerPersonId: 'owner', state: 'active', subscribed: true, taxRate: 0, createdAt: '2026-01-01' },
  subscription: { id: 'SUB-1', cycle: 'MONTHLY', renewal: '2026-11-14', cancelAtRenewal: false, trial: null, mainPlanUuid: 'pro' },
  settings: { upgradeCharge: 'full_price', pay: { renewal: 'card', seat: 'credits', plan_change: 'credits', addon: 'credits' }, trialDays: 14, trialPlanUuids: [] },
  plans: [std, pro],
  locations: [
    { id: 'l1', name: 'Austin', address: '600 Congress Ave', region: 'North America', timezone: 'America/Chicago', adminPersonId: 'a1', active: true },
    { id: 'l2', name: 'Denver', address: '1801 California St', region: 'North America', timezone: 'America/Denver', adminPersonId: null, active: false },
  ],
  groups: [],
  people: [person('owner', 'l1', 'owner'), person('a1', 'l1', 'location_admin'), person('b1', 'l2'), person('c1', 'l1')],
  seats: [
    seat('s1', 'owner', 'pro', 'assigned'),
    seat('s2', 'a1', 'std', 'assigned'),
    seat('s3', 'b1', 'std', 'invited'),
    seat('s4', null, 'std', 'unassigned'),
    seat('s5', null, 'pro', 'revoked'),
    seat('s6', null, 'std', 'invited', { invitedEmail: 'new.person@x.example' }),
  ],
  addonCatalogue: [
    { id: 'ai', name: 'AI Copilot', description: '', per: 'user', priceCents: 1500, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 50, overrides: {} },
    { id: 'intl', name: 'Intl pool', description: '', per: 'user', priceCents: 800, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 50, overrides: { pro: { state: 'NOT_AVAILABLE', overridePriceCents: null } } },
    { id: 'quote', name: 'Quoted', description: '', per: 'account', priceCents: null, setupFeeCents: 0, purchasable: true, reason: null, maxQty: 1, overrides: {} },
  ],
  heldAddons: [{ addonId: 'ai', qty: 2, assignedPersonIds: ['a1'], startsAt: '2026-10-01' }],
  wallet: { balanceCents: 0, autoTopUp: { on: false, belowCents: 0, addCents: 0 }, topUpSteps: [5000] },
  cards: [], orders: [], payments: [], invoices: [], walletEntries: [], activity: [], salesRequests: [],
  showPrices: true,
  ...over,
});

test('seat counts: revoked is not bought; invited is pending', () => {
  const c = seatCounts(snap().seats);
  assert.deepEqual([c.purchased, c.assigned, c.pending, c.available], [5, 2, 2, 1]);
  assert.equal(c.utilisation, 80);
});

test('inventory per plan', () => {
  const rows = inventoryByPlan(snap(), snap().seats);
  const p = rows.find((r) => r.plan.uuid === 'std')!;
  assert.deepEqual([p.purchased, p.assigned, p.pending, p.available, p.periodCents], [4, 1, 2, 1, 2000]);
});

test('a location admin sees own location and the free pool only', () => {
  const s = snap({ me: { personId: 'a1', role: 'location_admin' } });
  const ids = scopedSeats(s).map((x) => x.id).sort();
  assert.deepEqual(ids, ['s1', 's2', 's4']);
  assert.equal(locationRows(s).length, 1);
  assert.deepEqual(personRows(s).map((r) => r.key).sort(), ['a1', 'c1', 'owner']);
});

test('invitation without a person gets its own row; filter by status none', () => {
  const rows = personRows(snap());
  assert.ok(rows.some((r) => r.email === 'new.person@x.example' && r.name === 'New Person'));
  const none = filterPersonRows(rows, { ...EMPTY_PEOPLE_FILTER, status: 'none' });
  assert.deepEqual(none.map((r) => r.key), ['c1']);
});

test('add-ons: not offered with the main plan goes to the closed list; quote is contact sales', () => {
  const { open, closed } = addonRows(snap());
  assert.deepEqual(open.map((r) => [r.item.id, r.availability]), [['ai', 'ok'], ['quote', 'contact_sales']]);
  assert.deepEqual(closed.map((r) => r.item.id), ['intl']);
  assert.equal(open[0].assigned, 1);
});

test('next bill uses a scheduled change due by the renewal', () => {
  const s = snap();
  const base = nextBill(s)!;
  assert.equal(base.subtotalCents, 3200 + 4 * 2000 + 2 * 1500);
  s.seats[0] = { ...s.seats[0], scheduled: { toPlanUuid: 'std', effective: '2026-11-14', requestedBy: 'owner', requestedAt: '2026-10-14' } };
  assert.equal(nextBill(s)!.subtotalCents, base.subtotalCents - 1200);
});

test('location filter and monthly estimate hidden without prices', () => {
  const rows = locationRows(snap());
  assert.equal(rows.find((r) => r.location.id === "l1")!.monthlyCents, 3200 + 2000);
  assert.equal(locationRows(snap({ showPrices: false }))[0].monthlyCents, null);
});

test('location form validation', () => {
  const d: LocationDraft = { name: 'austin', address: '600 Congress Ave', region: 'North America', timezone: 'Europe/London', adminMode: 'new', adminPersonId: '', adminName: 'A', adminEmail: 'c1@x.example' };
  const e = locationErrors(d, snap(), null);
  assert.equal(e.length, 4);
  assert.deepEqual(locationErrors({ ...d, name: 'Austin' }, snap(), 'l1').filter((x) => x.includes('name')), ["Enter the new Location Admin's name."]);
});

test('billing history is newest first; Location Admin loses the money sub-tabs', () => {
  const s = snap({ orders: [{ id: 'o1', at: '2026-10-01T10:00:00Z', kind: 'seats', summary: 'x', amountCents: 5, status: 'completed' }], walletEntries: [{ id: 'w1', at: '2026-10-02T10:00:00Z', kind: 'topup', amountCents: 5000, balanceAfterCents: 5000, note: 'Top-up' }] });
  assert.deepEqual(billingHistory(s).map((h) => h.id), ['w1', 'o1']);
  assert.deepEqual(billingSubTabIds(false), ['dashboard', 'licences', 'activity']);
});

test('billing records from billings display: cents, ISO dates, paid day, newest first', () => {
  const s = snap({
    orders: [
      { id: 'ORD-1', at: '2026-08-14 09:00:00', kind: 'subscription', summary: 'Plan purchase', amountCents: '2000' as unknown as number, status: 'completed', source: 'billings' },
      { id: 'o-lic', at: '2026-10-01T10:00:00.000Z', kind: 'seats', summary: 'x', amountCents: null, status: 'completed' },
    ],
    invoices: [{ id: 'INV-1', at: '2026-08-14', period: '2026-08-14', lines: [{ label: 'Plan', qty: 1, unitCents: 2000.4, amountCents: 2000.4 }], subtotalCents: 2000.4, taxCents: 0, totalCents: 2000.4, status: 'paid', paidAt: '2026-08-14T00:00:00.000Z', source: 'billings' }],
    payments: [{ id: 'PAY-1', at: '2026-08-14T09:00:00Z', method: 'card', cardLast4: '4242', amountCents: 2000, status: 'paid', orderId: 'ORD-1', invoiceId: 'INV-1', note: '', paidAt: '2026-08-14' }],
  });
  const n = normaliseRecords(s);
  assert.deepEqual(n.orders.map((o) => [o.id, o.at, o.amountCents]), [['o-lic', '2026-10-01T10:00:00.000Z', null], ['ORD-1', '2026-08-14T09:00:00.000Z', 2000]]);
  assert.deepEqual([n.invoices[0].at, n.invoices[0].totalCents, n.invoices[0].lines[0].amountCents, n.invoices[0].paidAt], ['2026-08-14T00:00:00.000Z', 2000, 2000, '2026-08-14']);
  assert.equal(n.payments[0].at, '2026-08-14T09:00:00.000Z');
});
