import test from 'node:test';
import assert from 'node:assert/strict';
import { UNASSIGNED, licenceReport, locationReport, personReport, personTable, readAllocations, seatCosts, splitText, summaryReport } from './cost-centres-model';
import type { LicensingSnapshot } from './types';

const plan = (uuid: string, name: string, month: number) => ({ uuid, plan_name: name, cost: [{ type: 'MONTHLY', original_price: month }] });
const snap = (): LicensingSnapshot =>
  ({
    subscription: { id: 's', cycle: 'MONTHLY', renewal: '2026-12-01', cancelAtRenewal: false, trial: null, mainPlanUuid: 'std' },
    plans: [plan('std', 'Standard', 20), plan('pro', 'Pro', 32)],
    people: [
      { id: 'a', name: 'Ann', email: 'a@x.co', role: 'agent', locationId: 'ny', groupId: null },
      { id: 'b', name: 'Bo', email: 'b@x.co', role: 'agent', locationId: 'ny', groupId: null },
    ],
    locations: [{ id: 'ny', name: 'New York', address: '', region: '', timezone: '', adminPersonId: null, active: true }],
    seats: [
      { id: 's1', personId: 'a', planUuid: 'std', status: 'assigned', boughtAt: '', assignedAt: '', invitedEmail: null, scheduled: null, addonIds: [], history: [] },
      { id: 's2', personId: 'b', planUuid: 'pro', status: 'assigned', boughtAt: '', assignedAt: '', invitedEmail: null, scheduled: null, addonIds: [], history: [] },
      { id: 's3', personId: null, planUuid: 'std', status: 'unassigned', boughtAt: '', assignedAt: null, invitedEmail: null, scheduled: null, addonIds: [], history: [] },
    ],
    showPrices: true,
  }) as unknown as LicensingSnapshot;

test('nothing set anywhere: every seat is Unassigned at 100%', () => {
  const c = seatCosts(snap(), readAllocations({}));
  assert.deepEqual(c[0].split, [{ code: UNASSIGNED, cents: 2000, share: 1 }]);
  assert.equal(c[0].from, 'none');
  const sum = summaryReport(c, []);
  assert.equal(sum[0].code, UNASSIGNED);
  assert.equal(sum[0].monthlyCents, 2000 + 3200 + 2000);
});

test("a person's split beats the licence type's, which beats the location's", () => {
  const al = readAllocations({
    person: { a: [{ code: 'SALES', percent: 100 }] },
    licence: { std: [{ code: 'OPS', percent: 100 }], pro: [{ code: 'OPS', percent: 100 }] },
    location: { ny: [{ code: 'HQ', percent: 100 }] },
  });
  const c = seatCosts(snap(), al);
  assert.equal(c[0].from, 'person');
  assert.equal(c[1].from, 'licence');
  assert.equal(c[2].from, 'licence');
});

test('a split adds back to the seat cost to the cent', () => {
  const al = readAllocations({ licence: { pro: [{ code: 'A', percent: 33 }, { code: 'B', percent: 33 }, { code: 'C', percent: 34 }] } });
  const c = seatCosts(snap(), al)[1];
  assert.equal(c.split.reduce((n, p) => n + p.cents, 0), 3200);
  assert.equal(splitText(c.split, 3200).includes('%'), true);
});

test('licence report counts free seats and totals; person report leaves free seats out', () => {
  const c = seatCosts(snap(), readAllocations({}));
  const rows = licenceReport(c);
  const std = rows.find((r) => r.planUuid === 'std')!;
  assert.deepEqual([std.seats, std.free, std.monthlyCents], [2, 1, 4000]);
  assert.equal(personReport(c).length, 2);
});

test('stored junk is dropped; the person table has one row a person', () => {
  const al = readAllocations({ person: { a: [{ code: 'X', percent: '60' }, { nope: 1 }], b: 'bad' }, licence: null });
  assert.deepEqual(al.person, { a: [{ code: 'X', percent: 60 }] });
  assert.equal(personTable(personReport(seatCosts(snap(), al))).rows.length, 2);
});

test('location report groups seats by where the person works; free seats have no location', () => {
  const al = readAllocations({ location: { ny: [{ code: 'NYC', percent: 100 }] } });
  const rows = locationReport(seatCosts(snap(), al));
  const ny = rows.find((r) => r.locationId === 'ny')!;
  assert.deepEqual([ny.seats, ny.monthlyCents, ny.split[0].code], [2, 5200, 'NYC']);
  const none = rows.find((r) => r.locationName === 'No location yet')!;
  assert.deepEqual([none.seats, none.split[0].code], [1, UNASSIGNED]);
});

test('shares add to one seat and survive a seat with no price', () => {
  const s0 = snap();
  s0.plans = [];
  const c = seatCosts(s0, readAllocations({ licence: { std: [{ code: 'A', percent: 50 }, { code: 'B', percent: 50 }] } }));
  assert.equal(c[0].monthlyCents, 0);
  assert.equal(c[0].split.reduce((n, p) => n + p.share, 0), 1);
  const sum = summaryReport(c, []);
  assert.equal(sum.find((r) => r.code === 'A')!.seats, 1);
});
