import test from 'node:test';
import assert from 'node:assert/strict';
import { addonAccess } from './addon-access';

test('the owner buys, assigns and sees everything', () => {
  assert.deepEqual(addonAccess('owner'), { canBuy: true, canAssign: true, canSeeHolders: true, canSeePool: true });
});

test('a Location Admin assigns and sees holders but does not buy', () => {
  const a = addonAccess('location_admin');
  assert.equal(a.canBuy, false);
  assert.equal(a.canAssign, true);
  assert.equal(a.canSeeHolders, true);
});

test('a Group Admin sees holders in their group but cannot assign or buy', () => {
  const a = addonAccess('group_admin');
  assert.deepEqual([a.canBuy, a.canAssign, a.canSeeHolders, a.canSeePool], [false, false, true, true]);
});

test('an Agent sees only their own add-ons: no pool, no holders, no actions', () => {
  assert.deepEqual(addonAccess('agent'), { canBuy: false, canAssign: false, canSeeHolders: false, canSeePool: false });
});

test('an unknown role gets the least', () => {
  const a = addonAccess('something-else');
  assert.equal(a.canBuy || a.canAssign || a.canSeeHolders, false);
});
