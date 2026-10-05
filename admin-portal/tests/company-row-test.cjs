/* One company on the Companies list: its status, plan, period, seats and
 * wallet, and the header's figures - said only from what the row carries.
 */
const R = require('./bundle-source.cjs')('src/components/Company/companyRow.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const NOW = new Date(Date.UTC(2026, 9, 5, 9, 0, 0));

console.log('  --- status ---');
t('active', R.statusOf({ plan_status: 'ACTIVE', is_trial: 'N' }).word === 'Active' && R.statusOf({ plan_status: 'ACTIVE' }).tone === 'green');
t('active on a trial is Trial', R.statusOf({ plan_status: 'ACTIVE', is_trial: 'Y' }).word === 'Trial');
t('expired', R.statusOf({ plan_status: 'EXPIRED' }).word === 'Expired' && R.statusOf({ plan_status: 'EXPIRED' }).tone === 'red');
t('inactive (the row cannot tell suspended from deactivated)', R.statusOf({ plan_status: 'INACTIVE' }).word === 'Inactive');
t('suspended when the server says so', R.statusOf({ plan_status: 'SUSPENDED' }).word === 'Suspended');
/* One rule with the Manage drawers (companyStatus): none of the four is "No status", or the server's "Registration pending". */
t('no status is said in words, never a dash', R.statusOf({}).word === 'No status');
t('another word is No status, with the stored value in the title', R.statusOf({ plan_status: 'PENDING' }).word === 'No status' && /"PENDING"/.test(R.statusOf({ plan_status: 'PENDING' }).title));
t('e-mail, payment and the free number all still to do: Registration pending', R.statusOf({ plan_status: null, email_verified: false, payment_verified: false, free_did: false }).word === 'Registration pending');

console.log('  --- the plan period ---');
let p = R.periodOf({ plan_start_date: '2026-09-23', plan_expiration_date: '2026-10-23' }, NOW);
t('ends, as a day', p.ends === 'Ends 23 Oct 2026');
t('days left', p.left === '18 days left' && p.tone === 'ok' && p.days === 18);
t('when it started, for the tooltip', p.started === 'Started 23 Sep 2026');
p = R.periodOf({ plan_expiration_date: '2026-10-01' }, NOW);
t('overdue', p.left === 'Overdue 4 days' && p.tone === 'over');
t('one day', R.periodOf({ plan_expiration_date: '2026-10-04' }, NOW).left === 'Overdue 1 day');
t('today', R.periodOf({ plan_expiration_date: '2026-10-05' }, NOW).left === 'Ends today');
t('tomorrow', R.periodOf({ plan_expiration_date: '2026-10-06T00:00:00.000Z' }, NOW).left === 'Ends tomorrow');
t('within a week is soon', R.periodOf({ plan_expiration_date: '2026-10-10' }, NOW).tone === 'soon');
p = R.periodOf({}, NOW);
t('no end date says nothing made up', p.ends === null && p.left === null && p.tone === 'none');

console.log('  --- the plan ---');
let pl = R.planOf({ plan_duration: 1, is_trial: 'N', plan: { plan_name: 'Business Professional', monthly_cost: 27.4, yearly_cost: 274 } });
t('name, cycle and the price of that cycle', pl.name === 'Business Professional' && pl.cycle === 'Monthly' && pl.price === '$27.40');
pl = R.planOf({ plan_duration: 12, plan: { plan_name: 'X', monthly_cost: 27.4, yearly_cost: 154.8 } });
t('annual is priced a year', pl.cycle === 'Annual' && pl.price === '$154.80');
pl = R.planOf({ plan_duration: 1, is_trial: 'Y', plan: { plan_name: 'X', monthly_cost: 27.4 } });
t('a trial has no price shown', pl.cycle === 'Trial' && pl.price === null);
pl = R.planOf({ plan_duration: 3, plan: { plan_name: 'X', monthly_cost: 27.4 } });
t('a cycle with no price of its own shows none', pl.cycle === 'Every 3 months' && pl.price === null);
pl = R.planOf({ plan_duration: 1, plan: { plan_name: 'X', monthly_cost: null } });
t('no price sent, none shown', pl.price === null);
t('no plan', R.planOf({}).name === null);

console.log('  --- seats and wallet ---');
let s = R.seatsOf({ licenses: 12, revoked_license_count: 1 });
t('used is the seats less the revoked', s.total === 12 && s.used === 11 && s.revoked === 1 && s.share === 92);
s = R.seatsOf({ licenses: 5 });
t('no revoked count: none revoked', s.used === 5 && s.revoked === null);
s = R.seatsOf({});
t('no seats sent: nothing made up', s.total === null && s.used === null && s.share === null);
t('wallet', R.moneyOf(250.4) === '$250.40' && R.moneyOf('1234.5') === '$1,234.50' && R.moneyOf(-3) === '-$3.00');
t('no wallet sent', R.moneyOf(null) === null && R.moneyOf('') === null);

console.log('  --- the header ---');
const logs = [{ key: 'total', count: 41 }, { key: 'active_plan', count: 30 }, { key: 'trial_plan', count: 4 }, { key: 'expired_plan', count: 5 }, { key: 'inactive_plan', count: 2 }, { key: 'registration_pending', count: 3 }, { key: 'monthly_plan', count: 22 }];
let c = R.headlineChips(logs);
t('six chips in order', c.map((x) => x.label).join() === 'Total,Active,Trial,Expired,Inactive,Registration pending');
t('each with its count', c.map((x) => x.count).join() === '41,30,4,5,2,3');
t('total clears, the rest narrow by their own key', c[0].key === null && c[1].key === 'active_plan' && c[5].key === 'registration_pending');
c = R.headlineChips([{ key: 'total_companies', count: 5 }, { key: 'active_companies', count: 3 }]);
t('an older server: its two, and they narrow nothing', c.length === 2 && c.every((x) => x.key === null));
t('a count not sent is left out', R.headlineChips([{ key: 'total', count: null }, { key: 'active_plan', count: 'x' }]).length === 0);
t('no logs, no chips', R.headlineChips(undefined).length === 0);
t('created on, as a day', R.createdOf({ created_at: '2026-05-18T09:30:00.000Z' }) === '18 May 2026');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
