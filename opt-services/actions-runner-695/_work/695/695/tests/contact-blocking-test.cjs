/* The block list, without a server.
 *
 *   npx esbuild src/lib/contact-blocking.ts --format=cjs --outfile=tests/contact-blocking.build.cjs
 *   node tests/contact-blocking-test.cjs
 */
const {
  numberDigits, matchKey, isSameNumber, isEmergencyNumber, isShortCode, splitNumbers,
  contactsForNumber, planBlock, canBlock, addRequest, describeChoice, contactName,
  isAlreadyBlocked, entryTitle, prettyNumber, rowsFromEntries, rowsFromContacts, filterRows, rowsToCsv,
  lineChoices, lineKey, appliesTo, DEFAULT_BLOCK_CHOICE,
} = require('./contact-blocking.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const msgs = (p) => p.problems.map((x) => x.message).join(' | ');

const choice = (over) => ({ numbers: '+442079460000', ...DEFAULT_BLOCK_CHOICE, ...over });
const entry = (over) => ({
  _id: 'e1', number: '+442079460000', digits: '442079460000', kind: 'number', scope: 'both',
  treatment: 'reject', line: 'personal', user_uuid: 'me', label: '', hits: 3, created_by: { name: 'Jo' }, ...over,
});

console.log('  --- reading a number ---');
t('punctuation and spaces are dropped', numberDigits('+44 (20) 7946-0000') === '442079460000');
t('the key is the last nine digits', matchKey('+442079460000') === '079460000');
t('the same caller written two ways matches', isSameNumber('+44 20 7946 0000', '442079460000'));
t('two different callers do not', isSameNumber('+442079460000', '+442079461111') === false);
t('an empty number matches nothing, not everything', isSameNumber('', '') === false);
t('a pasted list splits on commas and new lines', splitNumbers('+1 415 555 1212, +44 20 7946 0000\n 911').length === 3);
t('999 is an emergency number', isEmergencyNumber('999'));
t('a five-digit code is a short code', isShortCode('12345'));
t('a real number is not', isShortCode('+14155551212') === false);
t('pretty US', prettyNumber('+14155551212') === '+1 415 555 1212');
t('pretty other', prettyNumber('442079460000') === '+442079460000');

console.log('  --- what can be blocked ---');
t('a number goes through', canBlock(planBlock(choice(), [])));
t('nothing typed is refused', msgs(planBlock(choice({ numbers: '' }), [])).includes('Enter a number'));
t('an emergency number is refused', msgs(planBlock(choice({ numbers: '911' }), [])).includes('emergency'));
t('a short code is refused', msgs(planBlock(choice({ numbers: '12345' }), [])).includes('short codes'));
t('your own number is refused', msgs(planBlock(choice(), [], ['+44 20 7946 0000'])).includes('own numbers'));
const OWNER = { level: 'company', lines: [{ number: '+15155814131' }, { number: '+16055550100' }] };
const GROUP_ADMIN = { level: 'lines', lines: [{ number: '+16055550100' }] };
const AGENT = { level: 'own', lines: [] };
t('a company block needs the owner', canBlock(planBlock(choice({ line: 'company' }), [], [], AGENT)) === false);
t('a group admin cannot block for the company either', canBlock(planBlock(choice({ line: 'company' }), [], [], GROUP_ADMIN)) === false);
t('the owner may', canBlock(planBlock(choice({ line: 'company' }), [], [], OWNER)));
t('unknown reach lets the server decide', canBlock(planBlock(choice({ line: 'company' }), [], [], null)));
t('a shared block needs a line', canBlock(planBlock(choice({ line: 'shared', dids: [] }), [], [], GROUP_ADMIN)) === false);
t('a group admin may block on their line', canBlock(planBlock(choice({ line: 'shared', dids: ['+1 605 555 0100'] }), [], [], GROUP_ADMIN)));
t('...not on a line they do not run', msgs(planBlock(choice({ line: 'shared', dids: ['+15155814131'] }), [], [], GROUP_ADMIN)).includes('cannot block for +15155814131'));
t('the same number on the same lines is already blocked', canBlock(planBlock(choice({ line: 'shared', dids: ['+16055550100'] }), [entry({ line: 'shared', dids: ['+16055550100'] })], [], GROUP_ADMIN)) === false);
t('the same number on other lines is not', canBlock(planBlock(choice({ line: 'shared', dids: ['+15155814131'] }), [entry({ line: 'shared', dids: ['+16055550100'] })], [], OWNER)));
t('line choices follow the reach', lineChoices(AGENT).join() === 'personal' && lineChoices(GROUP_ADMIN).join() === 'personal,shared' && lineChoices(OWNER).join() === 'personal,shared,company');
t('lineKey sorts and strips', lineKey(['+1 605 555 0200', '+16055550100']) === '16055550100,16055550200');
t('appliesTo names the line', appliesTo({ line: 'shared', dids: ['+16055550100'] }) === '+1 605 555 0100' && appliesTo({ line: 'shared', dids: ['+1', '+2'] }) === '2 lines' && appliesTo({ line: 'company', dids: [] }) === 'Whole company');
t('already blocked on this line is refused', msgs(planBlock(choice(), [entry()])).includes('already blocked'));
t('blocked personally does not stop a company block', canBlock(planBlock(choice({ line: 'company' }), [entry()])));
{
  const plan = planBlock(choice({ numbers: '+442079460000, +14155551212' }), [entry()]);
  t('a list skips the ones already there and keeps the rest', plan.numbers.length === 1 && plan.already.length === 1 && canBlock(plan));
}
t('a prefix longer than 8 digits is refused', msgs(planBlock(choice({ kind: 'prefix', numbers: '+1415555121' }), [])).includes('prefix'));
t('a prefix goes through with a warning', (() => { const p = planBlock(choice({ kind: 'prefix', numbers: '+1415' }), []); return canBlock(p) && p.problems.length === 1 && !p.problems[0].blocking; })());
t('anonymous needs no number', canBlock(planBlock(choice({ kind: 'anonymous', numbers: '' }), [])));
t('anonymous twice is refused', canBlock(planBlock(choice({ kind: 'anonymous', numbers: '' }), [entry({ kind: 'anonymous', number: '' })])) === false);
t('isAlreadyBlocked matches a different written form', isAlreadyBlocked([entry()], '02079460000', 'number', 'personal'));

console.log('  --- the request ---');
{
  const plan = planBlock(choice({ label: ' Spammer ', reason: 'Spam or robocall' }), []);
  const body = addRequest(choice({ label: ' Spammer ', reason: 'Spam or robocall' }), plan, 'GB');
  t('carries the numbers, the choices and the country', body.numbers[0] === '+442079460000' && body.label === 'Spammer' && body.country === 'GB' && body.treatment === 'reject' && body.scope === 'both');
  t('anonymous sends no numbers', addRequest(choice({ kind: 'anonymous' }), planBlock(choice({ kind: 'anonymous' }), [])).numbers.length === 0);
}
t('the sentence says calls and texts and the out-of-service tones', describeChoice(choice()).includes('out-of-service') && describeChoice(choice()).includes('texts are not delivered'));
t('the sentence for texts only says texts', describeChoice(choice({ scope: 'messages' })).startsWith('Texts from this number'));
t('the sentence names the company line', describeChoice(choice({ line: 'company' })).includes('every number the company owns'));
t('the sentence names the shared line', describeChoice(choice({ line: 'shared', dids: ['+16055550100'] })).includes('+1 605 555 0100'));

console.log('  --- the list ---');
t('a plain entry is titled by its number', entryTitle(entry()) === '+442079460000');
t('a label wins', entryTitle(entry({ label: 'Roof scam' })) === 'Roof scam');
t('anonymous has a name', entryTitle(entry({ kind: 'anonymous', number: '' })) === 'Anonymous callers');
t('a prefix says so', entryTitle(entry({ kind: 'prefix', number: '+1415' })).startsWith('Every number starting'));
{
  const rows = rowsFromEntries([entry(), entry({ _id: 'e2', user_uuid: 'other' }), entry({ _id: 'e3', line: 'company' })], 'me', false);
  t('a person may remove their own block, not a colleague\'s or the company\'s', rows[0].mine && !rows[1].mine && !rows[2].mine);
  t('whoever set a shared block may remove it', rowsFromEntries([entry({ line: 'shared', created_by: { uuid: 'me', name: 'Jo' } })], 'me', false)[0].mine && !rowsFromEntries([entry({ line: 'shared', created_by: { uuid: 'x', name: 'Jo' } })], 'me', false)[0].mine);
  t('an admin may remove any', rowsFromEntries([entry({ line: 'company' })], 'x', true)[0].mine);
  t('hits and who come through', rows[0].hits === 3 && rows[0].blockedBy === 'Jo');
}
{
  const rows = rowsFromContacts([{ _id: 'c1', is_blocked: true, name: { first: 'Plumber', last: 'Test' }, contact: { phone: '+16059713935' } }, { _id: 'c2', is_blocked: false, contact: { phone: '+1' } }], true);
  t('only blocked contacts become rows, named', rows.length === 1 && rows[0].title === 'Plumber Test' && rows[0].kind === 'contact');
}
{
  const rows = [...rowsFromEntries([entry({ label: 'Roof scam', reason: 'Fraud attempt' })], 'me', true), ...rowsFromContacts([{ _id: 'c1', is_blocked: true, name: { first: 'Plumber' }, contact: { phone: '+16059713935' } }], true)];
  t('search by digits', filterRows(rows, '605 971').length === 1);
  t('search by reason', filterRows(rows, 'fraud').length === 1);
  t('search by name', filterRows(rows, 'plumb').length === 1);
  t('no search, all rows', filterRows(rows, '  ').length === 2);
  const csv = rowsToCsv(rows);
  t('csv has a header and a row per block', csv.split('\n').length === 3 && csv.includes('"Roof scam"') && csv.includes('Block everything'));
}
t('contactsForNumber checks the extra numbers too', contactsForNumber([{ contact: { phone: '+1', phones: [{ number: '+442079460000' }] } }], '02079460000').length === 1);
t('contactName joins first and last', contactName({ name: { first: 'A', last: 'B' } }) === 'A B');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
