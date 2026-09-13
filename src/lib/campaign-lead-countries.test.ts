import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadCountryMismatch, tallyLeadCountries } from './campaign-lead-countries';

const indian = (n: number) => Array.from({ length: n }, (_, i) => `+9198765432${10 + i}`);
const american = (n: number) => Array.from({ length: n }, (_, i) => `+1212555${1000 + i}`);

test('counts the countries it can read', () => {
  const tally = tallyLeadCountries([...indian(6), ...american(2)]);
  assert.equal(tally.sampled, 8);
  assert.equal(tally.readable, 8);
  assert.equal(tally.topIso2, 'IN');
  assert.equal(tally.topCount, 6);
  assert.equal(Math.round(tally.topShare * 100), 75);
});

test('a number with no country is counted as unreadable, never guessed', () => {
  const tally = tallyLeadCountries(['98765', '', null, '9876543210']);
  assert.equal(tally.readable, 0);
  assert.equal(tally.topIso2, '');
});

test('numbers saved without the plus are still read', () => {
  const tally = tallyLeadCountries(['919876543210', '919876543211']);
  assert.equal(tally.topIso2, 'IN');
  assert.equal(tally.readable, 2);
});

test('Indian leads on a campaign set to call the United States are called out', () => {
  const warning = leadCountryMismatch({
    tally: tallyLeadCountries(indian(6)),
    callingIso2: 'US',
  });
  assert.ok(warning);
  assert.equal(warning?.suggestIso2, 'IN');
  assert.equal(warning?.suggestName, 'India');
  assert.match(String(warning?.text), /India/);
  assert.match(String(warning?.text), /United States/);
  assert.match(String(warning?.text), /skipped/);
});

test('nothing is said when the leads match the calling country', () => {
  assert.equal(
    leadCountryMismatch({ tally: tallyLeadCountries(american(9)), callingIso2: 'US' }),
    null,
  );
});

test('nothing is said about a mixed international list', () => {
  const tally = tallyLeadCountries([...indian(5), ...american(5)]);
  assert.equal(leadCountryMismatch({ tally, callingIso2: 'US' }), null);
});

test('nothing is said on too few readable numbers', () => {
  assert.equal(leadCountryMismatch({ tally: tallyLeadCountries(indian(3)), callingIso2: 'US' }), null);
});

test('nothing is said when no calling country has been chosen', () => {
  assert.equal(leadCountryMismatch({ tally: tallyLeadCountries(indian(9)), callingIso2: '' }), null);
});

/* The owner's own campaign had three leads, which is under the floor above.
   The floor can be lowered by the caller when the whole list is in hand. */
test('the floor can be lowered for a small lead list', () => {
  const warning = leadCountryMismatch({
    tally: tallyLeadCountries(indian(3)),
    callingIso2: 'US',
    minReadable: 3,
  });
  assert.ok(warning);
  assert.equal(warning?.suggestIso2, 'IN');
});
