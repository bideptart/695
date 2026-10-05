/* What the Plans screens say beyond lib/planState: where a plan stands on the
 * pricing page in one line, what a discount or a year saves, and a card's
 * place in plain words - all arithmetic on figures the plan already carries.
 */
const W = require('./bundle-source.cjs')('src/components/Plans/planWords.ts');
const S = require('./bundle-source.cjs')('src/lib/planState.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const cost = (monthly, yearly, yearlyList) => [
  { type: 'MONTHLY', original_price: monthly, discount_enabled: false },
  { type: 'YEARLY', original_price: yearlyList ?? yearly, discount_price: yearly, discount_enabled: yearlyList !== undefined },
];
const plan = (extra = {}) => S.planState({ uuid: 'p', plan_name: 'Starter', status: 'A', product_line: 'BUSINESS', cost: cost(17.35, 166.56, 208.2), on_pricing_page: { shown: true }, fax_rate_card_uuid: 'rc', ...extra });

console.log('  --- where it stands on the pricing page ---');
let v = W.visibilityOf(plan());
t('shown', v.text === 'On the pricing page' && v.tone === 'shown');
v = W.visibilityOf(plan({ on_pricing_page: { shown: false, reason: 'hidden' } }));
t('hidden, with the reason', v.text === 'Not shown: hidden' && v.tone === 'off' && /Not shown because/.test(v.title));
v = W.visibilityOf(plan({ status: 'D', on_pricing_page: { shown: false, reason: 'deactivated' } }));
t('deactivated, in lower case as the reason', v.text === 'Not shown: deactivated');
v = W.visibilityOf(plan({ on_pricing_page: { shown: true, reason: 'no price' } }));
t('shown without a price warns', v.text === 'On the pricing page: no price' && v.tone === 'warn');
v = W.visibilityOf(S.planState({ uuid: 'p', plan_name: 'X', status: 'A' }));
t('worked out here is marked', / \*$/.test(v.text));

console.log('  --- savings ---');
const p = plan();
t('a discount saves its share of the list price', W.savingOf(p.annual) === 20);
t('no discount, no saving', W.savingOf(p.monthly) === null);
t('a year a month at a time', W.perMonthOf(p.annual) === '$13.88');
t('a year against twelve months', W.yearSavingOf(p.monthly, p.annual) === 20);
t('a year dearer than twelve months saves nothing', W.yearSavingOf(plan({ cost: cost(10, 130) }).monthly, plan({ cost: cost(10, 130) }).annual) === null);
const quoted = plan({ billing_model: 'QUOTE' });
t('a quoted plan has no saving and no month', W.savingOf(quoted.annual) === null && W.perMonthOf(quoted.annual) === null && W.yearSavingOf(quoted.monthly, quoted.annual) === null);
const unpriced = plan({ cost: [] });
t('no price set, no saving', W.savingOf(unpriced.annual) === null && W.perMonthOf(unpriced.annual) === null);

console.log('  --- places in words ---');
t('ordinals', ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st'].join() === [1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(W.ordinal).join());
let w = W.placeWords(2, { tierRank: 3, sortOrder: 5 });
t('the card and the order the form sets', w.card === '2nd card' && w.order === 'Tier step 3 · page order 5');
w = W.placeWords(1, { tierRank: 0, sortOrder: 0 });
t('no order set says none', w.order === '');

console.log('  --- quiet tags ---');
let tags = W.quietTagsOf(plan());
t('a fax rate card', tags.length === 1 && tags[0].text === 'Fax rate card' && !tags[0].warn);
tags = W.quietTagsOf(plan({ fax_rate_card_uuid: '', trial_period: 14, is_sales_led: 1 }));
t('none warns', tags[0].warn && /no fax rate card/i.test(tags[0].text));
t('a trial', tags.some((tag) => tag.text === '14-day trial'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
