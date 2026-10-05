/* A company's status as the Manage drawers say it (src/components/Company/companyStatus.ts).
 *
 * The words are the one rule of the Companies list (companyRow.statusWords,
 * held in company-row-test.cjs); what is pinned here is that the drawer says
 * exactly those words, and adds only what the drawer knows: "Suspended" when
 * the history's latest status action was a suspend, and how many days an
 * expired plan is overdue. Never a bare dash.
 */
const S = require('./bundle-source.cjs')('src/components/Company/companyStatus.ts');
const R = require('./bundle-source.cjs')('src/components/Company/companyRow.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const today = new Date(Date.UTC(2026, 9, 5, 15, 30));
const pending = { email_verified: false, payment_verified: false, free_did: false };

console.log('  --- the same words as the list ---');
const rows = [
  { plan_status: 'ACTIVE' },
  { plan_status: 'EXPIRED' },
  { plan_status: 'SUSPENDED' },
  { plan_status: 'INACTIVE' },
  { plan_status: ' active ' },
  { plan_status: null, ...pending },
  { plan_status: 'PENDING', email_verified: true, payment_verified: false, free_did: false },
  { plan_status: '', email_verified: null, payment_verified: false, free_did: false },
  {},
];
t('every row: the drawer\'s word is the list\'s word', rows.every((row) => S.companyStatus(row, { today }).word === R.statusWords(row).word));
t('and its kind and tone', rows.every((row) => S.companyStatus(row, { today }).kind === R.statusWords(row).kind && S.companyStatus(row, { today }).tone === R.statusWords(row).tone));
const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/components/Company/companyStatus.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
t('the rule is re-exported, not copied', /export \{ isRegistrationPending, statusWords \}/.test(source) && /from "\.\/companyRow"/.test(source) && !/"Registration pending"|"No status"|"Deactivated"/.test(source));
t('the four words', S.STATUS_WORDS.ACTIVE === 'Active' && S.STATUS_WORDS.EXPIRED === 'Expired' && S.STATUS_WORDS.SUSPENDED === 'Suspended' && S.STATUS_WORDS.INACTIVE === 'Deactivated');

console.log('  --- none of the four: words, never a dash ---');
let s = S.companyStatus({ plan_status: null, ...pending });
t('all three known false: Registration pending (the server\'s own rule)', s.word === 'Registration pending' && s.kind === 'registration-pending' && s.text === 'Registration pending');
s = S.companyStatus({ plan_status: null, email_verified: true, payment_verified: false, free_did: false });
t('e-mail verified: No status', s.word === 'No status' && s.kind === 'none');
s = S.companyStatus({ plan_status: 'TRIALING', email_verified: true });
t('an unknown value is No status, with the value in the title', s.word === 'No status' && /"TRIALING"/.test(s.title));
s = S.companyStatus({ email_verified: false, payment_verified: false });
t('a flag not sent is not taken as false', s.word === 'No status');
t('nothing at all is No status', S.companyStatus(null).text === 'No status' && S.companyStatus(undefined).text === 'No status');
t('never a dash', ['ACTIVE', 'EXPIRED', 'INACTIVE', 'SUSPENDED', '', null, 'X', '-'].every((v) => !/^[—–-]?$/.test(S.companyStatus({ plan_status: v }).text)));

console.log('  --- what only the drawer knows: the history ---');
s = S.companyStatus({ plan_status: 'INACTIVE' }, { lastStatusAction: 'status:SUSPENDED', today });
t('INACTIVE after a suspend is Suspended', s.word === 'Suspended' && s.kind === 'suspended');
s = S.companyStatus({ plan_status: 'INACTIVE' }, { lastStatusAction: 'status:INACTIVE', today });
t('INACTIVE after a deactivate is Deactivated', s.word === 'Deactivated' && s.kind === 'deactivated');
t('INACTIVE with no history read is Deactivated, as the list says', S.companyStatus({ plan_status: 'INACTIVE' }).word === 'Deactivated');
t('a later activate is not undone by an old suspend', S.companyStatus({ plan_status: 'ACTIVE' }, { lastStatusAction: 'status:SUSPENDED' }).word === 'Active');

console.log('  --- what only the drawer says: the days overdue ---');
s = S.companyStatus({ plan_status: 'EXPIRED', plan_expiration_date: '2026-09-23' }, { today });
t('Expired, 12 days overdue', s.word === 'Expired' && s.detail === '12 days overdue' && s.text === 'Expired · 12 days overdue');
t('and said in the title too', /12 days overdue/.test(s.title));
t('one day is one day', S.companyStatus({ plan_status: 'EXPIRED', plan_expiration_date: '2026-10-04T00:00:00.000Z' }, { today }).detail === '1 day overdue');
t('an end date of today is not overdue yet', S.companyStatus({ plan_status: 'EXPIRED', plan_expiration_date: '2026-10-05' }, { today }).text === 'Expired');
t('no end date: no days made up', S.companyStatus({ plan_status: 'EXPIRED' }, { today }).text === 'Expired');
t('only an expired plan is overdue', S.companyStatus({ plan_status: 'ACTIVE', plan_expiration_date: '2026-09-23' }, { today }).detail === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
