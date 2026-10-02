/* An add-on's per-plan settings: what the table sends is the whole truth.
 *
 * The server REPLACES an add-on's per-plan settings with what the upsert is
 * sent. The old form built its rows by finding each stored setting in the
 * plan list; saved before the plan list had arrived, it found none and sent
 * an empty list - and every setting the add-on had was deleted.
 *
 * The first block is that defect, held shut: a table nobody touched sends
 * back exactly what was loaded, with the plan list or without it.
 */
const T = require('./build/addon-plan-table.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const PLANS = ['p-basic', 'p-starter', 'p-pro', 'p-ent', 'p-support', 'p-ai'];
/* As `POST /api/admin/addon/list` answers: a uuid per row, prices as the
   driver hands a DECIMAL back (text), in no particular order. */
const LOADED = [
  { uuid: 'o1', plan_uuid: 'p-pro', state: 'INCLUDED', override_price: null },
  { uuid: 'o2', plan_uuid: 'p-basic', state: 'NOT_AVAILABLE', override_price: null },
  { uuid: 'o3', plan_uuid: 'p-ent', state: 'ADD_ON', override_price: '7.50' },
  { uuid: 'o4', plan_uuid: 'p-starter', state: 'ADD_ON', override_price: null },
];
/* What those rows are, as the upsert takes them. */
const AS_SENT = [
  { plan_uuid: 'p-pro', state: 'INCLUDED', override_price: null },
  { plan_uuid: 'p-basic', state: 'NOT_AVAILABLE', override_price: null },
  { plan_uuid: 'p-ent', state: 'ADD_ON', override_price: 7.5 },
  { plan_uuid: 'p-starter', state: 'ADD_ON', override_price: null },
];

console.log('  --- an untouched table saves unchanged ---');
{
  const table = T.buildTable(PLANS, LOADED);
  t('the payload equals what was loaded: every setting, its state, its price, in the order it came', same(T.toPayload(table), AS_SENT));
  t('a stored "Add-on, no own price" row is sent back too - it is not ours to drop', T.toPayload(table).some((o) => o.plan_uuid === 'p-starter' && o.state === 'ADD_ON' && o.override_price === null));
  t('nothing is reported as changed', T.isChanged(table) === false);
  t('nothing is reported as wrong', T.tableProblems(table).length === 0);
  t('only the three fields the server takes are sent', T.toPayload(table).every((o) => Object.keys(o).sort().join(',') === 'override_price,plan_uuid,state'));
}

console.log('  --- the defect: saved before the plan list has loaded ---');
{
  const early = T.buildTable([], LOADED);
  t('with NO plan list at all, the payload is still everything that was loaded', same(T.toPayload(early), AS_SENT));
  t('it is not an empty list', T.toPayload(early).length === 4);
  const later = T.withPlans(early, PLANS);
  t('when the plan list arrives the payload is the same', same(T.toPayload(later), AS_SENT));
  t('and every plan has a row', PLANS.every((p) => later.rows[p]) && later.order.length === 6);
  t('no setting is left without a plan once the list is there', later.orphans.length === 0);
  const partial = T.buildTable(['p-basic', 'p-starter'], LOADED);
  t('a plan list that is only a page of the plans loses nothing either', same(T.toPayload(partial), AS_SENT));
}

console.log('  --- a setting whose plan is not in the plan list ---');
{
  const table = T.buildTable(PLANS, [...LOADED, { plan_uuid: 'p-gone', state: 'INCLUDED', override_price: null }]);
  t('it is kept, and named as such', same(table.orphans, ['p-gone']) && table.rows['p-gone'].state === 'INCLUDED');
  t('untouched, it is sent back with the rest', T.toPayload(table).some((o) => o.plan_uuid === 'p-gone'));
  const removed = T.setRow(table, 'p-gone', { state: 'ADD_ON' });
  t('removing it takes just that one out', !T.toPayload(removed).some((o) => o.plan_uuid === 'p-gone') && T.toPayload(removed).length === 4);
}

console.log('  --- changing one plan changes one plan ---');
{
  const table = T.buildTable(PLANS, LOADED);
  const included = T.setRow(table, 'p-support', { state: 'INCLUDED' });
  t('a plan with no setting, set to Included, adds one row at the end', same(T.toPayload(included), [...AS_SENT, { plan_uuid: 'p-support', state: 'INCLUDED', override_price: null }]));
  t('and it is reported as changed', T.isChanged(included) === true);

  const priced = T.setRow(table, 'p-ai', { ownPrice: '12' });
  t('an own price on a plan with no setting adds an Add-on row with that price', same(T.toPayload(priced).slice(-1), [{ plan_uuid: 'p-ai', state: 'ADD_ON', override_price: 12 }]));

  const back = T.setRow(T.setRow(table, 'p-pro', { state: 'ADD_ON' }), 'p-pro', { state: 'INCLUDED' });
  t('a plan changed and changed back is sent as it was loaded', same(T.toPayload(back), AS_SENT) && T.isChanged(back) === false);

  const toDefault = T.setRow(table, 'p-pro', { state: 'ADD_ON' });
  t('Included -> Add-on with no own price needs no row: the plan goes back to the add-on\'s own price', !T.toPayload(toDefault).some((o) => o.plan_uuid === 'p-pro') && T.toPayload(toDefault).length === 3);

  const cleared = T.setRow(table, 'p-ent', { ownPrice: '' });
  t('clearing an own price drops the row', !T.toPayload(cleared).some((o) => o.plan_uuid === 'p-ent'));

  const repriced = T.setRow(table, 'p-ent', { ownPrice: '9.25' });
  t('a new own price is sent as a number, in the row\'s own place', same(T.toPayload(repriced)[2], { plan_uuid: 'p-ent', state: 'ADD_ON', override_price: 9.25 }));
  t('the same price typed another way is not a change', T.isChanged(T.setRow(table, 'p-ent', { ownPrice: '7.50' })) === false && T.isChanged(T.setRow(table, 'p-ent', { ownPrice: '7.5' })) === false);

  const moved = T.setRow(table, 'p-ent', { state: 'NOT_AVAILABLE' });
  t('an own price does not travel to another choice', same(T.toPayload(moved)[2], { plan_uuid: 'p-ent', state: 'NOT_AVAILABLE', override_price: null }));
  const movedBack = T.setRow(moved, 'p-ent', { state: 'ADD_ON' });
  t('nor come back with the plan when it returns to Add-on', movedBack.rows['p-ent'].ownPrice === '');
  t('the table handed in is never changed', same(T.toPayload(table), AS_SENT));
  t('a plan that is not in the table changes nothing', T.setRow(table, 'p-nobody', { state: 'INCLUDED' }) === table);
}

console.log('  --- a whole group, or the whole table, at once ---');
{
  const table = T.buildTable(PLANS, LOADED);
  const group = T.setMany(table, ['p-support', 'p-ai'], 'NOT_AVAILABLE');
  t('the plans named are set', group.rows['p-support'].state === 'NOT_AVAILABLE' && group.rows['p-ai'].state === 'NOT_AVAILABLE');
  t('the others are as loaded', same(T.toPayload(group).slice(0, 4), AS_SENT));
  const all = T.setMany(table, PLANS, 'INCLUDED');
  t('the whole table: every plan Included', T.toPayload(all).length === 6 && T.toPayload(all).every((o) => o.state === 'INCLUDED' && o.override_price === null));
  const allAddOn = T.setMany(table, PLANS, 'ADD_ON');
  t('the whole table to Add-on: a plan already on Add-on keeps its own price', same(T.toPayload(allAddOn), [{ plan_uuid: 'p-ent', state: 'ADD_ON', override_price: 7.5 }, { plan_uuid: 'p-starter', state: 'ADD_ON', override_price: null }]));
}

console.log('  --- an own price that is not a price ---');
{
  const table = T.buildTable(PLANS, LOADED);
  const problem = (typed) => T.problemOf(T.setRow(table, 'p-ai', { ownPrice: typed }), 'p-ai');
  t('letters are refused', problem('ten') === T.OWN_PRICE_NOT_A_PRICE);
  t('a negative price is refused', problem('-1') === T.OWN_PRICE_NOT_A_PRICE);
  t('five decimals are refused', problem('1.00005') === T.OWN_PRICE_NOT_A_PRICE);
  t('up to four pass: the column holds four', problem('1.05') === null && problem('1.0055') === null);
  t('empty passes: the add-on\'s own price', problem('') === null);
  t('a problem is listed with its plan', same(T.tableProblems(T.setRow(table, 'p-ai', { ownPrice: 'x' })), [{ planUuid: 'p-ai', message: T.OWN_PRICE_NOT_A_PRICE }]));
  t('an own price of 0 is not refused, and is not left unsaid: the portal reads it as "Price not set"', problem('0') === null && T.rowWarning(T.setRow(table, 'p-ai', { ownPrice: '0' }).rows['p-ai']) === T.OWN_PRICE_ZERO);
  t('a price beside Included is not checked: it is not sent', T.problemOf(T.setRow(T.setRow(table, 'p-ai', { state: 'INCLUDED' }), 'p-ai', { ownPrice: 'x' }), 'p-ai') === null);
  const odd = T.buildTable(PLANS, [{ plan_uuid: 'p-ai', state: 'ADD_ON', override_price: '4.123456' }]);
  t('a stored price this form would not let anybody type is still sent back as it was, untouched', T.tableProblems(odd).length === 0 && same(T.toPayload(odd), [{ plan_uuid: 'p-ai', state: 'ADD_ON', override_price: 4.123456 }]));
  const fourDecimals = T.buildTable(PLANS, [{ plan_uuid: 'p-ai', state: 'ADD_ON', override_price: '7.5000' }]);
  t('a price that arrives as "7.5000" is the price 7.5, and is not a change', same(T.toPayload(fourDecimals), [{ plan_uuid: 'p-ai', state: 'ADD_ON', override_price: 7.5 }]) && T.isChanged(fourDecimals) === false && fourDecimals.rows['p-ai'].ownPrice === '7.5');
}

console.log('  --- stored rows that cannot be read ---');
{
  const table = T.buildTable(PLANS, [{ plan_uuid: 'p-pro', state: 'MAYBE' }, { state: 'INCLUDED' }, { plan_uuid: 'p-ent', state: 'INCLUDED' }, { plan_uuid: 'p-ent', state: 'NOT_AVAILABLE' }]);
  t('a state that is not one of the three, a row with no plan and a second row for one plan are counted, not guessed at', table.unreadable === 3 && table.loaded.length === 1);
  t('no stored settings at all is an empty table, not an error', T.toPayload(T.buildTable(PLANS, null)).length === 0 && T.toPayload(T.buildTable(PLANS, undefined)).length === 0);
}

console.log('  --- counting ---');
{
  const table = T.buildTable(PLANS, LOADED);
  const counts = T.countRows(table, PLANS);
  t('included, own price, at the add-on\'s price, not sold', counts.included === 1 && counts.ownPrice === 1 && counts.atAddonPrice === 3 && counts.notSold === 1);
  t('in one line', T.countsText(counts) === "1 included, 1 own price, 3 at the add-on's price, 1 not sold");
  t('a group is counted on its own', T.countRows(table, ['p-support', 'p-ai']).atAddonPrice === 2);
  t('the three choices have the words the form shows', T.stateLabel('ADD_ON') === 'Add-on' && T.stateLabel('INCLUDED') === 'Included' && T.stateLabel('NOT_AVAILABLE') === 'Not sold');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
