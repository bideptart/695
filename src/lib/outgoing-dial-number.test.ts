import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toE164DialTarget } from '@/lib/outgoing-dial-number';

/* The two countries the old "+" prepend broke. Both used to leave here as a
   different country's number: +4155551234 is Switzerland, +9876543210 is Iran. */

test('a US number dialled the way people dial it becomes +1', () => {
  assert.equal(toE164DialTarget('4155551234', 'US'), '+14155551234');
  assert.equal(toE164DialTarget('2125550123', 'US'), '+12125550123');
  /* Already carrying the trunk 1. */
  assert.equal(toE164DialTarget('14155551234', 'US'), '+14155551234');
});

test('an Indian number dialled the way people dial it becomes +91', () => {
  assert.equal(toE164DialTarget('9876543210', 'IN'), '+919876543210');
  /* The trunk 0, which used to produce the unparseable +09876543210. */
  assert.equal(toE164DialTarget('09876543210', 'IN'), '+919876543210');
  /* A Delhi landline, also written with the trunk 0. */
  assert.equal(toE164DialTarget('01123456789', 'IN'), '+911123456789');
});

test('a country code typed without its plus is understood', () => {
  assert.equal(toE164DialTarget('919876543210', 'IN'), '+919876543210');
  assert.equal(toE164DialTarget('919876543210', 'US'), '+919876543210');
  assert.equal(toE164DialTarget('447911123456', 'US'), '+447911123456');
});

test('calling abroad still works from either account', () => {
  /* A US number from an Indian account: not valid as an Indian national
     number, so it is read as international. */
  assert.equal(toE164DialTarget('14155551234', 'IN'), '+14155551234');
});

test('a number already in E.164 is left alone', () => {
  assert.equal(toE164DialTarget('+14155551234', 'US'), '+14155551234');
  assert.equal(toE164DialTarget('+919876543210', 'IN'), '+919876543210');
  /* Including from an account whose country says otherwise. */
  assert.equal(toE164DialTarget('+919876543210', 'US'), '+919876543210');
});

test('extensions and short codes are never rewritten', () => {
  assert.equal(toE164DialTarget('1010', 'US'), '1010');
  assert.equal(toE164DialTarget('911', 'US'), '911');
  assert.equal(toE164DialTarget('100', 'IN'), '100');
  assert.equal(toE164DialTarget('8', 'US'), '8');
});

test('feature codes and SIP URIs are never rewritten', () => {
  assert.equal(toE164DialTarget('*97', 'US'), '*97');
  assert.equal(toE164DialTarget('#123', 'IN'), '#123');
  assert.equal(toE164DialTarget('sip:1010@example.com', 'US'), 'sip:1010@example.com');
  assert.equal(
    toE164DialTarget('sip:+14155551234@example.com', 'US'),
    'sip:+14155551234@example.com',
  );
});

test('whitespace is stripped the way it always was', () => {
  assert.equal(toE164DialTarget('415 555 1234', 'US'), '+14155551234');
  assert.equal(toE164DialTarget(' 98765 43210 ', 'IN'), '+919876543210');
});

test('with no home country the old behaviour is kept, not guessed at', () => {
  /* Unchanged from before the fix: no country to read it in, so no rewrite. */
  assert.equal(toE164DialTarget('4155551234', null), '+4155551234');
  assert.equal(toE164DialTarget('4155551234', undefined), '+4155551234');
  /* A full international number is still understood without a home country. */
  assert.equal(toE164DialTarget('919876543210', null), '+919876543210');
  /* Extensions are still safe. */
  assert.equal(toE164DialTarget('1010', null), '1010');
});

test('an unrecognisable long number still goes out rather than being dropped', () => {
  /* Valid in no numbering plan, but refusing to dial it is not ours to do. */
  assert.equal(toE164DialTarget('98765', 'US'), '+98765');
});

test('empty input stays empty', () => {
  assert.equal(toE164DialTarget('', 'US'), '');
  assert.equal(toE164DialTarget('   ', 'US'), '');
});
