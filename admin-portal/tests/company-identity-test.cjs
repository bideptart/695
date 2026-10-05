/* Who a company is, for the Manage drawer: who holds the account, where the
 * company is, and what tells it apart.
 *
 * The rules pinned here: the earliest user is called the account owner only
 * when it is an administrator made by sign-up or by a super-admin - anyone
 * else is the earliest user, with the reason; nothing the server did not send
 * is made up; an id is kept exactly as it came.
 */
const I = require('./bundle-source.cjs')('src/components/Company/companyIdentity.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const list = (rows) => ({ success: true, data: { message: 'Success', result: { rows, total: rows.length } } });

console.log('  --- the account owner ---');
let o = I.readOwner(list([{ uuid: 'u1', first_name: 'Priya', last_name: 'Raman', email: 'p@x.test', phone: '+1 415', role: 'ADMIN', created_by: 'COMPANY' }]));
t('a founding administrator is the account owner', o.state === 'found' && o.owner.kind === 'owner' && o.owner.label === 'Account owner');
t('with the full name', o.owner.person.name === 'Priya Raman');
t('the e-mail and the phone', o.owner.person.email === 'p@x.test' && o.owner.person.phone === '+1 415');
t('and why it is called the owner', /signed the company up/.test(o.owner.why));
o = I.readOwner(list([{ first_name: 'Elif', last_name: 'Kaya', role: 'ADMIN', created_by: 'SUPER_ADMIN' }]));
t('set up by a super-admin is still the owner', o.owner.kind === 'owner' && /super-admin/.test(o.owner.why));
o = I.readOwner(list([{ first_name: 'A', role: 'Company Admin', created_by: null }]));
t('a role named for admin, made by nobody said, is the owner', o.owner.kind === 'owner');
o = I.readOwner(list([{ first_name: 'Lars', last_name: 'Berg', role: 'AGENT', created_by: 'ADMIN' }]));
t('a first user who is not an administrator is the earliest user', o.owner.kind === 'earliest' && o.owner.label === 'Earliest user');
t('and says why', /not an administrator/.test(o.owner.why));
o = I.readOwner(list([{ first_name: 'Sam', role: 'ADMIN', created_by: 'ADMIN' }]));
t('an administrator added by another user is the earliest user', o.owner.kind === 'earliest' && /added by another user/.test(o.owner.why));
t('no users is said as none', I.readOwner(list([])).state === 'none');
t('an answer without a list is null', I.readOwner({ success: true, data: { result: { total: 3 } } }) === null);
o = I.readOwner(list([{ email: 'only@x.test', role: 'ADMIN', created_by: 'COMPANY' }]));
t('no name is null, not made up', o.owner.person.name === null && o.owner.person.email === 'only@x.test');
o = I.readOwner(list([{ first_name: '  ', last_name: 'Solo', email: '  ', phone: '' , role: 'ADMIN' }]));
t('blank parts are left out', o.owner.person.name === 'Solo' && o.owner.person.email === null && o.owner.person.phone === null);
t('the question is for the earliest user, one row', JSON.stringify(I.earliestUserAsk('c-1')) === JSON.stringify({ company_uuid: 'c-1', page: 1, limit: 1, sort_col: 'id', sort_dir: 'ASC' }));

console.log('  --- the company ---');
let p = I.readPlace({ success: true, data: { result: { uuid: 'c', name: 'Acme', city: 'Austin', state: 'TX', country: 'United States' } } });
t('city, state and country', p.text === 'Austin, TX, United States');
p = I.readPlace({ data: { result: { uuid: 'c', name: 'Acme', city: 'London', state: 'London', country: 'United Kingdom' } } });
t('a word said twice is said once', p.text === 'London, United Kingdom');
p = I.readPlace({ data: { result: { uuid: 'c', name: 'Acme', city: null, state: '', country: null } } });
t('a record with no address says none', p.text === null);
t('an answer that is not a record is null', I.readPlace({ success: false }) === null);
const c = I.readRecordCounts({ data: { result: { uuid: 'c', name: 'A', members_count: 4, did_count: '2' } } });
t('the record\'s own counts', c.people === 4 && c.numbers === 2);

const f = I.companyFacts({ uuid: 'a7c0e1d2-f3g4-5678-h9j0-12345678wxyz', created_at: '2025-03-12T10:00:00.000Z', is_trial: 'N', email_verified: true, payment_verified: 0, members_count: 8, did_count: 3 });
t('the id is kept as it came', f.id === 'a7c0e1d2-f3g4-5678-h9j0-12345678wxyz');
t('and cut short to be read', f.shortId === 'a7c0e1d2…wxyz');
t('customer since, as a day', f.since === '12 Mar 2025');
t('trial and the verified marks', f.trial === false && f.emailVerified === true && f.paymentVerified === false);
t('the counts', f.people === 8 && f.numbers === 3);
const g = I.companyFacts({ uuid: 'short-id' });
t('a short id is shown whole', g.shortId === 'short-id');
t('what was not sent is null', g.since === null && g.trial === null && g.emailVerified === null && g.people === null && g.numbers === null);
t('nothing at all is nothing', I.companyFacts(null).id === null);

console.log('  --- initials ---');
t('two words', I.initialsOf('Priya Raman') === 'PR');
t('first and last of three', I.initialsOf('Acme Dental Group') === 'AG');
t('one word', I.initialsOf('Bolt') === 'B');
t('no name', I.initialsOf('  ') === null && I.initialsOf(null) === null);
t('marks are skipped', I.initialsOf('(Test) Company 4') === 'T4');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
