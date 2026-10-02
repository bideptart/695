/* What the console claims about the business.
 *
 * These numbers drive decisions - who to chase, what is committed, who is about
 * to lapse - so the edges matter more than the happy path. The fixture mirrors
 * the real platform on 9 Sep 2026: 23 companies, 16 active, 6 expired, 3 on
 * trial, 19 in India, Ultimate/Starter/Professional/Basic.
 */
const S = require('./company-stats.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const NOW = new Date('2026-09-09T00:00:00Z');
const day = (n) => new Date(NOW.getTime() + n * 86400000).toISOString();
const C = (o) => Object.assign({
  uuid: 'u', name: 'Acme', plan_status: 'ACTIVE', is_trial: 'N', payment_status: 1,
  country: 'IN', licenses: 10, plan_expiration_date: day(90), plan: { plan_name: 'Ultimate', cost: 42 },
}, o);

console.log('  --- what needs attention ---');
const rows = [
  C({}), C({ plan_status: 'EXPIRED' }), C({ is_trial: 'Y' }),
  C({ payment_status: 0 }), C({ plan_expiration_date: day(10) }),
  C({ plan_expiration_date: day(31) }), C({ plan_expiration_date: day(-5) }),
];
let a = S.attention(rows, NOW);
t('active counted', a.active === 6);
t('expired counted', a.expired === 1);
t('trials counted', a.trial === 1);
t('unsettled payments counted', a.paymentIssues === 1);
t('renewal inside 30 days counted', a.expiringSoon === 1);
t('31 days away is not "soon"', a.expiringSoon !== 2);
t('already lapsed is not "expiring soon"', a.expiringSoon === 1);
t('total is every row', a.total === 7);

console.log('  --- a null payment_status is not a failure ---');
/* null means never charged, and raising it as an alarm would put every new
   company on the "needs attention" strip on day one. */
t('null is not an issue', S.attention([C({ payment_status: null })], NOW).paymentIssues === 0);
t('undefined is not an issue', S.attention([C({ payment_status: undefined })], NOW).paymentIssues === 0);
t('an explicit 0 is', S.attention([C({ payment_status: 0 })], NOW).paymentIssues === 1);
t('the string "0" is too', S.attention([C({ payment_status: '0' })], NOW).paymentIssues === 1);

console.log('  --- a missing or broken date must not crash the page ---');
t('no date at all', S.attention([C({ plan_expiration_date: null })], NOW).expiringSoon === 0);
t('rubbish in the date', S.attention([C({ plan_expiration_date: 'not-a-date' })], NOW).expiringSoon === 0);
t('no rows', S.attention([], NOW).total === 0);
t('undefined rows', S.attention(undefined, NOW).total === 0);

console.log('  --- plan and country mix ---');
const mix = [
  ...Array(13).fill(0).map(() => C({ plan: { plan_name: 'Ultimate', cost: 42 } })),
  ...Array(6).fill(0).map(() => C({ plan: { plan_name: 'Starter', cost: 12 } })),
  ...Array(3).fill(0).map(() => C({ plan: { plan_name: 'Professional', cost: 25 } })),
  C({ plan: { plan_name: 'Basic', cost: 5 } }),
];
let plans = S.planMix(mix);
t('four plans', plans.length === 4);
t('biggest first', plans[0].name === 'Ultimate' && plans[0].value === 13);
t('smallest last', plans[3].name === 'Basic' && plans[3].value === 1);
t('the biggest slice gets the first colour', plans[0].tone === 1);
t('a company with no plan is still counted', S.planMix([C({ plan: null })])[0].name === 'No plan');

let countries = S.countryMix([C({country:'IN'}), C({country:'in'}), C({country:'US'}), C({country:null})]);
t('country case is folded', countries.find((c) => c.name === 'IN').value === 2);
t('a missing country becomes Unknown', !!countries.find((c) => c.name === 'Unknown'));

console.log('  --- a long tail folds into Other ---');
const many = Array.from({ length: 12 }, (_, i) =>
  C({ plan: { plan_name: `Plan${String.fromCharCode(65 + i)}`, cost: 1 } }));
const folded = S.planMix(many);
t('never more than eight slices', folded.length === 8);
t('the last one is Other', folded[7].name === 'Other');
t('nothing is lost in the fold',
  folded.reduce((s, x) => s + x.value, 0) === 12);

console.log('  --- committed monthly revenue ---');
const breakdown = [
  { company_count: 13, plan: { plan_name: 'Ultimate', cost: 42 } },
  { company_count: 6, plan: { plan_name: 'Starter', cost: 12 } },
];
t('count times price, summed', S.monthlyCommitted(breakdown) === 13 * 42 + 6 * 12);
t('string numbers from the driver still add up',
  S.monthlyCommitted([{ company_count: '13', plan: { cost: '42' } }]) === 546);
t('a missing price is zero, not NaN', S.monthlyCommitted([{ company_count: 5, plan: null }]) === 0);
t('no breakdown is zero', S.monthlyCommitted(undefined) === 0);
t('by value, Ultimate leads', S.revenueByPlan(breakdown)[0].name === 'Ultimate');

console.log('  --- renewals to chase ---');
const renewals = S.upcomingRenewals([
  C({ name: 'Later',  plan_expiration_date: day(20) }),
  C({ name: 'Sooner', plan_expiration_date: day(3) }),
  C({ name: 'Gone',   plan_expiration_date: day(-2) }),
  C({ name: 'Distant',plan_expiration_date: day(60) }),
], 30, NOW);
t('only the ones inside the window', renewals.length === 2);
t('soonest first', renewals[0].name === 'Sooner');
t('days left is counted', renewals[0].daysLeft === 3);
t('already lapsed is excluded', !renewals.find((r) => r.name === 'Gone'));
t('beyond the window is excluded', !renewals.find((r) => r.name === 'Distant'));
t('the date is plain', /^\d{4}-\d{2}-\d{2}$/.test(renewals[0].date));

console.log('  --- seats ---');
t('licences add up', S.totalLicences([C({ licenses: 10 }), C({ licenses: '5' }), C({ licenses: null })]) === 15);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
