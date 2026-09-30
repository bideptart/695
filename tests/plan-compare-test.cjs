/* The compare table's decisions, without a browser.
 *   npx esbuild src/lib/plan-compare.ts --format=cjs --outfile=tests/plan-compare.build.cjs --bundle --platform=node
 *   node tests/plan-compare-test.cjs
 *
 * plans-fixture.json is the five rows GET /api/plan/list returned on 15 Sep
 * 2026, with the rate-card ids and timestamps stripped. The product-line
 * columns were not live yet, so the ladder cases below add them by hand to a
 * copy of those same records - the shape is the contract in
 * /root/AGENT-SYNC/signup-v2/PRODUCT-LINES-SYNC.md. */
const f = require('./plan-compare.build.cjs');
const c = require('./pricing-cards.build.cjs');
const live = require('./plans-fixture.json');

let pass = 0, fail = 0;
const t = (n, cond) => { cond ? pass++ : fail++; console.log(`    ${cond ? 'PASS' : 'FAIL'}  ${n}`); };
const byName = (n) => live.find((p) => p.plan_name === n);
const cellsOf = (table, key) => {
  for (const g of table.groups) for (const r of g.rows) if (r.key === key) return r.cells;
  return null;
};
const say = (cell) => (!cell ? 'MISSING' : cell.kind === 'check' ? 'Y' : cell.kind === 'none' ? '-' : cell.text);
const row = (table, key) => (cellsOf(table, key) || []).map(say).join('|');
const hasRow = (table, key) => cellsOf(table, key) !== null;
const groupKeys = (table) => table.groups.map((g) => g.key).join(',');

const ordered = c.orderPlans(live);
const table = f.buildCompare(ordered, 'MONTHLY', c.popularUuid(ordered));

console.log('  --- built from the live records ---');
t('one column per visible plan, in card order', table.columns.map((x) => x.name).join(',') === ordered.map((p) => p.plan_name).join(','));
t('the popular plan is flagged on its column', table.columns.filter((x) => x.popular).length === 1 && table.columns.find((x) => x.popular).name === 'Professional');
t('the column head carries the price', table.columns.find((x) => x.name === 'Professional').priceLine === '$30 per user, per month'
  && table.columns.find((x) => x.name === 'Basic').priceLine === 'No monthly fee');
t('annual heads say so', f.compareColumns([byName('Professional')], 'YEARLY', null)[0].priceLine === '$22.50 per user, per month, billed annually');
t('the spec group comes first', table.groups[0].key === 'plan' && table.groups[0].label === "What's included");
t('seats, minutes and texts are read off the record', row(table, 'seats').includes('up to 50') && row(table, 'minutes').includes('Unlimited') && row(table, 'texts').includes('500'));
t('a large number means unlimited, a zero means nothing', say(cellsOf(table, 'minutes')[ordered.findIndex((p) => p.plan_name === 'Professional')]) === 'Unlimited'
  && say(cellsOf(table, 'minutes')[ordered.findIndex((p) => p.plan_name === 'Basic')]) === '-');
t('storage, credit and the AI allowances have rows', hasRow(table, 'storage') && hasRow(table, 'credit') && hasRow(table, 'ai-replies') && hasRow(table, 'ai-minutes'));
t('the trial rows say the length and whether a card is needed', row(table, 'trial').includes('14 days') && row(table, 'trial-card').includes('Card needed'));
t('no pool row when no plan is a pool', !hasRow(table, 'pool'));
t('feature groups are named in our words', groupKeys(table).includes('phone_system_action,advance_call_management'));
t('a module becomes a group with its access flags as rows', hasRow(table, 'phone_system_action.IVR') && hasRow(table, 'campaign.PREDICTIVE_DIALER'));
const col = (n) => table.columns.findIndex((c) => c.name === n);
t('call recording follows the record: on for Ultimate, off for Professional',
  say(cellsOf(table, 'advance_call_management.RECORDING')[col('Ultimate')]) === 'Y'
  && say(cellsOf(table, 'advance_call_management.RECORDING')[col('Professional')]) === '-'
  && say(cellsOf(table, 'advance_call_management.RECORDING')[col('Basic')]) === '-');
t('a module with no access flags becomes one row', hasRow(table, 'virtual_numbers.included') && hasRow(table, 'reports.included'));
t('operator permission surfaces are not on a price list', !groupKeys(table).includes('billing') && !groupKeys(table).includes('account_setting'));
t('a plan with no features blob is all dashes, not a crash', table.groups.slice(1).every((g) => g.rows.every((r) => r.cells[ordered.findIndex((p) => p.plan_name === 'Basic')].kind === 'none')));
t('the same flag name reads differently in different modules', cellsOf(table, 'video.CHAT') && cellsOf(table, 'ai.CHAT')
  && table.groups.find((g) => g.key === 'video').rows.find((r) => r.key === 'video.CHAT').label === 'Chat during a meeting'
  && table.groups.find((g) => g.key === 'ai').rows.find((r) => r.key === 'ai.CHAT').label === 'Answers chats'
  && table.groups.find((g) => g.key === 'video').rows.find((r) => r.key === 'video.RECORDING').label === 'Meeting recording');

console.log('  --- rows nobody has are dropped ---');
const none = live.map((p) => ({ ...p, features: { plan_features: { campaign: { IS_SHOW: false, access: { POWER_DIALER: false, PREDICTIVE_DIALER: false } } } } }));
t('a module false in every column is not a group', f.buildCompare(none, 'MONTHLY', null).groups.map((g) => g.key).includes('campaign') === false);
const onlyOne = [{ ...byName('Professional') }, { ...byName('Starter'), features: { plan_features: {} } }];
t('a flag one plan has still shows', f.buildCompare(onlyOne, 'MONTHLY', null).groups.some((g) => g.key === 'campaign') === false
  && f.buildCompare(onlyOne, 'MONTHLY', null).groups.some((g) => g.key === 'phone_system_action'));

console.log('  --- only the differences ---');
/* Basic carries no features blob at all, so against Basic every feature row
   already differs; the three paid plans are where there is something to hide. */
const paid = ordered.filter((p) => p.plan_name !== 'Basic' && p.plan_name !== 'Custom plan');
const paidTable = f.buildCompare(paid, 'MONTHLY', null);
const diff = f.onlyDifferences(paidTable);
t('rows that are identical everywhere go', f.compareRowCount(diff) < f.compareRowCount(paidTable) && f.compareRowCount(diff) > 0);
t('a row that differs stays', diff.groups.some((g) => g.rows.some((r) => r.key === 'advance_call_management.RECORDING')));
t('a row that is a tick everywhere goes', !diff.groups.some((g) => g.rows.some((r) => r.key === 'omni_channel.WHATSAPP')));
t('a group left with no rows goes too', paidTable.groups.some((g) => g.key === 'omni_channel') && !diff.groups.some((g) => g.key === 'omni_channel'));
t('a row that differs only by its text stays', diff.groups[0].rows.some((r) => r.key === 'storage'));
const solo = f.buildCompare([byName('Professional')], 'MONTHLY', null);
t('with one column there is nothing to compare, so the table stays whole', f.compareRowCount(f.onlyDifferences(solo)) === f.compareRowCount(solo));

console.log('  --- the three billing models ---');
const seat = { ...byName('Professional'), uuid: 'seat', plan_name: 'Contact centre Advanced', product_line: 'SUPPORT', tier: 'Advanced', tier_rank: 1, billing_model: 'PER_SEAT', min_seats: 3 };
const pool = { ...byName('Starter'), uuid: 'pool', plan_name: 'Answer', product_line: 'AI', tier: 'Starter', tier_rank: 0, billing_model: 'POOL', pool_size: 1000, licenses: 0 };
const quote = { ...byName('Ultimate'), uuid: 'quote', plan_name: 'Enterprise', product_line: 'SUPPORT', tier: 'Enterprise', tier_rank: 9, billing_model: 'QUOTE' };
const mixed = f.buildCompare([seat, pool, quote], 'MONTHLY', 'seat');
t('a quoted column prints no price', mixed.columns[2].priceLine === 'Priced on a quote');
t('a pool column is not priced per user', mixed.columns[1].priceLine === '$18 a month' && !mixed.columns[1].priceLine.includes('user'));
t('the column head omits a tier already present at the end of the plan name', mixed.columns.map((x) => String(x.tier)).join(',') === 'null,Starter,null');
t('omitting a duplicate tier badge does not remove the complete plan name', mixed.columns[0].name === 'Contact centre Advanced');
t('a distinct tier remains visible on the comparison column', f.compareColumns([{ ...seat, plan_name: 'Contact centre' }], 'MONTHLY', null)[0].tier === 'Advanced');
/* "Conversations included" is an allowance, and an allowance nobody typed into
   a quoted record is negotiated rather than absent - see the enterprise
   section below. The two priced columns are untouched. */
t('the pool row says what it includes', row(mixed, 'pool') === '-|1,000 conversations|As agreed');
t('seats: a minimum, everyone, as agreed', row(mixed, 'seats') === 'From 3, up to 50|Everyone|As agreed');

/* ---------------------------------------------------------------------------
   The enterprise column.

   Dialpad's pricing page is the reference. Its "Compare plan features" table
   takes one column per tier with no filtering, renders every column through
   the same cell renderer, and gives Enterprise the FULLEST feature list of
   the three - 70 rows against Pro's 68 - by repeating everything inherited
   and adding its own. The "Everything in Pro, plus:" wording lives on the
   card, not in the table, and Pro says "Everything in Standard, plus:" too.
   Their reticence is confined to the price cell ("Contact us for pricing")
   and the single "Talk to sales" button that replaces "Try free"/"Buy now".

   So: quiet card, loud table. These tests hold that line.
   --------------------------------------------------------------------------- */
console.log('  --- the enterprise column ---');
const rung = (name, src, tier, tierRank, extra) => ({
  ...byName(src), uuid: `e-${tier.toLowerCase()}`, plan_name: name,
  product_line: 'BUSINESS', tier, tier_rank: tierRank, billing_model: 'PER_SEAT', ...extra,
});
const eStd = rung('Business phone Standard', 'Starter', 'Standard', 1);
const ePro = rung('Business phone Pro', 'Professional', 'Pro', 2);
/* The record waiting on the owner's one-line SQL change: real plan, real tier,
   and - because nobody buys it through the checkout - no feature flags typed
   into it at all. Read literally it is a column of dashes. */
const eEnt = rung('Business phone Enterprise', 'Basic', 'Enterprise', 3, {
  billing_model: 'QUOTE', features: { plan_features: {} },
});
const ladder = f.buildCompare([eStd, ePro, eEnt], 'MONTHLY', 'e-pro');
const checksIn = (tbl, i) => tbl.groups.reduce((n, g) => n + g.rows.filter((r) => r.cells[i].kind === 'check').length, 0);
const everyRow = (tbl, fn) => tbl.groups.every((g) => g.rows.every(fn));

t('the quoted plan is a column like any other', ladder.columns.map((x) => x.name).join(',') === 'Business phone Standard,Business phone Pro,Business phone Enterprise');
t('only the quoted column is flagged quoted', ladder.columns.map((x) => x.quoted).join(',') === 'false,false,true');
t('the quoted column prints no price', ladder.columns[2].priceLine === 'Priced on a quote');
t('an unconfigured enterprise column is not a wall of dashes', checksIn(ladder, 2) > 0);
t('it inherits every priced plan below it, tick for tick',
  everyRow(ladder, (r) => r.cells[2].kind === 'check'
    || (r.cells[0].kind !== 'check' && r.cells[1].kind !== 'check')));
t('it is the fullest column, as Dialpad\'s is', checksIn(ladder, 2) >= checksIn(ladder, 0) && checksIn(ladder, 2) >= checksIn(ladder, 1));
t('it never invents a capability no priced plan sells',
  everyRow(ladder, (r) => r.cells[2].kind !== 'check' || r.cells[0].kind === 'check' || r.cells[1].kind === 'check'));
t('inheriting adds no rows the records did not already carry',
  f.compareRowCount(ladder) === f.compareRowCount(f.buildCompare([eStd, ePro], 'MONTHLY', 'e-pro')));

/* The priced columns must come out of this byte for byte. */
const twoCol = f.buildCompare([eStd, ePro], 'MONTHLY', 'e-pro');
t('the priced columns are untouched by the quoted one beside them',
  JSON.stringify(twoCol.groups.map((g) => g.rows.map((r) => r.cells.slice(0, 2))))
  === JSON.stringify(ladder.groups.map((g) => g.rows.map((r) => r.cells.slice(0, 2)))));
t('the priced column heads are untouched too',
  JSON.stringify(twoCol.columns) === JSON.stringify(ladder.columns.slice(0, 2)));

console.log('  --- a quoted record that IS configured still decides ---');
const eEntFull = rung('Business phone Enterprise', 'Ultimate', 'Enterprise', 3, { billing_model: 'QUOTE' });
const ladderFull = f.buildCompare([eStd, ePro, eEntFull], 'MONTHLY', 'e-pro');
t('a flag its own record switches on stays on', say(cellsOf(ladderFull, 'advance_call_management.RECORDING')[2]) === 'Y');
t('a configured record keeps every tick it had',
  everyRow(f.buildCompare([eEntFull], 'MONTHLY', null), (r) => r.cells[0].kind !== 'check'
    || say(cellsOf(ladderFull, r.key)[2]) === 'Y'));
t('inheritance only ever fills blanks, never removes a tick',
  checksIn(ladderFull, 2) >= checksIn(f.buildCompare([eEntFull], 'MONTHLY', null), 0));

console.log('  --- what a quoted column says where a number is missing ---');
t('an allowance nobody typed in is negotiated, not absent', row(ladder, 'minutes').endsWith('As agreed'));
t('the same for texts, numbers, storage and credit',
  [ 'texts', 'numbers', 'storage', 'credit' ].every((k) => !hasRow(ladder, k) || row(ladder, k).endsWith('As agreed')));
t('an allowance the record DOES carry is printed, not overwritten',
  say(cellsOf(ladderFull, 'storage')[2]) !== 'As agreed' && say(cellsOf(ladderFull, 'storage')[2]) !== '-');
t('the trial rows are not allowances, so a dash there stays a dash',
  say(cellsOf(ladder, 'trial')[2]) === '-' && say(cellsOf(ladder, 'trial-card')[2]) === '-');
t('a row every plan leaves blank is still dropped', !hasRow(ladder, 'pool'));

console.log('  --- inheritance has to have something to inherit from ---');
t('a quoted plan with no priced plan below it inherits nothing',
  everyRow(f.buildCompare([eEnt, eStd], 'MONTHLY', null), (r) => r.cells[0].kind !== 'check'));
t('inheritSources points each quoted column at every priced plan below it',
  JSON.stringify(f.inheritSources([eStd, ePro, eEnt])) === JSON.stringify([[], [], [0, 1]])
  && JSON.stringify(f.inheritSources([eEnt, eStd])) === JSON.stringify([[], []])
  && JSON.stringify(f.inheritSources([eStd, eEnt, ePro])) === JSON.stringify([[], [0], []]));

/* The ladder is not always cumulative. The AI line sells a voice agent and a
   chat agent side by side, neither a superset of the other; inheriting only
   from the rung directly below would put the quoted plan at the top of the
   ladder BEHIND a plan costing less than it. */
const aVoice = rung('AI voice agent', 'Professional', 'Voice', 1);
const aChat = { ...rung('AI chat agent', 'Ultimate', 'Chat', 2), uuid: 'a-chat' };
const aScale = { ...rung('AI agent Scale', 'Basic', 'Scale', 3, { billing_model: 'QUOTE', features: { plan_features: {} } }), uuid: 'a-scale' };
const aiLadder = f.buildCompare([aVoice, aChat, aScale], 'MONTHLY', null);
t('a quoted plan is never behind a cheaper one on a ladder that is not cumulative',
  checksIn(aiLadder, 2) >= checksIn(aiLadder, 0) && checksIn(aiLadder, 2) >= checksIn(aiLadder, 1));
t('it carries what EITHER priced plan below it carries',
  everyRow(aiLadder, (r) => r.cells[2].kind === 'check'
    || (r.cells[0].kind !== 'check' && r.cells[1].kind !== 'check')));

console.log('  --- only the differences, with an enterprise column ---');
const ladderDiff = f.onlyDifferences(ladder);
t('an inherited column matches Pro, so the shared rows drop out', f.compareRowCount(ladderDiff) < f.compareRowCount(ladder));
t('a row where the enterprise column still differs stays',
  ladderDiff.groups.every((g) => g.rows.every((r) => r.cells.some((x) => !(x.kind === r.cells[0].kind && (x.kind !== 'text' || x.text === r.cells[0].text))))));

console.log('  --- labels ---');
t('an unknown key is tidied rather than dropped', f.tidyKey('call_barge_in') === 'Call barge in' && f.tidyKey('sms_blast') === 'SMS blast');
t('an unknown module keeps its own name', f.moduleLabel('new_thing') === 'New thing' && f.moduleLabel('campaign') === 'Outbound dialer');
t('a flag group counts as on when anything inside it is on', f.flagOn({ a: false, b: { c: true } }) === true && f.flagOn({ a: false, b: { c: false } }) === false && f.flagOn(true) === true && f.flagOn(undefined) === false);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
