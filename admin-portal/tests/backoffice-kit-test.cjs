/* The pieces the Number stock, Fax lines and company plan screens share:
 * how a figure is written (and what is said when there is none), why a list
 * did not load, who may see what, and paging in words.
 */
const bundle = require('./bundle-source.cjs');
const W = bundle('src/components/BackOffice/words.ts');
const F = bundle('src/components/BackOffice/failure.ts');
const A = bundle('src/components/BackOffice/access.ts');
const P = bundle('src/components/BackOffice/paging.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- a figure nobody sent is not a zero ---');
t('a number is a number', W.knownNumber(12.5) === 12.5 && W.knownNumber('12.5') === 12.5);
t('a genuine zero is kept', W.knownNumber(0) === 0 && W.knownNumber('0') === 0);
t('null is not 0', W.knownNumber(null) === null);
t('undefined is not 0', W.knownNumber(undefined) === null);
t('an empty string is not 0', W.knownNumber('') === null && W.knownNumber('  ') === null);
t('false is not 0', W.knownNumber(false) === null);
t('an empty list is not 0', W.knownNumber([]) === null);
t('nonsense is not a number', W.knownNumber('n/a') === null && W.knownNumber(NaN) === null && W.knownNumber(Infinity) === null);
t('a count is whole and not negative', W.knownCount(3.9) === 3 && W.knownCount(-1) === null && W.knownCount(null) === null);
t('money', W.moneyWords(1234.5) === '$1,234.50' && W.moneyWords('12.0000') === '$12.00' && W.moneyWords(0) === '$0.00');
t('no amount is no money - not $0.00', W.moneyWords(null) === null && W.moneyWords(undefined) === null && W.moneyWords('') === null);
t('a negative amount keeps its sign', W.moneyWords(-3) === '-$3.00');
t('a fraction of a cent is not rounded to nothing', W.smallMoneyWords(0.0042) === '$0.0042' && W.smallMoneyWords(0.28) === '$0.28' && W.smallMoneyWords(null) === null);
t('the words for what is missing', W.NOT_SET === 'Not set' && W.COULD_NOT_BE_ASKED === 'Could not be asked' && W.COULD_NOT_BE_WORKED_OUT === 'Could not be worked out');
t('text is text', W.knownText('  hello ') === 'hello' && W.knownText('') === null && W.knownText(null) === null);
t('an object is never printed as text', W.knownText({ a: 1 }) === null && W.knownText(['x']) === null);
t('flags', W.knownFlag(true) === true && W.knownFlag('Y') === true && W.knownFlag('N') === false && W.knownFlag(0) === false && W.knownFlag(null) === null && W.knownFlag('maybe') === null);
t('plurals', W.plural(1, 'page') === '1 page' && W.plural(1200, 'page') === '1,200 pages' && W.plural(2, 'fax', 'faxes') === '2 faxes');

console.log('  --- one vocabulary: the tenant portal\'s words for a plan ---');
t('the five product lines', JSON.stringify(W.PLAN_WORDS.productLines) === JSON.stringify({ BUSINESS: 'Business phone', SELL: 'Sell', CX: 'Support', SUPPORT: 'Contact centre', AI: 'AI agents' }));
t('the billing cycles', JSON.stringify(W.PLAN_WORDS.cycles) === JSON.stringify({ 1: 'Monthly', 3: 'Every 3 months', 6: 'Every 6 months', 12: 'Annual' }));
t('none of the words this replaced', !/Sales dialer|AI agent"|Yearly/.test(JSON.stringify(W.PLAN_WORDS)));
{
  /* The words are the tenant portal's. Where its source is beside this one, they are compared. */
  const fs = require('fs');
  const path = require('path');
  const tenant = path.join(__dirname, '..', '..', 'src');
  const cards = path.join(tenant, 'lib', 'pricing-cards.ts');
  const billing = path.join(tenant, 'pages', 'admin-settings', 'billing', 'plans-pricing', 'index.tsx');
  const checkout = path.join(tenant, 'lib', 'get-started-flow.ts');
  if (fs.existsSync(cards) && fs.existsSync(billing) && fs.existsSync(checkout)) {
    const text = fs.readFileSync(cards, 'utf8');
    const block = text.slice(text.indexOf('export const PRODUCT_NAME'), text.indexOf('};', text.indexOf('export const PRODUCT_NAME')));
    const named = {};
    block.replace(/(\w+):\s*'([^']+)'/g, (_, key, word) => { named[key] = word; return ''; });
    t('the tenant names five product lines', Object.keys(named).length === 5);
    t('and every one is named the same here', Object.keys(named).every((key) => W.PLAN_WORDS.productLines[key] === named[key]));
    const bill = fs.readFileSync(billing, 'utf8');
    t('the tenant\'s checkout says Annual for twelve months', /YEARLY:\s*'Annual'/.test(fs.readFileSync(checkout, 'utf8')));
    const flow = fs.readFileSync(checkout, 'utf8');
    t('its checkout says Every 3 months and Every 6 months', flow.includes("QUARTERLY: 'Every 3 months'") && flow.includes("SIX_MONTH: 'Every 6 months'"));
  } else {
    console.log('    SKIP  the customer portal\'s source is not beside this one; its words were not compared');
  }
}

console.log('  --- the parts a server could not read ---');
t('a list of names is read', W.unreadParts(['licence', 'usage']).join() === 'licence,usage');
t('no list names nothing', W.unreadParts(undefined).length === 0 && W.unreadParts(null).length === 0);
t('something that is not a list names nothing', W.unreadParts('licence').length === 0 && W.unreadParts({ licence: true }).length === 0);
t('only names are kept', W.unreadParts(['licence', 7, null, '']).join() === 'licence');
t('the words for it', W.COULD_NOT_BE_READ === 'Could not be read');

console.log('  --- an id is an opaque key ---');
const ODD = 'PROFESS1-onal-4XyZ-9qrs-UVWXYZghijkl';
t('a GUID-shaped id with letters outside hex is kept exactly', W.knownId(ODD) === ODD);
t('its case is not folded', W.knownId('AbC-dEf') === 'AbC-dEf');
t('it is not trimmed', W.knownId(' ab ') === ' ab ');
t('a short or odd id is as good as any other', W.knownId('7') === '7' && W.knownId('plan/1') === 'plan/1');
t('a number is its digits', W.knownId(31) === '31');
t('no id is null', W.knownId('') === null && W.knownId(null) === null && W.knownId(undefined) === null && W.knownId({}) === null);
t('in an address it is encoded, not altered', W.idInPath(ODD) === ODD && W.idInPath('plan/1') === 'plan%2F1' && decodeURIComponent(W.idInPath(' a/B ')) === ' a/B ');
console.log('  --- dates are calendar dates ---');
t('a day', W.dayWords('2026-10-12') === '12 Oct 2026');
t('the day off the front of a moment, not shifted by a time zone', W.dayWords('2026-10-12T23:30:00.000Z') === '12 Oct 2026' && W.dayWords('2026-10-12T00:00:00.000Z') === '12 Oct 2026');
t('nothing readable is null', W.dayWords('next week') === null && W.dayWords(null) === null && W.dayWords('2026-13-40') === null);
t('a moment says its time and that it is UTC', W.momentWords('2026-10-01T14:22:05.000Z') === '1 Oct 2026, 14:22 UTC');
t('a time with no zone is not called UTC', W.momentWords('2026-10-01 14:22:05') === '1 Oct 2026, 14:22');
t('a day alone stays a day', W.momentWords('2026-10-01') === '1 Oct 2026');
t('a number carries one plus', W.numberWords('12125550100') === '+12125550100' && W.numberWords('+1 (212) 555-0100') === '+12125550100' && W.numberWords(null) === null);

console.log('  --- the three envelopes ---');
const inner = { rows: [1], total: 1 };
t('sendSuccess', W.answerWith({ success: true, data: { message: 'x', result: inner } }, ['rows']) === inner);
t('company-ops', W.answerWith({ success: true, message: 'x', data: inner }, ['rows']) === inner);
t('bare', W.answerWith(inner, ['rows']) === inner);
t('nothing to find is null', W.answerWith({ data: { message: 'x' } }, ['rows']) === null && W.answerWith(null, ['rows']) === null && W.answerWith('text', ['rows']) === null);
t('a list on its own', W.answerList({ success: true, data: [1, 2] }).length === 2 && W.answerList({ data: { result: { rows: [1] } } }).length === 1 && W.answerList({ data: {} }) === null);

console.log('  --- why a list did not load ---');
const err = (status, data) => ({ response: { status, data } });
let f = F.readFailure(err(403, { success: false, message: 'Not for you.' }));
t('403 is a refusal', f.kind === 'refused' && f.status === 403);
t('with the server\'s sentence', F.failureWords(f, 'fax lines', 'fax.view').body === 'Not for you.');
f = F.readFailure(err(403, {}));
t('a refusal with no sentence names the act', F.failureWords(f, 'fax lines', 'fax.view').body === 'You do not have access to: view fax lines.');
t('a refusal cannot be tried again', F.failureWords(f, 'fax lines', 'fax.view').canRetry === false);
f = F.readFailure(err(403, { message: 'x', permission: 'did.view' }));
t('a permission the server names decides the wording', F.failureWords(f, 'the number stock', 'fax.view').body === 'You do not have access to: view number inventory.');
f = F.readFailure(err(404, '<!DOCTYPE html><html><body><pre>Cannot POST /api/admin/fax/lines</pre></body></html>'));
t('the web server\'s own 404 page is "needs the server update"', f.kind === 'needs-update');
let w = F.failureWords(f, 'fax lines');
t('said plainly', w.title === 'This needs the server update' && /fax lines/.test(w.body) && /server update/.test(w.body));
t('not as an error to retry', w.canRetry === false && !/error|failed|wrong with the data\?/i.test(w.title));
t('the API\'s "Route Not Found" is the same', F.readFailure(err(404, { message: 'Route Not Found' })).kind === 'needs-update');
t('and "Route not found"', F.readFailure(err(404, { message: 'Route not found' })).kind === 'needs-update');
t('a 404 with no body is the same', F.readFailure(err(404, undefined)).kind === 'needs-update' && F.readFailure(err(404, '')).kind === 'needs-update');
t('405 and 501 are the same', F.readFailure(err(405, { message: 'Method Not Allowed' })).kind !== 'refused' && F.readFailure(err(501, '')).kind === 'needs-update');
f = F.readFailure(err(404, { success: false, message: 'Company not found' }));
t('a 404 that is the API\'s own answer is NOT a missing route', f.kind === 'failed' && f.message === 'Company not found');
t('and its sentence is repeated', F.failureWords(f, 'what this company holds').body === 'Company not found');
f = F.readFailure(err(401, { message: 'Unauthorized #1: jwt expired' }));
t('401 is the session', f.kind === 'session');
f = F.readFailure(err(500, { success: false, message: 'The list could not be read.' }));
t('500 is a failure with the server\'s sentence', f.kind === 'failed' && F.failureWords(f, 'fax lines').body === 'The list could not be read.' && F.failureWords(f, 'fax lines').canRetry === true);
t('a sentence inside data is found too', F.readFailure(err(422, { data: { message: 'Invalid company.' } })).message === 'Invalid company.');
f = F.readFailure(new Error('Network Error'));
t('no answer at all is a failure that can be retried', f.kind === 'failed' && f.status === null && /could not be reached/.test(F.failureWords(f, 'fax lines').body));
t('a 500 with no sentence says its number', /\(500\)/.test(F.failureWords(F.readFailure(err(500, '')), 'x').body));
t('nothing thrown is still read', F.readFailure(null).kind === 'failed' && F.readFailure(undefined).kind === 'failed');

console.log('  --- who may see what ---');
/* The sign-in answer on 695 today: no permissions list. */
const TODAY = { token: 't', auth: { uuid: 'a', role: 'SA', access_permissions: null } };
let s = A.readAccess(TODAY);
t('a session with no permissions list hides nothing', s.mode === 'all' && A.can(s, 'fax.view') && A.can(s, 'did.view') && A.can(s, 'company.view'));
t('no session hides nothing either', A.can(A.readAccess(null), 'fax.view') && A.can(null, 'fax.view'));
s = A.readAccess({ token: 't', permissions: ['did.view', 'company.view'] });
t('a session with a list is held to it', s.mode === 'keys' && A.can(s, 'did.view') === true && A.can(s, 'fax.view') === false);
t('an empty list allows nothing', A.can(A.readAccess({ permissions: [] }), 'did.view') === false);
t('the list is found where the sign-in puts it', A.readAccess({ data: { permissions: ['fax.view'] } }).mode === 'keys' && A.readAccess({ auth: { permissions: ['fax.view'] } }).keys[0] === 'fax.view');
t('a screen that asks under no key is open', A.can(s, null) === true && A.can(s, undefined) === true);
t('non-text keys are dropped', A.readAccess({ permissions: ['did.view', 7, null] }).keys.length === 1);
t('the three keys these screens ask under have acts', ['company.view', 'did.view', 'fax.view'].every((k) => typeof A.actFor(k) === 'string'));
t('the new key follows the pattern: a view act', A.actFor('fax.view') === 'view fax lines');
t('a refusal reads as a sentence', A.deniedCopy('fax.view') === 'You do not have access to: view fax lines.');
t('the server\'s own sentence wins', A.deniedCopy('fax.view', 'Ask your manager.') === 'Ask your manager.');
t('a key nobody knows still gets a sentence', A.deniedCopy('made.up') === 'You do not have access to this.' && A.actFor('made.up') === null && A.actFor('toString') === null);

console.log('  --- paging in words ---');
t('the first page', P.pageWords(1240, 1, 50, 50) === '1–50 of 1,240');
t('the third', P.pageWords(1240, 3, 50, 50) === '101–150 of 1,240');
t('a short last page', P.pageWords(1240, 25, 50, 40) === '1,201–1,240 of 1,240');
t('no total is left off, not shown as 0', P.pageWords(null, 2, 25, 25) === '26–50');
t('nothing', P.pageWords(0, 1, 50, 0) === 'Nothing to show');
t('the last page', P.lastPage(1240, 50) === 25 && P.lastPage(1251, 50) === 26 && P.lastPage(0, 50) === 1 && P.lastPage(null, 50) === null);
t('whether there is a next one, by the total', P.hasNextPage(1240, 24, 50, 50) === true && P.hasNextPage(1240, 25, 50, 40) === false);
t('or, with no total, by a full page', P.hasNextPage(null, 1, 50, 50) === true && P.hasNextPage(null, 1, 50, 12) === false);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
