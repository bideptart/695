/* The dashboard's figures, read from what the server sent.
 *
 * The rules pinned here: a figure the server did not send is null - never a
 * nought; a month that has not happened is not drawn as a fall to nothing; the
 * call series' stand-in of noughts is not passed off as call counts; billing
 * groups add up to the server's own total; and "needs attention" says only
 * what the answers say.
 */
const D = require('./bundle-source.cjs')('src/components/Dashboard/dashboard.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const NOW = new Date(2026, 9, 3, 14, 0, 0); // 3 Oct 2026
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const year = (make) => MONTHS.map((label, i) => ({ label, ...make(i) }));

const answer = {
  success: true,
  data: {
    message: 'Success',
    result: {
      userGraph: { title: 'Yearly Users Summary for 2026', data: year((i) => ({ total: i + 1, new: 0, inactive: 0, active: i, expired: 0 })) },
      companyGraph: { title: 'Yearly Company Summary for 2026', data: year((i) => ({ total: 2, active: 1, expired: 1 })) },
      billingGraph: {
        title: 'Yearly Billings Summary for 2026',
        data: year((i) => ({ total: 100.5, plan_purchase: 40, plan_renew: 10, monthly_charges: 0, license: 0, did: 20, did_renew: 5, topup: 15, account_refill: 0, storage_purchase: 0, failed_payment: i === 9 ? 12.25 : 0 })),
      },
      didNumberGraph: { title: 'Yearly DID Number Summary for 2026', data: year(() => ({ total: 3, purchase: 2, buy_count: 0, release: 1, deactivate: 1 })) },
      meetingGraph: {},
      callGraph: { title: 'Yearly Call Summary for 2026', data: year(() => ({ total: 0, inbound: 0, outbound: 0 })) },
    },
  },
};

console.log('  --- the six series ---');
let s = D.readDashboardSeries(answer, NOW);
t('all six are read', s && Object.keys(s).length === 6);
t('the year is the one in the title', s.users.year === 2026);
t('a month that happened carries its figure', s.users.months[9].values.total === 10);
t('a month to come is not a nought', s.users.months[10].values.total === null && s.users.months[10].happened === false);
t('the year so far adds the months that happened only', D.yearSoFarOf(s.users, 'total') === 55);
t('this month is the current one', D.thisMonthOf(s.users, 'total', NOW) === 10);
t('a source that sent {} is not sent', s.meetings.state === 'not-sent');
t('and has no figures', D.yearSoFarOf(s.meetings, 'total') === null && D.thisMonthOf(s.meetings, 'total', NOW) === null);
t('the call stand-in of noughts is said as a stand-in', s.calls.state === 'stand-in');
t('and gives no call count', D.yearSoFarOf(s.calls, 'total') === null);
const realCalls = JSON.parse(JSON.stringify(answer));
realCalls.data.result.callGraph.data[2].total = 4;
t('a call series with one real figure is read', D.readDashboardSeries(realCalls, NOW).calls.state === 'ready');
const extraField = JSON.parse(JSON.stringify(answer));
extraField.data.result.callGraph.data = extraField.data.result.callGraph.data.map((m) => ({ ...m, missed: 0 }));
t('noughts with other fields are not taken for the stand-in', D.readDashboardSeries(extraField, NOW).calls.state === 'ready');
t('an answer without the series is null', D.readDashboardSeries({ success: true, data: { result: { rows: [] } } }, NOW) === null);
t('the old empty-array shape is not sent, not zero', D.readDashboardSeries({ data: { result: { userGraph: [], billingGraph: [] } } }, NOW).users.state === 'not-sent');
const textFigures = JSON.parse(JSON.stringify(answer));
textFigures.data.result.userGraph.data[0].total = '7';
textFigures.data.result.userGraph.data[1].total = 'n/a';
const tf = D.readDashboardSeries(textFigures, NOW);
t('a figure sent as text is read', tf.users.months[0].values.total === 7);
t('a figure that is not one is null', tf.users.months[1].values.total === null);
const lastYear = JSON.parse(JSON.stringify(answer));
lastYear.data.result.userGraph.title = 'Yearly Users Summary for 2025';
t('every month of a past year happened', D.readDashboardSeries(lastYear, NOW).users.months.every((m) => m.happened));
t('and it has no "this month"', D.thisMonthOf(D.readDashboardSeries(lastYear, NOW).users, 'total', NOW) === null);

console.log('  --- billing ---');
const groups = D.billingGroups(s.billing);
t('four groups and Other', groups.map((g) => g.key).join() === 'plans,numbers,topups,storage,other');
t('plans add plan purchase and renewal', groups[0].values[0] === 50);
t('numbers add numbers and their renewal', groups[1].values[0] === 25);
t('what no group holds is Other', groups[4].values[0] === 10.5);
t('the groups add up to the server total', groups.reduce((sum, g) => sum + (g.values[3] || 0), 0) === 100.5);
t('a month to come has no amount', groups.every((g) => g.values[11] === null));
t('failed payments this month', D.thisMonthOf(s.billing, 'failed_payment', NOW) === 12.25);

console.log('  --- companies by state ---');
const logs = { success: true, data: { message: 'Success', result: { logs: [
  { key: 'total', count: 41 }, { key: 'active_plan', count: 30 }, { key: 'inactive_plan', count: 2 }, { key: 'expired_plan', count: 5 },
  { key: 'trial_plan', count: 4 }, { key: 'registration_pending', count: 3 }, { key: 'today_new_companies', count: 1 },
  { key: 'upcoming_renew_plan', count: 2, date: '2026-10-05' },
], rows: [] } } };
const c = D.readCompanyCounts(logs);
t('the total', c.total === 41);
t('active, inactive, expired, trial', c.active === 30 && c.inactive === 2 && c.expired === 5 && c.trial === 4);
t('a count the server did not send is null', c.yearly === null && c.todayExpired === null);
t('renewals and their day', c.renewSoon === 2 && c.renewOn === '2026-10-05');
t('a list without logs is null', D.readCompanyCounts({ data: { result: { rows: [] } } }) === null);
t('a count that is not a number is null', D.readCompanyCounts({ data: { result: { logs: [{ key: 'total', count: 'lots' }] } } }).total === null);

console.log('  --- plan mix ---');
const plans = { success: true, data: { result: { rows: [
  { uuid: 'p-a', plan_name: 'Starter', status: 'A', product_line: 'BUSINESS', companies_count: 3, companies_active_count: 2, on_pricing_page: { shown: true } },
  { uuid: 'p-b', plan_name: 'Ultimate', status: 'A', product_line: 'BUSINESS', companies_count: 9, companies_active_count: 9, on_pricing_page: { shown: true } },
  { uuid: 'p-c', plan_name: 'Old', status: 'D', product_line: 'CX', companies_count: null, companies_active_count: null, on_pricing_page: { shown: false, reason: 'deactivated' } },
] } } };
const m = D.readPlanMix(plans);
t('most companies first', m.rows[0].name === 'Ultimate' && m.rows[1].name === 'Starter');
t('a count the server could not read sorts last and stays null', m.rows[2].companies === null);
t('counted plans', m.plansActive === 2 && m.plansDeactivated === 1 && m.plansOnPricingPage === 2);
t('companies on plans add what was counted', m.companiesOnPlans === 12);
t('the counts were sent', m.countsSent === true);
t('a clear leader', m.leader && m.leader.name === 'Ultimate');
const older = D.readPlanMix({ data: { result: { rows: [{ uuid: 'p-a', plan_name: 'Starter', status: 'A' }] } } });
t('a server without the counts: not sent, and no figure', older.countsSent === false && older.rows[0].companies === null && older.companiesOnPlans === null);
t('an id is kept as it came', D.readPlanMix({ data: { result: { rows: [{ uuid: 'a7c0e1d2-f3g4-5678-h9j0-12345678wxyz', plan_name: 'X' }] } } }).rows[0].id === 'a7c0e1d2-f3g4-5678-h9j0-12345678wxyz');

console.log('  --- fax lines ---');
t('the total of live lines', D.readFaxTotal({ success: true, data: { result: { total: 17, rows: [] } } }) === 17);
t('a genuine nought is a nought', D.readFaxTotal({ data: { result: { total: 0, rows: [] } } }) === 0);
t('no total is null', D.readFaxTotal({ data: { result: { rows: [] } } }) === null);

console.log('  --- needs attention ---');
const money = (v) => `$${v.toFixed(2)}`;
let items = D.attentionItems({ companies: c, runDry: ['NY (local)', 'TX (local)'], billing: s.billing, now: NOW, money });
t('failed payments first', items[0].key === 'failed-payments' && items[0].title === '$12.25 in failed payments in October');
t('expired plans', items.some((i) => i.key === 'expired' && i.title === '5 companies have an expired plan'));
t('renewals on their day', items.some((i) => i.key === 'renewals' && i.title === '2 plans renew on 5 Oct'));
t('stalled sign-ups', items.some((i) => i.key === 'pending' && i.title === '3 sign-ups have not finished registering'));
t('inactive companies, last', items[items.length - 1].key === 'inactive');
t('stock run dry, by region', items.some((i) => i.key === 'stock-dry' && i.detail.startsWith('NY (local), TX (local)')));
t('every item links to its screen', items.every((i) => i.to.startsWith('/')));
items = D.attentionItems({ companies: { ...c, expired: 0, renewSoon: 0, pending: 0, inactive: 0 }, runDry: [], billing: null, now: NOW, money });
t('nothing to say says nothing', items.length === 0);
items = D.attentionItems({ companies: null, runDry: null, billing: null, now: NOW, money });
t('nothing known invents nothing', items.length === 0);
items = D.attentionItems({ companies: { ...c, expired: 1, renewSoon: 1, pending: 1, inactive: 1, renewOn: null }, runDry: null, billing: null, now: NOW, money });
t('one is said as one', items.some((i) => i.title === '1 company has an expired plan') && items.some((i) => i.title === '1 company is inactive'));
t('a renewal with no day says when', items.some((i) => i.title === '1 plan renews in two days'));

console.log('  --- words and scale ---');
t('money', D.moneyText(1234.5) === '$1,234.50');
t('money, short', D.moneyText(12431.5, true) === '$12.4k' && D.moneyText(2500000, true) === '$2.5M');
t('small money is never shortened', D.moneyText(9999.99, true) === '$9,999.99');
t('a negative amount keeps its sign', D.moneyText(-5) === '-$5.00');
t('counts', D.countText(1240) === '1,240' && D.countText(12400, true) === '12.4k');
t('ticks from nought', D.niceTicks(37)[0] === 0 && D.niceTicks(37).at(-1) >= 37);
t('round steps', JSON.stringify(D.niceTicks(37)) === JSON.stringify([0, 10, 20, 30, 40]));
t('no half a company', D.niceTicks(3).every((v) => Number.isInteger(v)));
t('an empty chart still has an axis', JSON.stringify(D.niceTicks(0)) === JSON.stringify([0, 1]));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
