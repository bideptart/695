/* Moving a company to another plan: what the screen says before it is done.
 *
 * Each sentence is held to what `POST /api/admin/company-ops/plan` does
 * (default-api, Admin/CompanyOpsController.plan, read on 2 Oct 2026): it is
 * immediate, charges nothing, snapshots the new plan's price for the
 * company's own cycle, leaves what the company holds alone, replaces the
 * feature tree with the plan's own, and refuses a plan that is not active.
 */
const C = require('./build/plan-change.cjs');
const S = require('./build/plan-state.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const cost = (monthly) => [
  { type: 'MONTHLY', original_price: monthly, discount_enabled: false },
  { type: 'QUARTERLY', original_price: monthly * 3, discount_enabled: false },
  { type: 'SIX_MONTH', original_price: monthly * 6, discount_enabled: false },
  { type: 'YEARLY', original_price: monthly * 12, discount_enabled: false },
];
const plan = (over = {}) => S.planState({ uuid: 'p-starter', plan_name: 'Starter', product_line: 'BUSINESS', billing_model: 'PER_SEAT', status: 'A', show_on_pricing: 1, licenses: 50, cost: cost(18), ...over });
const pro = plan({ uuid: 'p-pro', plan_name: 'Professional', licenses: 100, cost: cost(25) });
const input = (over = {}) => ({ companyName: 'Acme Ltd', current: plan(), chosen: pro, currentSeats: 5, seats: 5, cycleMonths: 1, renewsOn: '2026-11-02', heldSwitchesKept: false, ...over });
const line = (effects, about) => (effects.lines.find((l) => l.about === about) || {}).text || '';

console.log('  --- a plain move ---');
{
  const e = C.planChangeEffects(input());
  t('nothing stops it', e.blockers.length === 0);
  t('it says it happens at once, and is not held for the renewal', /^At once/.test(line(e, 'When')) && /not held for the renewal/.test(line(e, 'When')));
  t('nothing is charged or refunded now', /Nothing is charged and nothing is refunded/.test(line(e, 'Now')));
  t('the end date, status and wallet stay', /end date \(2026-11-02\), the status and the wallet stay/.test(line(e, 'Now')));
  t('the price follows the new plan from the next renewal, with the date', /From its next renewal on 2026-11-02 the company pays the new plan's price as it stands today/.test(line(e, 'Price')));
  t('the figure is the new plan\'s own, for the company\'s cycle and seats', /\$25\.00 a seat for a month, for 5 seats/.test(line(e, 'Price')));
  t('the cycle is said to stay', /billing cycle stays monthly; this does not change it/.test(line(e, 'Price')));
  t('held add-ons stay held, at the price each was bought at', /stay held, at the price each was bought at/.test(line(e, 'Add-ons it holds')));
  t('one the new plan includes costs nothing from the next renewal', /one the new plan includes costs nothing/.test(line(e, 'Add-ons it holds')));
  t('one the new plan does not sell stays held', /does not sell stays held and goes on renewing/.test(line(e, 'Add-ons it holds')));
  t('a waiting request of the company\'s own is not withdrawn', /not withdrawn by this/.test(line(e, 'A change it has waiting')));
  t('the confirm line names the company, the plan and the seats', e.summary === 'Move Acme Ltd to Professional with 5 seats, at once?');
}

console.log('  --- what held add-ons switched on: only "kept" when the server is known to keep it ---');
{
  const unknown = C.planChangeEffects(input({ heldSwitchesKept: false }));
  t('not known: the weaker sentence that is true either way', /back on by that add-on's next renewal at the latest/.test(line(unknown, 'What they switched on')));
  t('and it does not say "kept"', !/^Kept/.test(line(unknown, 'What they switched on')));
  const known = C.planChangeEffects(input({ heldSwitchesKept: true }));
  t('known: kept', /^Kept\./.test(line(known, 'What they switched on')) && /stays on/.test(line(known, 'What they switched on')));
  t('a plan list whose rows carry `addons` proves the wiring is there', C.heldSwitchesKept([{ uuid: 'a', addons: [] }]) === true && C.heldSwitchesKept([{ uuid: 'a', addons: null }]) === true);
  t('a plan list without it proves nothing', C.heldSwitchesKept([{ uuid: 'a' }, { uuid: 'b' }]) === false && C.heldSwitchesKept([]) === false);
}

console.log('  --- the price for the company\'s own cycle ---');
{
  const yearly = C.planChangeEffects(input({ cycleMonths: 12 }));
  t('a yearly company is shown the yearly price', /\$300\.00 a seat for a year, for 5 seats/.test(line(yearly, 'Price')) && /stays annual/.test(line(yearly, 'Price')));
  const quarterly = C.planChangeEffects(input({ cycleMonths: 3, seats: 1 }));
  t('a company billed every 3 months is shown that price, and one seat is singular', /\$75\.00 a seat for 3 months, for 1 seat\./.test(line(quarterly, 'Price')) && /stays every 3 months/.test(line(quarterly, 'Price')));
  const noRow = C.planChangeEffects(input({ cycleMonths: 12, chosen: plan({ uuid: 'p-m', plan_name: 'Monthly only', cost: [{ type: 'MONTHLY', original_price: 10 }] }) }));
  const price = noRow.lines.find((l) => l.about === 'Price');
  t('a plan with no price for that cycle says "not set" - as a warning, and never as $0', price.tone === 'warning' && /is not set/.test(price.text) && !/\$0/.test(price.text));
  const quote = C.planChangeEffects(input({ chosen: plan({ uuid: 'p-q', plan_name: 'Enterprise', billing_model: 'QUOTE' }) })).lines.find((l) => l.about === 'Price');
  t('a quoted plan says there is no price on it', quote.tone === 'warning' && /quoted plan/.test(quote.text) && !/\$/.test(quote.text));
  const free = C.planChangeEffects(input({ chosen: plan({ uuid: 'p-f', plan_name: 'Basic', cost: cost(0) }) }));
  t('a free plan says the company is charged nothing for the plan', /charged nothing for the plan/.test(line(free, 'Price')));
  const noCycle = C.planChangeEffects(input({ cycleMonths: null }));
  t('a cycle that is not known prints no figure', /cannot be shown/.test(line(noCycle, 'Price')) && !/\$/.test(line(noCycle, 'Price')));
  const pool = C.planChangeEffects(input({ chosen: plan({ uuid: 'p-pool', plan_name: 'AI pool', billing_model: 'POOL', cost: cost(400) }) }));
  t('a pool is priced for the pool, not by the seat', /\$400\.00 for the pool for a month\./.test(line(pool, 'Price')));
  const noDate = C.planChangeEffects(input({ renewsOn: null }));
  t('with no end date known, no date is made up', /From its next renewal the company pays/.test(line(noDate, 'Price')) && !/\(\)/.test(line(noDate, 'Now')));
}

console.log('  --- what the server would refuse is said, and Save is not offered ---');
{
  const dead = C.planChangeEffects(input({ chosen: plan({ uuid: 'p-old', plan_name: 'Retired', status: 'D' }) }));
  t('a deactivated plan: the server\'s own refusal is quoted', dead.blockers.includes(C.DEACTIVATED_REFUSED) && /That plan is not active\./.test(C.DEACTIVATED_REFUSED));
  t('and how to get past it', /activate the plan first/.test(C.DEACTIVATED_REFUSED));
  const over = C.planChangeEffects(input({ seats: 101 }));
  t('more seats than the plan holds', over.blockers.includes('This plan holds up to 100 seats.'));
  t('an unlimited plan has no ceiling to pass', C.planChangeEffects(input({ seats: 5000, chosen: plan({ uuid: 'p-u', plan_name: 'Unlimited', licenses: 0 }) })).blockers.length === 0);
  t('seats that are not a whole number of at least 1', C.planChangeEffects(input({ seats: 0 })).blockers.includes(C.SEATS_WHOLE) && C.planChangeEffects(input({ seats: 2.5 })).blockers.includes(C.SEATS_WHOLE) && C.planChangeEffects(input({ seats: NaN })).blockers.includes(C.SEATS_WHOLE));
  const same = C.planChangeEffects(input({ chosen: plan() }));
  t('the same plan with the same seats changes nothing', same.blockers.includes(C.NOTHING_TO_CHANGE));
  const seatsOnly = C.planChangeEffects(input({ chosen: plan(), seats: 8 }));
  t('the same plan with other seats is a change of seats, and says so', seatsOnly.blockers.length === 0 && seatsOnly.summary === 'Give Acme Ltd 8 seats on Starter, at once?');
  t('nothing chosen', C.planChangeEffects(input({ chosen: null })).blockers[0] === C.CHOOSE_A_PLAN);
}

console.log('  --- a move between product lines is pointed out ---');
{
  const across = C.planChangeEffects(input({ chosen: plan({ uuid: 'p-cx', plan_name: 'Support Essentials', product_line: 'CX' }) }));
  t('from Business phone to Support', line(across, 'Product line') === 'This moves the company from the Business phone line to the Support line.');
  t('a move inside a line says nothing about lines', line(C.planChangeEffects(input()), 'Product line') === '');
  t('a company whose own plan is not in the list is still told the rest', C.planChangeEffects(input({ current: null })).lines.length >= 5);
}

console.log('  --- several companies at once ---');
{
  const lines = C.bulkPlanChangeLines(pro, false);
  const about = (name) => (lines.find((l) => l.about === name) || {}).text || '';
  t('it says it happens at once, company by company', /^At once, one company after another/.test(about('When')));
  t('no figure is printed: each company has its own cycle and seats', !/\$/.test(lines.map((l) => l.text).join(' ')) && /its own billing cycle and seats/.test(about('Price')));
  t('held add-ons, in the same words as for one company', about('Add-ons they hold') === line(C.planChangeEffects(input()), 'Add-ons it holds'));
  t('the switches, by what the server is known to do', /at the latest/.test(about('What they switched on')) && /^Kept/.test(C.bulkPlanChangeLines(pro, true).find((l) => l.about === 'What they switched on').text));
  t('a quoted plan is warned about', C.bulkPlanChangeLines(plan({ billing_model: 'QUOTE' }), false).find((l) => l.about === 'Price').tone === 'warning');
  t('nothing chosen, nothing said', C.bulkPlanChangeLines(null, false).length === 0);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
