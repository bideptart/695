/* Proves a composed fax keeps one key for as long as it is the same fax.
 *
 * The rule under test is docs/FAX-V2-CONTRACT.md section 1. It matters in both
 * directions, and each is a way of losing somebody's money or their fax:
 *
 *   a key that CHANGES when it should not - a second press of Send, or a retry
 *   after the connection dropped - sends and charges the same fax twice;
 *
 *   a key that STAYS when it should not - a different number, a different
 *   document, or the next fax after one that went - makes the server answer
 *   "already sent" for a fax that never left.
 *
 * Run by `npm run test:core`, which compiles the source fresh. To run it alone:
 *   npx esbuild src/lib/fax-idempotency.ts --bundle --platform=node --format=cjs --outfile=tests/fax-idempotency.build.cjs
 *   node tests/fax-idempotency-test.cjs
 */

const {
  isFaxIdempotencyKey,
  newFaxIdempotencyKey,
  faxDocumentIdentity,
  keyForFaxDraft,
  wasFaxAlreadySent,
} = require('./fax-idempotency.build.cjs');

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
};

/* --- the key itself: what the server accepts, 16-64 of [A-Za-z0-9_-] --- */

const SHAPE = /^[A-Za-z0-9_-]{16,64}$/;
const made = Array.from({ length: 500 }, () => newFaxIdempotencyKey());
check('every key is one the server accepts', made.every((key) => SHAPE.test(key)), true);
check('every key passes our own check', made.every(isFaxIdempotencyKey), true);
check('500 keys are 500 different keys', new Set(made).size, 500);
/* Every byte value has to land on a legal character, including the top ones. */
check(
  'the highest random bytes still make a legal key',
  SHAPE.test(newFaxIdempotencyKey((length) => new Uint8Array(length).fill(255))),
  true,
);
check(
  'the lowest random bytes still make a legal key',
  SHAPE.test(newFaxIdempotencyKey((length) => new Uint8Array(length).fill(0))),
  true,
);

check('15 characters is too short', isFaxIdempotencyKey('a'.repeat(15)), false);
check('16 characters is accepted', isFaxIdempotencyKey('a'.repeat(16)), true);
check('64 characters is accepted', isFaxIdempotencyKey('a'.repeat(64)), true);
check('65 characters is too long', isFaxIdempotencyKey('a'.repeat(65)), false);
check('a space is refused', isFaxIdempotencyKey('aaaaaaaa aaaaaaaa'), false);
check('a dot is refused', isFaxIdempotencyKey('aaaaaaaa.aaaaaaaa'), false);
check('nothing is refused', isFaxIdempotencyKey(undefined), false);
check('a number is refused', isFaxIdempotencyKey(1234567890123456), false);

/* --- one key per composed fax --- */

/* A counter instead of random, so a key can be recognised by name. */
const counting = () => {
  let count = 0;
  return () => `key-number-${String((count += 1)).padStart(6, '0')}`;
};

const pdf = { name: 'contract.pdf', size: 48213, lastModified: 1790000000000 };
const draft = { from: '+12125550100', to: '+14155551000', document: faxDocumentIdentity(pdf) };

{
  const makeKey = counting();
  const first = keyForFaxDraft(null, draft, makeKey);
  check('opening the composer makes a key', first.key, 'key-number-000001');

  /* Pressing Send twice, or again after the connection dropped. */
  const again = keyForFaxDraft(first, { ...draft }, makeKey);
  check('a second press carries the same key', again.key, first.key);
  const third = keyForFaxDraft(again, { ...draft }, makeKey);
  check('and so does a third', third.key, first.key);

  /* The same number written another way is the same number. */
  const respaced = keyForFaxDraft(first, { ...draft, to: '+1 (415) 555-1000', from: '12125550100' }, makeKey);
  check('retyping a number the same way round keeps the key', respaced.key, first.key);

  /* Taking the PDF off and attaching the very same file again. */
  const reattached = keyForFaxDraft(first, { ...draft, document: faxDocumentIdentity({ ...pdf }) }, makeKey);
  check('re-attaching the same file keeps the key', reattached.key, first.key);

  const otherTo = keyForFaxDraft(first, { ...draft, to: '+14155551001' }, makeKey);
  check('a different recipient is a different fax', otherTo.key, 'key-number-000002');

  const otherFrom = keyForFaxDraft(first, { ...draft, from: '+13105550144' }, makeKey);
  check('a different fax line is a different fax', otherFrom.key, 'key-number-000003');

  const otherFile = keyForFaxDraft(first, { ...draft, document: faxDocumentIdentity({ ...pdf, size: 48214 }) }, makeKey);
  check('a different document is a different fax', otherFile.key, 'key-number-000004');

  const sameNameNewer = keyForFaxDraft(first, { ...draft, document: faxDocumentIdentity({ ...pdf, lastModified: 1790000009999 }) }, makeKey);
  check('the same file name saved again is a different document', sameNameNewer.key, 'key-number-000005');

  /* Changing something and changing it back is a decision to send what is on
     screen now; the earlier key is not brought back. */
  const backAgain = keyForFaxDraft(otherTo, draft, makeKey);
  check('changing the recipient and changing it back makes a new key', backAgain.key, 'key-number-000006');

  /* After a send succeeds the holder is dropped - null - so the next fax,
     even an identical one sent on purpose, is its own fax. */
  const afterSuccess = keyForFaxDraft(null, draft, makeKey);
  check('the next fax after a success has a new key', afterSuccess.key, 'key-number-000007');
}

{
  /* A holder that somehow carries a key the server would refuse is not reused:
     a 422 on every retry would be worse than a new key. */
  const makeKey = counting();
  const broken = { key: 'too short', draft: keyForFaxDraft(null, draft, counting()).draft };
  check('a malformed key is replaced', keyForFaxDraft(broken, draft, makeKey).key, 'key-number-000001');
}

check('no file is no document', faxDocumentIdentity(null), '');
check(
  'two files differ by size alone',
  faxDocumentIdentity(pdf) === faxDocumentIdentity({ ...pdf, size: 1 }),
  false,
);

/* --- reading the answer --- */

check(
  'duplicate: true is read from data.fax_details',
  wasFaxAlreadySent({ data: { success: true, data: { fax_details: { duplicate: true, usage_charge_deducted: false, fax_cost: 0 } } } }),
  true,
);
check(
  'an ordinary answer is not a duplicate',
  wasFaxAlreadySent({ data: { success: true, data: { fax_details: { fax_cost: 0.035, page_count: 5 } } } }),
  false,
);
check('a truthy string is not the boolean', wasFaxAlreadySent({ data: { data: { fax_details: { duplicate: 'true' } } } }), false);
check('no answer is not a duplicate', wasFaxAlreadySent(undefined), false);

console.log(`fax-idempotency: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
