/* The Add-ons list's own words: the figures an add-on grants, and its reach
 * over the plans in parts - nothing made up, "not set" in words.
 */
const W = require('./bundle-source.cjs')('src/components/AddOns/addonWords.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- what it grants ---');
let g = W.grantsLineOf({ addon_key: 'fax', grants: { fax_included_pages: 1000, fax_max_pages_per_fax: 100 } });
t('the fax figures in one line', g.text === '1,000 pages / line · 100 per fax' && !g.missing);
t('the full labels on hover', /Pages included per line, per month: 1,000 pages/.test(g.title));
g = W.grantsLineOf({ addon_key: 'fax', grants: { fax_max_pages_per_fax: 40 } });
t('a figure not set says so', g.text === 'pages included: not set · 40 per fax' && g.missing);
t('and what not set means, on hover', /No page is included/.test(g.title));
g = W.grantsLineOf({ addon_key: 'fax', grants: null });
t('the fax add-on with nothing set', g.text === 'pages included: not set · per fax: not set');
t('one page is a page', W.grantsLineOf({ addon_key: 'fax', grants: { fax_included_pages: 1, fax_max_pages_per_fax: 1 } }).text === '1 page / line · 1 per fax');
g = W.grantsLineOf({ addon_key: 'intl_pool', grants: { intl_pool_minutes: 300 } });
t('the pool minutes', g.text === '300 min / seat');
t('an add-on that grants nothing named has no line', W.grantsLineOf({ addon_key: 'call_notes', grants: null }).text === null);
g = W.grantsLineOf({ addon_key: 'fax', grants: '{not json' });
t('grants that cannot be read say so', g.text === 'Grants could not be read' && g.missing);

console.log('  --- its reach over the plans ---');
const row = { plan_overrides: [
  { plan_uuid: 'a', state: 'INCLUDED', override_price: null },
  { plan_uuid: 'b', state: 'ADD_ON', override_price: 5.6 },
  { plan_uuid: 'c', state: 'NOT_AVAILABLE', override_price: null },
] };
let r = W.reachOf(row, ['a', 'b', 'c', 'd', 'e']);
t('each part in its own words', r.parts.map((p) => p.text).join(' | ') === '1 included | 1 own price | 2 at its own price | 1 not sold');
t('each with its tone', r.parts.map((p) => p.tone).join() === 'included,own,addon,off');
t('the whole line is planCountsOf\'s', r.text === '1 included, 1 own price, 2 at its own price, 1 not sold');
r = W.reachOf(row, null);
t('before the plans are counted, the rest is said in words', r.parts[r.parts.length - 1].text === 'every other plan at its own price');
r = W.reachOf({ plan_overrides: [] }, null);
t('nothing stored, plans not counted', r.parts.length === 1 && r.parts[0].text === 'Every plan, at its own price');
r = W.reachOf({ plan_overrides: [{ plan_uuid: 'a', state: 'NOT_AVAILABLE' }] }, ['a']);
t('sold on no plan', r.parts.map((p) => p.text).join() === '1 not sold');
r = W.reachOf({ plan_overrides: [] }, []);
t('no plans at all', r.parts[0].text === 'No plan');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
