/* What a stock number is, in words - and the owner's rule that a number which
 * was released or has expired is not on sale.
 *
 * The rows below are in the two shapes the list can answer in: as
 * helpers/DidStockLifecycle.js answers on 695 today, and with the additions
 * in docs/BACK-OFFICE-PLANS.md (state spelt out, sold_to, is_fax_line).
 */
const S = require('./bundle-source.cjs')('src/components/DIDInventory/stock.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const OKAFOR = { company_uuid: 'c-1', company_name: 'Okafor Freight' };

console.log("  --- today's server: state + stage ---");
let d = S.describeStockRow({ state: 'free', stage: 'shelf', company_uuid: null, company_name: null });
t('a free shelf number is on the shelf', d.kind === 'shelf' && d.words === 'On the shelf');
t('and is for sale', d.forSale === true);
d = S.describeStockRow({ state: 'free', stage: 'live', company_uuid: null });
t('a free number with no company is on the shelf', d.kind === 'shelf');
d = S.describeStockRow({ state: 'free', stage: 'held' });
t('a free number in a checkout is held', d.kind === 'held' && d.words === 'Held');
t('and is not for sale while it is', d.forSale === false);
d = S.describeStockRow({ state: 'free', stage: 'ordering' });
t('one still being ordered says so', d.kind === 'ordering' && d.words === 'Being ordered');
d = S.describeStockRow(Object.assign({ state: 'assigned', stage: 'live', status: 'sold' }, OKAFOR));
t('an assigned number is sold to its company', d.kind === 'sold' && d.words === 'Sold to Okafor Freight');
t('and is not for sale', d.forSale === false);
d = S.describeStockRow(Object.assign({ state: 'free', stage: 'live', status: 'free' }, OKAFOR));
t("a company's number routed nowhere is still sold to it", d.kind === 'sold' && d.words === 'Sold to Okafor Freight');
t('and says it is routed to nobody', d.detail === 'not routed to anyone');
t('it is not called on the shelf', d.words !== 'On the shelf' && d.forSale === false);
d = S.describeStockRow({ state: 'assigned', stage: 'live', company_uuid: 'c-9', company_name: null });
t('a sold number whose company was not named says so', d.words === 'Sold' && /did not say/.test(d.detail));
d = S.describeStockRow({ state: 'expired', stage: 'failed', status: 'expired' });
t('a failed order is failed, not expired', d.kind === 'failed' && d.words === 'Failed');
d = S.describeStockRow(Object.assign({ state: 'expired', stage: 'grace', ended_at: '2026-09-21T08:12:00.000Z' }, OKAFOR));
t('an expired number says expired, not for sale', d.kind === 'expired' && d.words === S.EXPIRED_WORDS && /not for sale/.test(d.words));
t('with when it ended and whose it was', d.detail === "ended 21 Sep 2026 · was Okafor Freight's");
d = S.describeStockRow(Object.assign({ state: 'expired', stage: 'live' }, OKAFOR));
t('one expired but still on the account says so, and is still not for sale', d.kind === 'expired' && d.detail === "still on Okafor Freight's account" && d.forSale === false);
d = S.describeStockRow(Object.assign({ state: 'released', stage: 'archived', ended_at: '2026-09-21T08:12:00.000Z' }, OKAFOR));
t('a released number says released, not for sale', d.kind === 'released' && d.words === S.RELEASED_WORDS && /not for sale/.test(d.words));
t('with when it was released', /released 21 Sep 2026/.test(d.detail));

console.log('  --- the server update: state spelt out, sold_to, is_fax_line ---');
d = S.describeStockRow({ state: 'sold', sold_to: { company_uuid: 'c-2', company_name: 'Northgate Dental' }, is_fax_line: true });
t('sold names the company from sold_to', d.words === 'Sold to Northgate Dental' && d.company.uuid === 'c-2');
t('and is a fax line', d.faxLine === true);
d = S.describeStockRow({ state: 'sold', sold_to: null, is_fax_line: false });
t('sold with no company says the server did not say', d.words === 'Sold' && /did not say/.test(d.detail));
t('and is not a fax line', d.faxLine === false);
t('held', S.describeStockRow({ state: 'held', is_fax_line: false }).kind === 'held');
t('failed', S.describeStockRow({ state: 'failed', is_fax_line: false }).kind === 'failed');
t('free', S.describeStockRow({ state: 'free', sold_to: null, is_fax_line: false }).kind === 'shelf');
t('released', S.describeStockRow({ state: 'released', is_fax_line: true }).kind === 'released');
t('a row that does not carry is_fax_line does not claim either way', S.describeStockRow({ state: 'free' }).faxLine === null && S.describeStockRow({ state: 'free' }).faxLineSaid === false);
d = S.describeStockRow({ state: 'assigned', stage: 'live', is_fax_line: null });
t('is_fax_line sent as null is "could not be read", not "no"', d.faxLine === null && d.faxLineSaid === true);
/* The update leaves state, stage and status as the list makes them today and adds the two fields. */
d = S.describeStockRow({ state: 'assigned', stage: 'live', status: 'sold', company_uuid: 'c-1', company_name: 'Okafor Freight', sold_to: { company_uuid: 'c-1', company_name: 'Okafor Freight' }, is_fax_line: true });
t("today's words with the two new fields beside them", d.kind === 'sold' && d.words === 'Sold to Okafor Freight' && d.faxLine === true);
d = S.describeStockRow({ state: 'released', stage: 'grace', company_uuid: 'c-1', company_name: 'Okafor Freight', sold_to: null, is_fax_line: true, ended_at: '2026-09-21' });
t('a released fax number: sold_to is null and the row still says whose it was', d.kind === 'released' && /was Okafor Freight's/.test(d.detail) && d.forSale === false);
t('is_fax_line sent as 1 is read', S.describeStockRow({ state: 'sold', is_fax_line: 1 }).faxLine === true);

console.log('  --- a state this back office does not know ---');
d = S.describeStockRow({ state: 'quarantined' });
t('is printed as it was sent', d.kind === 'unknown' && d.words.includes('quarantined'));
t('and is not for sale', d.forSale === false);
d = S.describeStockRow({});
t('no state at all says so', d.kind === 'unknown' && d.words === 'State not sent');
t('nothing at all is not a crash', S.describeStockRow(null).kind === 'unknown');

console.log('  --- RELEASED OR EXPIRED IS NOT ON SALE ---');
/* Every way a row can say released or expired, in either shape, with
   everything else about it arranged to look sellable. */
const NEVER = [
  { state: 'released', stage: 'grace' },
  { state: 'released', stage: 'archived' },
  { state: 'released', stage: 'shelf', company_uuid: null },
  { state: 'released', status: 'free' },
  { state: 'free', status: 'released' },
  { status: 'released' },
  { state: 'released', sold_to: null, is_fax_line: false },
  { state: 'RELEASED' },
  { state: 'expired', stage: 'live' },
  { state: 'expired', stage: 'grace' },
  { state: 'expired', stage: 'archived' },
  { state: 'expired', stage: 'shelf', company_uuid: null },
  { state: 'free', status: 'expired' },
  { state: 'Expired', sold_to: null },
];
t('none of them is for sale', NEVER.every((row) => S.describeStockRow(row).forSale === false));
t('none of them is called on the shelf', NEVER.every((row) => S.describeStockRow(row).words !== 'On the shelf'));
t('every one says "not for sale"', NEVER.every((row) => /not for sale/.test(S.describeStockRow(row).words)));
t('none is offered any action at all', NEVER.every((row) => S.stockRowActions(row).length === 0));
t('with a company attached, still none', NEVER.every((row) => S.stockRowActions(Object.assign({}, row, OKAFOR)).length === 0));
t('this screen has no action that puts a number on sale', S.ACTIONS_THAT_PUT_ON_SALE.length === 0);
t('the only action it has is a link to a company', S.STOCK_ACTION_KEYS.length === 1 && S.STOCK_ACTION_KEYS[0] === 'open-company');
/* The control: the check above is not passing because nothing is ever for sale. */
t('control: a shelf number IS for sale', S.describeStockRow({ state: 'free', stage: 'shelf' }).forSale === true);
t('a failed number is offered nothing', S.stockRowActions({ state: 'expired', stage: 'failed' }).length === 0);
t('a shelf number is offered nothing either - the screen is a view', S.stockRowActions({ state: 'free', stage: 'shelf' }).length === 0);
let a = S.stockRowActions(Object.assign({ state: 'assigned', stage: 'live' }, OKAFOR));
t('a sold number links to its company', a.length === 1 && a[0].key === 'open-company' && a[0].to === '/company-info/c-1/plan-details');
t('a sold number with no company id has no link', S.stockRowActions({ state: 'sold', company_name: 'X' }).length === 0);

console.log('  --- an id is an opaque key ---');
const ODD = 'calderv0-VETS-4xyz-9qrs-uvwxyzGHIJKL';
d = S.describeStockRow({ state: 'assigned', stage: 'live', company_uuid: ODD, company_name: 'Calder Valley Vets' });
t('a company id of GUID shape with letters outside hex is kept exactly', d.company.uuid === ODD);
t('and the link to the company carries it unchanged', S.stockRowActions({ state: 'assigned', stage: 'live', company_uuid: ODD, company_name: 'Calder Valley Vets' })[0].to === `/company-info/${ODD}/plan-details`);
t("a row's own id is its key, exactly", S.stockRow({ uuid: ' Zz-9 ', did_number: '1' }).key === ' Zz-9 ');

console.log('  --- nothing off the right edge: how the list is laid out ---');
t('seven columns where there is room for seven', S.stockLayoutFor(960) === 'full' && S.stockLayoutFor(1600) === 'full' && S.stockLayoutFor(S.STOCK_FULL_FROM) === 'full');
t('four folded columns in a narrower box', S.stockLayoutFor(704) === 'folded' && S.stockLayoutFor(338) === 'folded' && S.stockLayoutFor(S.STOCK_FULL_FROM - 1) === 'folded');
t('before the box is measured: seven', S.stockLayoutFor(null) === 'full');
{
  const fs = require('fs');
  const path = require('path');
  const screen = fs.readFileSync(path.join(__dirname, '..', 'src/components/DIDInventory/index.tsx'), 'utf8');
  const widths = (from, to) => (screen.slice(screen.indexOf(from), screen.indexOf(to, screen.indexOf(from))).match(/width: (\d+)/g) || []).map((w) => Number(w.slice(7)));
  const full = widths('const COLUMNS: Column<StockRow>[] = [', 'const FOLDED_COLUMNS');
  const folded = widths('const FOLDED_COLUMNS: Column<StockRow>[] = [', 'const rowKey');
  t('the seven columns fit the box they are chosen for', full.length === 7 && full.reduce((a, b) => a + b, 0) <= S.STOCK_FULL_FROM - 2);
  t('the folded ones fit the box of a 1024 px window', folded.length === 3 && folded.reduce((a, b) => a + b, 0) + full[6] <= 702);
}
t('whether it is a fax line is still said in the folded cell', S.faxLineWords({ faxLine: true, faxLineSaid: true }) === 'fax line' && S.faxLineWords({ faxLine: false, faxLineSaid: true }) === 'not a fax line');
t('and "not read" is not "not said"', S.faxLineWords({ faxLine: null, faxLineSaid: true }) === 'fax line not read' && S.faxLineWords({ faxLine: null, faxLineSaid: false }) === 'fax line not said');

console.log('  --- the row as printed ---');
let r = S.stockRow({ uuid: 'u-1', did_number: '12125551000', did_type: 'local', country: 'US', region: 'NY', city: 'New York', monthly_cost: 1.15, state: 'free', stage: 'shelf' });
t('the number carries its plus', r.number === '+12125551000');
t('a number sent with a plus keeps one', S.stockRow({ did_number: '+12125551000' }).number === '+12125551000');
t('the type is a word', r.type === 'Local' && S.typeWords('tollfree') === 'Toll-free' && S.typeWords('T') === 'Toll-free');
t('a type nobody named is printed as sent', S.typeWords('satellite') === 'satellite');
t('where it is', r.where === 'New York, NY · US');
t('the old field names are read too', S.whereWords({ area_name: 'Miami', region_name: 'FL' }) === 'Miami, FL');
t('nowhere says so', S.whereWords({}) === 'Not sent');
t('the monthly cost is money', r.monthly === '$1.15' && r.monthlyKnown === true);
t('a genuine zero is printed', S.stockRow({ monthly_cost: 0 }).monthly === '$0.00');
r = S.stockRow({ did_number: '1', monthly_cost: null });
t('a cost that was not sent is not $0.00', r.monthly === 'Not set' && r.monthlyKnown === false);
t('nor is an absent one', S.stockRow({ did_number: '1' }).monthly === 'Not set');
t('a row with no id still has a key', S.stockRow({ did_number: '12125551000' }, 4).key === '+12125551000-4');

console.log('  --- the list answer ---');
const TODAY = { success: true, data: { message: 'Success', result: {
  rows: [Object.assign({ uuid: 'a', did_number: '1', state: 'assigned', stage: 'live', status: 'sold' }, OKAFOR), { uuid: 'b', did_number: '2', state: 'free', stage: 'shelf', status: 'free' }],
  count: 1240, states: { assigned: 620, free: 372, expired: 124, released: 124 }, page: 1, limit: 50 } } };
let list = S.readStockList(TODAY);
t("today's envelope is read", list && list.rows.length === 2 && list.total === 1240 && list.page === 1 && list.limit === 50);
t('it does not say which are fax lines', list.saysFaxLines === false);
t('the tabs are the server\'s own states', list.tabs.map((x) => x.value).join() === ',assigned,free,expired,released');
t('with their counts', list.tabs[1].count === 620 && list.tabs[4].count === 124);
t('and All adds up what was sent', list.tabs[0].count === 1240);
t('in words', list.tabs[1].label === 'Sold, in use' && list.tabs[2].label === 'Not in use');
list = S.readStockList({ data: { rows: [{ uuid: 'a', did_number: '1', state: 'sold', sold_to: null, is_fax_line: true }], total: 1, states: { free: 3, held: 1, sold: 9, released: 2, failed: 0 } } });
t('the update\'s envelope is read', list && list.total === 1 && list.saysFaxLines === true);
t('five states become five tabs, in order', list.tabs.map((x) => x.value).join() === ',sold,free,held,released,failed');
t('a state nobody named gets a tab as sent', S.stockTabs({ quarantined: 2 })[1].label === 'Quarantined');
t('no states: only All, with no count', S.stockTabs(undefined).length === 1 && S.stockTabs(undefined)[0].count === null);
t('a count that was not a number is not a zero', S.stockTabs({ free: 'n/a' })[1].count === null && S.stockTabs({ free: 'n/a' })[0].count === null);
t('an empty page does not guess about fax lines', S.readStockList({ rows: [], count: 0 }).saysFaxLines === null);
t('no total sent is no total', S.readStockList({ rows: [] }).total === null);
t('an answer with no rows is not a list', S.readStockList({ data: { message: 'x' } }) === null && S.readStockList(null) === null);

console.log('  --- the levels answer ---');
const LEVELS = { data: { result: [
  { country: 'US', did_type: 'local', region: 'NY', assigned: 6, free: 2, expired: 1, released: 0, total: 9, monthly_cost: 9.2, sold: 6, held: 0, failed: 0 },
  { country: 'US', did_type: 'local', region: 'CA', assigned: 4, free: 0, expired: 0, released: 3, total: 7, monthly_cost: 4.6 },
  { country: 'US', did_type: 'tollfree', region: '', assigned: 1, free: 1, expired: 0, released: 0, total: 2, monthly_cost: 5 },
] } };
let lv = S.readStockLevels(LEVELS);
t('totals are sums of what was sent', lv.totals.inUse === 11 && lv.totals.notInUse === 3 && lv.totals.expired === 1 && lv.totals.released === 3);
t('the cost is summed', Math.abs(lv.totals.monthly - 18.8) < 1e-9);
t('the regions are the filter\'s choices', lv.regions.map((x) => x.value).join('|') === 'CA|NY|');
t('a blank region is named', lv.regions.find((x) => x.value === '').label === 'Region not recorded');
t('the types are the filter\'s choices', lv.types.map((x) => x.value).join() === 'local,tollfree');
t('a region with nothing free is flagged', lv.runDry.length === 1 && lv.runDry[0] === 'CA (local)');
lv = S.readStockLevels({ data: { result: [{ did_type: 'local', region: 'NY', sold: 2 }] } });
t('the old "sold" count is read as in use', lv.totals.inUse === 2);
t('a count nobody sent is null, not 0', lv.totals.notInUse === null && lv.totals.expired === null && lv.totals.monthly === null);
t('an empty list is empty, not unreadable', S.readStockLevels({ data: { result: [] } }).levels.length === 0);
t('no list at all is unreadable', S.readStockLevels({ data: { message: 'x' } }) === null);

console.log('  --- what the list is asked for ---');
let q = S.inventoryListParams({ status: '', region: null, type: '', search: '', page: 1, limit: 50 });
t('no filter sends only the page', Object.keys(q).join() === 'page,limit' && q.page === 1 && q.limit === 50);
q = S.inventoryListParams({ status: 'released', region: 'NY', type: 'local', search: '555', page: 3, limit: 25 });
t('filters are sent under the names the server reads', q.status === 'released' && q.region_name === 'NY' && q.type === 'local' && q.search === '555' && q.page === 3);
q = S.inventoryListParams({ status: '', region: '', type: '', search: '', page: 1, limit: 50 });
t('"no region recorded" is a real filter, sent as an empty value', Object.prototype.hasOwnProperty.call(q, 'region_name') && q.region_name === '');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
