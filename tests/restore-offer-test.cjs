#!/usr/bin/env node
/* src/lib/restore-offer.ts — what a refused restore means.
 *
 * THREE THINGS THIS HAS TO GET RIGHT, AND ONLY ONE OF THEM HAS A BUTTON
 *
 *   1. The OFFER. 409 EXTENSION_TAKEN_SINCE_REMOVAL with a retry: somebody
 *      else was given this person's extension inside the 72 hours, and the
 *      server has named who has it and what is free instead.
 *   2. ANY OTHER refusal shows the SERVER's own sentence. The server and these
 *      screens read the same rules, so a paraphrase here would be a second
 *      wording of one rule.
 *   3. THE ROUTE ABSENT — an older server, where nothing on the screen may
 *      change at all. This is the one a "helpful" default would break: a
 *      module that offered something on every failure would put a button in
 *      front of an administrator on a host that cannot honour it.
 *
 * And the fourth, which is the one that can loop: an offer can go stale
 * between being made and being taken. Offering the SAME number twice would ask
 * the same question forever, so the second refusal naming it is a message.
 *
 * The refusal bodies below are not invented. They are the shapes emitted by
 * backend-patches/default-api/c12-service-half/install/services/C12RestoreService.js,
 * read from this repository, lines 73-106.
 *
 * The module is compiled by esbuild as this runs, so what is under test is the
 * real file rather than a copy of its logic.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run — never read a 2 as a pass.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const SOURCE = path.join(REPO, 'src/lib/restore-offer.ts');
const SERVICE = path.join(
  REPO,
  'backend-patches/default-api/c12-service-half/install/services/C12RestoreService.js',
);

if (!fs.existsSync(SOURCE)) {
  console.error('REFUSED: src/lib/restore-offer.ts is missing.');
  process.exit(2);
}
const esbuild = path.join(REPO, 'node_modules/.bin/esbuild');
if (!fs.existsSync(esbuild)) {
  console.error('REFUSED: no esbuild to compile restore-offer.ts with.');
  process.exit(2);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-offer-'));
/* The real c12-api is kept in the bundle deliberately — the refusal readers
   under test are its readers. It drags in the axios client and @/lib/utils,
   which touch Audio and window as they load, so the same two flags the core
   runner uses for that are applied here. */
const built = path.join(scratch, 'restore-offer.build.cjs');
execFileSync(
  esbuild,
  [
    SOURCE,
    '--bundle',
    '--platform=node',
    '--format=cjs',
    `--inject:${path.join(REPO, 'tests/browser-globals-stub.js')}`,
    '--define:import.meta.env={}',
    `--outfile=${built}`,
  ],
  { stdio: 'pipe', cwd: REPO },
);
const lib = require(built);

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) { passed += 1; console.log(`  ok   ${name}`); }
  else { failed += 1; console.error(`FAIL ${name}`); }
};
const is = (name, actual, expected) => {
  try { assert.deepStrictEqual(actual, expected); ok(name, true); }
  catch { failed += 1; console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`); }
};

/* ---- the refusal bodies, in the server's shape --------------------------- */

const conflict = (data, message) => ({
  response: { status: 409, data: { success: false, message, data } },
});

const takenWithOffer = (next = '2014') =>
  conflict(
    {
      code: 'EXTENSION_TAKEN_SINCE_REMOVAL',
      holder: { kind: 'user', name: 'Cy Reed', extension: '2001' },
      person: { uuid: 'p-1', name: 'Grace Hopper', extension: '2001' },
      next_free_extension: next,
      retry: { use_next_free_extension: true },
    },
    `Extension 2001 now belongs to Cy Reed. Restore Grace Hopper on ${next}, the next free extension, or free 2001 first.`,
  );

const takenWithNothingToOffer = () =>
  conflict(
    {
      code: 'EXTENSION_TAKEN_SINCE_REMOVAL',
      holder: { kind: 'room', name: 'Meeting room 2', extension: '2001' },
      person: { uuid: 'p-1', name: 'Grace Hopper', extension: '2001' },
      next_free_extension: null,
      retry: null,
    },
    'Extension 2001 now belongs to the room Meeting room 2. Free 2001 first — this office has no free extension to offer instead.',
  );

const noFreeAfterAccepting = () =>
  conflict(
    {
      code: 'NO_FREE_EXTENSION',
      holder: { kind: 'user', name: 'Cy Reed', extension: '2001' },
      person: { uuid: 'p-1', name: 'Grace Hopper', extension: '2001' },
      next_free_extension: null,
      retry: null,
    },
    'Extension 2001 now belongs to Cy Reed, and this office has no free extension left to move them to. Free a number first.',
  );

/* ---- 1 · the offer ------------------------------------------------------- */
{
  const d = lib.decideRestoreRefusal(takenWithOffer());
  is('1.1 it is an offer', d.kind, 'offer');
  is('1.2 it names the number being offered', d.nextExtension, '2014');
  is('1.3 and the one that is gone', d.oldExtension, '2001');
  is('1.4 and who has it now', d.holderName, 'Cy Reed');
  is(
    '1.5 the question is the sentence the brief asked for',
    d.question,
    "Grace Hopper's old extension 2001 now belongs to Cy Reed. Restore Grace Hopper on 2014 instead?",
  );
  is('1.6 the button names the number it will use', d.acceptLabel, 'Restore on 2014');
  is('1.7 the body that accepts is what the server documented', lib.ACCEPT_OFFER_BODY, { use_next_free_extension: true });

  /* A non-person holder reads as one. "belongs to Meeting room 2" would leave
     an administrator looking for a colleague of that name. */
  const roomHolder = lib.decideRestoreRefusal(
    conflict(
      {
        code: 'EXTENSION_TAKEN_SINCE_REMOVAL',
        holder: { kind: 'room', name: 'Meeting room 2', extension: '2001' },
        person: { uuid: 'p-1', name: 'Grace Hopper', extension: '2001' },
        next_free_extension: '2014',
        retry: { use_next_free_extension: true },
      },
      'whatever',
    ),
  );
  ok('1.8 a room holder is called a room', roomHolder.question.includes('belongs to the room Meeting room 2'));
}

/* ---- 2 · every other refusal shows the SERVER's words -------------------- */
{
  const nothingToOffer = lib.decideRestoreRefusal(takenWithNothingToOffer());
  is('2.1 an offer with no number to offer is not an offer', nothingToOffer.kind, 'message');
  ok('2.2 and it is the server\'s own sentence', nothingToOffer.text.includes('no free extension to offer instead'));

  const noFree = lib.decideRestoreRefusal(noFreeAfterAccepting());
  is('2.3 NO_FREE_EXTENSION is a message, not a button', noFree.kind, 'message');
  ok('2.4 and it is the server\'s own sentence', noFree.text.includes('no free extension left to move them to'));

  /* A refusal this module has never heard of must still reach the person. */
  const unknown = lib.decideRestoreRefusal(
    conflict({ code: 'SOMETHING_NEW' }, 'The restore window closed 4 minutes ago.'),
  );
  is('2.5 an unknown 409 is a message', unknown.kind, 'message');
  is('2.6 carrying the server\'s sentence unchanged', unknown.text, 'The restore window closed 4 minutes ago.');

  const forbidden = lib.decideRestoreRefusal({
    response: { status: 403, data: { message: 'Only an administrator may restore somebody.' } },
  });
  is('2.7 a 403 is a message', forbidden.kind, 'message');
  is('2.8 and says what the server said', forbidden.text, 'Only an administrator may restore somebody.');
}

/* ---- 3 · THE OLDER SERVER: nothing on the screen changes ---------------- */
{
  for (const status of [404, 501]) {
    const d = lib.decideRestoreRefusal({ response: { status, data: {} } });
    is(`3.${status} an absent route is left alone`, d.kind, 'unhandled');
  }
  /* CONTROL: a 409 from the SAME shape of error object is NOT unhandled, so
     3.404 is the absence being recognised rather than a module that shrugs at
     everything. */
  is('3.CONTROL a 409 is still handled', lib.decideRestoreRefusal(takenWithOffer()).kind, 'offer');
}

/* ---- 4 · THE STALE OFFER: shown once, never looped ---------------------- */
{
  /* Accepting 2014 and being refused again, because 2014 went too. */
  const second = lib.decideRestoreRefusal(takenWithOffer('2014'), '2014');
  is('4.1 the same number is NOT offered twice', second.kind, 'message');
  ok('4.2 and it says the second number went too', second.text.includes('2014 was taken as well'));
  ok('4.3 and that nobody was restored', second.text.includes('has not been restored'));

  /* A genuinely different number is a new offer, and is made once. */
  const moved = lib.decideRestoreRefusal(takenWithOffer('2015'), '2014');
  is('4.4 a DIFFERENT number is a new offer', moved.kind, 'offer');
  is('4.5 naming the new number', moved.nextExtension, '2015');

  /* ...and that one is then itself guarded, so there is no way round the rule
     by moving one number at a time. */
  is('4.6 and the new one cannot be offered twice either',
    lib.decideRestoreRefusal(takenWithOffer('2015'), '2015').kind, 'message');

  /* CONTROL: with nothing offered yet, the very same error IS an offer. Without
     this, 4.1 would also pass on a module that never offers anything. */
  is('4.CONTROL with no previous offer it is an offer', lib.decideRestoreRefusal(takenWithOffer('2014'), '').kind, 'offer');
}

/* ---- 5 · the fixtures match the real service ---------------------------- */
{
  /* A test whose fixtures have drifted from the server proves nothing about
     the server. These are the field names the service actually emits. */
  if (!fs.existsSync(SERVICE)) {
    failed += 1;
    console.error('FAIL 5.0 C12RestoreService.js is not in this repository — the fixtures cannot be checked');
  } else {
    const service = fs.readFileSync(SERVICE, 'utf8');
    for (const token of [
      'EXTENSION_TAKEN_SINCE_REMOVAL',
      'NO_FREE_EXTENSION',
      'next_free_extension',
      'use_next_free_extension',
    ]) {
      ok(`5.${token} the service really uses this name`, service.includes(token));
    }
    ok('5.status the service really refuses with 409', /status:\s*409/.test(service));
    /* CONTROL: a name the service does NOT use must not be found, or the four
       checks above would pass against any file at all. */
    ok('5.CONTROL a made-up field is not in the service', !service.includes('next_spare_extension'));
  }
}

fs.rmSync(scratch, { recursive: true, force: true });
console.log(`restore-offer: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
