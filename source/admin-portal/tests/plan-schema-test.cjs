/* The rules a plan must satisfy before it can be saved.
 *
 * These are the mandatory conditions on the Add / Update Plan drawer, proven
 * without opening it. Each case uses the real row shapes from production
 * (`plans` table, 12 Sep 2026), including the one that is wrong in production
 * today: Ultimate's yearly discount of 378 against an original price of 24.
 */
const { planValidationSchema, sectionsWithErrors } = require('./plan-schema.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const cost = (type, original_price, discount_price = 0, discount_enabled = false) => ({ type, original_price, discount_price, discount: 0, discount_enabled });
const option = (label, value) => ({ label, value });

/* A plan that passes every rule. Everything else is a variation on it. */
const valid = () => ({
  product_line: option('Business phone', 'BUSINESS'),
  tier: 'Starter',
  tier_rank: 1,
  billing_model: option('Per user, per month', 'PER_SEAT'),
  min_seats: 1,
  pool_size: '',
  plan_name: 'Starter',
  description: 'For small teams',
  is_trial: option('No', 0),
  trial_period: {},
  trial_requires_card: option('Yes, card required', 'Y'),
  show_on_pricing: true,
  sort_order: 0,
  is_popular: false,
  pricing_bullets: 'Unlimited calling in the US and Canada\n1 local number per person',
  monthly_cost: cost('MONTHLY', 18),
  yearly_cost: cost('YEARLY', 216),
  unlimited_licenses: false,
  licenses: 5,
  did_count: 1,
  did_countries: [option('United States', '1')],
  did_number_type: [option('Local', 'Local')],
  free_storage: 10,
  per_gb_price: 0.5,
  outbound_rate_card: option('US Sell', 'uuid-out'),
  sms_rate_card_uuid: option('SMS', 'uuid-sms'),
  mms_rate_card_uuid: option('MMS', 'uuid-mms'),
  fax_rate_card_uuid: option('FAX', 'uuid-fax'),
  tollfree_rates: 0.05,
  credits: 0,
  call_countries: [],
  country_sms: [],
  fax_countries: [],
});

const errorsOf = (data, context = {}) => {
  try {
    planValidationSchema().validateSync(data, { abortEarly: false, context });
    return {};
  } catch (e) {
    const out = {};
    for (const err of e.inner) out[err.path] = err.message;
    return out;
  }
};
const has = (errs, path) => Object.keys(errs).some((k) => k === path || k.startsWith(path + '.'));

console.log('  --- a complete plan saves ---');
t('the reference plan has no errors', Object.keys(errorsOf(valid())).length === 0);

console.log('  --- every required field says so, and nothing optional does ---');
{
  const e = errorsOf({ ...valid(), plan_name: '', description: '', monthly_cost: cost('MONTHLY', ''), licenses: '', did_count: '', did_countries: [], did_number_type: [], free_storage: '', per_gb_price: '', outbound_rate_card: {}, sms_rate_card_uuid: {}, mms_rate_card_uuid: {}, fax_rate_card_uuid: {}, tollfree_rates: '', sort_order: '', credits: '', pricing_bullets: '' });
  for (const f of ['plan_name', 'description', 'monthly_cost.original_price', 'licenses', 'did_count', 'did_countries', 'did_number_type', 'free_storage', 'per_gb_price', 'outbound_rate_card', 'sms_rate_card_uuid', 'mms_rate_card_uuid', 'fax_rate_card_uuid', 'tollfree_rates']) {
    t(`${f} is required`, has(e, f));
  }
  for (const f of ['sort_order', 'credits', 'pricing_bullets']) t(`${f} is optional`, !has(e, f));
}

console.log('  --- trial ---');
t('a trial plan needs a period', has(errorsOf({ ...valid(), is_trial: option('Yes', 1), trial_period: {} }), 'trial_period'));
t('a trial plan with a period is fine', !has(errorsOf({ ...valid(), is_trial: option('Yes', 1), trial_period: option('7 days', 7) }), 'trial_period'));
t('a non-trial plan needs no period', !has(errorsOf({ ...valid(), is_trial: option('No', 0), trial_period: {} }), 'trial_period'));

console.log('  --- licences: null is not zero, and zero is not one ---');
t('unlimited with licences 0 passes', !has(errorsOf({ ...valid(), unlimited_licenses: true, licenses: 0 }), 'licenses'));
t('unlimited with licences blank passes', !has(errorsOf({ ...valid(), unlimited_licenses: true, licenses: '' }), 'licenses'));
t('not unlimited and blank is required', errorsOf({ ...valid(), unlimited_licenses: false, licenses: '' }).licenses === 'Licences are required, or tick Unlimited');
t('not unlimited and 0 must be at least 1', errorsOf({ ...valid(), unlimited_licenses: false, licenses: 0 }).licenses === 'Licences must be at least 1, or tick Unlimited');
t('a decimal is not a licence count', has(errorsOf({ ...valid(), licenses: 2.5 }), 'licenses'));
t('a string "5" from the API is fine', !has(errorsOf({ ...valid(), licenses: '5' }), 'licenses'));

/* A licence cap under the minimum seats is a plan whose cheapest legal order is
   already over its own limit. The two fields live in different sections of the
   drawer, so the contradiction was easy to save and invisible afterwards. */
console.log('  --- licences against the minimum seats ---');
t('a cap below the minimum seats is caught', errorsOf({ ...valid(), min_seats: 5, licenses: 3 }).licenses === 'Licences cannot be fewer than the minimum seats - nobody could buy the plan');
t('a cap equal to the minimum seats is fine', !has(errorsOf({ ...valid(), min_seats: 5, licenses: 5 }), 'licenses'));
t('a cap above the minimum seats is fine', !has(errorsOf({ ...valid(), min_seats: 5, licenses: 25 }), 'licenses'));
t('unlimited licences ignore the minimum seats', !has(errorsOf({ ...valid(), min_seats: 5, unlimited_licenses: true, licenses: 0 }), 'licenses'));
t('a pool plan is not checked: it has no seats', !has(errorsOf({ ...valid(), billing_model: option('Conversation pool', 'POOL'), pool_size: 2000, min_seats: 5, licenses: 3 }), 'licenses'));
t('licences 0 still reports its own rule, not this one', errorsOf({ ...valid(), min_seats: 5, licenses: 0 }).licenses === 'Licences must be at least 1, or tick Unlimited');

console.log('  --- money ---');
t('a monthly discount must be below the monthly price', has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 18, 18, true) }), 'monthly_cost.discount_price'));
t('a lower monthly discount passes', !has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 18, 15, true) }), 'monthly_cost.discount_price'));
t('a discount that is switched on needs a value', has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 18, '', true) }), 'monthly_cost.discount_price'));
t('a discount that is switched off is ignored', !has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 18, 999, false) }), 'monthly_cost.discount_price'));
t("Ultimate's production yearly row (24 -> 378) is rejected", has(errorsOf({ ...valid(), yearly_cost: cost('YEARLY', 24, 378, true) }), 'yearly_cost.discount_price'));
t("Starter's production yearly row (216 -> 162) passes", !has(errorsOf({ ...valid(), yearly_cost: cost('YEARLY', 216, 162, true) }), 'yearly_cost.discount_price'));
t('a yearly discount on a free plan (0 -> 10) is refused, as the API would', has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 0), yearly_cost: cost('YEARLY', 0, 10, true) }), 'yearly_cost.discount_price'));
t('a free plan with the yearly discount switched off is fine', !has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 0), yearly_cost: cost('YEARLY', 0) }), 'yearly_cost'));
t('three decimal places are refused', has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', '18.005') }), 'monthly_cost.original_price'));
t('a negative price is refused', has(errorsOf({ ...valid(), per_gb_price: -1 }), 'per_gb_price'));
t('a free plan at $0.00 is allowed', !has(errorsOf({ ...valid(), monthly_cost: cost('MONTHLY', 0) }), 'monthly_cost'));

console.log('  --- pricing page ---');
t('nine bullets are too many', has(errorsOf({ ...valid(), pricing_bullets: Array(9).fill('x').join('\n') }), 'pricing_bullets'));
t('eight bullets are fine', !has(errorsOf({ ...valid(), pricing_bullets: Array(8).fill('x').join('\n') }), 'pricing_bullets'));
t('blank lines do not count as bullets', !has(errorsOf({ ...valid(), pricing_bullets: 'a\n\n\nb\n\n' }), 'pricing_bullets'));
t('an 81-character bullet is too long', has(errorsOf({ ...valid(), pricing_bullets: 'x'.repeat(81) }), 'pricing_bullets'));
t('position must be a whole number', has(errorsOf({ ...valid(), sort_order: 1.5 }), 'sort_order'));

console.log('  --- names are trimmed before they are judged ---');
t("'  Custom plan  ' passes and would be saved trimmed", !has(errorsOf({ ...valid(), plan_name: '  Custom plan  ' }), 'plan_name'));
t("'  ab  ' is two characters, not six", has(errorsOf({ ...valid(), plan_name: '  ab  ' }), 'plan_name'));

console.log('  --- AI fields are required only when the feature is on ---');
t('AI chat on and no message rate: required', has(errorsOf({ ...valid(), ai_message_rate: '' }, { hasAiChatAccess: true }), 'ai_message_rate'));
t('AI chat off and no message rate: fine', !has(errorsOf({ ...valid(), ai_message_rate: '' }, { hasAiChatAccess: false }), 'ai_message_rate'));
t('AI voice on and no free minutes: required', has(errorsOf({ ...valid(), ai_call_free_minutes: '' }, { hasAiVoiceAccess: true }), 'ai_call_free_minutes'));
t('free minutes over 6 digits are refused', has(errorsOf({ ...valid(), ai_call_free_minutes: 1234567 }, { hasAiVoiceAccess: true }), 'ai_call_free_minutes'));

console.log('  --- product, tier and pricing model ---');
t('a missing product is caught', has(errorsOf({ ...valid(), product_line: {} }), 'product_line'));
t('a missing tier name is caught', errorsOf({ ...valid(), tier: '' }).tier === 'Tier name is required');
t('a tier name over 40 characters is caught', errorsOf({ ...valid(), tier: 'x'.repeat(41) }).tier === 'Tier name can be at most 40 characters');
t('a missing ladder position is caught', errorsOf({ ...valid(), tier_rank: '' }).tier_rank === 'Position in the ladder is required');
t('a ladder position over 99 is caught', errorsOf({ ...valid(), tier_rank: 100 }).tier_rank === 'Position in the ladder can be 0 to 99');
t('a missing pricing model is caught', has(errorsOf({ ...valid(), billing_model: {} }), 'billing_model'));
t('minimum seats is required on a per-user plan', errorsOf({ ...valid(), min_seats: '' }).min_seats === 'Minimum seats is required');
t('minimum seats below 1 is caught', errorsOf({ ...valid(), min_seats: 0 }).min_seats === 'Minimum seats must be at least 1');

console.log('  --- a conversation pool is not sold by the seat ---');
{
  /* A pool plan: one price a month for the whole pool, no seats, no yearly row. */
  const pool = () => ({ ...valid(), billing_model: option('Conversation pool', 'POOL'), min_seats: '', licenses: '', pool_size: 2000 });
  t('a pool plan with a pool size saves', Object.keys(errorsOf(pool())).length === 0);
  t('a pool plan without a pool size is caught', errorsOf({ ...pool(), pool_size: '' }).pool_size === 'Conversations included each month is required');
  t('a pool size of 0 is caught', errorsOf({ ...pool(), pool_size: 0 }).pool_size === 'Conversations included each month must be at least 1');
  t('the hidden yearly discount does not block a pool plan', !has(errorsOf({ ...pool(), yearly_cost: cost('YEARLY', 216, 900, true) }), 'yearly_cost'));
  t('a pool plan still needs its monthly price', has(errorsOf({ ...pool(), monthly_cost: cost('MONTHLY', '') }), 'monthly_cost'));
}

console.log('  --- a quote-only plan publishes no price ---');
{
  const quote = () => ({ ...valid(), billing_model: option('Quote only, price hidden', 'QUOTE'), min_seats: '', licenses: '', monthly_cost: cost('MONTHLY', ''), yearly_cost: cost('YEARLY', '') });
  t('no price and no seats are asked for', Object.keys(errorsOf(quote())).length === 0);
  t('a stale discount left behind does not block the save', !has(errorsOf({ ...quote(), monthly_cost: cost('MONTHLY', 24, 900, true) }), 'monthly_cost'));
  t('the numbers it includes are still asked for', has(errorsOf({ ...quote(), did_count: '' }), 'did_count'));
}

console.log('  --- a plan saved before product lines existed ---');
{
  /* Every plan in production carries billing_model PER_SEAT, but a row that
     reaches the drawer without one is charged per user - the column default. */
  const legacy = { ...valid(), billing_model: {} };
  t('a blank pricing model still demands licences', has(errorsOf({ ...legacy, licenses: '' }), 'licenses'));
  t('a blank pricing model still demands a monthly price', has(errorsOf({ ...legacy, monthly_cost: cost('MONTHLY', '') }), 'monthly_cost'));
}

console.log('  --- the drawer can say which section is wrong ---');
{
  const sections = sectionsWithErrors({ plan_name: {}, licenses: {}, did_count: {}, fax_rate_card_uuid: {} });
  t('three sections are reported', sections.length === 3);
  t('in drawer order', sections.map((s) => s.id).join(',') === 'basics,seats,rates');
  t('with a count per section', sections.find((s) => s.id === 'seats').count === 2);
  t('no errors, no sections', sectionsWithErrors({}).length === 0 && sectionsWithErrors(undefined).length === 0);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
