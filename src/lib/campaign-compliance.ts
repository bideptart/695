/* What the Hours & recording grid says against what the dialer will do.
 *
 * The grid lets a person switch any day on and set any hours, in the team's
 * zone. The dialer, though, calls each lead only inside the CALLED country's
 * window (src/services/api getCallingRules, route /api/campaign/calling-rules),
 * in the lead's own local time. When the two disagree the campaign still
 * saves - nothing here blocks - but the person is told, on the step where the
 * switch was flipped and once more on the review, that a day will be skipped
 * or an hour cut. Before this the wizard let a Saturday through in silence and
 * the dialer skipped it in silence, and the only clue was an empty day.
 *
 * Everything is derived from the rule the server returns; this file holds no
 * calling hours of its own, so it cannot drift from what the dialer enforces.
 */

export type CallingRules = {
  country?: string;
  /** false when the server has no rule for the country at all. */
  resolved?: boolean;
  /** true once a regulator's window has been checked, else the safe default. */
  hoursConfirmed?: boolean;
  /** Local-time window, whole hours: calls may start at startHour and must end by endHour. */
  startHour?: number;
  endHour?: number;
  /** JavaScript weekday numbers the rule allows: 0 = Sunday ... 6 = Saturday. */
  days?: number[];
  daysLabel?: string;
  hoursLabel?: string;
  /** Optional, newer servers: lower-case day names the rule allows on the weekend. */
  weekendDays?: string[];
  /** Optional, newer servers: the regulator note when hoursConfirmed. */
  complianceNote?: string;
  note?: string;
};

export type HoursDay = {
  open?: boolean;
  start?: string;
  end?: string;
  is_checked?: boolean;
};

export type HoursValue = Record<string, HoursDay | null | undefined> | null | undefined;

export type ComplianceWarning = {
  /** The grid's day key ('saturday'), or null for a line about the whole campaign. */
  day: string | null;
  level: 'info' | 'warn';
  text: string;
};

/* The grid's row order, each with its JavaScript weekday number. */
const GRID_DAYS: ReadonlyArray<{ key: string; jsDay: number }> = [
  { key: 'monday', jsDay: 1 },
  { key: 'tuesday', jsDay: 2 },
  { key: 'wednesday', jsDay: 3 },
  { key: 'thursday', jsDay: 4 },
  { key: 'friday', jsDay: 5 },
  { key: 'saturday', jsDay: 6 },
  { key: 'sunday', jsDay: 0 },
];

const WEEKEND = new Set(['saturday', 'sunday']);

const capitalise = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

const twoDigits = (n: number): string => String(n).padStart(2, '0');

/** "HH:MM" -> minutes since midnight; null when the field is blank or not a clock time. */
const toMinutes = (value: unknown): number | null => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

/** The rule's window in words: the server's label, else built from the hours. */
const ruleHoursText = (rules: CallingRules): string => {
  if (rules.hoursLabel) return rules.hoursLabel;
  if (Number.isFinite(rules.startHour) && Number.isFinite(rules.endHour)) {
    return `${twoDigits(rules.startHour as number)}:00-${twoDigits(rules.endHour as number)}:00`;
  }
  return 'inside its calling window';
};

/** The set of allowed weekdays; null when the server did not say. */
const allowedDays = (rules: CallingRules): Set<number> | null => {
  if (!Array.isArray(rules.days)) return null;
  return new Set(rules.days.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6));
};

/**
 * The warnings for one hours grid against one country's rule.
 *
 * @param rules       the server's calling rule, or null while it loads / failed
 * @param hoursValue  settings.operational_hours.value from the form
 * @param countryName the country in words ('India'); falls back to the rule's code
 */
export const hoursCompliance = (
  rules: CallingRules | null | undefined,
  hoursValue: HoursValue,
  countryName: string,
): ComplianceWarning[] => {
  if (!rules || typeof rules !== 'object') return [];
  if (rules.resolved === false) return [];
  if (!hoursValue || typeof hoursValue !== 'object') return [];

  const country = String(countryName || rules.country || '').trim() || 'this country';
  const allowed = allowedDays(rules);
  const confirmed = rules.hoursConfirmed === true;
  const windowText = ruleHoursText(rules);
  const startLimit = Number.isFinite(rules.startHour) ? (rules.startHour as number) * 60 : null;
  const endLimit = Number.isFinite(rules.endHour) ? (rules.endHour as number) * 60 : null;
  const note = String(rules.complianceNote || rules.note || '').trim();

  const warnings: ComplianceWarning[] = [];

  for (const { key, jsDay } of GRID_DAYS) {
    const day = hoursValue[key];
    if (!day || !day.open) continue;
    const dayName = capitalise(key);

    /* (a) A day the rule does not allow: every lead is skipped that day. */
    if (allowed && !allowed.has(jsDay)) {
      warnings.push({
        day: key,
        level: 'warn',
        text: confirmed
          ? `${dayName} is on, but calls to ${country} are not allowed on ${dayName}s, so ${country} leads will be skipped that day.`
          : `${dayName} is on, but we do not call ${country} on ${dayName}s until its rules are checked, so ${country} leads will be skipped that day.`,
      });
      continue;
    }

    /* (b) A weekend day the rule does allow, once a regulator has confirmed it. */
    if (WEEKEND.has(key) && confirmed) {
      warnings.push({
        day: key,
        level: 'info',
        text: `${dayName} calling to ${country} is allowed ${windowText} in the lead's local time.${note ? ` ${note}` : ''}`,
      });
    }

    /* (c) Hours outside the rule's window: the dialer stops at the limit. A day
       with no start or end is a full day, which always overruns. */
    if (startLimit === null || endLimit === null) continue;
    const start = toMinutes(day.start);
    const end = toMinutes(day.end);
    const fullDay = start === null || end === null;
    const overruns = fullDay || start < startLimit || end > endLimit;
    if (!overruns) continue;
    const hereText = fullDay ? 'runs all day here' : `runs ${day.start}-${day.end} here`;
    warnings.push({
      day: key,
      level: 'warn',
      text: `${dayName} ${hereText}, but ${country} leads are only called ${windowText} local time; the dialer stops at the country's limit.`,
    });
  }

  return warnings;
};

/**
 * The team's timezone against the country being called.
 *
 * The wizard asks two independent questions - which country these leads are
 * in (Calling rules) and which zone the team keeps its hours in (Hours &
 * recording) - and nothing ever compared the answers. On 11 Sep two test
 * campaigns dialled +91 numbers with a New York team zone and one used Aruba
 * with New York; the hours grid then describes a working day nobody in the
 * called country is awake for, and the compliance warnings above are read
 * against a window in the wrong half of the planet.
 *
 * This is a WARNING and never a block. Calling another country from a
 * different zone is an ordinary, legitimate thing to do - a Manila team
 * calling the United States is the normal case, not a mistake - so the
 * sentence says what the consequence is and leaves the choice alone.
 *
 * Pure: the caller passes the country's zone names in (the same list the
 * timezone picker is built from), so this never guesses which zones a country
 * has and cannot drift from the picker.
 */
export type ZoneCountryCheck = {
  /** The zone the team chose. */
  timezone: string;
  /** The country being called, in words. */
  country: string;
  text: string;
};

export const zoneCountryMismatch = (input: {
  /** settings.operational_hours.regional.timezone.value */
  timezone?: string | null;
  /** The country the leads are in, in words ('India'). */
  countryName?: string | null;
  /** Every zone name that country offers; empty when the list is unknown. */
  countryZones?: ReadonlyArray<string> | null;
}): ZoneCountryCheck | null => {
  const timezone = String(input.timezone || '').trim();
  const country = String(input.countryName || '').trim();
  const zones = (Array.isArray(input.countryZones) ? input.countryZones : [])
    .map((zone) => String(zone || '').trim())
    .filter(Boolean);
  /* Nothing to compare: say nothing rather than warn on a missing list. */
  if (!timezone || !country || !zones.length) return null;
  if (zones.includes(timezone)) return null;
  return {
    timezone,
    country,
    text: `The calling hours are kept in ${timezone}, which is not a ${country} timezone. Leads are still called inside ${country}'s own window in their local time, so the hours below describe your team's day, not the customer's.`,
  };
};
