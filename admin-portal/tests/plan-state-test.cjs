/* What every screen says about a plan: one module, one set of words.
 *
 * The rows are shaped like the ones `POST /api/admin/plan/list` answers with
 * (the columns of `plans`), with and without the fields the admin API adds
 * (docs/BACK-OFFICE-PLANS.md). The same row must read the same on the Plans
 * list, in the picker and on the Pricing page view - and where the server
 * says less, the screen has to say less, not make something up.
 */
const S = require('./build/plan-state.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const cost = (monthly, yearly, extra = {}) => [
  { type: 'MONTHLY', original_price: monthly, discount_price: 0, discount: 0, discount_enabled: false, ...(extra.MONTHLY || {}) },
  { type: 'QUARTERLY', original_price: monthly === null ? null : monthly * 3, discount_price: 0, discount: 0, discount_enabled: false },
  { type: 'SIX_MONTH', original_price: monthly === null ? null : monthly * 6, discount_price: 0, discount: 0, discount_enabled: false },
  { type: 'YEARLY', original_price: yearly, discount_price: 0, discount: 0, discount_enabled: false, ...(extra.YEARLY || {}) },
];
const plan = (over = {}) => ({
  uuid: 'p-starter', plan_name: 'Business phone Starter', tier: 'Starter', tier_rank: 1, sort_order: 0,
  product_line: 'BUSINESS', billing_model: 'PER_SEAT', status: 'A', show_on_pricing: 1,
  licenses: 50, min_seats: 1, cost: cost(18, 216), fax_rate_card_uuid: 'rc-fax', is_default: 0,
  ...over,
});

console.log('  --- Active or Deactivated ---');
t('status A is Active', S.planState(plan()).statusLabel === 'Active');
t('status D is Deactivated', S.planState(plan({ status: 'D' })).statusLabel === 'Deactivated');
t('a row with no status is not a deactivated one', S.planState(plan({ status: undefined })).active === true);
t('the word is never "Inactive"', !/inactive/i.test(S.planState(plan({ status: 'D' })).statusLabel));

console.log('  --- the product line, in the tenant portal\'s words ---');
const label = (line) => S.planState(plan({ product_line: line })).line.label;
t('BUSINESS is Business phone', label('BUSINESS') === 'Business phone');
t('CX is Support', label('CX') === 'Support');
t('SUPPORT is Contact centre - not the same line as CX', label('SUPPORT') === 'Contact centre');
t('SELL is Sell', label('SELL') === 'Sell');
t('AI is AI agents', label('AI') === 'AI agents');
t('five lines are known, and CX is one of them', S.PRODUCT_LINES.length === 5 && S.PRODUCT_LINES.some((l) => l.key === 'CX'));
t('a row with no line is on the column\'s default, Business phone', S.lineOf({}).key === 'BUSINESS');
t('a line nobody knows is shown as it came, not renamed', S.lineOf({ product_line: 'RETAIL' }).label === 'Unknown line (RETAIL)' && S.lineOf({ product_line: 'RETAIL' }).known === false);
t('lower case is read', S.lineOf({ product_line: 'cx' }).key === 'CX');

console.log('  --- one vocabulary for the whole back office: the tenant portal\'s ---');
t('a line in words, for one field of a record', S.productLineWords('SELL') === 'Sell' && S.productLineWords('AI') === 'AI agents' && S.productLineWords('cx') === 'Support' && S.productLineWords('SUPPORT') === 'Contact centre' && S.productLineWords('BUSINESS') === 'Business phone');
t('it is not "Sales dialer" and not "AI agent"', !S.PRODUCT_LINES.some((l) => l.label === 'Sales dialer' || l.label === 'AI agent'));
t('a line nobody has a name for is printed as it was sent, and no value is no words', S.productLineWords('RETAIL') === 'RETAIL' && S.productLineWords(null) === null && S.productLineWords('') === null);
t('twelve months is Annual, not Yearly', S.cycleWords(12) === 'Annual' && S.cycleOf(12).label === 'Annual');
t('one month is Monthly', S.cycleWords(1) === 'Monthly' && S.cycleWords('1') === 'Monthly');
t('three and six months as the portal says them', S.cycleWords(3) === 'Every 3 months' && S.cycleWords(6) === 'Every 6 months');
t('another length is said as it is', S.cycleWords(24) === 'Every 24 months');
t('no length, zero, or a part of a month is no cycle', S.cycleWords(null) === null && S.cycleWords(0) === null && S.cycleWords(1.5) === null && S.cycleWords('') === null);

console.log('  --- what the public portal does with a line, in words ---');
t('Contact centre: the public portal never shows the line', /never shows a plan on this line/.test(S.lineOf({ product_line: 'SUPPORT' }).publicNote));
t('AI agents: the public portal never prints a price', /never prints a price/.test(S.lineOf({ product_line: 'AI' }).publicNote));
t('the other three lines carry no such note', ['BUSINESS', 'SELL', 'CX'].every((k) => S.lineOf({ product_line: k }).publicNote === null));
t('the note is not the pricing-page field: a Contact centre plan the server shows still reads as shown',
  S.planState(plan({ product_line: 'SUPPORT', on_pricing_page: { shown: true, reason: null } })).pricing.shown === true);

console.log('  --- on the pricing page: the server\'s word when it gives one ---');
{
  const shown = S.planState(plan({ on_pricing_page: { shown: true, reason: null } })).pricing;
  t('shown', shown.shown && shown.label === 'On the pricing page' && shown.source === 'server' && shown.why === null && shown.note === null);
  const why = (reason) => S.planState(plan({ on_pricing_page: { shown: false, reason } })).pricing;
  t('not shown: deactivated', why('deactivated').label === 'Not shown' && why('deactivated').why === 'the plan is deactivated');
  t('not shown: hidden', why('hidden').why === '"Show on the pricing page" is off');
  t('not shown: no price', why('no price').reason === 'no price' && /no price/.test(why('no price').why));
  const letsTalk = S.planState(plan({ on_pricing_page: { shown: true, reason: 'no price' } })).pricing;
  t('shown WITH "no price": it is on the page, and its card says "Let\'s talk"', letsTalk.shown === true && letsTalk.label === 'On the pricing page' && letsTalk.reason === 'no price' && /Let's talk/.test(letsTalk.shownNote) && letsTalk.why === null);
  t('a plan that is simply shown carries no such note', shown.shownNote === null && shown.reason === null);
  t('it is still found by "on the pricing page"', S.matchesFilters(S.planState(plan({ on_pricing_page: { shown: true, reason: 'no price' } })), { ...S.NO_FILTERS, pricing: 'shown' }));
  t('a reason this file does not know is given as the server wrote it', why('legal hold').why === 'legal hold' && why('legal hold').reason === null);
  t('not shown with no reason says no reason', why(null).why === null && why(null).shown === false);
  t('the server is believed over the row: an active, visible plan the server does not show is not shown',
    S.planState(plan({ status: 'A', show_on_pricing: 1, on_pricing_page: { shown: false, reason: 'no price' } })).pricing.shown === false);
}

console.log('  --- on the pricing page: worked out here when the server does not say, and marked as such ---');
{
  const derived = S.planState(plan()).pricing;
  t('active and visible is shown', derived.shown === true);
  t('it says it was derived', derived.source === 'derived' && /server did not say/.test(derived.note));
  t('and that a plan with no price is not caught this way', /no price is not caught/.test(derived.note));
  t('deactivated is not shown, because deactivated', S.planState(plan({ status: 'D' })).pricing.reason === 'deactivated');
  t('hidden is not shown, because hidden', S.planState(plan({ show_on_pricing: 0 })).pricing.reason === 'hidden');
  t('deactivated wins over hidden', S.planState(plan({ status: 'D', show_on_pricing: 0 })).pricing.reason === 'deactivated');
  t('a row with no show_on_pricing is shown, as the public list treats it', S.planState(plan({ show_on_pricing: undefined })).pricing.shown === true);
  t('a malformed on_pricing_page is not believed', S.planState(plan({ on_pricing_page: { shown: 'yes' } })).pricing.source === 'derived');
  t('derived never claims "no price"', S.planState(plan({ cost: cost(null, null) })).pricing.reason === null);
}

console.log('  --- prices: the figure charged, or words ---');
{
  const s = S.planState(plan());
  t('monthly is the row\'s', s.monthly.kind === 'price' && s.monthly.amount === 18 && s.monthly.text === '$18.00');
  t('annual is the row\'s', s.annual.kind === 'price' && s.annual.amount === 216 && s.annual.text === '$216.00');
  const unset = S.planState(plan({ cost: cost(null, null) }));
  t('no monthly price reads "not set"', unset.monthly.kind === 'not-set' && unset.monthly.text === 'not set');
  t('no annual price reads "not set"', unset.annual.text === 'not set');
  t('and never as 0', !/0/.test(unset.monthly.text + unset.annual.text));
  t('a plan with no cost rows at all reads "not set"', S.planState(plan({ cost: null })).monthly.text === 'not set' && S.planState(plan({ cost: undefined })).annual.text === 'not set');
  t('a real 0 by the month is Free, not "not set"', S.planState(plan({ cost: cost(0, 0) })).monthly.kind === 'free');
  t('a year at 0 beside a paid month is not set', S.planState(plan({ cost: cost(18, 0) })).annual.kind === 'not-set');
  const discounted = S.planState(plan({ cost: cost(20, 240, { MONTHLY: { discount_enabled: true, discount_price: 15 }, YEARLY: { discount_enabled: true, discount_price: 162 } }) }));
  t('a discount switched on is the price charged, as the till takes it', discounted.monthly.amount === 15 && discounted.monthly.list === 20);
  t('and on the year', discounted.annual.amount === 162 && discounted.annual.list === 240);
  t('a discount switched off is ignored', S.planState(plan({ cost: cost(20, 240, { MONTHLY: { discount_enabled: false, discount_price: 15 } }) })).monthly.amount === 20);
  t('a discount of 0 is not a price of 0', S.planState(plan({ cost: cost(20, 240, { MONTHLY: { discount_enabled: true, discount_price: 0 } }) })).monthly.amount === 20);
  t('cost stored as text is read', S.planState(plan({ cost: JSON.stringify(cost(18, 216)) })).monthly.amount === 18);
  t('prices sent as strings are read', S.planState(plan({ cost: cost('18.50', '222.00') })).monthly.text === '$18.50');
  const quote = S.planState(plan({ billing_model: 'QUOTE', cost: cost(99, 999) }));
  t('a quoted plan prints no figure, whatever its rows still hold', quote.monthly.kind === 'quote' && quote.annual.kind === 'quote' && !/\d/.test(quote.monthly.text));
  const pool = S.planState(plan({ billing_model: 'POOL', cost: cost(400, 4800) }));
  t('a pool is priced by the month', pool.monthly.amount === 400 && pool.annual.kind === 'not-offered');
  t('thousands are separated', S.money(1234.5) === '$1,234.50');
  t('a price is not rounded to something it is not: up to four decimals are printed', S.money(0.505) === '$0.505' && S.money(9) === '$9.00' && S.money(7.5) === '$7.50' && S.money(1.23456) === '$1.2346');
  t('a price for the company\'s cycle: quarterly', S.priceForCycle(plan(), 3).amount === 54);
  t('a cycle the plan has no row for is not set', S.priceForCycle(plan({ cost: [{ type: 'MONTHLY', original_price: 18 }] }), 12).kind === 'not-set');
  t('a cycle that is not one is not set', S.priceForCycle(plan(), 5).kind === 'not-set');
}

console.log('  --- every cycle\'s prices, for the prices dialog ---');
{
  const cycles = S.cyclePricesOf(plan({ cost: cost(20, 240, { YEARLY: { discount_enabled: true, discount_price: 162 } }) }));
  t('four cycles, in order, in the tenant portal\'s words', cycles.map((c) => c.label).join(',') === 'Monthly,Every 3 months,Every 6 months,Annual');
  t('the list price of each', cycles.map((c) => c.list).join(',') === '20,60,120,240');
  t('a discount only where one is switched on', cycles[0].discounted === null && cycles[3].discounted === 162 && cycles[3].charged.amount === 162);
  const bare = S.cyclePricesOf(plan({ cost: [{ type: 'MONTHLY', original_price: 20 }] }));
  t('a cycle with no row has no figure, and is "not set"', bare[1].list === null && bare[1].charged.text === 'not set');
  t('and its list price is printed as "not set"', bare[1].listText === 'not set' && bare[0].listText === '$20.00');
  /* The live plans carry a row of 0 for the cycles nobody priced. */
  const zeros = S.cyclePricesOf(plan({ cost: [{ type: 'MONTHLY', original_price: 18 }, { type: 'QUARTERLY', original_price: 0 }, { type: 'SIX_MONTH', original_price: '0.00' }, { type: 'YEARLY', original_price: 216 }] }));
  t('a row that holds 0 for a cycle nobody priced is "not set" - in the list price as in what is charged', zeros[1].list === null && zeros[1].listText === 'not set' && zeros[1].charged.text === 'not set' && zeros[2].listText === 'not set' && zeros[2].charged.text === 'not set');
  t('never $0.00', !zeros.some((c) => /\$0\.00/.test(c.listText + c.charged.text)));
  t('the cycles that are priced keep their figures', zeros[0].listText === '$18.00' && zeros[3].listText === '$216.00');
  const free = S.cyclePricesOf(plan({ cost: cost(0, 0) }));
  t('a free plan reads Free in both columns, not $0.00 and not "not set"', free.every((c) => c.listText === 'Free' && c.charged.text === 'Free' && c.list === null));
  const quoted = S.cyclePricesOf(plan({ billing_model: 'QUOTE', cost: cost(0, 0) }));
  t('a quoted plan with empty rows has no list price', quoted.every((c) => c.listText === 'not set' && c.charged.text === 'Quoted'));
}

console.log('  --- a plan\'s add-ons, in one short line for a list ---');
{
  let n = 0;
  const sold = (state, extra) => ({ id: `addon-${(n += 1)}`, name: 'X', per: 'seat', state, price: 5, setup_fee: 0, purchasable: state !== 'NOT_AVAILABLE', reason: null, override: null, override_price: null, ...extra });
  const summary = S.planState(plan({ addons: [sold('INCLUDED'), sold('ADD_ON', { override: 'ADD_ON', override_price: 4 }), sold('ADD_ON'), sold('ADD_ON'), sold('NOT_AVAILABLE')] })).addons;
  t('the long line says at which price each is sold', summary.text === "1 included, 1 own price, 2 at the add-on's price, 1 not sold");
  t('the short line counts what is sold, at whichever price', summary.short === '1 included · 3 sold · 1 not sold');
  t('nothing on sale says so', S.planState(plan({ addons: [] })).addons.short === 'No add-on is on sale');
  t('add-ons the server could not read say so, shortly', S.planState(plan({ addons: null })).addons.short === 'Add-ons could not be read' && S.planState(plan({ addons: null })).addons.status === 'unread');
  t('and a server that sends none has nothing to say', S.planState(plan({})).addons.short === '' && S.planState(plan({})).addons.status === 'absent');
}

console.log('  --- seats ---');
t('a ceiling', S.planState(plan()).seats.text === 'Up to 50' && S.planState(plan()).seats.cap === 50);
t('a minimum above 1 is said', S.planState(plan({ min_seats: 5 })).seats.text === 'Up to 50, at least 5');
t('0 is the form\'s Unlimited', S.planState(plan({ licenses: 0 })).seats.text === 'Unlimited');
t('null is "not set", not Unlimited and not 0', S.planState(plan({ licenses: null })).seats.text === 'not set');
t('a pool does not count seats', S.planState(plan({ billing_model: 'POOL' })).seats.text === 'Not counted');

console.log('  --- companies on the plan: only when the server sends them ---');
{
  const absent = S.planState(plan()).companies;
  t('no field: nothing is claimed', absent.sent === false && absent.text === '' && absent.total === null);
  const some = S.planState(plan({ companies_count: 12, companies_active_count: 9 })).companies;
  t('a count', some.sent && some.total === 12 && some.active === 9 && some.text === '12 companies, 9 active');
  t('one', S.planState(plan({ companies_count: 1, companies_active_count: 1 })).companies.text === '1 company, 1 active');
  t('a real zero is "No company"', S.planState(plan({ companies_count: 0, companies_active_count: 0 })).companies.text === 'No company');
  t('null is "not known", not 0', S.planState(plan({ companies_count: null })).companies.text === 'not known' && S.planState(plan({ companies_count: null })).companies.total === null);
}

console.log('  --- fax rate card ---');
t('has one', S.planState(plan()).hasFaxRates && S.planState(plan()).faxLabel === 'Fax rate card');
t('has none', !S.planState(plan({ fax_rate_card_uuid: null })).hasFaxRates && S.planState(plan({ fax_rate_card_uuid: '' })).faxLabel === 'No fax rate card');

console.log('  --- add-ons, in one line ---');
const addon = (id, state, over = {}) => ({ id, name: id.toUpperCase(), per: 'seat', state, price: 10, setup_fee: 0, purchasable: true, reason: null, override: null, override_price: null, ...over });
{
  const none = S.planState(plan()).addons;
  t('no field: the line is left out', none.status === 'absent' && none.text === '');
  t('null: the server could not read them, and that is said', S.planState(plan({ addons: null })).addons.status === 'unread' && /could not read/.test(S.planState(plan({ addons: null })).addons.text));
  t('an empty list is "no add-on is on sale"', S.planState(plan({ addons: [] })).addons.text === 'No add-on is on sale');
  const mixed = S.planState(plan({ addons: [
    addon('fax', 'INCLUDED', { override: 'INCLUDED', price: 0 }),
    addon('copilot', 'INCLUDED', { override: 'INCLUDED', price: 0 }),
    addon('intl', 'ADD_ON', { override: 'ADD_ON', override_price: 15, price: 15 }),
    addon('spam', 'NOT_AVAILABLE', { override: 'NOT_AVAILABLE' }),
  ] })).addons;
  t('"2 included, 1 own price, 1 not sold"', mixed.text === '2 included, 1 own price, 1 not sold');
  const plain = S.planState(plan({ addons: [addon('a', 'ADD_ON'), addon('b', 'ADD_ON', { override: 'ADD_ON' })] })).addons;
  t('no setting, and "Add-on" with no own price, are both at the add-on\'s price', plain.cataloguePrice === 2 && plain.text === "2 at the add-on's price");
  t('an entry with no id, or a state nobody knows, is left out', S.planState(plan({ addons: [{ name: 'x', state: 'ADD_ON' }, { id: 'y', name: 'Y', state: 'MAYBE' }] })).addons.cells.length === 0);
}

console.log('  --- one add-on\'s cell, in the tenant portal\'s words ---');
{
  const cell = (entry) => S.planAddonCell(S.readPlanAddons({ addons: [entry] })[0]);
  t('Included', cell(addon('fax', 'INCLUDED', { price: 0 })).text === 'Included');
  t('a price, with its unit', cell(addon('fax', 'ADD_ON', { per: 'number', price: 9 })).text === '$9.00 a number a month');
  t('and its one-off fee', cell(addon('fax', 'ADD_ON', { per: 'number', price: 9, setup_fee: 5 })).fee === 'plus $5.00 once');
  t('no fee is not "$0.00 once"', cell(addon('fax', 'ADD_ON')).fee === null);
  t('a price of 0 on something sold is "Price not set", not free', cell(addon('fax', 'ADD_ON', { price: 0 })).text === 'Price not set');
  t('a null price is "Price not set"', cell(addon('fax', 'ADD_ON', { price: null })).text === 'Price not set');
  t('not sold never prints the catalogue price it carries', cell(addon('fax', 'NOT_AVAILABLE', { price: 9 })).text === 'Not sold on this plan');
  t('not sold from the Add-ons page is "Sold separately"', cell(addon('toll-free', 'ADD_ON', { purchasable: false, price: 12 })).text === 'Sold separately');
  t('no stored setting is told apart from "set to Add-on"', /No setting for this plan/.test(cell(addon('a', 'ADD_ON', { override: null })).setting) && /Set to Add-on/.test(cell(addon('a', 'ADD_ON', { override: 'ADD_ON' })).setting));
  t('an own price is named', /own price of \$15\.00/.test(cell(addon('a', 'ADD_ON', { override: 'ADD_ON', override_price: 15, price: 15 })).setting));
  const publicCell = { id: 'a', name: 'A', per: 'seat', state: 'ADD_ON', price: 10, setup_fee: 0, purchasable: true, reason: null };
  t('a row that does not say what is stored claims nothing about it', cell(publicCell).setting === null);
}

console.log('  --- filters ---');
{
  const rows = [
    plan({ uuid: '1', plan_name: 'Starter' }),
    plan({ uuid: '2', plan_name: 'Old plan', status: 'D' }),
    plan({ uuid: '3', plan_name: 'Hidden plan', show_on_pricing: 0 }),
    plan({ uuid: '4', plan_name: 'Support Essentials', tier: 'Essentials', product_line: 'CX', fax_rate_card_uuid: null }),
  ].map(S.planState);
  const ids = (filters) => rows.filter((p) => S.matchesFilters(p, { ...S.NO_FILTERS, ...filters })).map((p) => p.uuid).join(',');
  t('no filter is everything', ids({}) === '1,2,3,4');
  t('active', ids({ status: 'active' }) === '1,3,4');
  t('deactivated', ids({ status: 'deactivated' }) === '2');
  t('on the pricing page', ids({ pricing: 'shown' }) === '1,4');
  t('not shown', ids({ pricing: 'not-shown' }) === '2,3');
  t('by line', ids({ line: 'CX' }) === '4');
  t('without a fax rate card', ids({ fax: 'without' }) === '4');
  t('with one', ids({ fax: 'with' }) === '1,2,3');
  t('search by name', ids({ search: 'hidden' }) === '3');
  t('search by line name', ids({ search: 'support' }) === '4');
  t('search by rung', ids({ search: 'essent' }) === '4');
  t('filters combine', ids({ status: 'active', pricing: 'not-shown' }) === '3');
  t('whether any filter is set', S.filtersAreSet(S.NO_FILTERS) === false && S.filtersAreSet({ ...S.NO_FILTERS, fax: 'with' }) === true);
  const totals = S.totalsOf(rows);
  t('totals', totals.all === 4 && totals.active === 3 && totals.deactivated === 1 && totals.shown === 2);
}

console.log('  --- the Pricing page view: the public page\'s own order ---');
{
  const rows = [
    plan({ uuid: 'b3', plan_name: 'Business Pro', tier: 'Professional', tier_rank: 3 }),
    plan({ uuid: 'b1', plan_name: 'Business Basic', tier: 'Basic', tier_rank: 1, cost: cost(0, 0) }),
    plan({ uuid: 'b2', plan_name: 'Business Starter', tier: 'Starter', tier_rank: 2 }),
    plan({ uuid: 'bx', plan_name: 'Business Retired', tier_rank: 2, status: 'D' }),
    plan({ uuid: 'bh', plan_name: 'Business Hidden', tier_rank: 4, show_on_pricing: 0 }),
    plan({ uuid: 'a1', plan_name: 'AI Essentials', product_line: 'AI', tier_rank: 1 }),
    plan({ uuid: 's1', plan_name: 'Sell Essentials', product_line: 'SELL', tier_rank: 1 }),
    plan({ uuid: 'c1', plan_name: 'Support Essentials', product_line: 'CX', tier_rank: 1 }),
    plan({ uuid: 'k1', plan_name: 'Contact centre Essentials', product_line: 'SUPPORT', tier_rank: 1 }),
  ].map(S.planState);
  const layout = S.pricingPageLayout(rows);
  t('lines in the tenant portal\'s order', layout.map((l) => l.line.key).join(',') === 'BUSINESS,SELL,CX,SUPPORT,AI');
  const business = layout[0];
  t('shown plans in rung order', business.shown.map((p) => p.uuid).join(',') === 'b1,b2,b3');
  t('hidden and deactivated ones are listed underneath, as such', business.notShown.map((p) => p.uuid).join(',') === 'bh,bx');
  t('and each says why', business.notShown.map((p) => p.pricing.reason).join(',') === 'hidden,deactivated');
  t('the Contact centre line carries its note', /never shows/.test(layout[3].line.publicNote));
  t('no clash where each rung has one plan', business.clashes.length === 0);

  const tie = [
    plan({ uuid: 'p9', plan_name: 'Nine', tier_rank: 1, sort_order: 0, cost: cost(9, 108) }),
    plan({ uuid: 'p2', plan_name: 'Positioned second', tier_rank: 1, sort_order: 2, cost: cost(50, 600) }),
    plan({ uuid: 'p1', plan_name: 'Positioned first', tier_rank: 1, sort_order: 1, cost: cost(99, 999) }),
    plan({ uuid: 'p5', plan_name: 'Five', tier_rank: 1, sort_order: 0, cost: cost(5, 60) }),
    plan({ uuid: 'pq', plan_name: 'No price', tier_rank: 1, sort_order: 0, cost: cost(null, null) }),
  ].map(S.planState);
  const tied = S.pricingPageLayout(tie)[0];
  t('on one rung: positioned plans first, in position order; then by price; a plan with no price last',
    tied.shown.map((p) => p.uuid).join(',') === 'p1,p2,p5,p9,pq');
  t('plans sharing a rung are called out', tied.clashes.length === 1 && /are both at position 1/.test(tied.clashes[0]));
  t('the order does not depend on the order the server answered in',
    S.pricingPageLayout([...tie].reverse())[0].shown.map((p) => p.uuid).join(',') === 'p1,p2,p5,p9,pq');
  t('grouping by line keeps an unknown line, last', S.groupByLine([S.planState(plan({ product_line: 'RETAIL' })), S.planState(plan())]).map((g) => g.line.key).join(',') === 'BUSINESS,RETAIL');
}

console.log('  --- activate and deactivate say what they will do first ---');
{
  const off = S.statusChangeNotice(S.planState(plan({ companies_count: 12, companies_active_count: 9 })), 'D');
  const text = (notice, about) => notice.lines.find((l) => l.about === about).text;
  t('deactivate: the title names the plan', off.title === 'Deactivate "Business phone Starter"?' && off.confirm === 'Deactivate');
  t('the pricing page changes at once', /comes off the public pricing page at once/.test(text(off, 'Pricing page')));
  t('the companies on it are counted, and keep it', /^The 12 companies on this plan keep it\./.test(text(off, 'Companies on it')));
  t('nothing changes for them now, and they go on renewing at the price they bought at', /Nothing changes for them now/.test(text(off, 'Companies on it')) && /renew on it at the price they bought at/.test(text(off, 'Companies on it')));
  t('nobody new can buy it, and the back office cannot move a company onto it', /Nobody new can buy it/.test(text(off, 'New sales')) && /cannot move a company onto it/.test(text(off, 'New sales')));
  const offUnknown = S.statusChangeNotice(S.planState(plan()), 'D');
  t('with no count from the server, no number is invented', /^Companies already on this plan keep it\./.test(text(offUnknown, 'Companies on it')) && !/\d/.test(text(offUnknown, 'Companies on it')));
  t('one company is singular', /^The 1 company on this plan keeps it\./.test(text(S.statusChangeNotice(S.planState(plan({ companies_count: 1 })), 'D'), 'Companies on it')));
  t('no company is said as such', text(S.statusChangeNotice(S.planState(plan({ companies_count: 0 })), 'D'), 'Companies on it') === 'No company is on this plan, so nothing changes for anybody.');
  t('a plan that is not on the page says nothing changes there', /not on the pricing page now/.test(text(S.statusChangeNotice(S.planState(plan({ show_on_pricing: 0 })), 'D'), 'Pricing page')));

  const on = S.statusChangeNotice(S.planState(plan({ status: 'D', companies_count: 3 })), 'A');
  t('activate: it goes onto the pricing page at once', on.confirm === 'Activate' && /goes onto the public pricing page at once/.test(text(on, 'Pricing page')));
  t('nothing changes for the companies on it', /nothing changes/.test(text(on, 'Companies on it')));
  const onHidden = S.statusChangeNotice(S.planState(plan({ status: 'D', show_on_pricing: 0 })), 'A');
  t('a hidden plan stays off the page, and says why', /stays off the public pricing page/.test(text(onHidden, 'Pricing page')));
  const onContact = S.statusChangeNotice(S.planState(plan({ status: 'D', product_line: 'SUPPORT' })), 'A');
  t('a Contact centre plan is not promised a place on a page that has no tab for it', !/goes onto the public pricing page/.test(text(onContact, 'Pricing page')) && /never shows a plan on this line/.test(text(onContact, 'This line')));
}

console.log('  --- the row\'s actions ---');
{
  const kinds = (row) => S.rowActionsFor(S.planState(row)).map((a) => a.kind).join(',');
  t('an active plan offers Deactivate, not Activate', kinds(plan()) === 'edit,prices,features,roles,deactivate,delete');
  t('a deactivated plan offers Activate', kinds(plan({ status: 'D' })) === 'edit,prices,features,roles,activate,delete');
  t('a default plan is neither edited nor deleted from the list', kinds(plan({ is_default: 1 })) === 'prices,features,roles,deactivate');
}

console.log('  --- deleting a plan with companies on it ---');
{
  const held = S.deleteNotice(S.planState(plan({ companies_count: 3 })));
  t('companies on it: the delete is not offered', held.allowed === false && /cannot be deleted/.test(held.title));
  t('it says how many, and what would happen to them', /3 companies are on this plan/.test(held.lines[0]) && /no plan to renew on/.test(held.lines[0]));
  t('and points at Deactivate', /Deactivate it instead/.test(held.lines[1]));
  t('one company is singular', /^1 company is on this plan/.test(S.deleteNotice(S.planState(plan({ companies_count: 1 }))).lines[0]));
  const empty = S.deleteNotice(S.planState(plan({ companies_count: 0 })));
  t('nobody on it: allowed, and says so', empty.allowed === true && empty.lines[0] === 'No company is on this plan.');
  const unsaid = S.deleteNotice(S.planState(plan()));
  t('a server that does not say: allowed, with what is at stake said first', unsaid.allowed === true && /did not say whether any company is on this plan/.test(unsaid.lines[0]) && /deactivate it instead/.test(unsaid.lines[1]));
  t('a count the server could not work out is not read as zero', S.deleteNotice(S.planState(plan({ companies_count: null }))).lines.length === 3);
}

console.log('  --- nothing is decided in this file ---');
{
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'lib', 'planState.ts'), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  t('no price is typed into it', !/\$\d/.test(code));
  t('the title of a plan does not say its rung twice', S.planState(plan({ plan_name: 'Starter', tier: 'Starter' })).title === 'Starter' && S.planState(plan()).title === 'Business phone Starter' && S.planState(plan({ plan_name: 'Team', tier: 'Gold' })).title === 'Team · Gold');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
