import test from 'node:test';
import assert from 'node:assert/strict';
import { locationSubscription } from './location-subscription';
import type { LicensingSnapshot } from './types';

const plan = (uuid: string, name: string, month: number) => ({ uuid, plan_name: name, cost: [{ type: 'MONTHLY', original_price: month }] });
const seat = (id: string, personId: string, planUuid: string, status: string) => ({ id, personId, planUuid, status, boughtAt: '2026-09-01', assignedAt: null, invitedEmail: null, scheduled: null, addonIds: [], history: [] });
const snap = (showPrices: boolean) =>
  ({
    showPrices,
    subscription: { cycle: 'MONTHLY' },
    plans: [plan('std', 'Standard', 20), plan('pro', 'Pro', 32)],
    people: [
      { id: 'a', name: 'A', locationId: 'l1' },
      { id: 'b', name: 'B', locationId: 'l1' },
      { id: 'c', name: 'C', locationId: 'l2' },
    ],
    seats: [seat('1', 'a', 'std', 'assigned'), seat('2', 'b', 'pro', 'assigned'), seat('3', 'c', 'std', 'assigned'), seat('4', 'b', 'std', 'revoked')],
  }) as unknown as LicensingSnapshot;
const loc = { id: 'l1' } as never;

test('groups seats of this location by plan with price', () => {
  const rows = locationSubscription(snap(true), loc);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.planName, r.seats, r.monthlyCents]).sort(), [['Pro', 1, 3200], ['Standard', 1, 2000]]);
});
test('hides money without showPrices', () => {
  assert.ok(locationSubscription(snap(false), loc).every((r) => r.monthlyCents === null));
});
test('no seats gives no rows', () => {
  assert.deepEqual(locationSubscription(snap(true), { id: 'zz' } as never), []);
});
