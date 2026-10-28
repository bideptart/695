import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMemoryApi, type MemoryApi } from './memory-api';
import { buildSampleOrgs, GUIDE_ADDONS, GUIDE_PLANS, SAMPLE_ORG_IDS, type OrgRecord } from './seed';
import { estimateNextBill } from './estimate';
import type { ActionResult, LicensingSnapshot } from './types';

const make = (orgs?: OrgRecord[]): MemoryApi => createMemoryApi({ plans: GUIDE_PLANS, addonCatalogue: GUIDE_ADDONS, storage: null, orgs });
const use = async (api: MemoryApi, orgId: string, role: 'owner' | 'location_admin' | 'group_admin' | 'agent' | 'super_admin' = 'owner', personName?: string) => {
  api.setContext({ orgId, role, personId: null });
  let s = await api.load();
  if (personName) {
    const p = api.peopleFor(orgId).find((x) => x.name === personName);
    assert.ok(p, `person ${personName}`);
    api.setContext({ personId: p.id });
    s = await api.load();
  }
  return s;
};
const ok = (r: ActionResult): LicensingSnapshot => {
  assert.equal(r.ok, true, r.ok ? '' : `${r.code}: ${r.message}`);
  return (r as Extract<ActionResult, { ok: true }>).snapshot;
};
const personId = (s: LicensingSnapshot, name: string) => s.people.find((p) => p.name === name)!.id;
const seatOf = (s: LicensingSnapshot, name: string) => s.seats.find((x) => x.personId === personId(s, name))!;
const key = (() => {
  let n = 0;
  return () => `k-${++n}`;
})();
const signup = (over: Partial<Parameters<MemoryApi['signUp']>[0]> = {}) => ({
  idempotencyKey: key(),
  name: 'Zed Tester',
  email: 'zed@example.com',
  company: 'Zed Co',
  country: 'US',
  size: '1-10',
  planUuid: 'bp-std',
  cycle: 'MONTHLY' as const,
  seats: 1,
  trial: false,
  promoCode: '',
  ...over,
});

test('samples: four organizations, Northwind matches the guide', async () => {
  const api = make();
  const s = await use(api, SAMPLE_ORG_IDS.full);
  assert.equal(s.today, '2026-10-14');
  assert.equal(s.subscription!.renewal, '2026-11-14');
  assert.equal(s.org.code, 'ORG-1001');
  assert.equal(s.seats.length, 25);
  assert.equal(s.seats.filter((x) => x.status === 'assigned').length, 14);
  assert.equal(s.seats.filter((x) => x.status === 'unassigned').length, 6);
  assert.equal(s.seats.filter((x) => x.status === 'invited').length, 5);
  assert.equal(s.wallet.balanceCents, 23500);
  assert.equal(s.locations.length, 4);
  assert.equal(new Set(s.seats.map((x) => x.planUuid)).size, 5);
  assert.equal(api.organizationList().length, 4);
  assert.equal((await use(api, SAMPLE_ORG_IDS.notSubscribed)).org.subscribed, false);
});

test('7.1 bill adds up: Acme Clinic 4 x $20, then one on the AI chat agent is $85', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.afterSignup);
  assert.equal(estimateNextBill(s)!.totalCents, 8000);
  const seat = seatOf(s, 'Lena Fox');
  s = ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seat.id, toPlanUuid: 'ai-chat', when: 'now' }));
  assert.equal(estimateNextBill(s)!.totalCents, 3 * 2000 + 2500);
});

test('7.2 immediate upgrade charges the FULL price from the wallet, not the difference', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const before = estimateNextBill(s)!.totalCents;
  const seat = seatOf(s, 'Rita Gomez');
  s = ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seat.id, toPlanUuid: 'bp-pro', when: 'now' }));
  assert.equal(s.wallet.balanceCents, 23500 - 3200);
  assert.equal(seatOf(s, 'Rita Gomez').planUuid, 'bp-pro');
  assert.equal(s.orders[0].amountCents, 3200);
  assert.equal(estimateNextBill(s)!.totalCents - before, 1200);
});

test('7.3 the same change from next month charges nothing and the renewal uses the new price', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const seat = seatOf(s, 'Rita Gomez');
  const stdBill = estimateNextBill(s)!.totalCents;
  s = ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seat.id, toPlanUuid: 'bp-pro', when: 'renewal' }));
  assert.equal(s.wallet.balanceCents, 23500);
  assert.equal(seatOf(s, 'Rita Gomez').planUuid, 'bp-std');
  assert.equal(seatOf(s, 'Rita Gomez').scheduled!.effective, '2026-11-14');
  assert.equal(s.orders[0].status, 'scheduled');
  s = ok(await api.simulateRenewal());
  assert.equal(seatOf(s, 'Rita Gomez').planUuid, 'bp-pro');
  assert.equal(seatOf(s, 'Rita Gomez').scheduled, null);
  assert.equal(s.invoices[0].totalCents, stdBill + 1200);
  assert.equal(s.subscription!.renewal, '2026-12-14');
});

test('7.4 a downgrade is always scheduled, even when "now" is asked, and costs nothing', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const seat = seatOf(s, 'Daniel Brooks');
  s = ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seat.id, toPlanUuid: 'bp-std', when: 'now' }));
  assert.equal(seatOf(s, 'Daniel Brooks').planUuid, 'bp-pro');
  assert.equal(seatOf(s, 'Daniel Brooks').scheduled!.toPlanUuid, 'bp-std');
  assert.equal(s.wallet.balanceCents, 23500);
  assert.equal(s.orders[0].amountCents, null);
});

test('own plan: a downgrade or a cycle switch waits for the renewal; cancelling the schedule works', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  s = ok(await api.changeOwnPlan({ idempotencyKey: key(), toPlanUuid: 'bp-std', when: 'now', cycle: 'MONTHLY' }));
  const mine = s.seats.find((x) => x.personId === s.org.ownerPersonId)!;
  assert.equal(mine.planUuid, 'bp-pro');
  assert.equal(s.subscription!.mainPlanUuid, 'bp-pro');
  assert.equal(mine.scheduled!.toPlanUuid, 'bp-std');
  s = ok(await api.cancelScheduledChange(mine.id));
  assert.equal(s.seats.find((x) => x.id === mine.id)!.scheduled, null);
  assert.equal(s.orders.find((o) => o.status === 'cancelled')?.kind, 'plan_change');
  s = ok(await api.changeOwnPlan({ idempotencyKey: key(), toPlanUuid: 'bp-pro', when: 'now', cycle: 'YEARLY' }));
  s = ok(await api.simulateRenewal());
  assert.equal(s.subscription!.cycle, 'YEARLY');
  assert.equal(s.subscription!.renewal, '2027-11-14');
});

test('7.5 annual billing: an immediate upgrade charges the full year of the new plan', async () => {
  const api = make();
  ok(await api.signUp(signup({ seats: 2, cycle: 'YEARLY' })));
  let s = await api.load();
  assert.equal(s.orders[0].amountCents, 2 * 20400);
  ok(await api.setPaySettings({ ...s.settings.pay, plan_change: 'card', seat: 'card' }));
  s = ok(await api.invite({ idempotencyKey: key(), people: [{ name: 'Ann Lee', email: 'ann@example.com' }], role: 'agent', locationId: s.locations[0].id, groupId: null, planUuid: 'bp-std' }));
  s = ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seatOf(s, 'Ann Lee').id, toPlanUuid: 'bp-pro', when: 'now' }));
  assert.equal(s.orders[0].amountCents, 32600);
  assert.equal(s.payments[0].method, 'card');
});

test('7.6 free trial: nothing today, first bill on the last trial day, then Active', async () => {
  const api = make();
  let s = ok(await api.signUp(signup({ planUuid: 'sell-ess', trial: true })));
  assert.equal(s.org.state, 'trial');
  assert.equal(s.subscription!.trial!.end, '2026-10-28');
  assert.equal(s.subscription!.renewal, '2026-10-28');
  assert.equal(s.orders[0].amountCents, 0);
  assert.equal(s.payments.length, 0);
  s = ok(await api.simulateRenewal());
  assert.equal(s.org.state, 'active');
  assert.equal(s.subscription!.trial, null);
  assert.equal(s.invoices[0].totalCents, 4500);
  assert.equal(s.subscription!.renewal, '2026-11-28');
});

test('7.7 inviting with no free seat buys one, prorated, with auto top-up refilling first', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.subscribed);
  assert.equal(s.wallet.balanceCents, 0);
  ok(await api.setAutoTopUp(true, 2000, 10000));
  api.setToday('2026-10-24');
  s = ok(await api.invite({ idempotencyKey: key(), people: [{ name: 'Kim Park', email: 'kim@example.com' }], role: 'agent', locationId: s.locations[0].id, groupId: null, planUuid: 'sell-ess' }));
  /* 21 of 31 days left: 4500 * 21 / 31 = 3048 */
  assert.equal(s.orders[0].amountCents, 3048);
  assert.equal(s.wallet.balanceCents, 10000 - 3048);
  assert.equal(seatOf(s, 'Kim Park').status, 'invited');
  assert.ok(s.walletEntries.some((e) => e.note === 'Auto top-up'));
});

test('short credits: nothing is half-applied and the answer is short_credits', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.subscribed);
  const seats = s.seats.length;
  const r = await api.invite({ idempotencyKey: key(), people: [{ name: 'Kim Park', email: 'kim@example.com' }], role: 'agent', locationId: s.locations[0].id, groupId: null, planUuid: 'bp-std' });
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.code, 'short_credits');
  s = await api.load();
  assert.equal(s.seats.length, seats);
  assert.equal(s.people.length, 1);
  assert.equal(s.activity[0].result, 'failed');
});

test('idempotency: the same key never charges twice', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const k = key();
  s = ok(await api.buySeats({ idempotencyKey: k, planUuid: 'bp-std', qty: 2 }));
  const bal = s.wallet.balanceCents;
  const seats = s.seats.length;
  s = ok(await api.buySeats({ idempotencyKey: k, planUuid: 'bp-std', qty: 2 }));
  assert.equal(s.wallet.balanceCents, bal);
  assert.equal(s.seats.length, seats);
});

test('role scoping: a Location Admin sees one location and no prices', async () => {
  const api = make();
  const s = await use(api, SAMPLE_ORG_IDS.full, 'location_admin', 'Sofia Rossi');
  assert.equal(s.showPrices, false);
  assert.equal(s.me.role, 'location_admin');
  assert.deepEqual(s.locations.map((l) => l.name), ['Austin']);
  assert.ok(s.people.every((p) => p.locationId === s.locations[0].id));
  assert.ok(s.people.length < 10);
  assert.deepEqual(s.invoices, []);
  assert.deepEqual(s.payments, []);
  assert.equal(s.wallet.balanceCents, 0);
  assert.ok(s.plans.every((p) => (p.cost ?? []).length === 0));
  assert.ok(s.addonCatalogue.every((a) => a.priceCents === null));
  assert.ok(s.orders.every((o) => o.amountCents === null));
  const r = await api.buySeats({ idempotencyKey: key(), planUuid: 'bp-std', qty: 1 });
  assert.equal(r.ok, false);
  /* inviting into another location is refused, into their own is allowed */
  const other = (await api.organizations()).find((x) => x.org.id === SAMPLE_ORG_IDS.full)!.locations.find((l) => l.name === 'Denver')!;
  const bad = await api.invite({ idempotencyKey: key(), people: [{ name: 'X Y', email: 'xy@example.com' }], role: 'agent', locationId: other.id, groupId: null, planUuid: 'bp-std' });
  assert.equal(bad.ok, false);
  const good = await api.invite({ idempotencyKey: key(), people: [{ name: 'X Y', email: 'xy@example.com' }], role: 'agent', locationId: s.locations[0].id, groupId: null, planUuid: 'bp-std' });
  assert.equal(good.ok, true, good.message);
});

test('role scoping: an Agent sees only themselves; a Group Admin only their group', async () => {
  const api = make();
  const a = await use(api, SAMPLE_ORG_IDS.full, 'agent', 'Rita Gomez');
  assert.equal(a.people.length, 1);
  assert.equal(a.seats.length, 1);
  assert.equal(a.showPrices, false);
  assert.equal((await api.invite({ idempotencyKey: key(), people: [], role: 'agent', locationId: a.locations[0].id, groupId: null, planUuid: 'bp-std' })).ok, false);
  const g = await use(api, SAMPLE_ORG_IDS.full, 'group_admin', 'Noah Silva');
  assert.ok(g.people.every((p) => p.groupId === g.people.find((x) => x.name === 'Noah Silva')!.groupId));
  assert.ok(g.people.length >= 3 && g.people.length < 10);
  const o = await use(api, SAMPLE_ORG_IDS.full, 'owner');
  assert.equal(o.showPrices, true);
  assert.equal(o.people.length, 22);
});

test('simulateRenewal applies due changes first, then bills by the renewal setting, and a card failure puts the account on hold', async () => {
  const orgs = buildSampleOrgs();
  orgs[0].cards[0].last4 = '0002';
  const api = make(orgs);
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const seat = seatOf(s, 'Rita Gomez');
  ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seat.id, toPlanUuid: 'bp-pro', when: 'renewal' }));
  const r = await api.simulateRenewal();
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.code, 'declined');
  s = await api.load();
  assert.equal(s.org.state, 'hold');
  assert.equal(seatOf(s, 'Rita Gomez').planUuid, 'bp-pro');
  assert.equal(s.invoices[0].status, 'failed');
  const blocked = await api.buySeats({ idempotencyKey: key(), planUuid: 'bp-std', qty: 1 });
  assert.equal(blocked.ok, false);
  /* topping up is allowed on hold, but this card is declined */
  assert.equal((await api.topUp({ idempotencyKey: key(), amountCents: 5000 })).ok, false);
});

test('renewal can be paid from credits first when the admin says so', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.afterSignup);
  ok(await api.setPaySettings({ ...s.settings.pay, renewal: 'credits_then_card' }));
  s = ok(await api.simulateRenewal());
  assert.equal(s.invoices[0].totalCents, 8000);
  assert.equal(s.payments[0].method, 'credits_and_card');
  assert.equal(s.payments[0].amountCents, 8000);
  assert.equal(s.wallet.balanceCents, 0);
});

test('cancelling ends the subscription at the renewal and can be undone before', async () => {
  const api = make();
  await use(api, SAMPLE_ORG_IDS.afterSignup);
  let s = ok(await api.cancelSubscription(true));
  assert.equal(s.subscription!.cancelAtRenewal, true);
  s = ok(await api.cancelSubscription(false));
  assert.equal(s.subscription!.cancelAtRenewal, false);
  ok(await api.cancelSubscription(true));
  s = ok(await api.simulateRenewal());
  assert.equal(s.org.state, 'suspended');
  assert.equal(s.invoices.length, 1);
});

test('revoking and reassigning a licence frees the seat and ends the add-ons', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const noah = seatOf(s, 'Noah Silva');
  assert.ok(noah.addonIds.includes('ai-copilot'));
  s = ok(await api.revokeSeat(noah.id));
  assert.equal(s.seats.find((x) => x.id === noah.id)!.status, 'unassigned');
  assert.ok(!s.heldAddons.find((h) => h.addonId === 'ai-copilot')!.assignedPersonIds.includes(noah.personId!));
  s = ok(await api.assignSeat(noah.id, personId(s, 'Noah Silva')));
  assert.equal(seatOf(s, 'Noah Silva').status, 'assigned');
  const rita = seatOf(s, 'Rita Gomez');
  const r = await api.reassignSeat(rita.id, personId(s, 'Noah Silva'));
  assert.equal(r.ok, false);
  const owner = s.seats.find((x) => x.personId === s.org.ownerPersonId)!;
  assert.equal((await api.revokeSeat(owner.id)).ok, false);
});

test('invitations: resend, revoke frees the seat, accept makes it assigned', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.afterSignup);
  const lena = seatOf(s, 'Lena Fox');
  s = ok(await api.resendInvite(lena.id));
  s = ok(await api.acceptInvite(lena.id));
  assert.equal(seatOf(s, 'Lena Fox').status, 'assigned');
  const devon = seatOf(s, 'Devon Hall');
  s = ok(await api.revokeInvite(devon.id));
  assert.equal(s.seats.find((x) => x.id === devon.id)!.status, 'unassigned');
  assert.ok(!s.people.some((p) => p.name === 'Devon Hall'));
});

test('add-ons: availability follows the main plan; qty is the new total; assignment respects plans', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  const no = await api.buyAddon({ idempotencyKey: key(), addonId: 'wfm', qty: 1 });
  assert.equal(no.ok, false);
  const sales = await api.buyAddon({ idempotencyKey: key(), addonId: 'predictive', qty: 1 });
  assert.equal(sales.ok, false);
  const before = s.wallet.balanceCents;
  s = ok(await api.buyAddon({ idempotencyKey: key(), addonId: 'ai-copilot', qty: 8 }));
  assert.equal(s.heldAddons.find((h) => h.addonId === 'ai-copilot')!.qty, 8);
  assert.equal(before - s.wallet.balanceCents, 5 * 1500);
  const lower = await api.buyAddon({ idempotencyKey: key(), addonId: 'ai-copilot', qty: 1 });
  assert.equal(lower.ok, false);
  const bot = personId(s, 'Owen Price');
  const bad = await api.assignAddon({ addonId: 'intl-pool', personIds: [bot] });
  assert.equal(bad.ok, false);
  s = ok(await api.assignAddon({ addonId: 'ai-copilot', personIds: [personId(s, 'Maya Patel'), bot] }));
  assert.equal(s.heldAddons.find((h) => h.addonId === 'ai-copilot')!.assignedPersonIds.length, 2);
  assert.ok(seatOf(s, 'Owen Price').addonIds.includes('ai-copilot'));
});

test('an immediate move drops the add-ons the new plan does not offer', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.full);
  /* Maya is not changeable here; Mia holds the international pool, which AI plans do not offer. */
  assert.ok(seatOf(s, 'Mia Khan').addonIds.includes('intl-pool'));
  s = ok(await api.changePersonPlan({ idempotencyKey: key(), seatId: seatOf(s, 'Mia Khan').id, toPlanUuid: 'ai-voice', when: 'now' }));
  /* ai-voice costs more than Pro, so this was an upgrade charged now */
  assert.ok(!seatOf(s, 'Mia Khan').addonIds.includes('intl-pool'));
});

test('wallet: top-up needs a working card; sales-led and quote plans cannot be bought', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.notSubscribed);
  assert.equal((await api.topUp({ idempotencyKey: key(), amountCents: 5000 })).ok, false);
  assert.equal(s.org.subscribed, false);
  s = await use(api, SAMPLE_ORG_IDS.full);
  s = ok(await api.topUp({ idempotencyKey: key(), amountCents: 10000 }));
  assert.equal(s.wallet.balanceCents, 33500);
  assert.equal(s.payments[0].method, 'card');
  assert.equal((await api.topUp({ idempotencyKey: key(), amountCents: 10 })).ok, false);
  assert.equal((await api.buySeats({ idempotencyKey: key(), planUuid: 'sell-adv', qty: 1 })).ok, false);
  assert.equal((await api.buySeats({ idempotencyKey: key(), planUuid: 'bp-ent', qty: 1 })).ok, false);
  s = ok(await api.talkToSales('sell-adv', 'We need 20 seats'));
  assert.equal(s.salesRequests[0].planUuid, 'sell-adv');
});

test('locations: create with a new admin, edit, deactivate rules', async () => {
  const api = make();
  let s = await use(api, SAMPLE_ORG_IDS.subscribed);
  s = ok(await api.createLocation({ name: 'Annex', address: '2 Side St', region: 'US-East', timezone: 'America/New_York', adminPersonId: null, newAdmin: { name: 'Nia Cole', email: 'nia@example.com' } }));
  const annex = s.locations.find((l) => l.name === 'Annex')!;
  assert.equal(s.people.find((p) => p.id === annex.adminPersonId)!.role, 'location_admin');
  s = ok(await api.updateLocation(annex.id, { name: 'Annex 2' }));
  assert.ok(s.locations.some((l) => l.name === 'Annex 2'));
  s = ok(await api.setLocationActive(annex.id, false));
  assert.equal(s.locations.find((l) => l.id === annex.id)!.active, false);
  assert.equal((await api.setLocationActive(s.locations[0].id, false)).ok, false);
  assert.equal((await api.createLocation({ name: 'Annex 2', address: '', region: '', timezone: '', adminPersonId: null })).ok, false);
});

test('tax is added to a charge and shown on the invoice', async () => {
  const orgs = buildSampleOrgs();
  orgs[1].org.taxRate = 0.1;
  const api = make(orgs);
  let s = await use(api, SAMPLE_ORG_IDS.afterSignup);
  s = ok(await api.buySeats({ idempotencyKey: key(), planUuid: 'bp-std', qty: 1 }));
  assert.equal(s.invoices[0].subtotalCents, 2000);
  assert.equal(s.invoices[0].taxCents, 200);
  assert.equal(s.invoices[0].totalCents, 2200);
  assert.equal(s.wallet.balanceCents, 5000 - 2200);
});

test('state survives a reload through storage and reset restores the samples', async () => {
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const a = createMemoryApi({ plans: GUIDE_PLANS, addonCatalogue: GUIDE_ADDONS, storage });
  await use(a, SAMPLE_ORG_IDS.full);
  ok(await a.topUp({ idempotencyKey: key(), amountCents: 5000 }));
  const b = createMemoryApi({ plans: GUIDE_PLANS, addonCatalogue: GUIDE_ADDONS, storage });
  assert.equal(b.getContext().orgId, SAMPLE_ORG_IDS.full);
  assert.equal((await b.load()).wallet.balanceCents, 28500);
  b.reset();
  assert.equal((await b.load()).wallet.balanceCents, 23500);
});

test('Super Admin sees every organization and cannot change anything', async () => {
  const api = make();
  assert.equal((await api.organizations()).length, 4);
  await use(api, SAMPLE_ORG_IDS.full, 'super_admin');
  const r = await api.topUp({ idempotencyKey: key(), amountCents: 5000 });
  assert.equal(r.ok, false);
});

test('works on the repository plan fixture without touching a missing plan', async () => {
  const plans = JSON.parse(readFileSync('tests/plans-fixture.json', 'utf8'));
  const api = createMemoryApi({ plans, addonCatalogue: GUIDE_ADDONS, storage: null });
  const s = await api.load();
  assert.equal(s.plans.length, 5);
  assert.equal(s.org.id, SAMPLE_ORG_IDS.full);
});
