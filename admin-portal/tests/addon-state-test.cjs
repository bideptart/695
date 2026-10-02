/* What the back office says about an add-on, and what its form sends.
 *
 * The rows are shaped like `POST /api/admin/addon/list` answers them: the
 * columns of `addon_catalogue`, `plan_overrides` beside them, and - once the
 * admin API has it - `does_something`.
 */
const A = require('./build/addon-state.cjs');
const T = require('./build/addon-plan-table.cjs');
const G = require('./build/addon-grants.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const PLANS = ['p-basic', 'p-starter', 'p-pro', 'p-ent', 'p-support'];
/* The fax row as the server sends it: DECIMALs as text, TINYINT as 1. */
const FAX = {
  uuid: '11111111-1111-4111-8111-111111111111', addon_key: 'fax', name: 'Fax line',
  price: '9.0000', setup_fee: '5.00', per: 'number', max_qty: 20, purchasable: 1, reason: null,
  entitlement_key: 'messages.access.FAX_LINE', grants: { fax_included_pages: 50, fax_max_pages_per_fax: 30 },
  status: 'A', sort_order: 3,
  plan_overrides: [
    { uuid: 'o1', plan_uuid: 'p-pro', state: 'INCLUDED', override_price: null },
    { uuid: 'o2', plan_uuid: 'p-basic', state: 'NOT_AVAILABLE', override_price: null },
    { uuid: 'o3', plan_uuid: 'p-ent', state: 'ADD_ON', override_price: '7.5000' },
  ],
};
const row = (over = {}) => ({ ...FAX, ...over });

console.log('  --- THE GUARD: no save until the plans AND the add-on\'s own settings have loaded ---');
{
  const guard = (plans, addon) => A.saveGuard({ plans, addon });
  t('both loaded: Save is allowed', guard('ready', 'ready').allowed === true && guard('ready', 'ready').reason === null);
  t('plans still loading: Save waits, and says why', guard('loading', 'ready').allowed === false && guard('loading', 'ready').reason === A.WAIT_FOR_PLANS);
  t('the add-on\'s settings still loading: Save waits', guard('ready', 'loading').allowed === false && guard('ready', 'loading').reason === A.WAIT_FOR_ADDON);
  t('neither loaded: Save waits', guard('loading', 'loading').allowed === false);
  t('the plan list could not be read: no save over settings nobody could show', guard('failed', 'ready').allowed === false && guard('failed', 'ready').reason === A.PLANS_NOT_READ);
  t('the add-on could not be read: no save', guard('ready', 'failed').allowed === false && guard('ready', 'failed').reason === A.ADDON_NOT_READ);
  t('the add-on is gone from the list: no save', guard('ready', 'missing').allowed === false && guard('ready', 'missing').reason === A.ADDON_GONE);
  t('a NEW add-on has nothing stored to wait for, and still waits for the plans', guard('ready', 'new').allowed === true && guard('loading', 'new').allowed === false);
  t('the sentence says what would be lost', /replaces every per-plan setting/.test(A.WAIT_FOR_ADDON) && /per-plan settings/.test(A.WAIT_FOR_PLANS));
}

console.log('  --- an untouched form sends back what was loaded ---');
{
  const values = A.formFromAddon(FAX);
  const grants = G.readGrants(FAX.grants).grants;
  const payload = A.payloadFromForm(values, T.buildTable(PLANS, FAX.plan_overrides), grants, FAX);
  t('the per-plan settings are exactly the ones loaded', same(payload.plan_overrides, [
    { plan_uuid: 'p-pro', state: 'INCLUDED', override_price: null },
    { plan_uuid: 'p-basic', state: 'NOT_AVAILABLE', override_price: null },
    { plan_uuid: 'p-ent', state: 'ADD_ON', override_price: 7.5 },
  ]));
  t('the same payload when the plan list had not arrived: nothing is deleted', same(A.payloadFromForm(values, T.buildTable([], FAX.plan_overrides), grants, FAX).plan_overrides, payload.plan_overrides));
  t('it is an update of this add-on', payload.uuid === FAX.uuid && payload.addon_key === 'fax');
  t('the price is the one loaded', payload.price === 9 && payload.setup_fee === 5);
  t('the unit, the limit and the position are the ones loaded', payload.per === 'number' && payload.max_qty === 20 && payload.sort_order === 3);
  t('on sale as loaded', payload.purchasable === true && payload.status === 'A');
  t('the switch is the one loaded', payload.entitlement_key === 'messages.access.FAX_LINE');
  t('the grants are the ones loaded', same(payload.grants, { fax_included_pages: 50, fax_max_pages_per_fax: 30 }));
  t('nothing is wrong with a form nobody touched', Object.keys(A.formProblems(values)).length === 0);
  t('a price that arrives as "9.0000" is shown as the 9 it is', values.price === '9' && values.setup_fee === '5');
  t('a price with four decimals is a price', A.formFromAddon(row({ price: '0.5050' })).price === '0.505' && Object.keys(A.formProblems(A.formFromAddon(row({ price: '0.5050' })))).length === 0 && A.priceOfAddon(row({ price: '0.5050' })).text === '$0.505 a number a month');
  const off = A.payloadFromForm(A.formFromAddon(row({ status: 'D', purchasable: 0, reason: 'Sold on the Numbers page.', grants: null, entitlement_key: null })), T.buildTable(PLANS, []), null, row({ grants: null }));
  t('a deactivated, not-sold add-on with no grants and no switch goes back as that', off.status === 'D' && off.purchasable === false && off.reason === 'Sold on the Numbers page.' && off.grants === null && off.entitlement_key === null && off.plan_overrides.length === 0);
}

console.log('  --- a new add-on starts with nothing typed for it ---');
{
  const blank = A.formFromAddon(null);
  t('no price, no fee, no limit, no position, no unit', blank.price === '' && blank.setup_fee === '' && blank.max_qty === '' && blank.sort_order === '' && blank.per === '');
  const problems = A.formProblems(blank);
  t('the price has to be typed', /Price is required/.test(problems.price));
  t('the unit has to be chosen', /charged against/.test(problems.per));
  t('key and name are required', !!problems.addon_key && !!problems.name);
  const payload = A.payloadFromForm({ ...blank, addon_key: ' New-One ', name: ' New one ', price: '4', per: 'seat' }, T.buildTable(PLANS, []), null, null);
  t('it is a create: no uuid is sent', !('uuid' in payload));
  t('the key is trimmed and lower-cased, the name trimmed', payload.addon_key === 'new-one' && payload.name === 'New one');
  t('no per-plan setting is sent for a table nobody touched', payload.plan_overrides.length === 0);
}

console.log('  --- the server\'s own rules, said before the round trip ---');
{
  const problems = (over) => A.formProblems({ ...A.formFromAddon(FAX), ...over });
  t('a key with capitals or spaces', !!problems({ addon_key: 'Fax Line' }).addon_key);
  t('a key that ends with a hyphen', !!problems({ addon_key: 'fax-' }).addon_key);
  t('a negative price', !!problems({ price: '-1' }).price);
  t('a price with five decimals', !!problems({ price: '1.00005' }).price && !problems({ price: '1.0005' }).price);
  t('a one-off fee with three decimals', !!problems({ setup_fee: '1.005' }).setup_fee);
  t('a price of 0 is allowed by the server and by the form', !problems({ price: '0' }).price);
  t('a unit that is not one of the six', !!problems({ per: 'minute' }).per);
  t('a limit that is not a whole number', !!problems({ max_qty: '2.5' }).max_qty);
  t('a limit above 100000', !!problems({ max_qty: '100001' }).max_qty);
  t('not sold here needs a reason', !!problems({ purchasable: false, reason: ' ' }).reason && !problems({ purchasable: false, reason: 'Bought on the Numbers page.' }).reason);
  t('a position above 999', !!problems({ sort_order: '1000' }).sort_order && !problems({ sort_order: '999' }).sort_order);
  t('a position that is not a whole number', !!problems({ sort_order: '1.5' }).sort_order);
  t('sort_order is sent as typed', A.payloadFromForm({ ...A.formFromAddon(FAX), sort_order: '12' }, T.buildTable(PLANS, []), null, FAX).sort_order === 12);
}

console.log('  --- on sale, in words ---');
t('active and purchasable is On sale', A.saleOf(FAX).onSale && A.saleOf(FAX).label === 'On sale');
t('deactivated', A.saleOf(row({ status: 'D' })).label === 'Deactivated' && /keep it/.test(A.saleOf(row({ status: 'D' })).why));
t('not sold here gives the server\'s own reason', A.saleOf(row({ purchasable: 0, reason: 'Bought on the Numbers page.' })).why === 'Bought on the Numbers page.');
t('deactivated wins over not sold', A.saleOf(row({ status: 'D', purchasable: 0 })).label === 'Deactivated');

console.log('  --- the price, or words ---');
t('a price with its unit', A.priceOfAddon(FAX).text === '$9.00 a number a month' && A.priceOfAddon(FAX).fee === 'plus $5.00 once');
t('no one-off fee is not "$0.00 once"', A.priceOfAddon(row({ setup_fee: '0.00' })).fee === null);
t('a price of 0 is "not set", as the tenant portal reads it', A.priceOfAddon(row({ price: '0.00' })).text === 'not set' && A.priceOfAddon(row({ price: '0.00' })).set === false);
t('a missing price is "not set"', A.priceOfAddon(row({ price: null })).text === 'not set');

console.log('  --- on how many plans ---');
{
  const counts = A.planCountsOf(FAX, PLANS);
  t('included, own price, not sold, and the rest at its own price', counts.included === 1 && counts.ownPrice === 1 && counts.notSold === 1 && counts.atAddonPrice === 2);
  t('in one line', counts.text === '1 included, 1 own price, 2 at its own price, 1 not sold');
  const early = A.planCountsOf(FAX, null);
  t('before the plan list is known, no number of plans is invented', early.atAddonPrice === null && early.text === '1 included, 1 own price, 1 not sold; every other plan at its own price');
  t('no settings and no plan list', A.planCountsOf(row({ plan_overrides: [] }), null).text === 'Every plan, at its own price');
  t('a setting for a plan that is no longer in the list is not counted as a plan', A.planCountsOf(row({ plan_overrides: [{ plan_uuid: 'p-gone', state: 'INCLUDED' }] }), PLANS).included === 0);
  t('an "Add-on" row with no own price is at its own price, not an own price', A.planCountsOf(row({ plan_overrides: [{ plan_uuid: 'p-pro', state: 'ADD_ON', override_price: null }] }), PLANS).ownPrice === 0);
}

console.log('  --- can be bought and does nothing ---');
{
  const nothing = A.effectOf(row({ does_something: false }));
  t('the server says it does nothing, and it is on sale: a warning', nothing.kind === 'nothing' && nothing.warning === 'Can be bought and does nothing' && /charged and gets nothing/.test(nothing.note));
  const offSale = A.effectOf(row({ does_something: false, purchasable: 0 }));
  t('it does nothing and is not purchasable: said, without the warning', offSale.kind === 'nothing' && offSale.warning === null && /not sold from the Add-ons page/.test(offSale.note));
  const deactivated = A.effectOf(row({ does_something: false, purchasable: 1, status: 'D' }));
  t('the warning is for exactly "does nothing AND purchasable" - a deactivated one too', deactivated.warning === 'Can be bought and does nothing' && /deactivated now/.test(deactivated.note));
  t('purchasable as true, 1 or "1" all count; 0, false and absent do not', ['1', 1, true].every((p) => A.effectOf(row({ does_something: false, purchasable: p })).warning !== null) && [0, false, undefined, null].every((p) => A.effectOf(row({ does_something: false, purchasable: p })).warning === null));
  t('the server says it does something: no warning', A.effectOf(row({ does_something: true })).warning === null);
  const unsaid = A.effectOf(FAX);
  t('a server that does not say is not taken to have said either', unsaid.kind === 'unsaid' && unsaid.warning === null && unsaid.note === null);
  t('only a real false counts', A.effectOf(row({ does_something: 0 })).kind === 'unsaid' && A.effectOf(row({ does_something: null })).kind === 'unsaid');
}

console.log('  --- "none" and "no limit" are not shown as 0 ---');
{
  const zero = A.formFromAddon(row({ setup_fee: '0.00', max_qty: 0 }));
  t('no one-off fee is an empty box, not 0', zero.setup_fee === '');
  t('no limit is an empty box, not 0', zero.max_qty === '');
  const back = A.payloadFromForm(zero, T.buildTable(PLANS, []), null, row({ setup_fee: '0.00', max_qty: 0 }));
  t('and both go back as the 0 that was stored', back.setup_fee === 0 && back.max_qty === 0);
  t('a position of 0 is a position, and is shown', A.formFromAddon(row({ sort_order: 0 })).sort_order === '0');
}

console.log('  --- activate and deactivate say what they will do first ---');
{
  const off = A.addonStatusNotice(FAX, 'D');
  const text = (notice, about) => notice.lines.find((l) => l.about === about).text;
  t('deactivate names the add-on', off.title === 'Deactivate "Fax line"?' && off.confirm === 'Deactivate');
  t('it leaves the Add-ons page and cannot be bought', /disappears from it, and nobody can buy it/.test(text(off, "Every company's Add-ons page")));
  t('companies that hold it keep it and go on being charged', /keep it, and go on being charged for it at each renewal/.test(text(off, 'Companies that hold it')));
  t('its settings are kept', /are kept/.test(text(off, 'Its settings')));
  const on = A.addonStatusNotice(row({ status: 'D' }), 'A');
  t('activate: it appears within a minute, as its per-plan settings say', on.confirm === 'Activate' && /within a minute/.test(text(on, "Every company's Add-ons page")) && /per-plan settings/.test(text(on, "Every company's Add-ons page")));
  const onNotSold = A.addonStatusNotice(row({ status: 'D', purchasable: 0, reason: 'Bought on the Numbers page.' }), 'A');
  t('one that is not sold here says so, with its reason', /is not sold from it: Bought on the Numbers page\./.test(text(onNotSold, "Every company's Add-ons page")));
}

console.log('  --- the fax add-on ---');
t('is told by its key', A.isFaxAddon('fax') && A.isFaxAddon(' FAX ') && !A.isFaxAddon('fax-pro'));

console.log('  --- leaving the form with something changed ---');
{
  const opened = A.formFromAddon({ addon_key: 'fax', name: 'Fax line', price: '9.0000', setup_fee: '5.00', per: 'number', max_qty: 20, purchasable: 1, status: 'A', sort_order: 1 });
  t('a form nobody touched has nothing changed', A.changedFields(opened, { ...opened }).length === 0 && A.addonFormLeaveQuestion({ fields: 0, plans: false, grants: false }, false) === null);
  t('a changed box is named', A.changedFields(opened, { ...opened, name: 'Fax' }).join(',') === 'name' && A.changedFields(opened, { ...opened, price: '10', purchasable: false }).join(',') === 'price,purchasable');
  t('put back as it was, it is not changed', A.changedFields(opened, { ...opened, name: 'Fax line' }).length === 0);
  t('the question says what would be lost', A.addonFormLeaveQuestion({ fields: 1, plans: false, grants: false }, false) === 'Changes to this add-on are not saved (its details). Leave without saving?');
  t('all three parts', A.addonFormLeaveQuestion({ fields: 2, plans: true, grants: true }, false) === 'Changes to this add-on are not saved (its details, its per-plan settings and what it grants). Leave without saving?');
  t('a per-plan setting alone', A.addonFormLeaveQuestion({ fields: 0, plans: true, grants: false }, false) === 'Changes to this add-on are not saved (its per-plan settings). Leave without saving?');
  t('a new add-on that is being typed', A.addonFormLeaveQuestion({ fields: 1, plans: false, grants: false }, true) === 'This new add-on is not saved. Leave without saving?');
  t('a new add-on nobody typed anything into asks nothing', A.addonFormLeaveQuestion({ fields: 0, plans: false, grants: false }, true) === null);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
