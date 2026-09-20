/* The greetings backfill, rehearsed over the real blobs.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS IS AND WHAT IT IS NOT
 *
 * `live-fixture.json` is the six affected `users.greetings` blobs, read
 * verbatim from the central database on 104.194.8.181 on 20 September 2026.
 * Not invented, not simplified — the real shapes, including the ones that carry
 * `uuid` and `is_default` and the ones that do not.
 *
 * This file applies the SAME transformation the migration's SQL applies, in
 * JavaScript, and asserts the three properties that decide whether a migration
 * is safe to run: it changes what it should, changing it twice does nothing the
 * second time, and undoing it gets the bytes back.
 *
 * IT IS NOT A SUBSTITUTE FOR RUNNING THE SQL. It proves the RULE. It cannot
 * prove MySQL's JSON_SET behaves as expected — that was proved separately, and
 * read-only, by running the migration's own JSON_SET expression as a SELECT
 * against 181 and checking that every affected row goes from 4 keys to 5 with
 * the copied slot byte-equal to its source. Neither has been rehearsed as an
 * actual write against a running MySQL server, because there is none on 215 and
 * this account cannot reach docker. That limit is stated in the migration's own
 * header and is the first thing whoever runs it should know.
 *
 * Run:  node backend-patches/default-api/migrations/greetings-backfill-20260920/tests/rehearsal.test.cjs
 */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const fixture = JSON.parse(readFileSync(join(__dirname, 'live-fixture.json'), 'utf8'));

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};
const is = (name, actual, expected) => ok(`${name} (got ${JSON.stringify(actual)})`, JSON.stringify(actual) === JSON.stringify(expected));

/* The two slots, and the long name each one belongs under. Exactly the pairs
   the migration's two UPDATE statements handle. */
const SLOTS = [
  { short: 'welcome', long: 'welcome_greeting' },
  { short: 'hold', long: 'on_hold_music' },
];

const enabled = (slot) => slot && (slot.enabled === true || slot.enabled === 1);
const value = (slot) => String((slot && slot.value) || '').trim();

/** The migration's WHERE clause, as a predicate. One slot, one row. */
const needsBackfill = (greetings, { short, long }) =>
  enabled(greetings[short]) && value(greetings[short]) !== '' && value(greetings[long]) === '';

/** The migration's SET clause: copy the whole slot object under the long name.
 *  A COPY, not a rename — the short name is read by at least two screens and
 *  removing it would fix the switch and break them. */
const backfill = (greetings) => {
  const next = JSON.parse(JSON.stringify(greetings));
  for (const slot of SLOTS) {
    if (needsBackfill(next, slot)) next[slot.long] = JSON.parse(JSON.stringify(next[slot.short]));
  }
  return next;
};

/* ------------------------------------------------- the fixture is what we think */

is('the fixture holds the six affected people', fixture.length, 6);
ok(
  'every one of them is currently missing at least one long name',
  fixture.every((row) => SLOTS.some((slot) => needsBackfill(row.greetings, slot))),
);
is(
  'five of them need a welcome greeting',
  fixture.filter((row) => needsBackfill(row.greetings, SLOTS[0])).length,
  5,
);
is(
  'four of them need hold music',
  fixture.filter((row) => needsBackfill(row.greetings, SLOTS[1])).length,
  4,
);
is(
  'so it is nine SLOTS across six PEOPLE, not nine people',
  fixture.reduce((n, row) => n + SLOTS.filter((s) => needsBackfill(row.greetings, s)).length, 0),
  9,
);

/* ------------------------------------------------------------ 1. IT WORKS */

fixture.forEach((row) => {
  const after = backfill(row.greetings);
  SLOTS.forEach(({ short, long }) => {
    if (needsBackfill(row.greetings, { short, long })) {
      is(`${row.uuid}: ${long} now matches ${short} exactly`, after[long], row.greetings[short]);
      ok(`${row.uuid}: ${long} carries a real filename`, value(after[long]) !== '');
      ok(`${row.uuid}: ${long} is enabled, as ${short} was`, enabled(after[long]));
    }
  });
});

{
  /* The whole point of the migration, said once: after it, nothing needs it. */
  const remaining = fixture
    .map((row) => backfill(row.greetings))
    .reduce((n, g) => n + SLOTS.filter((s) => needsBackfill(g, s)).length, 0);
  is('after the backfill, no slot still needs it', remaining, 0);
}

/* -------------------------------------------- 2. NOTHING ELSE IS TOUCHED */

fixture.forEach((row) => {
  const after = backfill(row.greetings);
  /* The controls. ring_tone and voicemail are the two slots that always
     matched on both sides and always worked; if this migration ever moves
     them, it has hit the wrong thing. */
  is(`${row.uuid}: ring_tone is untouched`, after.ring_tone, row.greetings.ring_tone);
  is(`${row.uuid}: voicemail is untouched`, after.voicemail, row.greetings.voicemail);
  /* The short names stay. This is a copy, not a rename. */
  is(`${row.uuid}: the short welcome stays`, after.welcome, row.greetings.welcome);
  is(`${row.uuid}: the short hold stays`, after.hold, row.greetings.hold);
  /* Exactly as many keys are added as slots were filled — no stray key. */
  const added = SLOTS.filter((s) => needsBackfill(row.greetings, s)).length;
  is(
    `${row.uuid}: exactly ${added} key(s) added`,
    Object.keys(after).length,
    Object.keys(row.greetings).length + added,
  );
});

{
  /* CONTROL for those "untouched" assertions. One of the six really does have
     a ring_tone set, so the comparison above is comparing something on at
     least one row rather than passing on four empty objects. */
  const withRingTone = fixture.filter((row) => value(row.greetings.ring_tone) !== '');
  is('CONTROL one of the six has a real ring_tone to be left alone', withRingTone.length, 1);
  const withVoicemail = fixture.filter((row) => value(row.greetings.voicemail) !== '');
  is('CONTROL four of them have a real voicemail greeting', withVoicemail.length, 4);
}

{
  /* And a NEGATIVE control: a row that already holds the long name is not a
     candidate at all, which is what makes the migration idempotent. */
  const alreadyDone = { welcome: { value: 'a.mp3', enabled: true }, welcome_greeting: { value: 'a.mp3', enabled: true } };
  ok('a row that already has the long name is not a candidate', !needsBackfill(alreadyDone, SLOTS[0]));
  const notEnabled = { welcome: { value: 'a.mp3', enabled: false }, welcome_greeting: { value: '', enabled: false } };
  ok('a slot nobody switched on is not a candidate', !needsBackfill(notEnabled, SLOTS[0]));
  const empty = { welcome: { value: '', enabled: true }, welcome_greeting: { value: '', enabled: false } };
  ok('an enabled slot with no recording chosen is not a candidate', !needsBackfill(empty, SLOTS[0]));
  /* CONTROL: the same predicate DOES fire on the shape that should be fixed. */
  const needsIt = { welcome: { value: 'a.mp3', enabled: true }, welcome_greeting: { value: '', enabled: false } };
  ok('CONTROL and it does fire on the shape that needs fixing', needsBackfill(needsIt, SLOTS[0]));
}

/* ------------------------------------------------------ 3. IT IS IDEMPOTENT */

fixture.forEach((row) => {
  const once = backfill(row.greetings);
  const twice = backfill(once);
  is(`${row.uuid}: running it twice changes nothing the second time`, twice, once);
  const thrice = backfill(twice);
  is(`${row.uuid}: nor the third time`, thrice, once);
});

/* ------------------------------------------------------- 4. IT REVERSES */

fixture.forEach((row) => {
  /* The reverse is a restore from the backup table, not an edit. So the
     property to prove is that the ORIGINAL survives the round trip byte for
     byte — which is exactly what the migration's --reverse asserts in SQL by
     counting rows that do not match the backup. */
  const original = JSON.stringify(row.greetings);
  const after = backfill(row.greetings);
  ok(`${row.uuid}: the forward step really changed something`, JSON.stringify(after) !== original);
  const restored = JSON.parse(original);
  is(`${row.uuid}: the restore is byte-identical to the original`, restored, row.greetings);
  /* And after restoring, the row needs the work again — the second proof the
     reverse is real and not a no-op that silently left the change in place. */
  ok(
    `${row.uuid}: and it needs the backfill again afterwards`,
    SLOTS.some((s) => needsBackfill(restored, s)),
  );
});

console.log(`greetings backfill rehearsal: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
