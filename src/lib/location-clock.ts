/* Whose clock a person's working hours are judged on.
 *
 * -----------------------------------------------------------------------------
 * THE DEFECT THIS EXISTS FOR
 *
 * A location has a timezone. The product says opening hours are "judged on the
 * location's timezone rather than yours", and the Location Management screen
 * says so in those words. But the switch never reads `sites.timezone`.
 *
 * Read on 104.194.8.181, 20 September 2026:
 *
 *   - /opt/fs-xml-api-1.2.5/dialplan_service.py selects from `sites` in exactly
 *     two places: line 523 takes `caller_id_type, caller_id_name`, and line 1809
 *     joins `sites` to check tenant ownership of an office policy row. Neither
 *     takes `timezone`. (Control: `caller_id_type` appears twice in that file,
 *     so a column on `sites` can be found by that search; an invented marker
 *     appears zero times.)
 *   - The only clock the switch consults is `regional.timezone.value` INSIDE the
 *     operational-hours node it was handed (line 2225, `business_hours_state`),
 *     and it falls back to UTC when that is missing or will not parse.
 *
 * So a location's timezone reaches a real call by exactly one route: it is
 * COPIED into the person's own `operational_hours.regional.timezone` when they
 * are assigned to that location. A copy, taken once. Measured on 181 across the
 * 146 live people who have a location:
 *
 *     131 carry a clock       127 match their location      4 do not
 *      15 carry none at all  -> judged on UTC, not their office
 *
 * Change a location's timezone afterwards and none of those 131 move. That is
 * not a subtle inconsistency: a branch that shifts zone keeps answering the
 * phone on its old hours, and nothing on any screen says so.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS MODULE DOES
 *
 * It answers "which clock is actually in force for this person, and is that the
 * one their location says it should be" — in one place, purely, so the Location
 * Management screen, a person's settings page and any future migration all get
 * the same answer. It changes nobody's stored data and recommends nothing be
 * changed silently: a stale clock is reported, never corrected behind an
 * admin's back, because moving somebody's working hours by a few hours without
 * telling them is the same class of harm as the copy never happening.
 *
 * NO I/O, NO REACT. See tests/location-clock-test.cjs.
 */

/** What the switch falls back to when it cannot resolve a clock. */
export const SWITCH_FALLBACK_ZONE = 'UTC';

/** Where the effective clock came from. */
export type ClockSource = 'person' | 'location' | 'company' | 'fallback';

export interface PersonClockInput {
  /**
   * The person's settings blob. The clock lives at
   * `operational_hours.regional.timezone.value` — inside the hours node, not
   * beside it. A copy that writes `regional.timezone` at the top level is
   * invisible to the switch, which is why the path is spelled out here once.
   */
  settings?: any;
  /** The location they are assigned to, if any. */
  location?: { uuid?: string; name?: string; timezone?: string | null } | null;
  /** The company record's settings blob, for the company-wide clock. */
  companySettings?: any;
}

export interface PersonClock {
  /** The zone the switch will actually use. Never empty. */
  zone: string;
  source: ClockSource;
  /** The zone the person has saved of their own, or null. */
  personZone: string | null;
  /** Their location's zone, or null when they have no location or it has none. */
  locationZone: string | null;
  /** The company-wide zone, or null. */
  companyZone: string | null;
  /**
   * True when the person carries a clock that is not their location's. Their
   * hours are being judged on a zone their office no longer uses.
   */
  stale: boolean;
  /**
   * True when the switch will fall back to UTC for this person because nothing
   * anywhere resolves to a zone.
   */
  fallsBackToUtc: boolean;
}

const trimmed = (value: unknown): string => `${value ?? ''}`.trim();

const nonEmpty = (value: unknown): string | null => {
  const text = trimmed(value);
  return text ? text : null;
};

/**
 * The clock inside an operational-hours-bearing settings blob, read by the same
 * path the switch reads, including its tolerance of a bare string where an
 * object is expected. A blob whose `timezone` is `"Asia/Kolkata"` rather than
 * `{ value: "Asia/Kolkata" }` is in the data and the switch reads it as empty;
 * this returns null for it too rather than being cleverer than production.
 */
export const readSettingsZone = (settings: any): string | null => {
  const hours = settings?.operational_hours;
  if (!hours || typeof hours !== 'object') return null;
  const regional = (hours as any).regional;
  if (!regional || typeof regional !== 'object') return null;
  const timezone = (regional as any).timezone;
  if (!timezone || typeof timezone !== 'object') return null;
  return nonEmpty((timezone as any).value);
};

/**
 * Which clock is in force, and where it came from.
 *
 * The order is the switch's, not the product's ideal. The switch is handed one
 * operational-hours node and reads the clock out of it; whichever node wins the
 * hours also supplies the zone. So a person with their own hours is on their
 * own clock whatever their office says, and a person with none falls through.
 */
export const personClock = ({
  settings,
  location,
  companySettings,
}: PersonClockInput): PersonClock => {
  const personZone = readSettingsZone(settings);
  const locationZone = nonEmpty(location?.timezone);
  const companyZone = readSettingsZone(companySettings);

  let zone: string;
  let source: ClockSource;

  if (personZone) {
    zone = personZone;
    source = 'person';
  } else if (locationZone) {
    /* Aspirational, and marked so. Nothing on the switch reads a location's
       timezone today; this branch describes where the clock SHOULD come from
       once the location tier resolves it, and `fallsBackToUtc` below reports
       the truth about what happens meanwhile. */
    zone = locationZone;
    source = 'location';
  } else if (companyZone) {
    zone = companyZone;
    source = 'company';
  } else {
    zone = SWITCH_FALLBACK_ZONE;
    source = 'fallback';
  }

  return {
    zone,
    source,
    personZone,
    locationZone,
    companyZone,
    stale: Boolean(personZone && locationZone && personZone !== locationZone),
    /* The honest half. The switch reads only the person's own node, so a person
       with no personal clock is on UTC today no matter what their location or
       company holds. Saying "their location's zone" here would be the screen
       promising what the platform does not do. */
    fallsBackToUtc: !personZone,
  };
};

/* ---- What to say about it ----------------------------------------------- */

/**
 * Who the sentence is about. The same component renders the admin's view of
 * somebody else and that person's own Preferences page, and "Their working
 * hours" on your own settings screen reads as a bug, or worse, as a sentence
 * about a colleague.
 */
export type ClockVoice = 'third' | 'first';

/**
 * One sentence for an admin looking at a person or a location row, or for the
 * person's own screen when `voice` is 'first'. Leads with the consequence —
 * which hours a caller actually meets — because that is the question being
 * asked, and an inventory of zone names is not an answer.
 */
export const describePersonClock = (clock: PersonClock, voice: ClockVoice = 'third'): string => {
  const own = voice === 'first';
  const hours = own ? 'Your working hours' : 'Their working hours';
  const theirs = own ? 'your' : 'their';
  const them = own ? 'you' : 'they';
  const person = own ? 'you' : 'this person';

  if (clock.fallsBackToUtc) {
    if (clock.locationZone) {
      return `${hours} are judged on ${SWITCH_FALLBACK_ZONE}, not on ${theirs} location's ${clock.locationZone}, because no clock was saved on ${person}.`;
    }
    return `${hours} are judged on ${SWITCH_FALLBACK_ZONE}, because neither ${them} nor ${theirs} location has a timezone.`;
  }

  if (clock.stale) {
    return `${hours} are judged on ${clock.personZone}, but ${theirs} location moved to ${clock.locationZone}. ${own ? 'Your' : 'Their'} hours did not move with it.`;
  }

  return `${hours} are judged on ${clock.zone}.`;
};

/* ---- Locations, in bulk ------------------------------------------------- */

export interface LocationClockAudit {
  locationUuid: string;
  locationName: string;
  locationZone: string | null;
  /** People assigned to this location. */
  people: number;
  /** People whose saved clock is not this location's. */
  stale: number;
  /** People with no clock of their own, who therefore run on UTC. */
  onFallback: number;
  /** People whose clock matches. */
  aligned: number;
}

export interface LocationLike {
  uuid?: string;
  name?: string;
  timezone?: string | null;
}

export interface PersonLike {
  uuid?: string;
  site_uuid?: string | null;
  settings?: any;
}

/**
 * Per location: how many of its people are actually on its clock.
 *
 * This is the number an admin needs before and after changing a location's
 * timezone, and the number that makes the platform-wide 4-stale / 15-on-UTC
 * finding visible to the person who can act on it. People with no location are
 * not counted anywhere — they belong to no office, and inventing one for them
 * would be the same guess this module exists to avoid.
 */
export const auditLocationClocks = (
  locations: LocationLike[],
  people: PersonLike[],
): LocationClockAudit[] =>
  (locations || []).map((location) => {
    const uuid = trimmed(location?.uuid);
    const locationZone = nonEmpty(location?.timezone);
    const members = (people || []).filter((person) => trimmed(person?.site_uuid) === uuid && uuid);

    let stale = 0;
    let onFallback = 0;
    let aligned = 0;

    members.forEach((person) => {
      const clock = personClock({ settings: person?.settings, location });
      if (clock.fallsBackToUtc) onFallback += 1;
      else if (clock.stale) stale += 1;
      else aligned += 1;
    });

    return {
      locationUuid: uuid,
      locationName: trimmed(location?.name),
      locationZone,
      people: members.length,
      stale,
      onFallback,
      aligned,
    };
  });

/**
 * The same forecast, for a screen that knows HOW MANY people are at a location
 * but not what each of them has saved.
 *
 * Location Management counts its people with one `limit: 1` request per
 * location and reads the total off the response (`use-site-headcount.ts`) —
 * because the directory endpoint caps at 200 rows and this tenant has over four
 * thousand users. Pulling every person's settings to work out who carries their
 * own clock would undo that on a screen an admin opens to look at addresses.
 *
 * So this says only what is true WITHOUT that data, and says nothing it cannot
 * support. The headline fact needs no per-person read at all: changing a
 * location's timezone moves nobody who is already assigned to it, because the
 * switch never reads `sites.timezone` — the zone reaches a call only by being
 * copied onto a person when they are assigned. `describeTimezoneChangeImpact`
 * above is the fuller version for any caller that does hold the people.
 */
export const describeTimezoneChangeFromHeadcount = (
  locationName: string,
  headcount: number | undefined,
  nextZone: string,
): string => {
  const name = trimmed(locationName) || 'this location';
  const next = trimmed(nextZone) || '(none)';

  if (headcount === undefined) {
    return `Changing ${name} to ${next} does not move anybody who is already assigned to it — each person keeps the clock they were given when they were assigned. Only people added afterwards get ${next}.`;
  }

  if (headcount === 0) {
    return `Nobody is assigned to ${name}, so changing it to ${next} affects no working hours today. People added afterwards will be given ${next}.`;
  }

  const people = `${headcount} ${headcount === 1 ? 'person is' : 'people are'}`;
  return `${people} assigned to ${name}, and changing it to ${next} does NOT move ${headcount === 1 ? 'them' : 'them'}: each keeps the clock they were given when they were assigned, or ${SWITCH_FALLBACK_ZONE} if they were never given one. Only people added afterwards get ${next}.`;
};

/**
 * What changing this location's timezone would and would not do.
 *
 * The answer today is "nothing to anybody", and that is the point of showing it
 * before the change rather than discovering it afterwards. Written as a
 * forecast the admin can check, not a reassurance.
 */
export const describeTimezoneChangeImpact = (
  audit: LocationClockAudit,
  nextZone: string,
): string => {
  const next = trimmed(nextZone) || '(none)';
  const carried = audit.people - audit.onFallback;

  if (audit.people === 0) {
    return `Nobody is assigned to ${audit.locationName || 'this location'} yet, so changing it to ${next} affects no working hours today. People added afterwards will be given ${next}.`;
  }

  const parts = [
    `${audit.people} ${audit.people === 1 ? 'person is' : 'people are'} assigned to ${audit.locationName || 'this location'}.`,
  ];

  if (carried > 0) {
    parts.push(
      `${carried} of them already carry their own copy of the old timezone, and changing the location does NOT move ${carried === 1 ? 'it' : 'them'} — ${carried === 1 ? 'their' : 'their'} working hours stay on the old clock until ${carried === 1 ? 'it is' : 'they are'} changed on each person.`,
    );
  }

  if (audit.onFallback > 0) {
    parts.push(
      `${audit.onFallback} ${audit.onFallback === 1 ? 'has' : 'have'} no clock of their own and ${audit.onFallback === 1 ? 'is' : 'are'} judged on ${SWITCH_FALLBACK_ZONE} today; ${audit.onFallback === 1 ? 'that does' : 'those do'} not change either.`,
    );
  }

  parts.push(`New people assigned here afterwards will be given ${next}.`);

  return parts.join(' ');
};
