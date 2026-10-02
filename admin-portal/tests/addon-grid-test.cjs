/* Add-ons by plan: the grid's model.
 *
 * Every add-on against every plan, a cell each. What the tests hold it to:
 * an unchanged grid sends nothing; only the cells that were changed are sent,
 * one request each, every other stored setting untouched; "no setting" is not
 * the same thing as "set to Add-on"; a plan's id goes into the body as the
 * exact string the server gave, GUID or not; and a cell the server refuses
 * does not take the others with it.
 */
const G = require('./build/addon-grid.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* Plan ids as the live ones are: some GUIDs, some GUID-shaped with letters
   outside hex (made up here), and they are all just keys. */
const STARTER = 'k3m9q2z8-w4x7-1234-p5r6-9876543210uv';
const PRO = 'a7b0c1d2-e3f4-5678-g9h0-12345678wxyz';
const SELL = '0b54a6de-3f0e-4c0f-9c4e-5d1f6a7b8c9d';
const SUPPORT = '7f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';
const PLANS = [STARTER, PRO, SELL, SUPPORT];

const FAX = {
  uuid: 'addon-fax', addon_key: 'fax', name: 'Fax line', price: '9.00', setup_fee: '5.00', per: 'number', max_qty: 20, purchasable: 1, reason: null,
  entitlement_key: 'messages.access.FAX_LINE', grants: { fax_included_pages: 50 }, status: 'A', sort_order: 1,
  plan_overrides: [
    { uuid: 'o1', plan_uuid: PRO, state: 'INCLUDED', override_price: null },
    { uuid: 'o2', plan_uuid: SELL, state: 'ADD_ON', override_price: '7.50' },
    { uuid: 'o3', plan_uuid: SUPPORT, state: 'ADD_ON', override_price: null },
  ],
};
const COPILOT = { uuid: 'addon-copilot', addon_key: 'ai-copilot', name: 'AI Copilot', price: '10.00', setup_fee: '0.00', per: 'seat', max_qty: 500, purchasable: 1, reason: null, entitlement_key: null, grants: null, status: 'A', sort_order: 2, plan_overrides: [] };
const RETIRED = { uuid: 'addon-old', addon_key: 'room-device', name: 'Room devices', price: '0.00', setup_fee: '0.00', per: 'device', max_qty: 0, purchasable: 1, reason: null, entitlement_key: null, grants: null, status: 'D', sort_order: 3, plan_overrides: [{ plan_uuid: STARTER, state: 'NOT_AVAILABLE', override_price: null }], does_something: false };
const STORED_FAX = [
  { plan_uuid: PRO, state: 'INCLUDED', override_price: null },
  { plan_uuid: SELL, state: 'ADD_ON', override_price: 7.5 },
  { plan_uuid: SUPPORT, state: 'ADD_ON', override_price: null },
];

const addons = G.gridAddons([FAX, COPILOT, RETIRED]);
const [fax, copilot, retired] = addons;
const NONE = {};

console.log('  --- the columns: every add-on, deactivated ones too ---');
t('three add-ons, in the server\'s order', addons.map((a) => a.key).join(',') === 'fax,ai-copilot,room-device');
t('each with what is stored for it', same(fax.stored, STORED_FAX) && copilot.stored.length === 0);
t('on sale or not', fax.sale.onSale === true && retired.sale.label === 'Deactivated');
t('its own price, or "not set"', fax.price.text === '$9.00 a number a month' && retired.price.text === 'not set');
t('the "does nothing" word only where the server said so', retired.effect.kind === 'nothing' && fax.effect.kind === 'unsaid');
t('a row with no id is not a column', G.gridAddons([{ name: 'x' }, null, 'y']).length === 0);

console.log('  --- what a cell shows ---');
{
  const view = (addon, plan, edits = NONE) => G.cellView(addon, plan, edits);
  t('Included', view(fax, PRO).kind === 'included' && view(fax, PRO).text === 'Included');
  t('an own price is the price it is sold at, in full weight', view(fax, SELL).kind === 'own-price' && view(fax, SELL).text === '$7.50' && view(fax, SELL).light === false);
  t('no setting: the add-on\'s own price, lighter, and it says "No setting"', view(fax, STARTER).kind === 'no-setting' && view(fax, STARTER).text === '$9.00 a number a month' && view(fax, STARTER).light === true && view(fax, STARTER).setting === 'No setting');
  t('set to Add-on with no own price is told apart from no setting', view(fax, SUPPORT).kind === 'add-on' && view(fax, SUPPORT).setting === 'Set to Add-on' && view(fax, SUPPORT).text === view(fax, STARTER).text);
  t('Not sold', view(retired, STARTER).kind === 'not-sold' && view(retired, STARTER).text === 'Not sold');
  t('an add-on with no price says so, never $0', view(retired, PRO).text === 'Price not set');
  t('a plan nobody has heard of is simply a cell with no setting', view(fax, 'some-new-plan').kind === 'no-setting');
}

console.log('  --- an unchanged grid sends nothing ---');
t('no edits, no changed cells', G.changedCells(addons, PLANS, NONE).length === 0);
{
  let edits = G.setCell(fax, PRO, NONE, { state: 'NOT_AVAILABLE' });
  edits = G.setCell(fax, PRO, edits, { state: 'INCLUDED' });
  t('a cell changed and changed back is not a change', G.changedCells(addons, PLANS, edits).length === 0 && Object.keys(edits).length === 0);
  const typed = G.setCell(fax, SELL, NONE, { ownPrice: '7.50' });
  t('the stored price typed again is not a change', G.changedCells(addons, PLANS, typed).length === 0);
  const again = G.setCell(fax, STARTER, NONE, { state: 'ADD_ON' });
  t('choosing Add-on where nothing is stored is not a change', G.changedCells(addons, PLANS, again).length === 0);
  const keep = G.setCell(fax, SUPPORT, NONE, { state: 'ADD_ON' });
  t('nor where "Add-on" is what is stored', G.changedCells(addons, PLANS, keep).length === 0);
}

console.log('  --- the changed-cells diff ---');
{
  let edits = G.setCell(fax, STARTER, NONE, { state: 'INCLUDED' });
  edits = G.setCell(copilot, SELL, edits, { ownPrice: '8' });
  edits = G.setCell(fax, SELL, edits, { state: 'NOT_AVAILABLE' });
  const changed = G.changedCells(addons, PLANS, edits);
  t('exactly the cells that were changed', changed.length === 3);
  t('add-on by add-on, then plan by plan', changed.map((c) => `${c.addonUuid}/${c.planUuid}`).join(' ') === `addon-fax/${STARTER} addon-fax/${SELL} addon-copilot/${SELL}`);
  t('each carries its ids exactly', changed[0].planUuid === STARTER && changed[2].addonUuid === 'addon-copilot');
  t('a changed cell shows what it will be', G.cellView(fax, STARTER, edits).text === 'Included' && G.cellView(copilot, SELL, edits).text === '$8.00');
  t('and what it is changing from', G.storedView(fax, STARTER).kind === 'no-setting' && G.changeWords(fax, STARTER, edits) === 'no setting ($9.00 a number a month) → Included');
  t('the change is said in words', G.changeWords(fax, SELL, edits) === 'own price $7.50 → Not sold');
  t('a change for a plan that is filtered out of view is still a change', G.changedCells(addons, [PRO], edits).length === 3);
  t('reverting one cell leaves the others', G.changedCells(addons, PLANS, G.revertCell(fax, STARTER, edits)).length === 2);
  const toDefault = G.setCell(fax, PRO, NONE, { state: 'ADD_ON' });
  t('Included -> Add-on with no own price will be "no setting"', G.cellView(fax, PRO, toDefault).kind === 'no-setting' && G.changedCells(addons, PLANS, toDefault).length === 1);
  t('moving to another choice drops an own price', G.setCell(fax, SELL, NONE, { state: 'INCLUDED' })[G.cellKey('addon-fax', SELL)].ownPrice === '');
}

console.log('  --- one changed cell is one request, and nothing else in it changes ---');
{
  const value = { state: 'INCLUDED', ownPrice: '' };
  const save = G.cellSave(fax, STARTER, value, fax.stored);
  t('it can be sent', save.ok === true);
  t('the per-plan settings are the stored ones plus this one', same(save.payload.plan_overrides, [...STORED_FAX, { plan_uuid: STARTER, state: 'INCLUDED', override_price: null }]));
  t('a non-GUID plan id is in the body exactly as the server gave it', save.payload.plan_overrides[3].plan_uuid === STARTER && save.payload.plan_overrides[0].plan_uuid === PRO);
  t('the add-on itself goes back as it is stored', save.payload.uuid === 'addon-fax' && save.payload.addon_key === 'fax' && save.payload.name === 'Fax line' && save.payload.price === 9 && save.payload.setup_fee === 5 && save.payload.per === 'number' && save.payload.max_qty === 20 && save.payload.sort_order === 1 && save.payload.status === 'A' && save.payload.purchasable === true && save.payload.entitlement_key === 'messages.access.FAX_LINE');
  t('with its grants', same(save.payload.grants, { fax_included_pages: 50 }));
  t('a deactivated add-on stays deactivated', G.cellSave(retired, PRO, value, retired.stored).payload.status === 'D');
  const replace = G.cellSave(fax, PRO, { state: 'NOT_AVAILABLE', ownPrice: '' }, fax.stored);
  t('changing a stored setting changes that one, in its place', same(replace.payload.plan_overrides, [{ plan_uuid: PRO, state: 'NOT_AVAILABLE', override_price: null }, STORED_FAX[1], STORED_FAX[2]]));
  const remove = G.cellSave(fax, PRO, { state: 'ADD_ON', ownPrice: '' }, fax.stored);
  t('back to Add-on with no own price takes the setting out, and only that one', same(remove.payload.plan_overrides, [STORED_FAX[1], STORED_FAX[2]]));
  const price = G.cellSave(copilot, PRO, { state: 'ADD_ON', ownPrice: '8.25' }, copilot.stored);
  t('an own price is sent as a number', same(price.payload.plan_overrides, [{ plan_uuid: PRO, state: 'ADD_ON', override_price: 8.25 }]));
  t('an own price that is not a price is not sent', G.cellSave(copilot, PRO, { state: 'ADD_ON', ownPrice: 'eight' }, copilot.stored).ok === false);
  const broken = G.gridAddons([{ ...COPILOT, grants: { a: 'b' } }])[0];
  t('an add-on whose stored grants cannot be read is not sent back half-read', G.cellSave(broken, PRO, value, broken.stored).reason === G.GRANTS_UNREADABLE);
}

console.log('  --- several cells of one add-on: each request starts from what the last one left ---');
{
  let edits = G.setCell(fax, STARTER, NONE, { state: 'INCLUDED' });
  edits = G.setCell(fax, SELL, edits, { state: 'NOT_AVAILABLE' });
  const [first, second] = G.changedCells(addons, PLANS, edits);
  const one = G.cellSave(fax, first.planUuid, edits[first.key], fax.stored);
  const two = G.cellSave(fax, second.planUuid, edits[second.key], one.storedAfter);
  t('the second request carries what the first one saved', two.payload.plan_overrides.some((o) => o.plan_uuid === STARTER && o.state === 'INCLUDED'));
  t('and its own change', two.payload.plan_overrides.some((o) => o.plan_uuid === SELL && o.state === 'NOT_AVAILABLE' && o.override_price === null));
  t('and everything else as stored', two.payload.plan_overrides.some((o) => o.plan_uuid === PRO && o.state === 'INCLUDED') && two.payload.plan_overrides.length === 4);
  /* The first is refused (say the server will not take that plan's id): the
     second starts from what is stored, not from the refused change. */
  const afterRefusal = G.cellSave(fax, second.planUuid, edits[second.key], fax.stored);
  t('a refused cell does not ride along in the next request', !afterRefusal.payload.plan_overrides.some((o) => o.plan_uuid === STARTER));
  t('and the next request is otherwise whole', same(afterRefusal.payload.plan_overrides, [STORED_FAX[0], { plan_uuid: SELL, state: 'NOT_AVAILABLE', override_price: null }, STORED_FAX[2]]));
}

console.log('  --- after a save: what is still a change ---');
{
  let edits = G.setCell(fax, STARTER, NONE, { state: 'INCLUDED' });
  edits = G.setCell(fax, SELL, edits, { state: 'NOT_AVAILABLE' });
  /* The server now holds the first change; the second was refused. */
  const fresh = G.gridAddons([{ ...FAX, plan_overrides: [...FAX.plan_overrides, { plan_uuid: STARTER, state: 'INCLUDED', override_price: null }] }, COPILOT, RETIRED]);
  const left = G.pruneEdits(fresh, edits);
  t('the saved cell is no longer an edit', !(G.cellKey('addon-fax', STARTER) in left));
  t('the refused one still is, as it was typed', same(left[G.cellKey('addon-fax', SELL)], { state: 'NOT_AVAILABLE', ownPrice: '' }));
  t('an edit for an add-on that has gone is dropped', Object.keys(G.pruneEdits(G.gridAddons([COPILOT]), edits)).length === 0);
}

console.log('  --- a cell that cannot be saved as typed, and one that deserves a word ---');
{
  const bad = G.setCell(copilot, PRO, NONE, { ownPrice: '-3' });
  t('a negative own price is a problem on that cell', typeof G.cellProblem(copilot, PRO, bad) === 'string' && G.cellProblem(copilot, SELL, bad) === null);
  const zero = G.setCell(copilot, PRO, NONE, { ownPrice: '0' });
  t('an own price of 0 is warned about: it is not a free add-on', /not a free add-on/.test(G.cellWarning(copilot, PRO, zero)) && G.cellProblem(copilot, PRO, zero) === null);
}

console.log('  --- keys ---');
t('a cell\'s key holds both ids, whatever they contain', same(JSON.parse(G.cellKey('a|b', 'c"d')), ['a|b', 'c"d']) && G.cellKey('a', 'b|c') !== G.cellKey('a|b', 'c'));

console.log('  --- when a change takes effect ---');
t('it is said in three short lines', Array.isArray(G.WHEN_IT_TAKES_EFFECT) && G.WHEN_IT_TAKES_EFFECT.length === 3 && G.WHEN_IT_TAKES_EFFECT.every((line) => line.length < 200));
t('at once for the pricing page and for anything bought from now on', /at once for the pricing page and for anything bought from now on/.test(G.WHEN_IT_TAKES_EFFECT[0]));
t('what is already held is charged the price on its own row, whatever is set', /goes on being charged the price on its own row at each renewal, whatever is set here/.test(G.WHEN_IT_TAKES_EFFECT[1]));
t('except Included, which costs nothing from the next renewal', /except Included, which costs it nothing from its next renewal/.test(G.WHEN_IT_TAKES_EFFECT[1]));
t('Not sold stops purchases at once and takes nothing away', /Not sold stops further purchases at once and takes nothing away from what is held/.test(G.WHEN_IT_TAKES_EFFECT[2]));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
