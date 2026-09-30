import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOMER_WAIT_CAUTION_SECONDS,
  CUSTOMER_WAIT_RANGE,
  clampCustomerWait,
  customerWaitFacts,
  describeSeconds,
  readCustomerWait,
} from './campaign-customer-wait';

test('the default is two minutes, the range is 2 to 300 seconds', () => {
  assert.equal(CUSTOMER_WAIT_RANGE.default, 120);
  assert.equal(CUSTOMER_WAIT_RANGE.min, 2);
  assert.equal(CUSTOMER_WAIT_RANGE.max, 300);
});

test('a blank or unreadable value becomes the default rather than zero', () => {
  for (const blank of ['', null, undefined, 'abc', NaN]) {
    assert.equal(clampCustomerWait(blank), 120, `blank ${String(blank)}`);
  }
});

test('the value is pulled inside the range instead of being refused', () => {
  assert.equal(clampCustomerWait(0), 2);
  assert.equal(clampCustomerWait(-40), 2);
  assert.equal(clampCustomerWait(1), 2);
  assert.equal(clampCustomerWait(301), 300);
  assert.equal(clampCustomerWait(9999), 300);
  assert.equal(clampCustomerWait('45'), 45);
  assert.equal(clampCustomerWait(45.6), 46);
});

test('reading back distinguishes "nothing saved" from a saved value', () => {
  /* A campaign saved before this setting existed must keep the switch's own
     behaviour, so nothing saved reads as null and is not sent as 120. */
  assert.equal(readCustomerWait(undefined), null);
  assert.equal(readCustomerWait(null), null);
  assert.equal(readCustomerWait(''), null);
  assert.equal(readCustomerWait(0), null);
  assert.equal(readCustomerWait(-5), null);
  assert.equal(readCustomerWait(120), 120);
  assert.equal(readCustomerWait('30'), 30);
  /* An out-of-range value already in the database is still pulled in. */
  assert.equal(readCustomerWait(600), 300);
});

test('the counted part of the wait is everything past the compliance line', () => {
  const facts = customerWaitFacts(120, 2);
  assert.equal(facts.waitSeconds, 120);
  assert.equal(facts.complianceSeconds, 2);
  assert.equal(facts.countedSeconds, 118);
  assert.equal(facts.counts, true);
});

test('a wait inside the compliance line counts for nothing', () => {
  const facts = customerWaitFacts(2, 2);
  assert.equal(facts.countedSeconds, 0);
  assert.equal(facts.counts, false);
});

test('a compliance line above the wait never goes negative', () => {
  const facts = customerWaitFacts(5, 30);
  assert.equal(facts.countedSeconds, 0);
  assert.equal(facts.counts, false);
});

test('a missing compliance line is read as zero, so the whole wait counts', () => {
  const facts = customerWaitFacts(120, null);
  assert.equal(facts.complianceSeconds, 0);
  assert.equal(facts.countedSeconds, 120);
});

test('the billable arithmetic is the wait across a hundred calls, in minutes', () => {
  assert.equal(customerWaitFacts(120, 2).billableMinutesPerHundred, 200);
  assert.equal(customerWaitFacts(60, 2).billableMinutesPerHundred, 100);
  assert.equal(customerWaitFacts(10, 2).billableMinutesPerHundred, 17);
});

test('the caution line starts above a minute and never blocks the save', () => {
  assert.equal(CUSTOMER_WAIT_CAUTION_SECONDS, 60);
  assert.equal(customerWaitFacts(60, 2).caution, false);
  assert.equal(customerWaitFacts(61, 2).caution, true);
  /* Cautioned, but still a value the range accepts. */
  assert.equal(customerWaitFacts(300, 2).waitSeconds, 300);
});

test('seconds are spoken the way a person would say them', () => {
  assert.equal(describeSeconds(45), '45 seconds');
  assert.equal(describeSeconds(1), '1 second');
  assert.equal(describeSeconds(60), '1 minute');
  assert.equal(describeSeconds(120), '2 minutes');
  assert.equal(describeSeconds(90), '1 minute 30 seconds');
  assert.equal(describeSeconds(121), '2 minutes 1 second');
});
