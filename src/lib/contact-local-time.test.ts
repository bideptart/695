import test from 'node:test';
import assert from 'node:assert/strict';

import { contactZone, contactLocalTime, isAwkwardHourForContact } from './contact-local-time';

test('a single-zone country is read straight off the number', () => {
  assert.equal(contactZone('+917867869278').zone, 'Asia/Kolkata');
  assert.equal(contactZone('+442071838750').zone, 'Europe/London');
  assert.equal(contactZone('+971501234567').zone, 'Asia/Dubai');
});

test('a North American area code inside one zone resolves exactly', () => {
  assert.equal(contactZone('+12125551234').zone, 'America/New_York');   // 212 New York
  assert.equal(contactZone('+13125551234').zone, 'America/Chicago');    // 312 Chicago
  assert.equal(contactZone('+14155551234').zone, 'America/Los_Angeles');// 415 San Francisco
  assert.equal(contactZone('+16025551234').zone, 'America/Phoenix');    // 602 Arizona, no DST
});

test('a number whose zone is not determined says so instead of guessing', () => {
  /* Russia, Brazil, Australia and the like span several zones and are not in
     the table: the screen must show nothing rather than a confident wrong
     clock. */
  const spread = contactZone('+61412345678');
  assert.equal(spread.known, false);
  assert.equal(spread.zone, '');
  assert.equal(contactLocalTime('+61412345678'), '');
  assert.equal(isAwkwardHourForContact('+61412345678'), false);
});

test('rubbish in gives no opinion, never a crash', () => {
  for (const bad of ['', null, undefined, 'not a number', '12345', {}]) {
    assert.equal(contactZone(bad as unknown).known, false);
    assert.equal(contactLocalTime(bad as unknown), '');
    assert.equal(isAwkwardHourForContact(bad as unknown), false);
  }
});

test('the awkward-hour warning follows the contact clock, not ours', () => {
  /* 03:30 UTC is 09:00 in Kolkata (fine) and 23:30 in New York (not). */
  const at0330Utc = new Date('2026-09-14T03:30:00Z');
  assert.equal(isAwkwardHourForContact('+917867869278', at0330Utc), false);
  assert.equal(isAwkwardHourForContact('+12125551234', at0330Utc), true);
  /* The floor follows the widest window any rule allows - India 07:00-22:00
     (owner decision, 14 Sep 2026) - so a permitted 07:30 IST call is never
     amber, while 06:30 IST still is. */
  assert.equal(isAwkwardHourForContact('+917867869278', new Date('2026-09-14T02:00:00Z')), false); // 07:30 IST
  assert.equal(isAwkwardHourForContact('+917867869278', new Date('2026-09-14T01:00:00Z')), true); // 06:30 IST
  assert.equal(isAwkwardHourForContact('+917867869278', new Date('2026-09-14T16:15:00Z')), false); // 21:45 IST
  assert.equal(isAwkwardHourForContact('+917867869278', new Date('2026-09-14T16:45:00Z')), true); // 22:15 IST
});

test('the rendered time is a 24-hour clock in the contact zone', () => {
  const at0330Utc = new Date('2026-09-14T03:30:00Z');
  assert.equal(contactLocalTime('+917867869278', at0330Utc), '09:00');
});
