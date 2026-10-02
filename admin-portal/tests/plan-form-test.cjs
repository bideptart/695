/* The plan form: a plan keeps the product line it has, and what it includes
 * each month can be set - or left not set.
 *
 * The defect this holds shut: the form offered four of the five product
 * lines, and fell back to "Business phone" for the one it did not know. A
 * Support plan (CX) opened as Business phone and was saved as BUSINESS.
 */
const F = require('./build/plan-form.cjs');
const { planValidationSchema, PLAN_SECTIONS } = require('./build/plan-schema.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- every product line is offered ---');
{
  const values = F.productLineOptions().map((o) => o.value);
  t('five lines', values.length === 5);
  t('CX is one of them', values.includes('CX'));
  t('with the tenant portal\'s names', F.productLineOptions().map((o) => `${o.value}=${o.label}`).join('|') === 'BUSINESS=Business phone|SELL=Sell|CX=Support|SUPPORT=Contact centre|AI=AI agents');
}

console.log('  --- a plan opens on the line it has, and is saved on it ---');
for (const line of ['BUSINESS', 'SELL', 'CX', 'SUPPORT', 'AI']) {
  const opened = F.productLineOption({ product_line: line });
  t(`${line} opens as ${line}`, opened && opened.value === line);
  t(`${line} is saved as ${line}`, F.productLineForPayload(opened) === line);
}
t('a Support plan (CX) does not open as Business phone', F.productLineOption({ product_line: 'CX' }).label === 'Support');
t('CX and SUPPORT stay two different lines', F.productLineOption({ product_line: 'CX' }).value !== F.productLineOption({ product_line: 'SUPPORT' }).value);
t('lower case from the server is read', F.productLineOption({ product_line: 'cx' }).value === 'CX');

console.log('  --- nothing is chosen for anybody ---');
t('a new plan has no line chosen for it', F.productLineOption(null) === null && F.productLineOption({}) === null);
t('a line this form does not know is not replaced by a guess', F.productLineOption({ product_line: 'RETAIL' }) === null);
t('with nothing chosen, no line is sent - it is never BUSINESS by default', F.productLineForPayload(null) === undefined && F.productLineForPayload({}) === undefined && F.productLineForPayload({ value: '' }) === undefined);
t('a value that is not a line is not sent', F.productLineForPayload({ value: 'RETAIL' }) === undefined);

console.log('  --- the form\'s own rules accept all five, and ask for one ---');
{
  const lineErrors = (product_line) => {
    try {
      planValidationSchema().validateSyncAt('product_line', { product_line });
      return null;
    } catch (e) {
      return e.message;
    }
  };
  for (const option of F.productLineOptions()) t(`${option.value} passes validation`, lineErrors(option) === null);
  t('no line chosen is refused', lineErrors(null) !== null && lineErrors({}) !== null);
  t('a made-up line is refused', lineErrors({ label: 'Retail', value: 'RETAIL' }) !== null);
}

console.log('  --- minutes, texts and MMS a month ---');
{
  t('three allowances have a field', F.PLAN_ALLOWANCES.map((a) => a.field).join(',') === 'free_calls,free_sms,free_outbound_mms');
  t('a stored figure is shown', F.allowanceText(500) === '500' && F.allowanceText('500') === '500');
  t('not set is an empty box, not 0', F.allowanceText(null) === '' && F.allowanceText(undefined) === '' && F.allowanceText('') === '');
  t('a stored 0 is shown as the 0 it is', F.allowanceText(0) === '0');
  t('an empty box is sent as null - never as 0', F.allowanceForPayload('') === null && F.allowanceForPayload('   ') === null && F.allowanceForPayload(null) === null);
  t('a typed figure is sent as a number', F.allowanceForPayload('500') === 500 && F.allowanceForPayload(' 500 ') === 500);
  t('a typed 0 is sent as 0', F.allowanceForPayload('0') === 0);
  t('untouched: not set stays not set', F.allowanceForPayload(F.allowanceText(null)) === null);
  t('untouched: a figure stays that figure', F.allowanceForPayload(F.allowanceText(999999)) === 999999);
  t('untouched: 0 stays 0', F.allowanceForPayload(F.allowanceText(0)) === 0);
  t('a decimal is refused', /whole number/.test(F.allowanceProblem('Texts included', '2.5')));
  t('a negative is refused', /whole number/.test(F.allowanceProblem('Texts included', '-5')));
  t('empty is fine: not set', F.allowanceProblem('Texts included', '') === null);
  t('in words, for a read-only place', F.allowanceWords(null) === 'not set' && F.allowanceWords(250) === '250');
  const includes = PLAN_SECTIONS.find((s) => s.id === 'includes').fields;
  t('the form counts their errors under "Plan includes"', ['free_calls', 'free_sms', 'free_outbound_mms'].every((f) => includes.includes(f)));
  const schemaErrors = (data) => {
    const out = {};
    for (const field of ['free_calls', 'free_sms', 'free_outbound_mms']) {
      try {
        planValidationSchema().validateSyncAt(field, data);
      } catch (e) {
        out[field] = e.message;
      }
    }
    return out;
  };
  t('the form\'s rules pass empty and whole numbers', Object.keys(schemaErrors({ free_calls: '', free_sms: '250', free_outbound_mms: 0 })).length === 0);
  t('and refuse anything else', Object.keys(schemaErrors({ free_calls: '1.5', free_sms: '-2', free_outbound_mms: 'lots' })).length === 3);
}

console.log('  --- sold by sales only ---');
{
  t('read from the row', F.salesLedFromRow({ sales_led: 1 }) === true && F.salesLedFromRow({ sales_led: '1' }) === true && F.salesLedFromRow({ sales_led: true }) === true);
  t('off, and absent, are off', F.salesLedFromRow({ sales_led: 0 }) === false && F.salesLedFromRow({}) === false && F.salesLedFromRow(null) === false);
  t('the words say what the card does', /Talk to sales/.test(F.SALES_LED_ON) && /still prints the price/.test(F.SALES_LED_ON));
  t('the form counts it under "Pricing page"', PLAN_SECTIONS.find((s) => s.id === 'pricing-page').fields.includes('sales_led'));
}

console.log('  --- the price preview ---');
{
  const preview = (over) => F.pricePreview({ monthly: '', monthlyDiscountOn: false, monthlyDiscountPrice: '', annualDiscountOn: false, annualDiscountPrice: '', pool: false, ...over });
  const empty = preview({});
  t('four cycles, in the tenant portal\'s words', empty.map((term) => term.label).join(',') === 'Monthly,Every 3 months,Every 6 months,Annual');
  t('with no monthly price typed every cycle reads "not set"', empty.every((term) => term.pays === 'not set' && term.struck === null && term.per === null && term.set === false));
  t('never $0.00', !/\$0\.00/.test(JSON.stringify(empty)) && !/\$0\.00/.test(JSON.stringify(preview({ monthly: null }))) && !/\$0\.00/.test(JSON.stringify(preview({ monthly: 'abc' }))));
  t('and the full year says so too', F.fullYearWords('') === 'Follows the monthly price, which is not set' && F.fullYearWords(undefined) === 'Follows the monthly price, which is not set');
  const free = preview({ monthly: '0' });
  t('a monthly price of 0 is a free plan: Free, not $0.00', free.every((term) => term.pays === 'Free' && term.per === null) && F.fullYearWords(0) === 'The plan is free');
  const priced = preview({ monthly: '18' });
  t('a typed price is multiplied out', priced.map((term) => term.pays).join(',') === '$18.00,$54.00,$108.00,$216.00');
  t('with what it comes to by the month', priced[0].per === 'per month' && priced[1].per === '$18.00 / mo' && priced[3].per === '$18.00 / mo' && F.fullYearWords('18') === 'Full year is $216.00');
  const discounted = preview({ monthly: '25', annualDiscountOn: true, annualDiscountPrice: '240', monthlyDiscountOn: true, monthlyDiscountPrice: '20' });
  t('a discount switched on is what is paid, with the full price struck through', discounted[0].pays === '$20.00' && discounted[0].struck === '$25.00' && discounted[3].pays === '$240.00' && discounted[3].struck === '$300.00' && discounted[3].per === '$20.00 / mo');
  t('the cycles in between have no discount', discounted[1].pays === '$75.00' && discounted[1].struck === null);
  t('a discount switched off, of 0, or not below the full price is ignored', preview({ monthly: '25', annualDiscountOn: false, annualDiscountPrice: '240' })[3].pays === '$300.00' && preview({ monthly: '25', annualDiscountOn: true, annualDiscountPrice: '0' })[3].pays === '$300.00' && preview({ monthly: '25', annualDiscountOn: true, annualDiscountPrice: '300' })[3].struck === null);
  const pool = preview({ monthly: '400', pool: true });
  t('a pool is priced by the month only', pool.length === 1 && pool[0].pays === '$400.00' && pool[0].per === 'for the whole pool');
  t('and an unpriced pool is "not set"', preview({ pool: true })[0].pays === 'not set');
}

console.log('  --- leaving the form with the plan changed ---');
{
  t('an unchanged form asks nothing', F.planFormLeaveQuestion(false, false) === null && F.planFormLeaveQuestion(false, true) === null);
  t('a changed plan', F.planFormLeaveQuestion(true, false) === 'Changes to this plan are not saved. Leave without saving them?');
  t('a new plan that is being typed', F.planFormLeaveQuestion(true, true) === 'This new plan is not saved. Leave without saving it?');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
