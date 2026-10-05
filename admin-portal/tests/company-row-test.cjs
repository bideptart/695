/* One company on the Companies list: its status, plan, period, seats and
 * wallet, and the header's figures - said only from what the row carries.
 */
const R = require('./bundle-source.cjs')('src/components/Company/companyRow.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const NOW = new Date(Date.UTC(2026, 9, 5, 9, 0, 0));

console.log('  --- status: the one rule shared with the Manage drawer ---');
const W = R.statusWords;
t('active', W({ plan_status: 'ACTIVE', is_trial: 'N' }).word === 'Active' && W({ plan_status: 'ACTIVE' }).tone === 'green');
t('a trial is still Active (the plan says Trial)', W({ plan_status: 'ACTIVE', is_trial: 'Y' }).word === 'Active');
t('expired', W({ plan_status: 'EXPIRED' }).word === 'Expired' && W({ plan_status: 'EXPIRED' }).tone === 'red');
t('suspended', W({ plan_status: 'SUSPENDED' }).word === 'Suspended');
t('inactive is Deactivated, as STATUS_WORD says', W({ plan_status: 'INACTIVE' }).word === 'Deactivated');
t('lower case is read too', W({ plan_status: 'active' }).word === 'Active');
let u = W({ plan_status: null, email_verified: false, payment_verified: 0, free_did: false });
t('no status and nothing verified is Registration pending (the server\'s own rule)', u.word === 'Registration pending' && u.kind === 'registration-pending');
t('and says the server sent no status', /sent no status/.test(u.title));
u = W({ plan_status: 'PENDING', email_verified: true, payment_verified: false, free_did: false });
t('another value with something verified is No status', u.word === 'No status' && u.kind === 'none');
t('with the raw value in its title', /"PENDING"/.test(u.title));
u = W({ plan_status: '', email_verified: null, payment_verified: false, free_did: false });
t('a flag not sent does not make the rule match', u.word === 'No status');
t('never a bare dash', [W({}), W({ plan_status: '---' })].every((x) => x.word && x.word !== '—' && x.word !== '---'));
t('the rule on its own', R.isRegistrationPending({ email_verified: 0, payment_verified: 'N', free_did: false }) && !R.isRegistrationPending({ email_verified: 1, payment_verified: 0, free_did: 0 }));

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
