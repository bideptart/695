import test from 'node:test';
import assert from 'node:assert/strict';

import { clampIdleSignoutMinutes, DEFAULT_DUTY_POLICY, normaliseDutyPolicy } from './workday-permissions';

test('clampIdleSignoutMinutes: 0, negative, blank and non-numeric all read as off', () => {
  assert.equal(clampIdleSignoutMinutes(0), 0);
  assert.equal(clampIdleSignoutMinutes(-5), 0);
  assert.equal(clampIdleSignoutMinutes(''), 0);
  assert.equal(clampIdleSignoutMinutes('not a number'), 0);
  assert.equal(clampIdleSignoutMinutes(undefined), 0);
  assert.equal(clampIdleSignoutMinutes(null), 0);
});

test('clampIdleSignoutMinutes: a real value is rounded and capped at 480', () => {
  assert.equal(clampIdleSignoutMinutes(15), 15);
  assert.equal(clampIdleSignoutMinutes('30'), 30);
  assert.equal(clampIdleSignoutMinutes(14.6), 15);
  assert.equal(clampIdleSignoutMinutes(9999), 480);
  assert.equal(clampIdleSignoutMinutes(480), 480);
});

test('DEFAULT_DUTY_POLICY has idle sign-out off', () => {
  assert.equal(DEFAULT_DUTY_POLICY.idle_signout_minutes, 0);
});

test('normaliseDutyPolicy: a policy saved before this field existed reads as off, not a crash', () => {
  const p = normaliseDutyPolicy({ lock_own_status: true, supervisor_may_change_duty: true });
  assert.equal(p.idle_signout_minutes, 0);
  assert.equal(p.lock_own_status, true);
});

test('normaliseDutyPolicy: carries a real idle_signout_minutes through, clamped the same way', () => {
  const p = normaliseDutyPolicy({ idle_signout_minutes: 999 });
  assert.equal(p.idle_signout_minutes, 480);
});

test('normaliseDutyPolicy: a non-object input is the same as an empty one', () => {
  assert.deepEqual(normaliseDutyPolicy(null), DEFAULT_DUTY_POLICY);
  assert.deepEqual(normaliseDutyPolicy(undefined), DEFAULT_DUTY_POLICY);
});
