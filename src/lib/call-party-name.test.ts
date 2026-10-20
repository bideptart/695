import assert from 'node:assert/strict';
import test from 'node:test';
import { firstCallerName, ownNameOf, realName, UNKNOWN_CALLER } from './call-party-name';

test('placeholder words are not names', () => {
  for (const word of ['Unknown', 'unknown contact', 'Unknown Contact', ' Unknown caller ', 'anonymous', '', '   ']) {
    assert.equal(realName(word), '', word);
  }
  assert.equal(realName('  Priya   Nair '), 'Priya Nair');
  assert.equal(realName(42), '');
  assert.equal(UNKNOWN_CALLER, 'Unknown caller');
});

test('the first real name wins, and the agent’s own name is skipped', () => {
  /* The owner's 20 Oct call: the live row of his own leg named him. */
  assert.equal(firstCallerName(['', 'sushil yadav', 'USA Number'], 'Sushil  Yadav'), 'USA Number');
  assert.equal(firstCallerName(['Unknown Contact', 'Priya Nair'], 'sushil yadav'), 'Priya Nair');
  assert.equal(firstCallerName(['Unknown', undefined, null], ''), '');
  assert.equal(firstCallerName(['sushil yadav'], ''), 'sushil yadav');
});

test('own name from the user context', () => {
  assert.equal(ownNameOf({ user_info: { first_name: 'sushil', last_name: 'yadav' } }), 'sushil yadav');
  assert.equal(ownNameOf({ first_name: 'hamza' }), 'hamza');
  assert.equal(ownNameOf(null), '');
});
