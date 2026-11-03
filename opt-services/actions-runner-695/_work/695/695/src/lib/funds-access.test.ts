import test from 'node:test';
import assert from 'node:assert/strict';
import { canSeeCompanyFunds } from './funds-access';

test('only the Account Owner on a plan with billing sees the wallet', () => {
  assert.equal(canSeeCompanyFunds('ADMIN', true), true);
  assert.equal(canSeeCompanyFunds('admin', true), true);
});

test('an Agent, Manager, Sub-admin or Supervisor never sees it, on any plan', () => {
  for (const role of ['AGENT', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR', 'USER', '', null, undefined]) {
    assert.equal(canSeeCompanyFunds(role, true), false, String(role));
  }
});

test('the owner does not see it on a plan without billing', () => {
  assert.equal(canSeeCompanyFunds('ADMIN', false), false);
});
