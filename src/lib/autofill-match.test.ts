/* Which option a browser address fill means. Bundled by tests/run-stage-d.sh;
   run with node --test. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { findAutofillMatch, normaliseAutofillText } from './autofill-match';

const countries = [
  { label: 'India', value: 'India', aliases: ['IN'] },
  { label: 'Singapore', value: 'Singapore', aliases: ['SG'] },
  { label: 'United States', value: 'United States', aliases: ['US'] },
  { label: 'United States Minor Outlying Islands', value: 'United States Minor Outlying Islands', aliases: ['UM'] },
];
const states = [
  { label: 'New York', value: 'NY' },
  { label: 'New Jersey', value: 'NJ' },
  { label: 'Québec', value: 'QC' },
];

test('a name the browser typed picks that option, whatever the case or spacing', () => {
  assert.equal(findAutofillMatch('Singapore', countries)?.value, 'Singapore');
  assert.equal(findAutofillMatch('  united   states ', countries)?.value, 'United States');
  assert.equal(findAutofillMatch('new york', states)?.value, 'NY');
});

test('a code picks the option it is the code of', () => {
  assert.equal(findAutofillMatch('NY', states)?.label, 'New York');
  assert.equal(findAutofillMatch('us', countries)?.label, 'United States');
});

test('accents and dots do not stop a match', () => {
  assert.equal(findAutofillMatch('Quebec', states)?.value, 'QC');
  assert.equal(normaliseAutofillText('St. John’s'), 'st johns');
});

test('a partial name or a place that is not in the list picks nothing', () => {
  assert.equal(findAutofillMatch('United', countries), null);
  assert.equal(findAutofillMatch('Queens', states), null);
  assert.equal(findAutofillMatch('', states), null);
  assert.equal(findAutofillMatch('New York', []), null);
  assert.equal(findAutofillMatch('New York', undefined), null);
});

test('two different options with the same name pick nothing; a repeated one is one place', () => {
  const twins = [
    { label: 'Springfield', value: 'Springfield-IL' },
    { label: 'Springfield', value: 'Springfield-MO' },
  ];
  assert.equal(findAutofillMatch('Springfield', twins), null);
  const repeated = [
    { label: 'Pune', value: 'Pune' },
    { label: 'Pune', value: 'Pune' },
  ];
  assert.equal(findAutofillMatch('Pune', repeated)?.value, 'Pune');
});
