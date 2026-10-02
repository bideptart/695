/* Service state: the four words that decide whether a customer's calls
   connect, and what may be done from each of them. */
const S = require('./service-state.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- each state says what it does to the customer ---');
/* Not "RESTRICTED" - what a restricted customer can and cannot do. */
t('restricted explains chargeable calls stop', S.STATE_MEANING.RESTRICTED.includes('cost money are refused'));
t('restricted promises emergency calls still work', S.STATE_MEANING.RESTRICTED.includes('Emergency calls always connect'));
t('suspended keeps emergency calls', S.STATE_MEANING.SUSPENDED.includes('except emergency'));
t('cancelled keeps emergency calls', S.STATE_MEANING.CANCELLED.includes('except emergency'));
t('active is plain', S.STATE_MEANING.ACTIVE === 'Everything works as normal.');
t('every state has a plain label', Object.keys(S.STATE_MEANING).every((k) => Boolean(S.STATE_LABEL[k])));

console.log('  --- reading what the service sent ---');
t('lower case is understood', S.normaliseStatus('restricted') === 'RESTRICTED');
t('so is upper case', S.normaliseStatus('SUSPENDED') === 'SUSPENDED');
/* The column defaults to ACTIVE, and a company with nothing set is in service. */
t('nothing means active', S.normaliseStatus(null) === 'ACTIVE');
t('rubbish means active, not a crash', S.normaliseStatus('banana') === 'ACTIVE');

console.log('  --- what may be done from here ---');
const names = (status) => S.offersFor(status).map((o) => o.action);
t('an active company can be restricted', names('ACTIVE').includes('restrict'));
t('an active company can be suspended', names('ACTIVE').includes('suspend'));
t('an active company cannot be reactivated', !names('ACTIVE').includes('reactivate'));
t('an active company cannot be purged', !names('ACTIVE').includes('purge-request'));

t('a restricted company can be put back', names('RESTRICTED').includes('reactivate'));
t('a restricted company cannot be restricted again', !names('RESTRICTED').includes('restrict'));

t('a suspended company can be put back', names('SUSPENDED').includes('reactivate'));
t('a suspended company cannot be suspended again', !names('SUSPENDED').includes('suspend'));

/* Destroying data is only offered once the account is closed. */
t('only a cancelled company can be purged', names('CANCELLED').includes('purge-request'));
t('and it can still be put back', names('CANCELLED').includes('reactivate'));
t('a cancelled company is not offered cancel again', !names('CANCELLED').includes('cancel'));

console.log('  --- and each offer says what it does, before it is pressed ---');
const purge = S.offersFor('CANCELLED').find((o) => o.action === 'purge-request');
t('purge needs a second platform admin', purge.twoPerson === true);
t('purge says nothing is deleted', purge.effect.includes('Nothing is deleted'));
t('purge says the deleting part is not built', purge.effect.includes('not built'));
t('purge is behind company.purge', purge.permission === 'company.purge');
const suspend = S.offersFor('ACTIVE').find((o) => o.action === 'suspend');
t('suspend promises emergency calls keep working', suspend.effect.includes('except emergency'));
t('suspend is marked destructive', suspend.destructive === true);
t('every offer names a permission key', S.offersFor('ACTIVE').every((o) => Boolean(o.permission)));
t('every offer says what it does', S.offersFor('CANCELLED').every((o) => o.effect.length > 20));

console.log('  --- a state change always carries a reason ---');
t('no reason is refused', S.reasonIsValid('') === false);
t('whitespace is refused', S.reasonIsValid('  ') === false);
t('two characters is refused', S.reasonIsValid('ok') === false);
t('a real reason is accepted', S.reasonIsValid('Card failed three times') === true);

console.log('  --- "blocked" is two different facts and must not be one word ---');
/* The service fails closed: an unreadable hold register also answers blocked.
   A compliance officer needs to know which of the two it was. */
t('a real hold says so', S.purgeBlockedMeaning({ blocked: true, legal_hold: { uuid: 'h1' } }).includes('in force'));
t('an unreadable register says it could not tell',
  S.purgeBlockedMeaning({ blocked: true, legal_hold: null }).includes('could not tell'));
t('and warns the two are not the same',
  S.purgeBlockedMeaning({ blocked: true, legal_hold: null }).includes('not the same'));
t('not blocked says nothing', S.purgeBlockedMeaning({ blocked: false }) === null);
t('no manifest says nothing', S.purgeBlockedMeaning(null) === null);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
