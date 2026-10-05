/* Versions and the diff between them.
 *
 * The diff is what somebody reads before agreeing to change every customer's
 * prices, so the two ways it can lie are the ones tested hardest: a row that
 * did not change must not appear as a change, and a row that is absent on one
 * side must not be read as a price of zero. */
const V = require('./version-state.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- only a draft can be edited ---');
t('a draft is editable', V.isEditable({ status: 'draft' }) === true);
t('a published version is not', V.isEditable({ status: 'published' }) === false);
t('a retired version is not', V.isEditable({ status: 'retired' }) === false);
/* Fail closed. A version whose status did not arrive is not assumed to be a
   draft: assuming that would offer to edit or discard something published. */
t('an unknown status is not editable', V.isEditable({}) === false);
t('and offers no actions at all', V.versionActions({}).length === 0);

const actions = (status) => V.versionActions({ status }).map((a) => a.action);
t('a draft can be published', actions('draft').includes('publish'));
t('a draft can be discarded', actions('draft').includes('discard'));
t('a published version cannot be published again', !actions('published').includes('publish'));
t('a published version can be retired', actions('published').includes('retire'));
t('a published version cannot be discarded', !actions('published').includes('discard'));
t('a retired version offers nothing', actions('retired').length === 0);
t('publishing is marked as needing two people',
  V.versionActions({ status: 'draft' }).find((a) => a.action === 'publish').twoPerson === true);

console.log('  --- and the screen says what each one does first ---');
t('publish says it freezes the version', V.PUBLISH_EFFECT.includes('never be edited'));
t('publish says it waits for approval', V.PUBLISH_EFFECT.includes('second platform admin'));
t('retire says nobody is moved', V.RETIRE_EFFECT.includes('stays on it'));

console.log('  --- the rounding rule is spelled out, not printed as a code ---');
t('the default is explained', V.describeRounding('60/60 round up').includes('62 seconds'));
t('and the numbers are read back', V.describeRounding('60/60 round up').includes('First 60 seconds'));
t('a per-second rule does not claim the two-minute effect',
  !V.describeRounding('1/1 round up').includes('62 seconds'));
t('no rule says the default applies', V.describeRounding(null).includes('60 / 60'));

console.log('  --- the diff ---');
const before = [
  { key: '1', price: '1000', label: 'United States' },
  { key: '44', price: '2000', label: 'United Kingdom' },
  { key: '91', price: '5000', label: 'India' },
  { key: '61', price: '3000', label: 'Australia' },
];
const after = [
  { key: '1', price: '1000', label: 'United States' },    // unchanged
  { key: '44', price: '3000', label: 'United Kingdom' },  // +50%
  { key: '61', price: '1500', label: 'Australia' },       // -50%
  { key: '81', price: '9000', label: 'Japan' },           // added
];                                                        // 91 removed

const diff = V.buildDiff(before, after);
t('one row was added', diff.added.length === 1);
t('and it is the right one', diff.added[0].key === '81');
t('one row was removed', diff.removed.length === 1);
t('and it is the right one', diff.removed[0].key === '91');
t('two rows changed', diff.changed.length === 2);
t('one row was untouched', diff.unchanged === 1);

console.log('  --- a row that did not change is not a change ---');
/* "1000" and 1000 are the same amount written two ways. A diff that called
   that a change would make every import look like a re-price. */
const spelling = V.buildDiff([{ key: '1', price: '1000' }], [{ key: '1', price: 1000 }]);
t('a number and its string are the same price', spelling.changed.length === 0);
t('and it counts as unchanged', spelling.unchanged === 1);

console.log('  --- an absent row is not a price of zero ---');
t('a removed row keeps its old price', diff.removed[0].from === '5000');
t('and has no new price', diff.removed[0].to === null);
t('an added row has no old price', diff.added[0].from === null);
t('neither is given a percentage', diff.added[0].percent === null && diff.removed[0].percent === null);

console.log('  --- percentages, in integers ---');
const up = diff.changed.find((row) => row.key === '44');
const down = diff.changed.find((row) => row.key === '61');
t('a 50% rise reads +50.00', up.percent === '+50.00');
t('a 50% fall reads -50.00', down.percent === '-50.00');
/* From zero there is no percentage to give. Dividing by it would produce
   Infinity, and printing that as a price change would be nonsense. */
t('a rise from zero has no percentage',
  V.buildDiff([{ key: '1', price: '0' }], [{ key: '1', price: '1000' }]).changed[0].percent === null);
t('but it is still listed as a change',
  V.buildDiff([{ key: '1', price: '0' }], [{ key: '1', price: '1000' }]).changed.length === 1);

console.log('  --- the rows somebody will be asked about, first ---');
t('the biggest rise is listed', diff.largestRises[0].key === '44');
t('rises do not include falls', diff.largestRises.every((row) => Number(row.percent) > 0));
t('the biggest fall is listed', diff.largestFalls[0].key === '61');
t('falls do not include rises', diff.largestFalls.every((row) => Number(row.percent) < 0));

const many = V.buildDiff(
  Array.from({ length: 20 }, (_, i) => ({ key: String(i), price: '1000' })),
  Array.from({ length: 20 }, (_, i) => ({ key: String(i), price: String(1000 + i * 100) })),
);
t('only the top few rises are shown', many.largestRises.length === 5);
t('and they are in order',
  many.largestRises.every((row, i, all) => i === 0 || Number(all[i - 1].percent) >= Number(row.percent)));

console.log('  --- one sentence about the whole thing ---');
t('it counts each kind', V.describeDiff(diff).includes('1 added'));
t('and the ones that did not move', V.describeDiff(diff).includes('1 unchanged'));
t('a file that changes nothing says so',
  V.describeDiff(V.buildDiff(before, before)).includes('Nothing would change'));

console.log('  --- empty inputs are not an error ---');
t('two empty sides diff to nothing', V.buildDiff([], []).changed.length === 0);
t('everything is added against nothing', V.buildDiff([], after).added.length === 4);
t('everything is removed against nothing', V.buildDiff(before, []).removed.length === 4);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
