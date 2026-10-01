/* Whose clock a person's working hours are judged on.
 *
 * The numbers in these fixtures are the live ones, counted on 104.194.8.181 on
 * 20 September 2026 across the 146 live people who have a location:
 *
 *     131 carry a clock of their own    127 match their location    4 do not
 *      15 carry none at all
 *
 * The four disagreements are real rows and two of them are in here by name.
 * They are not edge cases invented to exercise a branch; they are what the
 * platform contains, and they are the reason the module reports staleness
 * instead of quietly correcting it.
 *
 * The single most important assertion in this file is `fallsBackToUtc`. The
 * switch reads the clock out of the operational-hours node it was handed, and
 * nothing anywhere reads `sites.timezone`. So a person with no clock of their
 * own is judged on UTC even when their location has a perfectly good timezone
 * sitting on it. Any test that let `source: 'location'` imply "this is what
 * happens on a call today" would be the screen promising what the platform does
 * not do.
 */

const {
  personClock,
  readSettingsZone,
  describePersonClock,
  auditLocationClocks,
  describeTimezoneChangeImpact,
  describeTimezoneChangeFromHeadcount,
  SWITCH_FALLBACK_ZONE,
} = require('./location-clock.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ---- Real shapes -------------------------------------------------------- */

/* The live operational_hours node: type, value (seven days), and regional. */
const hoursWith = (zone) => ({
  operational_hours: {
    type: 'weekly',
    value: {
      monday: { open: true, start: '10:00', end: '23:00', is_checked: false },
      sunday: { open: false, start: '', end: '', is_checked: false },
    },
    ...(zone === undefined ? {} : { regional: { timezone: { label: zone, value: zone } } }),
  },
});

/* 91 of 98 live locations. */
const KOLKATA = { uuid: 'site-1', name: 'UCaaS 1', timezone: 'Asia/Kolkata' };
/* A real one: mcm e43eb555, "Unified Testing 3". */
const TORONTO = { uuid: 'site-2', name: 'Unified Testing 3', timezone: 'America/Toronto' };
const NO_ZONE = { uuid: 'site-3', name: 'New branch', timezone: null };

/* ---- Reading the clock out of a settings blob --------------------------- */

is('the clock is read from inside the hours node', readSettingsZone(hoursWith('Europe/Paris')), 'Europe/Paris');
is('an hours node with no regional block has no clock', readSettingsZone(hoursWith(undefined)), null);
is('no settings at all', readSettingsZone(null), null);
is('settings with no hours node', readSettingsZone({ recording: {} }), null);

/* The shape the switch reads as empty. `timezone` as a bare string rather than
   `{ value }` is in the data, and the switch's own lookup returns "" for it. We
   match that rather than being cleverer than production: a module that resolved
   it would disagree with the call. */
is(
  'a bare-string timezone reads as no clock, exactly as the switch reads it',
  readSettingsZone({ operational_hours: { regional: { timezone: 'Asia/Kolkata' } } }),
  null,
);
is(
  'and an empty value is no clock',
  readSettingsZone({ operational_hours: { regional: { timezone: { value: '   ' } } } }),
  null,
);

/* ---- The 127 who are fine ------------------------------------------------ */

const aligned = personClock({ settings: hoursWith('Asia/Kolkata'), location: KOLKATA });
is('a person on their location\'s clock', aligned.zone, 'Asia/Kolkata');
is('sourced from themselves, because that is where the switch reads it', aligned.source, 'person');
is('not stale', aligned.stale, false);
is('and not on the fallback', aligned.fallsBackToUtc, false);
is(
  'described in one plain sentence',
  describePersonClock(aligned),
  'Their working hours are judged on Asia/Kolkata.',
);

/* ---- The 4 who are not --------------------------------------------------- */

/* Real row: user 2e939193, location "Unified Testing 3" on America/Toronto,
   person still on Asia/Kolkata. */
const stale = personClock({ settings: hoursWith('Asia/Kolkata'), location: TORONTO });
is('their own clock still wins on a call', stale.zone, 'Asia/Kolkata');
is('and it is flagged stale', stale.stale, true);
is("their location's zone is reported alongside", stale.locationZone, 'America/Toronto');
is(
  'the sentence says the hours did not move',
  describePersonClock(stale),
  'Their working hours are judged on Asia/Kolkata, but their location moved to America/Toronto. Their hours did not move with it.',
);

/* ---- The 15 with no clock ------------------------------------------------ */

const bare = personClock({ settings: hoursWith(undefined), location: KOLKATA });
is('with no personal clock, the switch falls back to UTC', bare.fallsBackToUtc, true);
is(
  "even though their location has one, because nothing reads sites.timezone",
  bare.locationZone,
  'Asia/Kolkata',
);
ok(
  'and the sentence says which zone they are actually judged on, and which they are not',
  describePersonClock(bare) ===
    "Their working hours are judged on UTC, not on their location's Asia/Kolkata, because no clock was saved on this person.",
);
is('the fallback constant is UTC', SWITCH_FALLBACK_ZONE, 'UTC');

/* Nobody anywhere has a clock. */
const nothing = personClock({ settings: null, location: NO_ZONE });
is('no clock anywhere resolves to the fallback', nothing.zone, 'UTC');
is('sourced as fallback', nothing.source, 'fallback');
is('and it is not called stale, because there is nothing to be stale against', nothing.stale, false);
ok(
  'the sentence names both absences',
  describePersonClock(nothing).indexOf('neither they nor their location has a timezone') !== -1,
);

/* ---- The same facts, said to the person they are about ------------------- */
/* The Preferences page is the person's OWN screen and was reading "Their
   working hours are judged on UTC, because neither they nor their location has
   a timezone." about the reader. */
is(
  "first person: nothing anywhere",
  describePersonClock(nothing, 'first'),
  'Your working hours are judged on UTC, because neither you nor your location has a timezone.',
);
is(
  'first person: a location clock that nothing reads',
  describePersonClock(bare, 'first'),
  "Your working hours are judged on UTC, not on your location's Asia/Kolkata, because no clock was saved on you.",
);
is(
  'first person: the stale case',
  describePersonClock(stale, 'first'),
  'Your working hours are judged on Asia/Kolkata, but your location moved to America/Toronto. Your hours did not move with it.',
);
is('first person: the plain case', describePersonClock(aligned, 'first'), 'Your working hours are judged on Asia/Kolkata.');
/* CONTROL: the default is still the admin's third person, so no screen that
   never asked for the change gets it. */
is(
  'the default voice is unchanged',
  describePersonClock(aligned),
  'Their working hours are judged on Asia/Kolkata.',
);
ok(
  'and no first-person sentence still says "their"',
  !/\btheir\b/i.test(
    [nothing, bare, stale, aligned].map((c) => describePersonClock(c, 'first')).join(' '),
  ),
);

/* A person with no location at all. */
const unassigned = personClock({ settings: hoursWith('Europe/Paris'), location: null });
is('an unassigned person keeps their own clock', unassigned.zone, 'Europe/Paris');
is('and is never stale, having no office to disagree with', unassigned.stale, false);

/* The company clock is consulted only when the person has none. */
const viaCompany = personClock({
  settings: hoursWith(undefined),
  location: NO_ZONE,
  companySettings: hoursWith('America/New_York'),
});
is('a company clock is used when nothing below has one', viaCompany.source, 'company');
is(
  'but the switch still runs the person on UTC, and that is reported',
  viaCompany.fallsBackToUtc,
  true,
);

/* ---- A location, in aggregate -------------------------------------------- */

const people = [
  { uuid: 'p1', site_uuid: 'site-1', settings: hoursWith('Asia/Kolkata') },
  { uuid: 'p2', site_uuid: 'site-1', settings: hoursWith('Asia/Kolkata') },
  { uuid: 'p3', site_uuid: 'site-1', settings: hoursWith('Africa/Algiers') },
  { uuid: 'p4', site_uuid: 'site-1', settings: hoursWith(undefined) },
  { uuid: 'p5', site_uuid: 'site-2', settings: hoursWith('America/Toronto') },
  /* Nobody's location. Must not be counted against site-1. */
  { uuid: 'p6', site_uuid: null, settings: hoursWith('Europe/Paris') },
];

const audit = auditLocationClocks([KOLKATA, TORONTO, NO_ZONE], people);

is('three locations audited', audit.length, 3);
is('site-1 has four people', audit[0].people, 4);
is('two of them aligned', audit[0].aligned, 2);
is('one stale', audit[0].stale, 1);
is('one on the UTC fallback', audit[0].onFallback, 1);
is('site-2 has one person, aligned', audit[1], {
  locationUuid: 'site-2',
  locationName: 'Unified Testing 3',
  locationZone: 'America/Toronto',
  people: 1,
  stale: 0,
  onFallback: 0,
  aligned: 1,
});
is('an empty location counts nobody', audit[2].people, 0);

/* The control that the unassigned person is genuinely excluded rather than
   accidentally matched: the three locations account for 5 of the 6 people. */
is(
  'a person with no location is counted nowhere',
  audit.reduce((total, row) => total + row.people, 0),
  5,
);

/* A location with a blank uuid must not swallow people whose site_uuid is also
   blank. Matching on "" === "" would put every unassigned person in it. */
const blank = auditLocationClocks([{ uuid: '', name: 'Broken', timezone: 'UTC' }], [
  { uuid: 'p7', site_uuid: '', settings: hoursWith('Asia/Kolkata') },
]);
is('a blank location uuid matches nobody', blank[0].people, 0);

/* ---- What changing a timezone would do ----------------------------------- */

const impact = describeTimezoneChangeImpact(audit[0], 'Europe/London');
ok('the forecast names how many people are assigned', impact.indexOf('4 people are assigned') !== -1);
ok(
  'and says plainly that the change does not move the ones who carry a copy',
  impact.indexOf('does NOT move') !== -1,
);
ok('and accounts for the person on the fallback', impact.indexOf('1 has no clock of their own') !== -1);
ok('and says what happens to people added later', impact.indexOf('Europe/London') !== -1);

const emptyImpact = describeTimezoneChangeImpact(audit[2], 'Europe/London');
ok(
  'an empty location says the change affects nobody today',
  emptyImpact.indexOf('affects no working hours today') !== -1,
);

/* ---- Nothing is mutated -------------------------------------------------- */

const beforePeople = JSON.stringify(people);
const beforeLocation = JSON.stringify(KOLKATA);
auditLocationClocks([KOLKATA], people);
personClock({ settings: people[0].settings, location: KOLKATA });
is('the people are not mutated', JSON.stringify(people), beforePeople);
is('the location is not mutated', JSON.stringify(KOLKATA), beforeLocation);

/* -------------------------------------------------------------------------- */


/* ==========================================================================
 * LANE O: THE FORECAST A SCREEN CAN GIVE WITHOUT READING EVERY PERSON.
 *
 * Location Management counts its people with one `limit: 1` request per
 * location (`use-site-headcount.ts`) because the directory endpoint caps at 200
 * rows against more than four thousand users. So the screen knows HOW MANY
 * people are at a location and nothing about what each has saved.
 *
 * The headline fact needs none of that: changing a location's timezone moves
 * nobody already assigned to it, because the switch never reads
 * `sites.timezone`. These assertions pin the wording to saying exactly that and
 * nothing it cannot support.
 * ========================================================================== */

is('with people at the location, the forecast says nobody moves',
  describeTimezoneChangeFromHeadcount('Leeds', 12, 'Europe/London'),
  '12 people are assigned to Leeds, and changing it to Europe/London does NOT move them: each keeps the clock they were given when they were assigned, or UTC if they were never given one. Only people added afterwards get Europe/London.');

is('one person reads as one person',
  describeTimezoneChangeFromHeadcount('Leeds', 1, 'Europe/London'),
  '1 person is assigned to Leeds, and changing it to Europe/London does NOT move them: each keeps the clock they were given when they were assigned, or UTC if they were never given one. Only people added afterwards get Europe/London.');

is('an empty location says the change is free',
  describeTimezoneChangeFromHeadcount('Old warehouse', 0, 'Europe/London'),
  'Nobody is assigned to Old warehouse, so changing it to Europe/London affects no working hours today. People added afterwards will be given Europe/London.');

/* A COUNT THAT FAILED IS NOT A COUNT OF ZERO. `useSiteHeadcount` leaves the
   number undefined when its request fails, and reading that as "nobody is
   here, this is free" is how a safeguard turns into a rubber stamp. */
is('an unknown headcount never claims the location is empty',
  describeTimezoneChangeFromHeadcount('Leeds', undefined, 'Europe/London'),
  'Changing Leeds to Europe/London does not move anybody who is already assigned to it — each person keeps the clock they were given when they were assigned. Only people added afterwards get Europe/London.');

ok('an unknown headcount does not say "Nobody is assigned"',
  describeTimezoneChangeFromHeadcount('Leeds', undefined, 'Europe/London').indexOf('Nobody is assigned') === -1);

ok('a location with no name still reads as a sentence',
  describeTimezoneChangeFromHeadcount('', 3, 'Europe/London').indexOf('assigned to this location') > -1);

ok('an empty next zone is named rather than left blank',
  describeTimezoneChangeFromHeadcount('Leeds', 0, '').indexOf('(none)') > -1);

ok('the forecast never promises the change reaches a call',
  describeTimezoneChangeFromHeadcount('Leeds', 12, 'Europe/London').indexOf('does NOT move') > -1);

/* -------------------------------------------------------------------------- */

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
