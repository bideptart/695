/* A company's status in words, never a bare dash (src/components/Company/companyStatus.ts).
 *
 * The rules pinned here: the four stored statuses each have their word; an
 * expired plan whose end date has passed says how many days overdue; a stored
 * INACTIVE whose latest action was a suspend is Suspended; anything else is
 * "Registration pending" only when the server's own rule holds -
 * payment_verified, free_did and email_verified all false
 * (default-api SummaryLogsService registration_pending) - and "No status"
 * otherwise, with the stored value in the title. A flag that was not sent is
 * never taken to be false.
 */
const S = require('./bundle-source.cjs')('src/components/Company/companyStatus.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const today = new Date(Date.UTC(2026, 9, 5, 15, 30));
const pending = { email_verified: false, payment_verified: false, free_did: false };

console.log('  --- the four stored statuses ---');
let s = S.companyStatus({ plan_status: 'ACTIVE' }, { today });
t('ACTIVE is Active', s.key === 'ACTIVE' && s.word === 'Active' && s.text === 'Active' && s.tone === 'good');
s = S.companyStatus({ plan_status: 'EXPIRED', plan_expiration_date: '2026-09-23' }, { today });
t('EXPIRED is Expired', s.key === 'EXPIRED' && s.word === 'Expired' && s.tone === 'bad');
t('with the days overdue once the end date has passed', s.detail === '12 days overdue' && s.text === 'Expired · 12 days overdue');
s = S.companyStatus({ plan_status: 'EXPIRED', plan_expiration_date: '2026-10-04T00:00:00.000Z' }, { today });
t('one day is said as one day', s.detail === '1 day overdue');
s = S.companyStatus({ plan_status: 'EXPIRED', plan_expiration_date: '2026-10-05' }, { today });
t('an end date of today is not overdue yet', s.detail === null && s.text === 'Expired');
s = S.companyStatus({ plan_status: 'EXPIRED' }, { today });
t('no end date: Expired, no days made up', s.text === 'Expired');
s = S.companyStatus({ plan_status: 'INACTIVE' }, { lastStatusAction: null, today });
t('INACTIVE, its history read and no suspend in it, is Deactivated', s.key === 'INACTIVE' && s.word === 'Deactivated' && s.tone === 'off');
s = S.companyStatus({ plan_status: 'INACTIVE' }, { today });
t('INACTIVE with its history not read (the list) is Inactive, and says why', s.key === 'INACTIVE' && s.word === 'Inactive' && /history says/.test(s.title));
s = S.companyStatus({ plan_status: 'INACTIVE' }, { lastStatusAction: 'status:SUSPENDED', today });
t('INACTIVE after a suspend is Suspended', s.key === 'SUSPENDED' && s.word === 'Suspended' && s.tone === 'warn');
s = S.companyStatus({ plan_status: 'INACTIVE' }, { lastStatusAction: 'status:INACTIVE', today });
t('INACTIVE after a deactivate stays Deactivated', s.word === 'Deactivated');
s = S.companyStatus({ plan_status: 'ACTIVE' }, { lastStatusAction: 'status:SUSPENDED', today });
t('a later activate is not undone by an old suspend', s.word === 'Active');
t('stored in lower case is still known', S.companyStatus({ plan_status: ' active ' }).word === 'Active');
t('SUSPENDED stored as such is Suspended', S.companyStatus({ plan_status: 'SUSPENDED' }).word === 'Suspended');
t('a known status wins over the registration rule', S.companyStatus({ plan_status: 'ACTIVE', ...pending }).word === 'Active');

console.log('  --- none of the four: the server\'s registration-pending rule ---');
s = S.companyStatus({ plan_status: null, ...pending });
t('all three false: Registration pending', s.key === 'REGISTRATION_PENDING' && s.word === 'Registration pending' && s.tone === 'pending');
t('says why, and the stored value', /server's own rule/.test(s.title) && /Stored status: none/.test(s.title));
s = S.companyStatus({ plan_status: 'PENDING', email_verified: 0, payment_verified: 0, free_did: 0 });
t('0 is false, as MySQL sends it', s.word === 'Registration pending' && /"PENDING"/.test(s.title));
s = S.companyStatus({ plan_status: '', email_verified: 'N', payment_verified: 'false', free_did: false });
t('"N" and "false" are false', s.word === 'Registration pending');
s = S.companyStatus({ plan_status: null, email_verified: true, payment_verified: false, free_did: false });
t('e-mail verified: not pending - No status', s.key === 'NONE' && s.word === 'No status' && s.tone === 'unknown');
s = S.companyStatus({ plan_status: null, email_verified: false, payment_verified: false, free_did: true });
t('a free number taken: not pending', s.word === 'No status');
s = S.companyStatus({ plan_status: null, email_verified: false, payment_verified: true, free_did: false });
t('payment verified: not pending', s.word === 'No status');

console.log('  --- No status: the stored value in the title, a missing flag never taken as false ---');
s = S.companyStatus({ plan_status: 'TRIALING', email_verified: true });
t('an unknown value is No status', s.word === 'No status' && s.text === 'No status');
t('with the value in the title', /"TRIALING"/.test(s.title) && s.raw === 'TRIALING');
s = S.companyStatus({ email_verified: false, payment_verified: false });
t('free_did not sent: the rule is not known to hold', s.word === 'No status');
t('and the title names what was not sent', /did not say free number/.test(s.title) && /empty/.test(s.title));
s = S.companyStatus({ email_verified: false, payment_verified: false, free_did: 'maybe' });
t('a flag that is not a yes or a no is not false', s.word === 'No status');
t('nothing at all is No status', S.companyStatus(null).word === 'No status' && S.companyStatus(undefined).text === 'No status');
t('never a dash', ['ACTIVE', 'EXPIRED', 'INACTIVE', 'SUSPENDED', '', null, 'X'].every((v) => !/^[—–-]?$/.test(S.companyStatus({ plan_status: v }).text)));

console.log('  --- the rule on its own ---');
t('holds', S.registrationPending(pending).holds === true);
t('one true: does not hold', S.registrationPending({ ...pending, free_did: 1 }).holds === false);
const r = S.registrationPending({ payment_verified: false });
t('missing: not known, and says which', r.holds === null && r.missing.join(',') === 'free_did,email_verified');
t('the fields are the server\'s three', S.REGISTRATION_PENDING_FIELDS.join(',') === 'payment_verified,free_did,email_verified');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
