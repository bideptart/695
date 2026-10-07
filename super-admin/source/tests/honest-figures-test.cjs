/* The rule that stops a cell claiming something nobody measured.
 *
 * Defect D-6. Call Analytics drew Cost, Charge and Profit for every call.
 * Nothing on the platform records cost - no buy-side rate cards, no cost rows
 * against a metered call - so a real call rendered "0.000 / 0.000 / blank".
 * A zero in a cost column is read as "this call cost nothing", which is a claim
 * about the business, not a missing value.
 */
const H = require('./honest-figures.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

/* A row shaped like a live one: rated, recorded, and with no cost behind it. */
const LIVE_ROW = { uuid: 'a', charge: '0.006', cost: 0, profit: null, duration: 42 };
const COSTED_ROW = { uuid: 'b', charge: '0.006', cost: 0.002, profit: 0.004, cost_source: 'vendor_invoice' };

console.log('  --- a zero nobody measured is not a zero ---');
let f = H.costFigure(LIVE_ROW.cost, LIVE_ROW);
t('cost is not printed as 0.000', f.text !== '0.000');
t('it says it is not available', f.text === H.NOT_YET_AVAILABLE);
t('it is flagged as not a measurement', f.available === false);
t('and it explains itself', f.tooltip.includes('not switched on'));
t('the explanation denies the zero', f.tooltip.includes('not a cost of zero'));

f = H.profitFigure(LIVE_ROW.profit, LIVE_ROW);
t('profit is not printed as blank', f.text === H.NOT_YET_AVAILABLE);
t('and says what is missing', f.tooltip.includes('cost'));

console.log('  --- once cost is recorded, the figure is printed ---');
t('a recorded cost shows', H.costFigure(COSTED_ROW.cost, COSTED_ROW).text === '0.002');
t('and counts as a measurement', H.costFigure(COSTED_ROW.cost, COSTED_ROW).available === true);
t('a recorded profit shows', H.profitFigure(COSTED_ROW.profit, COSTED_ROW).text === '0.004');
/* The honest zero: a call that genuinely cost nothing, with a source saying so. */
t('a genuine zero cost is printed', H.costFigure(0, { cost_source: 'vendor_invoice' }).text === '0.000');
t('a row with a carrier counts as a source', H.hasCostSource({ carrier_uuid: 'c-1' }) === true);
t('an empty marker does not', H.hasCostSource({ carrier_uuid: '' }) === false);
t('no row at all does not', H.hasCostSource(null) === false);
t('an unrelated field does not', H.hasCostSource({ charge: 1 }) === false);

console.log('  --- charge is different: the platform really does rate calls ---');
t('a rated charge is printed', H.chargeFigure('0.006').text === '0.006');
t('a genuine zero charge is printed', H.chargeFigure(0).text === '0.000');
t('and counts as a measurement', H.chargeFigure(0).available === true);
t('an unrated call says so', H.chargeFigure(null).text === H.NOT_YET_AVAILABLE);
t('and points at rating, not cost', H.chargeFigure(null).tooltip.includes('rated'));
t('an empty string is not a zero', H.chargeFigure('').available === false);
t('nonsense is not a number', H.chargeFigure('n/a').available === false);

console.log('  --- counts: an absent field is not a zero either ---');
t('a token count is printed', H.countFigure(1450).text === '1,450');
t('a genuine zero is printed', H.countFigure(0).text === '0');
t('and counts as a measurement', H.countFigure(0).available === true);
t('an absent count says so', H.countFigure(undefined).text === H.NOT_YET_AVAILABLE);
t('rather than the old three dashes', H.countFigure(undefined).text !== '---');
t('and explains why', H.countFigure(undefined).tooltip.includes('token'));

console.log('  --- money the API did not send (defect D-PA9-1) ---');
/* The shape this replaces, found live in AiUsage.tsx and five other files:
     value !== undefined ? `$${Number(value).toFixed(4)}` : "$0.0000"
   It printed $0.0000 in BOTH branches, because Number(null) is 0 and an
   undefined value took the literal. */
t('undefined is not $0.0000', H.moneyFigure(undefined, '$', 4).text === H.NOT_YET_AVAILABLE);
t('null is not $0.0000', H.moneyFigure(null, '$', 4).text === H.NOT_YET_AVAILABLE);
t('an empty string is not zero', H.moneyFigure('', '$', 2).text === H.NOT_YET_AVAILABLE);
t('NaN is not zero', H.moneyFigure(NaN).text === H.NOT_YET_AVAILABLE);
t('words are not zero', H.moneyFigure('n/a').text === H.NOT_YET_AVAILABLE);
/* Number(false) is 0, Number([]) is 0, Number({}) is NaN. All of them would
   have printed a currency amount through a bare Number() call. */
t('false is not zero', H.moneyFigure(false).text === H.NOT_YET_AVAILABLE);
t('an empty array is not zero', H.moneyFigure([]).text === H.NOT_YET_AVAILABLE);
t('an object is not zero', H.moneyFigure({}).text === H.NOT_YET_AVAILABLE);
t('none of those count as measured', [undefined, null, '', NaN, false, [], {}]
  .every((v) => H.moneyFigure(v).available === false));
t('and each explains itself', H.moneyFigure(null).tooltip.includes('not an amount of zero'));

/* Control: the renderer works. A real figure still prints, to the places asked
   for, and a genuinely measured zero is a fact and is shown. */
t('a real amount prints', H.moneyFigure(1.5, '$', 4).text === '$1.5000');
t('a numeric string prints', H.moneyFigure('12.5', '$', 2).text === '$12.50');
/* (1.005).toFixed(2) is "1.00", not "1.01": 1.005 has no exact float. That is
   a fact about the legacy figures this renders, not a bug here - and it is why
   platform-api's own money is integer micros and is formatted by micros.ts,
   which never divides. */
t('rounding inherits the float, and is documented rather than hidden',
  H.moneyFigure(1.005, '$', 2).text === '$1.00');
t('a figure with no float trouble rounds as expected',
  H.moneyFigure(1.015625, '$', 2).text === '$1.02');
t('a measured zero is printed', H.moneyFigure(0, '$', 2).text === '$0.00');
t('and counts as measured', H.moneyFigure(0).available === true);
t('the symbol can be dropped', H.moneyFigure(3, '', 2).text === '3.00');

console.log('  --- and counts the API did not send ---');
t('true is not a count of one', H.countFigure(true).text === H.NOT_YET_AVAILABLE);
t('an empty array is not a count of zero', H.countFigure([]).text === H.NOT_YET_AVAILABLE);
t('an object is not a count', H.countFigure({}).text === H.NOT_YET_AVAILABLE);
t('a real count still prints', H.countFigure(1450).text === '1,450');
t('a numeric string still prints', H.countFigure('7').text === '7');

console.log('  --- the DID cost screen says what it is ---');
t('the banner calls them placeholders', H.DID_COST_PLACEHOLDER_BANNER.includes('placeholders'));
t('and says no charge is worked out from them', H.DID_COST_PLACEHOLDER_BANNER.includes('no charge on the platform is worked out from them'));
t('and does not call them carrier costs', H.DID_COST_PLACEHOLDER_BANNER.includes('not carrier costs'));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
