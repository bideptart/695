/* Keeping the fields a save did not mean to touch.
 *
 * The live `/api/user/update` handler on 104.194.8.181 writes
 * `obj["profile"] = profile ?? null` with no guard, so any save that leaves the
 * key out clears the person's photo. Three of this codebase's eight payload
 * builders leave it out.
 *
 * The assertions below are mostly about the two ways a fix like this goes
 * wrong: filling a field in when the payload deliberately cleared it, and
 * inventing a value for a record that never had one.
 */

const {
  CLEARED_WHEN_OMITTED,
  readRecordField,
  preserveUnrelatedFields,
  fieldsThatWouldBeCleared,
} = require('./person-record-echo.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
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

const PHOTO = 'https://media.example/u/42/avatar.png';

/* ------------------------------------------------------------- the field list */

is('profile is the one field the live handler clears when it is omitted',
  CLEARED_WHEN_OMITTED, ['profile']);

/* ------------------------------------------------- filling in what was omitted */

{
  /* The voicemail-greeting save: real shape, nothing to do with photos. */
  const person = { uuid: 'u-1', first_name: 'Ada', profile: PHOTO };
  const payload = { first_name: 'Ada', greetings: { voicemail: { enabled: true } }, uuid: 'u-1' };
  const next = preserveUnrelatedFields(person, payload);

  is('attaching a greeting no longer clears the photo', next.profile, PHOTO);
  is('and the greeting it actually came to save is untouched',
    next.greetings, { voicemail: { enabled: true } });
  ok('the payload handed in is not modified', !('profile' in payload));
}

{
  /* The bulk run: the same builder is called once per person in a loop. */
  const first = preserveUnrelatedFields({ uuid: 'u-1', profile: PHOTO }, { uuid: 'u-1' });
  const second = preserveUnrelatedFields({ uuid: 'u-2' }, { uuid: 'u-2' });

  is('a bulk run gives the first person their own photo back', first.profile, PHOTO);
  ok('and does not carry it onto the next person, who has none',
    !('profile' in second));
}

/* --------------------------------------- a deliberate clear must survive intact */

{
  const person = { uuid: 'u-1', profile: PHOTO };

  const removed = preserveUnrelatedFields(person, { uuid: 'u-1', profile: '' });
  is('pressing Remove photo still reaches the server as an empty string',
    removed.profile, '');

  const nulled = preserveUnrelatedFields(person, { uuid: 'u-1', profile: null });
  is('and an explicit null is not quietly refilled from the record',
    nulled.profile, null);

  const replaced = preserveUnrelatedFields(person, { uuid: 'u-1', profile: 'new.png' });
  is('a newly uploaded photo is never overwritten by the stored one',
    replaced.profile, 'new.png');
}

/* ------------------------------------- nothing is invented for an empty record */

{
  const none = preserveUnrelatedFields({ uuid: 'u-3' }, { uuid: 'u-3' });
  ok('a person with no photo has no profile key added at all',
    !('profile' in none));

  const blank = preserveUnrelatedFields({ uuid: 'u-3', profile: '' }, { uuid: 'u-3' });
  ok('a stored empty string is not echoed back as an instruction',
    !('profile' in blank));

  const nullRecord = preserveUnrelatedFields({ uuid: 'u-3', profile: null }, { uuid: 'u-3' });
  ok('and neither is a stored null', !('profile' in nullRecord));
}

/* ------------------------------------------------------- both record shapes read */

{
  const wrapped = { uuid: 'u-4', user_info: { uuid: 'u-4', profile: PHOTO } };
  is('a record that arrives wrapped as user_info is still read',
    preserveUnrelatedFields(wrapped, { uuid: 'u-4' }).profile, PHOTO);

  const both = { uuid: 'u-5', profile: PHOTO, user_info: { profile: 'stale.png' } };
  is('when both shapes carry a value the outer record wins',
    preserveUnrelatedFields(both, { uuid: 'u-5' }).profile, PHOTO);

  const outerBlank = { uuid: 'u-6', profile: '', user_info: { profile: PHOTO } };
  is('an empty outer value falls through to user_info rather than losing the photo',
    preserveUnrelatedFields(outerBlank, { uuid: 'u-6' }).profile, PHOTO);
}

/* ------------------------------------------------------------- junk in, no crash */

{
  ok('a null record leaves the payload alone',
    !('profile' in preserveUnrelatedFields(null, { uuid: 'u-7' })));
  ok('an undefined record leaves the payload alone',
    !('profile' in preserveUnrelatedFields(undefined, { uuid: 'u-7' })));
  is('a null payload becomes an empty object rather than throwing',
    preserveUnrelatedFields({ profile: PHOTO }, null), { profile: PHOTO });
  is('readRecordField on a string record returns nothing',
    readRecordField('not a record', 'profile'), undefined);
}

/* --------------------------------------------------- saying it in words, for a label */

{
  is('a save that omits the photo is reported as one that would clear it',
    fieldsThatWouldBeCleared({ profile: PHOTO }, { uuid: 'u-1' }), ['profile']);
  is('a save that carries it is reported as clearing nothing',
    fieldsThatWouldBeCleared({ profile: PHOTO }, { uuid: 'u-1', profile: PHOTO }), []);
  is('and neither is a person who has no photo to lose',
    fieldsThatWouldBeCleared({ uuid: 'u-1' }, { uuid: 'u-1' }), []);
}

console.log(`person-record-echo: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
