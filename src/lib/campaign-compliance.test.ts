import { describe, expect, it } from 'vitest';
import { hoursCompliance, type CallingRules, type HoursValue } from './campaign-compliance';

/* The rule India returns once its regulator window has been checked: every
   day, 09:00-21:00, with the register note. */
const indiaConfirmed: CallingRules = {
  country: 'IN',
  resolved: true,
  hoursConfirmed: true,
  startHour: 9,
  endHour: 21,
  days: [0, 1, 2, 3, 4, 5, 6],
  daysLabel: 'Every day',
  hoursLabel: '09:00 to 21:00',
  weekendDays: ['saturday', 'sunday'],
  complianceNote:
    'Calls are allowed 09:00-21:00 local time; numbers on the national Do Not Disturb register must not be called.',
};

/* The same country before the check: the placeholder window, weekdays only. */
const indiaPlaceholder: CallingRules = {
  country: 'IN',
  resolved: true,
  hoursConfirmed: false,
  startHour: 9,
  endHour: 21,
  days: [1, 2, 3, 4, 5],
  daysLabel: 'Monday to Friday',
  hoursLabel: '09:00 to 21:00',
};

/* A confirmed rule that allows Saturday but not Sunday. */
const sixDays: CallingRules = {
  country: 'US',
  resolved: true,
  hoursConfirmed: true,
  startHour: 8,
  endHour: 21,
  days: [1, 2, 3, 4, 5, 6],
  daysLabel: 'Monday to Saturday',
  hoursLabel: '08:00 to 21:00',
};

const day = (open: boolean, start = '10:00', end = '21:00') => ({ open, start, end, is_checked: false });

const weekdaysOnly: HoursValue = {
  monday: day(true),
  tuesday: day(true),
  wednesday: day(true),
  thursday: day(true),
  friday: day(true),
  saturday: day(false),
  sunday: day(false),
};

describe('hoursCompliance', () => {
  it('India after the check: Saturday on is allowed, said as an info line with the note', () => {
    const out = hoursCompliance(indiaConfirmed, { ...weekdaysOnly, saturday: day(true) }, 'India');
    expect(out).toEqual([
      {
        day: 'saturday',
        level: 'info',
        text: `Saturday calling to India is allowed 09:00 to 21:00 in the lead's local time. ${indiaConfirmed.complianceNote}`,
      },
    ]);
  });

  it('placeholder market: Saturday on is skipped, and the line says the rules are unchecked', () => {
    const out = hoursCompliance(indiaPlaceholder, { ...weekdaysOnly, saturday: day(true) }, 'India');
    expect(out).toEqual([
      {
        day: 'saturday',
        level: 'warn',
        text: 'Saturday is on, but we do not call India on Saturdays until its rules are checked, so India leads will be skipped that day.',
      },
    ]);
  });

  it('Sunday on where a confirmed rule forbids it: the not-allowed wording', () => {
    const out = hoursCompliance(sixDays, { ...weekdaysOnly, sunday: day(true) }, 'United States');
    expect(out).toEqual([
      {
        day: 'sunday',
        level: 'warn',
        text: 'Sunday is on, but calls to United States are not allowed on Sundays, so United States leads will be skipped that day.',
      },
    ]);
  });

  it('hours past the window: one warn line for that day, naming both windows', () => {
    const out = hoursCompliance(indiaConfirmed, { ...weekdaysOnly, monday: day(true, '10:00', '23:00') }, 'India');
    expect(out).toEqual([
      {
        day: 'monday',
        level: 'warn',
        text: "Monday runs 10:00-23:00 here, but India leads are only called 09:00 to 21:00 local time; the dialer stops at the country's limit.",
      },
    ]);
  });

  it('a start before the window overruns too', () => {
    const out = hoursCompliance(indiaConfirmed, { ...weekdaysOnly, tuesday: day(true, '08:30', '20:00') }, 'India');
    expect(out.map((w) => w.day)).toEqual(['tuesday']);
    expect(out[0].text).toContain('Tuesday runs 08:30-20:00 here');
  });

  it('full day (blank start and end) overruns and says so', () => {
    const out = hoursCompliance(
      indiaConfirmed,
      { ...weekdaysOnly, wednesday: { open: true, start: '', end: '', is_checked: true } },
      'India',
    );
    expect(out).toEqual([
      {
        day: 'wednesday',
        level: 'warn',
        text: "Wednesday runs all day here, but India leads are only called 09:00 to 21:00 local time; the dialer stops at the country's limit.",
      },
    ]);
  });

  it('no rules loaded, or an unresolved country: nothing to say', () => {
    expect(hoursCompliance(null, { ...weekdaysOnly, saturday: day(true) }, 'India')).toEqual([]);
    expect(hoursCompliance(undefined, weekdaysOnly, 'India')).toEqual([]);
    expect(
      hoursCompliance({ ...indiaPlaceholder, resolved: false }, { ...weekdaysOnly, saturday: day(true) }, ''),
    ).toEqual([]);
  });

  it('a day switched off is never mentioned, whatever its hours say', () => {
    const out = hoursCompliance(
      indiaPlaceholder,
      { ...weekdaysOnly, saturday: { open: false, start: '00:00', end: '23:59', is_checked: true } },
      'India',
    );
    expect(out).toEqual([]);
  });

  it('unconfirmed rule that allows a weekend day: no info line, the hours are still checked', () => {
    const rules: CallingRules = { ...indiaPlaceholder, days: [0, 1, 2, 3, 4, 5, 6] };
    expect(hoursCompliance(rules, { ...weekdaysOnly, saturday: day(true) }, 'India')).toEqual([]);
    const late = hoursCompliance(rules, { ...weekdaysOnly, saturday: day(true, '10:00', '22:00') }, 'India');
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ day: 'saturday', level: 'warn' });
  });

  it('a skipped day is not also told off for its hours', () => {
    const out = hoursCompliance(indiaPlaceholder, { ...weekdaysOnly, saturday: day(true, '00:00', '23:59') }, 'India');
    expect(out).toHaveLength(1);
    expect(out[0].text).toContain('leads will be skipped that day');
  });

  it('with no hoursLabel the window is built from the hours; with no country name the code stands in', () => {
    const rules: CallingRules = { resolved: true, hoursConfirmed: true, startHour: 9, endHour: 21, days: [6] };
    const out = hoursCompliance(rules, { saturday: day(true, '08:00', '21:00') }, '');
    expect(out.map((w) => w.text)).toEqual([
      "Saturday calling to this country is allowed 09:00-21:00 in the lead's local time.",
      "Saturday runs 08:00-21:00 here, but this country leads are only called 09:00-21:00 local time; the dialer stops at the country's limit.",
    ]);
  });

  it('warnings come in grid order, one day after another', () => {
    const out = hoursCompliance(
      indiaPlaceholder,
      { ...weekdaysOnly, monday: day(true, '10:00', '23:00'), saturday: day(true), sunday: day(true) },
      'India',
    );
    expect(out.map((w) => w.day)).toEqual(['monday', 'saturday', 'sunday']);
  });
});
