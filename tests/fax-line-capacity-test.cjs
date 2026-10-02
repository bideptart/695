/* Proves the fax-line dialog never tells somebody to buy capacity they own.
 *
 * Capacity is three numbers the server counts - licences held, in use, spare
 * (POST /api/fax/licence). The expensive failure is not arithmetic, it is an
 * answer that has not arrived looking exactly like an answer of nothing. An
 * admin holding five spare licences must not be invited to buy a sixth because
 * a request was slow.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-line-capacity.ts --bundle --platform=node --format=cjs --outfile=tests/fax-line-capacity.build.cjs
 */

const {
  faxCapacity,
  capacityNote,
  capacitySummary,
  FAX_ADDON_KEY,
} = require('./fax-line-capacity.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

/* --- the ordinary cases, as the server reports them --- */
check('three held, one in use, two spare',
  faxCapacity({ held: 3, consumed: 1, spare: 2 }),
  { state: 'spare', held: 3, consumed: 1, spare: 2 });
check('held and in use equal means none spare',
  faxCapacity({ held: 2, consumed: 2, spare: 0 }).state, 'none');
check('none held reads as unlicensed, not as none',
  faxCapacity({ held: 0, consumed: 0, spare: 0 }).state, 'unlicensed');

/* Those two are different sentences to a customer: one needs explaining, the
   other just needs a button. */
check('unlicensed and none say different things',
  capacityNote(faxCapacity({ held: 0, consumed: 0, spare: 0 })) !== capacityNote(faxCapacity({ held: 1, consumed: 1, spare: 0 })), true);

/* --- the expensive failure --- */
check('no answer is UNKNOWN, never unlicensed', faxCapacity(undefined).state, 'unknown');
check('nor is null', faxCapacity(null).state, 'unknown');
check('an answer with no held count is unknown, never unlicensed',
  faxCapacity({ consumed: 1, spare: 0 }).state, 'unknown');
check('an answer with no spare count is unknown, never none',
  faxCapacity({ held: 5, consumed: 1 }).state, 'unknown');
check('a count that is not a number is not a count',
  faxCapacity({ held: '5', consumed: 1, spare: 4 }).state, 'unknown');
check('and unknown carries no spare figure', faxCapacity({ held: 5 }).spare, null);
/* The sentence must not claim anything while unknown. */
check('unknown says it is checking, not that you have none',
  capacityNote(faxCapacity(null)), 'Checking your fax licences…');

/* --- the server's counts are taken as they come --- */
/* More lines than licences can happen (a line bought before the licence
   model). The server floors spare at 0; nothing here "corrects" it. */
check('more in use than held is none spare, as the server said',
  faxCapacity({ held: 1, consumed: 3, spare: 0 }), { state: 'none', held: 1, consumed: 3, spare: 0 });
check('in use is optional; held and spare decide',
  faxCapacity({ held: 2, spare: 1 }).state, 'spare');

/* --- the sentences --- */
check('one spare', capacityNote(faxCapacity({ held: 1, consumed: 0, spare: 1 })),
  '1 fax licence spare. This uses it — nothing extra to buy.');
check('several spare', capacityNote(faxCapacity({ held: 4, consumed: 1, spare: 3 })),
  '3 fax licences spare. This uses one — nothing extra to buy.');
check('none spare says adding buys another', capacityNote(faxCapacity({ held: 2, consumed: 2, spare: 0 })),
  'All your fax licences are in use. Adding this line buys another.');
check('none held says it buys the first', capacityNote(faxCapacity({ held: 0, consumed: 0, spare: 0 })),
  'Adding this line buys your first fax licence.');

/* --- the three counts in a line --- */
check('held, in use, spare', capacitySummary(faxCapacity({ held: 3, consumed: 2, spare: 1 })), '3 held · 2 in use · 1 spare');
check('none held is said as nought held, which it is', capacitySummary(faxCapacity({ held: 0, consumed: 0, spare: 0 })), '0 held · 0 in use · 0 spare');
check('without an in-use count only what is known is said', capacitySummary(faxCapacity({ held: 2, spare: 2 })), '2 held · 2 spare');
check('not known is not nought', capacitySummary(faxCapacity(null)), 'Could not be read just now');
check('and still loading says so', capacitySummary(faxCapacity(null), true), 'Checking…');

/* The key the add-on quote and purchase are asked for. */
check('catalogue key', FAX_ADDON_KEY, 'fax');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
