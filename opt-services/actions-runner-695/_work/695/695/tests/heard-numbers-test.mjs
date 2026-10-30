// Run: npx esbuild tests/heard-numbers-test.mjs --bundle --platform=node --format=esm --alias:@=./src --outfile=/tmp/heard-numbers-test.mjs && node --test /tmp/heard-numbers-test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHeardNumbers, toSavableNumber, isSavableNumber } from '../src/pages/phone/console/heard-numbers.ts';

const customer = (text) => ({ speaker: 'customer', text });
const agent = (text) => ({ speaker: 'agent', text });

test('finds a number the customer says, laid out for reading', () => {
  const got = findHeardNumbers([customer('For the technician, call 407 555 0163 please')], []);
  assert.equal(got.length, 1);
  assert.equal(got[0].number, '4075550163');
  assert.equal(got[0].display, '407 555 0163');
  assert.match(got[0].quote, /technician/);
});

test('reads brackets, dashes and dots the same way', () => {
  for (const said of ['(407) 555-0163', '407.555.0163', '407-555-0163']) {
    const got = findHeardNumbers([customer(`it is ${said} thanks`)], []);
    assert.equal(got[0]?.number, '4075550163', said);
  }
});

test('keeps a leading plus and the country code', () => {
  const got = findHeardNumbers([customer('my other phone is +44 7700 900123')], []);
  assert.equal(got[0].number, '+447700900123');
});

test('control: an agent repeating a number back is ignored', () => {
  assert.deepEqual(findHeardNumbers([agent('So that is 407 555 0163, correct?')], []), []);
});

test('control: the number they are calling from is not offered', () => {
  const got = findHeardNumbers([customer('you can reach me on 407 555 0148')], ['+1 407 555 0148']);
  assert.deepEqual(got, []);
});

test('control: a number already saved on the contact is not offered', () => {
  const got = findHeardNumbers([customer('call 407 555 0163')], ['+14075550148', '(407) 555-0163']);
  assert.deepEqual(got, []);
});

test('the same number said twice is offered once', () => {
  const got = findHeardNumbers([customer('407 555 0163'), customer('yes, 407-555-0163')], []);
  assert.equal(got.length, 1);
});

test('control: ticket numbers, counts and dates are not phone numbers', () => {
  const said = [
    customer('ticket 2291 is open'),
    customer('this is the third time this week'),
    customer('it was fixed on 2026-10-29 12:00 and broke again'),
  ];
  assert.deepEqual(findHeardNumbers(said, []), []);
});

test('control: the search does find a number in the same shape of sentence', () => {
  const got = findHeardNumbers([customer('ticket 2291 is open, call me on 407 555 0163')], []);
  assert.equal(got.length, 1);
});

test('a bare ten-digit number is read in the country the caller is calling from', () => {
  assert.equal(toSavableNumber('4075550163', '+14075550148', null), '+14075550163');
  assert.equal(toSavableNumber('9876543211', '+919876543210', 'US'), '+919876543211');
});

test('the caller\'s country wins over the account\'s country', () => {
  // A US account, an Indian caller: the number they read out is Indian.
  assert.equal(toSavableNumber('9876543211', '919876543210', 'US'), '+919876543211');
});

test('with no usable caller number the account\'s country is used', () => {
  assert.equal(toSavableNumber('4075550163', '7242', 'US'), '+14075550163');
});

test('a number said with its plus and country code is left alone', () => {
  assert.equal(toSavableNumber('+447700900123', '+14075550148', 'US'), '+447700900123');
});

test('control: not rewritten as Switzerland (the bare plus-prefix bug)', () => {
  assert.notEqual(toSavableNumber('4155551234', '+14155550100', 'US'), '+4155551234');
  assert.equal(toSavableNumber('4155551234', '+14155550100', 'US'), '+14155551234');
});

test('a typed number loses its spaces, dashes and brackets', () => {
  for (const typed of ['(407) 555-0111', '407.555.0111', '4075550111', ' 407 555 0111 ']) {
    assert.equal(toSavableNumber(typed, '+14075550148', 'US'), '+14075550111', typed);
  }
  assert.equal(toSavableNumber('+1 407 555 0111', '+14075550148', 'US'), '+14075550111');
});

test('control: a card number said aloud is never offered as a phone number', () => {
  for (const said of ['my card is 3782 822463 10005', 'it is 378282246310005', 'the number is 3714-496353-98431']) {
    assert.deepEqual(findHeardNumbers([customer(said)], []), [], said);
  }
});

test('a card number next to a real phone number is hidden in the quote', () => {
  const got = findHeardNumbers([customer('card 3782 822463 10005 and call me on 407 555 0163')], []);
  assert.equal(got.length, 1);
  assert.doesNotMatch(got[0].quote, /3782|822463|10005/);
  assert.match(got[0].quote, /407 555 0163/);
  assert.equal(got[0].quote, 'card [number hidden] and call me on 407 555 0163');
});

test('only real phone numbers in full international form can be saved', () => {
  assert.equal(isSavableNumber('+14075550163'), true);
  assert.equal(isSavableNumber('+447912345678'), true);
  assert.equal(isSavableNumber('+5550111'), false);
  assert.equal(isSavableNumber('+1407555'), false);
  assert.equal(isSavableNumber('4075550163'), false);
  assert.equal(isSavableNumber(''), false);
});

test('a seven-digit local number has no country, so it cannot be saved', () => {
  assert.equal(isSavableNumber(toSavableNumber('5550111', '+14075550148', 'US')), false);
});
