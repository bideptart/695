/* Giving a person a number from People, and saying truthfully what happened
 * (src/lib/included-number.ts).
 *
 * `POST /api/did/assign-number` orders a number with no payment. Since the
 * third round the server allows that only for the number a seat includes, and
 * answers a seat with none left
 *     422 "This seat has no included number left. Buy a number for it instead."
 * The answers below are the server's own shapes (default-api BaseController:
 * a refusal is { success:false, message, data }, a success is
 * { success:true, data:{ message, result } }), wrapped as the HTTP client
 * hands them over.
 *
 * Run by the core gate against a fresh bundle.
 */
const {
  NO_INCLUDED_NUMBER_SENTENCE,
  NUMBERS_PATH,
  includedNumberOf,
  splitByIncludedNumber,
  addedPrompt,
  assignAnswerOf,
  assignReport,
  personName,
  keepsAsking,
  NO_ANSWER_SENTENCE,
} = require('./included-number.build.cjs');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const SENTENCE = 'This seat has no included number left. Buy a number for it instead.';
is('the sentence is the server\'s, letter for letter', NO_INCLUDED_NUMBER_SENTENCE, SENTENCE);
is('where a number is bought', NUMBERS_PATH, '/admin-settings/numbers/all');

/* ---- what a seat has left -------------------------------------------------- */
is('one included, none used: left', includedNumberOf({ did_entitlement_total: 1, did_entitlement_used: 0 }), 'left');
is('three included, two used: left', includedNumberOf({ did_entitlement_total: 3, did_entitlement_used: 2 }), 'left');
is('one included, one used: none', includedNumberOf({ did_entitlement_total: 1, did_entitlement_used: 1 }), 'none');
is('none included: none', includedNumberOf({ did_entitlement_total: 0, did_entitlement_used: 0 }), 'none');
is('more used than included: none', includedNumberOf({ did_entitlement_total: 1, did_entitlement_used: 4 }), 'none');
is('counts sent as text are read as counts', includedNumberOf({ did_entitlement_total: '1', did_entitlement_used: '0' }), 'left');
is('a count that is not a whole number is not believed', [
  includedNumberOf({ did_entitlement_total: 1.5, did_entitlement_used: 0 }),
  includedNumberOf({ did_entitlement_total: 'many', did_entitlement_used: 0 }),
  includedNumberOf({ did_entitlement_total: 1, did_entitlement_used: -1 }),
  includedNumberOf({ did_entitlement_total: 1 }),
], ['none', 'none', 'none', 'none']);
/* The People list sends neither count. Not knowing is not "none": the step is
   offered and the server's answer is what is shown. */
is('a row that says nothing is unknown', [includedNumberOf({ uuid: 'u' }), includedNumberOf(null), includedNumberOf(undefined)], ['unknown', 'unknown', 'unknown']);

const ada = { uuid: 'u-ada', first_name: 'Ada', last_name: 'Lovelace', did_entitlement_total: 1, did_entitlement_used: 0 };
const grace = { uuid: 'u-grace', first_name: 'Grace', last_name: 'Hopper', did_entitlement_total: 1, did_entitlement_used: 1 };
const cy = { uuid: 'u-cy', first_name: 'Cy', last_name: 'Reed', did_entitlement_total: 0, did_entitlement_used: 0 };
const kay = { uuid: 'u-kay', first_name: 'Kay', last_name: '' };

is('people are split by whether the step may be offered', (() => {
  const { offer, none } = splitByIncludedNumber([ada, grace, kay, cy]);
  return [offer.map((p) => p.uuid), none.map((p) => p.uuid)];
})(), [['u-ada', 'u-kay'], ['u-grace', 'u-cy']]);
is('a name is what there is of it', [personName(kay), personName({}), personName(null, 'Person 2')], ['Kay', 'This person', 'Person 2']);

/* ---- what the wizard says once people are added ---------------------------- */
{
  const prompt = addedPrompt([ada]);
  is('one person with an included number: the step is offered', [prompt.header, prompt.offerAssign, prompt.assignText, prompt.buyText], ['Person added', true, 'Assign a number now', '']);
  is('and they are said to be added, with no number yet', prompt.text, 'They can sign in now, but they have no phone number yet. Calls to them will not connect until one is assigned.');
}
{
  const prompt = addedPrompt([grace]);
  is('one person whose seat has none: the step is NOT offered', [prompt.header, prompt.offerAssign, prompt.assignText], ['Person added', false, '']);
  is('they are still said to be added', prompt.text.startsWith('They can sign in now'), true);
  is('and where a number is bought is said, naming them', prompt.buyText, 'Grace Hopper: this seat has no included number left, so a new one cannot be given here. Buy a number in Numbers, or give them one the company already owns.');
}
{
  const prompt = addedPrompt([ada, grace, cy]);
  is('a mix: the step is offered for the one who can have it', [prompt.header, prompt.offerAssign, prompt.assignText], ['People added', true, 'Assign a number to Ada Lovelace now']);
  is('and the others are named', prompt.buyText, 'Grace Hopper and Cy Reed: these seats have no included number left, so a new one cannot be given here. Buy a number in Numbers, or give each of them one the company already owns.');
}
is('a mix with two who can', addedPrompt([ada, kay, cy]).assignText, 'Assign numbers to 2 of them now');
is('seats that do not say are offered the step, as before', [addedPrompt([kay, { uuid: 'x', first_name: 'Lee' }]).offerAssign, addedPrompt([kay, { uuid: 'x', first_name: 'Lee' }]).assignText], [true, 'Assign numbers now']);
is('nobody added says nothing false', addedPrompt([]).offerAssign, true);

/* ---- one person's answer --------------------------------------------------- */
const refusedBy = (status, body) => ({ ok: false, error: { response: { status, data: body } } });
const answered = (body) => ({ ok: true, response: { status: 200, data: body } });

is('given: the server\'s own words', assignAnswerOf(answered({ success: true, data: { message: 'Number assigned successfully' } })),
  { assigned: true, message: 'Number assigned successfully', noIncludedNumber: false });

/* The refusal for one person, as the round-three server sends it. */
is('refused for no included number: the sentence, and not assigned',
  assignAnswerOf(refusedBy(422, { success: false, message: SENTENCE, data: { successCount: 0, errorCount: 1, errors: [SENTENCE] } })),
  { assigned: false, message: SENTENCE, noIncludedNumber: true });
/* A server that has the rule but not the headline. */
is('the reason is read from the list when the headline is the general one',
  assignAnswerOf(refusedBy(422, { success: false, message: 'Unable to assign number(s).', data: { successCount: 0, errorCount: 1, errors: [SENTENCE] } })),
  { assigned: false, message: SENTENCE, noIncludedNumber: true });
is('another reason is shown as it was sent, and is not mistaken for this one',
  assignAnswerOf(refusedBy(422, { success: false, message: 'Unable to assign number(s).', data: { successCount: 0, errorCount: 1, errors: ['Unable to process DID order'] } })),
  { assigned: false, message: 'Unable to process DID order', noIncludedNumber: false });
is('a refusal with only a headline', assignAnswerOf(refusedBy(403, { success: false, message: 'You do not have permission to assign numbers.' })),
  { assigned: false, message: 'You do not have permission to assign numbers.', noIncludedNumber: false });
/* NOBODY ANSWERED. The request orders a number at the carrier, which can take
   longer than a gateway waits. A dropped connection or a 502/503/504 says
   nothing about what the server went on to do - the order may have completed -
   so the page may not say "Nothing was changed", and may not ask again. */
const NO_ANSWER = { assigned: false, message: 'No answer from the server. Check People before trying again.', noIncludedNumber: false, unknown: true };
is('the sentence for no answer', NO_ANSWER_SENTENCE, 'No answer from the server. Check People before trying again.');
is('a dropped connection: no answer, and nothing is claimed', assignAnswerOf({ ok: false, error: new Error('Network Error') }), NO_ANSWER);
is('a time-out with no response is the same', assignAnswerOf({ ok: false, error: { code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' } }), NO_ANSWER);
for (const status of [502, 503, 504]) {
  is(`a ${status} from something in front of the server is no answer`, assignAnswerOf(refusedBy(status, '<html><body>Bad Gateway</body></html>')), NO_ANSWER);
  is(`even a ${status} that carries a sentence`, assignAnswerOf(refusedBy(status, { message: 'upstream timed out' })), NO_ANSWER);
}
is('no answer is never "assigned" and never "refused for the seat"', [NO_ANSWER.assigned, NO_ANSWER.noIncludedNumber], [false, false]);
is('"Nothing was changed" is said nowhere the portal cannot know it', [
  assignAnswerOf({ ok: false, error: new Error('Network Error') }).message,
  assignAnswerOf(refusedBy(504, '')).message,
  assignAnswerOf(refusedBy(500, '')).message,
  assignAnswerOf(refusedBy(422, {})).message,
].filter((message) => /nothing was changed/i.test(message)), []);
/* A refusal the server did send is still a refusal, with or without words. */
is('a refusal with no words says only that it was refused', assignAnswerOf(refusedBy(422, {})), { assigned: false, message: 'The server refused, and did not say why.', noIncludedNumber: false });
is('a 500 that carries the server\'s own sentence is that sentence', assignAnswerOf(refusedBy(500, { success: false, message: 'Unable to process DID order' })), { assigned: false, message: 'Unable to process DID order', noIncludedNumber: false });
is('the asking goes on after a refusal, and stops after a no-answer', [keepsAsking(assignAnswerOf(refusedBy(422, { message: SENTENCE }))), keepsAsking(assignAnswerOf(answered({ success: true, data: { message: 'Number assigned successfully' } }))), keepsAsking(NO_ANSWER)], [true, true, false]);
/* A 200 is not taken at its word: the route answers 200 "Partial success"
   when part of a batch failed. For one person that cannot mean "given". */
is('a 200 that carries an error for the one person asked about is a refusal',
  assignAnswerOf(answered({ success: true, data: { message: 'Partial success while assigning numbers', result: { successCount: 0, errorCount: 1, errors: [SENTENCE] } } })),
  { assigned: false, message: SENTENCE, noIncludedNumber: true });
is('and a 200 that says success:false is one too',
  assignAnswerOf(answered({ success: false, message: SENTENCE })),
  { assigned: false, message: SENTENCE, noIncludedNumber: true });

/* ---- a batch: each person their own line ----------------------------------- */
const given = (person, number) => ({ uuid: person.uuid, name: personName(person), number, ...assignAnswerOf(answered({ success: true, data: { message: 'Number assigned successfully' } })) });
const refused = (person, number, message = SENTENCE) => ({ uuid: person.uuid, name: personName(person), number, ...assignAnswerOf(refusedBy(422, { success: false, message: 'Unable to assign number(s).', data: { successCount: 0, errorCount: 1, errors: [message] } })) });

{
  const report = assignReport([given(ada, '+12135550100'), refused(grace, '+12135550101'), given(kay, '+12135550102'), refused(cy, '+12135550103', 'Unable to process DID order')]);
  is('some given, some refused: the headline counts both', report.headline, '2 people given a number, 2 people not.');
  is('and never claims the lot', [report.allAssigned, report.noneAssigned], [false, false]);
  is('each person has their own line, in order, with the server\'s sentence', report.lines, [
    { uuid: 'u-ada', ok: true, state: 'given', text: 'Ada Lovelace was given +12135550100.' },
    { uuid: 'u-grace', ok: false, state: 'refused', text: `Grace Hopper was not given a number. ${SENTENCE}` },
    { uuid: 'u-kay', ok: true, state: 'given', text: 'Kay was given +12135550102.' },
    { uuid: 'u-cy', ok: false, state: 'refused', text: 'Cy Reed was not given a number. Unable to process DID order' },
  ]);
  is('nobody refused is said to have been given a number', report.lines.filter((line) => !line.ok).some((line) => /was given/.test(line.text)), false);
  is('the way to buy one is offered, because a seat had none', report.offerBuy, true);
  is('and who to try again for is known', report.refused, ['u-grace', 'u-cy']);
}
{
  const report = assignReport([refused(grace, '+12135550101')]);
  is('one person refused', [report.headline, report.allAssigned, report.noneAssigned, report.offerBuy], ['Grace Hopper was not given a number.', false, true, true]);
  is('the line is the server\'s sentence', report.lines[0].text, `Grace Hopper was not given a number. ${SENTENCE}`);
  is('nothing about the person is said to have failed', /not added|could not be added|was removed/i.test(JSON.stringify(report)), false);
}
{
  const report = assignReport([refused(grace, 'a'), refused(cy, 'b')]);
  is('everybody refused', [report.headline, report.noneAssigned], ['Nobody was given a number: 2 people refused.', true]);
}
{
  const report = assignReport([given(ada, '+12135550100'), given(kay, '+12135550102')]);
  is('everybody given', [report.headline, report.allAssigned, report.offerBuy, report.refused, report.unknown, report.notAsked], ['2 numbers assigned.', true, false, [], [], []]);
  is('one given', assignReport([given(ada, '+12135550100')]).headline, 'Number assigned.');
}
/* A batch in which nobody answered for one person. */
{
  const noAnswer = (person, number) => ({ uuid: person.uuid, name: personName(person), number, ...assignAnswerOf({ ok: false, error: new Error('Network Error') }) });
  const report = assignReport([given(ada, '+12135550100'), noAnswer(grace, '+12135550101')], [{ uuid: 'u-kay', name: 'Kay' }, { uuid: 'u-cy', name: 'Cy Reed' }]);
  is('the headline says what is known and what is not', report.headline, '1 person given a number, no answer for 1 person, 2 people not asked for.');
  is('the person nobody answered for is not said to have been refused, or given', report.lines[1], { uuid: 'u-grace', ok: false, state: 'unknown', text: 'Grace Hopper: No answer from the server. Check People before trying again.' });
  is('nor is "not given a number" said of them', /Grace Hopper was not given/.test(JSON.stringify(report)), false);
  is('they are not on the list to try again', [report.refused, report.unknown, report.notAsked], [[], ['u-grace'], ['u-kay', 'u-cy']]);
  is('and it is not "all assigned"', [report.allAssigned, report.noneAssigned], [false, false]);
  const alone = assignReport([noAnswer(grace, '+12135550101')]);
  is('one person, no answer', [alone.headline, alone.allAssigned, alone.offerBuy], ['No answer for 1 person.', false, false]);
  is('a mix of all three', assignReport([given(ada, 'a'), refused(cy, 'b'), noAnswer(grace, 'c')]).headline, '1 person given a number, 1 person not, no answer for 1 person.');
}

is('a refusal for another reason does not offer the shop', assignReport([refused(cy, 'x', 'Unable to process DID order')]).offerBuy, false);
is('no answers is not a success', [assignReport([]).allAssigned, assignReport([]).noneAssigned], [false, true]);

console.log(`included-number: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
