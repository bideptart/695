import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  leadCountryMismatch,
  leadsWithoutCountryCode,
  tallyLeadCountries,
} from './campaign-lead-countries';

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

/* ── leads that carry no country of their own ───────────────────────────── */

test('tallyLeadCountries counts the numbers that carry no country', () => {
  const t = tallyLeadCountries([
    '+919824540215', // India, readable
    '+16059713935', // US, readable
    '9876543210', // bare national - no country in it
    'not a number',
    '', // blank is not a lead at all
  ]);
  assert.equal(t.sampled, 4, 'blank is skipped entirely');
  assert.equal(t.readable, 2);
  assert.equal(t.withoutCountryCode, 2);
});

test('tallyLeadCountries reports bare numbers even when nothing is readable', () => {
  const t = tallyLeadCountries(['9876543210', '8887776665']);
  assert.equal(t.readable, 0);
  assert.equal(t.topIso2, '');
  assert.equal(t.withoutCountryCode, 2);
});

test('leadsWithoutCountryCode is silent when every lead carries its country', () => {
  const t = tallyLeadCountries(['+919824540215', '+16059713935']);
  assert.equal(t.withoutCountryCode, 0);
  assert.equal(leadsWithoutCountryCode({ tally: t, callingIso2: 'US' }), null);
});

test('leadsWithoutCountryCode names the country those leads will be read as', () => {
  const t = tallyLeadCountries(['+16059713935', '9876543210', '8887776665']);
  const w = leadsWithoutCountryCode({ tally: t, callingIso2: 'SA' });
  assert.ok(w, 'two bare numbers should be reported');
  assert.equal(w?.count, 2);
  assert.equal(w?.assumedIso2, 'SA');
  assert.match(String(w?.text), /^2 leads have no country code/);
  assert.match(String(w?.text), /Saudi Arabia/);
  assert.match(String(w?.text), /only case where the campaign's country decides/);
});

test('leadsWithoutCountryCode reads naturally for a single lead', () => {
  const t = tallyLeadCountries(['+16059713935', '9876543210']);
  const w = leadsWithoutCountryCode({ tally: t, callingIso2: 'US' });
  assert.equal(w?.count, 1);
  assert.match(String(w?.text), /^1 lead has no country code/);
  assert.match(String(w?.text), /read as a United States number/);
});

test('leadsWithoutCountryCode says they will be held when no country is chosen yet', () => {
  const t = tallyLeadCountries(['9876543210']);
  const w = leadsWithoutCountryCode({ tally: t, callingIso2: '' });
  assert.equal(w?.assumedIso2, '');
  assert.match(String(w?.text), /cannot tell which country/);
  assert.match(String(w?.text), /held/);
});

test('the two warnings are independent: a mismatch can be clean while bare numbers are not', () => {
  const t = tallyLeadCountries(['+919824540215', '+919824540216', '+919824540217', '55512345']);
  assert.equal(t.topIso2, 'IN');
  assert.equal(t.withoutCountryCode, 1);
  assert.equal(leadCountryMismatch({ tally: t, callingIso2: 'IN', minReadable: 3 }), null);
  assert.ok(leadsWithoutCountryCode({ tally: t, callingIso2: 'IN' }));
});
