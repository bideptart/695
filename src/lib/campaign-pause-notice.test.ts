import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignPauseNotice, pausedAtWords } from './campaign-pause-notice';

/* Asia/Kolkata campaign, weekdays 09:00-17:00, Saturday and Sunday closed. */
const kolkata = {
  campaignStatus: 'PAUSE',
  timezone: 'Asia/Kolkata',
  startDate: '2026-09-01T18:30:00.000Z',
  endDate: '2026-10-01T18:30:00.000Z',
  settings: {
    operational_hours: {
      value: {
        monday: { open: true, start: '09:00', end: '17:00' },
        tuesday: { open: true, start: '09:00', end: '17:00' },
        wednesday: { open: true, start: '09:00', end: '17:00' },
        thursday: { open: true, start: '09:00', end: '17:00' },
        friday: { open: true, start: '09:00', end: '17:00' },
        saturday: { open: false, start: '', end: '' },
        sunday: { open: false, start: '', end: '' },
      },
      holidays: [],
    },
  },
};

/* Saturday 12 Sep 2026, 10:00 IST. */
const saturday = new Date('2026-09-12T04:30:00.000Z');
/* Friday 11 Sep 2026, 18:30 IST - after the 17:00 close. */
const fridayEvening = new Date('2026-09-11T13:00:00.000Z');

test('a campaign that is not paused has no notice', () => {
  assert.equal(campaignPauseNotice({ ...kolkata, campaignStatus: 'PROCESSING' }, saturday), null);
  assert.equal(campaignPauseNotice(null, saturday), null);
});

test('a pause with no pausedBy falls back to the plain status pill', () => {
  assert.equal(campaignPauseNotice({ ...kolkata, pausedBy: '' }, saturday), null);
});

test('HOURS names the closed day rather than repeating yesterday\'s hours', () => {
  /* This is the 12 Sep symptom: the dialer stopped at 23:59 on Friday and
     stored the Friday sentence; on Saturday the truth is "Closed on
     Saturdays", and the notice must say so and when it opens again. */
  const notice = campaignPauseNotice(
    { ...kolkata, pausedBy: 'HOURS', pausedReason: 'Calling hours are 00:00-23:59 today.' },
    saturday,
  );
  assert.ok(notice);
  assert.equal(notice.by, 'HOURS');
  assert.equal(notice.tone, 'warn');
  assert.match(notice.text, /Closed on Saturdays/);
  assert.doesNotMatch(notice.text, /00:00-23:59/);
  assert.match(notice.text, /Asia\/Kolkata/);
  assert.match(notice.text, /starts again on its own Monday at 09:00/);
  assert.equal(notice.needsAction, false);
});

test('HOURS on an open day keeps the stored reason', () => {
  const notice = campaignPauseNotice(
    { ...kolkata, pausedBy: 'HOURS', pausedReason: 'Calling hours are 09:00-17:00 today.' },
    fridayEvening,
  );
  assert.ok(notice);
  assert.match(notice.text, /Calling hours are 09:00-17:00 today/);
  /* Saturday and Sunday are off, so Friday evening's next opening is Monday. */
  assert.match(notice.text, /starts again on its own Monday at 09:00/);
});

test('HOURS past the end date says it will not restart itself', () => {
  const notice = campaignPauseNotice(
    {
      ...kolkata,
      endDate: '2026-09-05T18:30:00.000Z',
      pausedBy: 'HOURS',
      pausedReason: 'After the campaign end date.',
    },
    saturday,
  );
  assert.ok(notice);
  assert.match(notice.text, /past its end date/);
  assert.equal(notice.needsAction, true);
});

test('HOURS with every day switched off says the dialer will never restart it', () => {
  const closed = {
    ...kolkata,
    pausedBy: 'HOURS',
    settings: {
      operational_hours: {
        value: {
          monday: { open: false },
          tuesday: { open: false },
          wednesday: { open: false },
          thursday: { open: false },
          friday: { open: false },
          saturday: { open: false },
          sunday: { open: false },
        },
        holidays: [],
      },
    },
  };
  const notice = campaignPauseNotice(closed, saturday);
  assert.ok(notice);
  assert.match(notice.text, /No day is switched on/);
  assert.equal(notice.needsAction, true);
});

test('SYSTEM prints the server sentence verbatim and asks for action', () => {
  const reason =
    'Paused: the wallet has no credit for outbound calls. Top up, then start the campaign again';
  const notice = campaignPauseNotice(
    { ...kolkata, pausedBy: 'SYSTEM', pausedReason: `${reason}.` },
    saturday,
  );
  assert.ok(notice);
  assert.equal(notice.tone, 'crit');
  assert.equal(notice.title, 'Stopped by the dialer');
  assert.equal(notice.text, `${reason}.`);
  assert.equal(notice.needsAction, true);
});

test('SYSTEM with no stored reason invents none', () => {
  const notice = campaignPauseNotice({ ...kolkata, pausedBy: 'SYSTEM' }, saturday);
  assert.ok(notice);
  assert.match(notice.text, /will not start it again on its own/);
  assert.doesNotMatch(notice.text, /wallet|carrier|route/i);
});

test('USER says when, in the campaign zone, and that it waits for a person', () => {
  const notice = campaignPauseNotice(
    { ...kolkata, pausedBy: 'USER', pausedAt: '2026-09-12T04:30:00.000Z' },
    saturday,
  );
  assert.ok(notice);
  assert.equal(notice.tone, 'neu');
  assert.match(notice.text, /Paused on 12 Sep at 10:00 \(Asia\/Kolkata\)/);
  assert.match(notice.text, /until somebody presses Start/);
});

test('USER with no pausedAt still says what happens next', () => {
  const notice = campaignPauseNotice({ ...kolkata, pausedBy: 'USER' }, saturday);
  assert.ok(notice);
  assert.equal(notice.text, 'It stays paused until somebody presses Start.');
});

test('pausedAtWords is quiet about rubbish', () => {
  assert.equal(pausedAtWords('', 'Asia/Kolkata'), '');
  assert.equal(pausedAtWords('not a date', 'Asia/Kolkata'), '');
  assert.equal(pausedAtWords('2026-09-12T04:30:00.000Z', 'Not/AZone'), '');
});
