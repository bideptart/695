/* node:test — run: npx tsx --test src/lib/signup-number-types.test.ts
   Sign-up sells local numbers only (15 Sep 2026).

   Only the sign-up half of that rule is checked here. The other half - that
   the Add Number wizard's wider isSellableNumberType still accepts toll-free -
   cannot be: did-inventory.ts imports the API client, which reaches
   src/lib/utils.ts and its `new Audio(...)` at module scope, and node has no
   Audio. Keep this file importing nothing but pure modules. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSignupNumberType } from './get-started-flow';

test('sign-up takes local, in whatever case or spacing the carrier sends it', () => {
  assert.equal(isSignupNumberType({ name: 'Local' }), true);
  assert.equal(isSignupNumberType({ name: ' local ' }), true);
  assert.equal(isSignupNumberType({ label: 'LOCAL' }), true);
});

test('sign-up takes no toll-free, however it is spelt', () => {
  assert.equal(isSignupNumberType({ name: 'Toll-free' }), false);
  assert.equal(isSignupNumberType({ name: 'Toll Free' }), false);
  assert.equal(isSignupNumberType({ name: 'tollfree' }), false);
  assert.equal(isSignupNumberType({ label: 'Toll-free' }), false);
});

test('sign-up takes none of the types we stock nothing for', () => {
  ['Global', 'National', 'Shared Cost', 'Mobile', '', 'Fax'].forEach((name) =>
    assert.equal(isSignupNumberType({ name }), false, name || '(blank)'),
  );
  assert.equal(isSignupNumberType(null), false);
  assert.equal(isSignupNumberType(undefined), false);
  assert.equal(isSignupNumberType({}), false);
});
