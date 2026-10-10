import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agoWords,
  asOfText,
  clockText,
  dayTimeText,
  longDateText,
  timeAgoText,
  toMillis,
  zoneShort,
} from './platform-clock';

/* 2026-09-12T14:11:07Z = 19:41:07 in Asia/Kolkata, 10:11:07 in New York. */
const AT = Date.UTC(2026, 8, 12, 14, 11, 7);

test('clockText renders the moment in the zone asked for, 24-hour', () => {
  assert.equal(clockText(AT, 'Asia/Kolkata'), '19:41:07');
  assert.equal(clockText(AT, 'America/New_York'), '10:11:07');
  assert.equal(clockText(AT, 'Asia/Kolkata', false), '19:41');
  assert.equal(
    clockText(Date.UTC(2026, 0, 1, 0, 30), 'UTC'),
    '00:30:00',
    'midnight is 00, never 24',
  );
});

test('dayTimeText and longDateText', () => {
  assert.equal(dayTimeText(AT, 'Asia/Kolkata'), '12 Sep 19:41');
  assert.equal(
    dayTimeText(AT, 'Asia/Kolkata', { withSeconds: true, withYear: true }),
    '12 Sep 2026 19:41:07',
  );
  assert.equal(longDateText(AT, 'Asia/Kolkata'), 'Saturday 12 September 2026');
});

test('a bad zone falls back to UTC instead of throwing', () => {
  assert.equal(clockText(AT, 'Mars/Olympus'), '14:11:07');
});

test('zoneShort gives the short name', () => {
  assert.match(zoneShort('Asia/Kolkata', AT), /IST|GMT\+5:30/);
  assert.match(zoneShort('America/New_York', AT), /EDT|GMT-4/);
});

test('toMillis reads numbers, epoch strings and ISO strings', () => {
  assert.equal(toMillis(AT), AT);
  assert.equal(toMillis(String(AT)), AT);
  assert.equal(
    toMillis(String(Math.floor(AT / 1000))),
    Math.floor(AT / 1000) * 1000,
    'seconds are scaled',
  );
  assert.equal(toMillis('2026-09-12T14:11:07.000Z'), AT);
  assert.ok(Number.isNaN(toMillis('')));
  assert.ok(Number.isNaN(toMillis(null)));
  assert.equal(clockText('', 'UTC'), '');
});

test('agoWords', () => {
  assert.equal(agoWords(AT, AT + 2000), 'just now');
  assert.equal(agoWords(AT, AT - 5000), 'just now', 'a future stamp is just now');
  assert.equal(agoWords(AT, AT + 42_000), '42s ago');
  assert.equal(agoWords(AT, AT + 3 * 60_000 + 5000), '3 min ago');
  assert.equal(agoWords(AT, AT + 2 * 3_600_000), '2 h ago');
  assert.equal(agoWords(AT, AT + 24 * 3_600_000), '1 day ago');
  assert.equal(agoWords(AT, AT + 5 * 24 * 3_600_000), '5 days ago');
});

test('timeAgoText and asOfText', () => {
  assert.equal(timeAgoText(AT, AT + 180_000, 'Asia/Kolkata'), '12 Sep 19:41 · 3 min ago');
  assert.equal(asOfText(AT, AT + 12_000, 'Asia/Kolkata'), 'Updated 19:41:07 · 12s ago');
  assert.equal(asOfText(AT, AT + 12_000, 'Asia/Kolkata', 'Read'), 'Read 19:41:07 · 12s ago');
  // Within the just-now window the time is the header clock's time: say it once.
  assert.equal(asOfText(AT, AT + 2_000, 'Asia/Kolkata', 'live board'), 'live board · just now');
  assert.equal(asOfText(AT, AT - 1_000, 'Asia/Kolkata'), 'Updated · just now');
  assert.equal(asOfText(0, AT, 'Asia/Kolkata'), 'not read yet');
  assert.equal(asOfText(undefined, AT, 'Asia/Kolkata'), 'not read yet');
});
