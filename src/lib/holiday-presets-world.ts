/* More countries for "Add a country's public holidays", beside the four in
 * holiday-presets.ts (US, UK, India, Canada), from the owner's Company Rules
 * prototype (12 Oct 2026): Australia, Germany, France, Singapore and the UAE.
 *
 * Same principle as that file: every date is a fixed calendar date or comes
 * from a rule that is exact for any year (Easter offsets), so nothing here is
 * transcribed from a one-year table. Lunar and moon-sighted holidays - Chinese
 * New Year, Deepavali, Vesak, Hari Raya, Eid - are left out and each country's
 * `scope` says so. Pure functions, no React; checked by
 * tests/holiday-presets-world-test.cjs against the published calendars.
 */

import {
  buildPreset,
  COUNTRY_PRESETS,
  isFixedDate,
  ruleDate,
  type GeneratedHoliday,
  type PresetRule,
} from './holiday-presets';

/* How a fixed holiday that lands on a weekend is moved.
   - none: it is not; the day off is lost.
   - next-weekday: to the next weekday not already a holiday (Australia's
     national rule: Christmas on a Saturday is Monday the 27th, Boxing Day on
     the Sunday becomes Tuesday the 28th).
   - sunday-to-monday: only a Sunday holiday moves, to the Monday (Singapore's
     Holidays Act). */
export type WorldObservance = 'none' | 'next-weekday' | 'sunday-to-monday';

export interface WorldRule extends PresetRule {
  /* Never moved, whatever the country does with the others (Anzac Day). */
  noShift?: boolean;
}

export interface WorldPreset {
  code: string;
  label: string;
  scope: string;
  observance: WorldObservance;
  rules: WorldRule[];
}

export const WORLD_PRESETS: WorldPreset[] = [
  {
    code: 'AU',
    label: 'Australia (national)',
    scope:
      'The national holidays. A holiday on a weekend moves to the next weekday, except Anzac Day, which most states keep on the day. State and territory holidays (the King’s Birthday, Labour Day, Melbourne Cup Day and others) differ and are not here. Add those by hand.',
    observance: 'next-weekday',
    rules: [
      { name: 'New Year’s Day', month: 1, day: 1 },
      { name: 'Australia Day', month: 1, day: 26 },
      { name: 'Good Friday', easterOffset: -2 },
      { name: 'Easter Monday', easterOffset: 1 },
      { name: 'Anzac Day', month: 4, day: 25, noShift: true },
      { name: 'Christmas Day', month: 12, day: 25 },
      { name: 'Boxing Day', month: 12, day: 26 },
    ],
  },
  {
    code: 'DE',
    label: 'Germany (all states)',
    scope:
      'The nine holidays every state keeps. Holidays only some states keep (Epiphany, Corpus Christi, Reformation Day, All Saints’ Day and others) are not here. Add those by hand.',
    observance: 'none',
    rules: [
      { name: 'New Year’s Day (Neujahr)', month: 1, day: 1 },
      { name: 'Good Friday (Karfreitag)', easterOffset: -2 },
      { name: 'Easter Monday (Ostermontag)', easterOffset: 1 },
      { name: 'Labour Day (Tag der Arbeit)', month: 5, day: 1 },
      { name: 'Ascension Day (Christi Himmelfahrt)', easterOffset: 39 },
      { name: 'Whit Monday (Pfingstmontag)', easterOffset: 50 },
      { name: 'German Unity Day (Tag der Deutschen Einheit)', month: 10, day: 3 },
      { name: 'Christmas Day (1. Weihnachtstag)', month: 12, day: 25 },
      { name: 'Boxing Day (2. Weihnachtstag)', month: 12, day: 26 },
    ],
  },
  {
    code: 'FR',
    label: 'France (metropolitan)',
    scope:
      'The eleven national public holidays. Alsace-Moselle and the overseas departments keep extra days, which are not here. Add those by hand.',
    observance: 'none',
    rules: [
      { name: 'New Year’s Day (Jour de l’An)', month: 1, day: 1 },
      { name: 'Easter Monday (Lundi de Pâques)', easterOffset: 1 },
      { name: 'Labour Day (Fête du Travail)', month: 5, day: 1 },
      { name: 'Victory in Europe Day (8 mai 1945)', month: 5, day: 8 },
      { name: 'Ascension Day (Ascension)', easterOffset: 39 },
      { name: 'Whit Monday (Lundi de Pentecôte)', easterOffset: 50 },
      { name: 'Bastille Day (Fête nationale)', month: 7, day: 14 },
      { name: 'Assumption (Assomption)', month: 8, day: 15 },
      { name: 'All Saints’ Day (Toussaint)', month: 11, day: 1 },
      { name: 'Armistice Day (Armistice 1918)', month: 11, day: 11 },
      { name: 'Christmas Day (Noël)', month: 12, day: 25 },
    ],
  },
  {
    code: 'SG',
    label: 'Singapore',
    scope:
      'The fixed public holidays and Good Friday. A holiday on a Sunday moves to the Monday. Festivals that follow lunar or Islamic calendars — Chinese New Year, Hari Raya Puasa, Vesak Day, Hari Raya Haji, Deepavali — are announced each year, so they are not here. Add those by hand.',
    observance: 'sunday-to-monday',
    rules: [
      { name: 'New Year’s Day', month: 1, day: 1 },
      { name: 'Good Friday', easterOffset: -2 },
      { name: 'Labour Day', month: 5, day: 1 },
      { name: 'National Day', month: 8, day: 9 },
      { name: 'Christmas Day', month: 12, day: 25 },
    ],
  },
  {
    code: 'AE',
    label: 'United Arab Emirates',
    scope:
      'The fixed national holidays. Islamic holidays depend on the moon sighting and are announced each year, so they are not here. Add those by hand.',
    observance: 'none',
    rules: [
      { name: 'New Year’s Day', month: 1, day: 1 },
      { name: 'Commemoration Day', month: 12, day: 1 },
      { name: 'National Day', month: 12, day: 2 },
      { name: 'National Day (second day)', month: 12, day: 3 },
    ],
  },
];

const pad = (value: number) => `${value}`.padStart(2, '0');

const utcIso = (date: Date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (date: Date) =>
  `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;

export const buildWorldPreset = (preset: WorldPreset, year: number): GeneratedHoliday[] => {
  const dated = preset.rules
    .map((rule) => ({ rule, date: ruleDate(rule, year) }))
    .filter((entry): entry is { rule: WorldRule; date: Date } => entry.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const taken = new Set(dated.map((entry) => utcIso(entry.date)));
  const out: GeneratedHoliday[] = [];

  dated.forEach(({ rule, date }) => {
    let observed = date;
    let moved = false;
    if (!rule.noShift && preset.observance === 'next-weekday') {
      while (
        observed.getUTCDay() === 0 ||
        observed.getUTCDay() === 6 ||
        (moved && taken.has(utcIso(observed)))
      ) {
        observed = addDays(observed, 1);
        moved = true;
      }
    } else if (!rule.noShift && preset.observance === 'sunday-to-monday') {
      if (observed.getUTCDay() === 0) {
        observed = addDays(observed, 1);
        moved = true;
      }
    }
    taken.add(utcIso(observed));

    const fixed = isFixedDate(rule);
    /* As in holiday-presets.ts: a country that moves weekend holidays cannot
       promise any fixed date will hold next year, so only never-moved fixed
       dates are offered as repeating. */
    const steady = fixed && (preset.observance === 'none' || !!rule.noShift);
    out.push({
      title: rule.name,
      iso: utcIso(observed),
      repeats_yearly: steady && !moved,
      note: moved
        ? `Observed on this day; the holiday itself is ${shortDate(date)}`
        : fixed
          ? steady
            ? undefined
            : 'Moves to a weekday in years when it falls on a weekend'
          : 'Falls on a different date each year',
    });
  });

  return out.sort((a, b) => a.iso.localeCompare(b.iso));
};

/* Every country the Holidays screen offers, with one way to build a year. */
export interface HolidayCountry {
  code: string;
  label: string;
  scope: string;
}

export const HOLIDAY_COUNTRIES: HolidayCountry[] = [...COUNTRY_PRESETS, ...WORLD_PRESETS]
  .map(({ code, label, scope }) => ({ code, label, scope }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** The public holidays of a country in a year, or null when there is no list for it. */
export const publicHolidays = (code: string, year: number): GeneratedHoliday[] | null => {
  const builtIn = COUNTRY_PRESETS.find((preset) => preset.code === code);
  if (builtIn) return buildPreset(builtIn, year);
  const world = WORLD_PRESETS.find((preset) => preset.code === code);
  return world ? buildWorldPreset(world, year) : null;
};
