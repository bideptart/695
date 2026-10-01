/* The outbound caller-ID name: validation, and which name wins.
 *
 * The spec's test is "the caller-ID name reaches an outbound call"; its control
 * is "a number with its own name overrides the company's". The second half of
 * that pair is proved here against the resolver. The first half is proved
 * against the SWITCH's own copy of the same resolver in
 * backend-patches/fs-xml-api/c12-caller-id-name/tests/, because a TypeScript
 * module agreeing with itself proves nothing about a Python service.
 */

const {
  checkCallerIdName,
  normaliseCallerIdName,
  stripUnsafe,
  resolveCallerIdName,
  callerIdNameOrigin,
  CALLER_ID_NAME_MAX,
  CALLER_ID_DISPLAY_CAVEAT,
} = require('./caller-id-name.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ---- THE CONTROL: a number's own name beats the company's ---------------- */

is('a number override wins',
  resolveCallerIdName({ number_name: 'Sales Line', company_name: 'Acme Ltd' }),
  { name: 'Sales Line', source: 'number' });

is('CONTROL: with no override the company default is used',
  resolveCallerIdName({ company_name: 'Acme Ltd' }),
  { name: 'Acme Ltd', source: 'company' });

is('CONTROL: neither set leaves the call exactly as today',
  resolveCallerIdName({}),
  { name: null, source: 'none' });

is('an empty override falls through to the company',
  resolveCallerIdName({ number_name: '   ', company_name: 'Acme Ltd' }),
  { name: 'Acme Ltd', source: 'company' });

is('a name that fails validation is treated as not set, not sent raw',
  resolveCallerIdName({ number_name: 'a<b>c&"', company_name: 'Acme Ltd' }),
  { name: 'Acme Ltd', source: 'company' });

is('a company name too long falls back to nothing rather than being truncated',
  resolveCallerIdName({ company_name: 'This name is far too long' }),
  { name: null, source: 'none' });

ok('the origin line says where it came from',
  callerIdNameOrigin({ name: 'X', source: 'number' }).includes('overrides'));
ok('the origin line for none says nothing changes',
  callerIdNameOrigin({ name: null, source: 'none' }).includes('as they do today'));

/* ---- Validation ----------------------------------------------------------- */

is('a plain business name is fine', checkCallerIdName('Acme Ltd'), { ok: true });
is('punctuation a business really uses is fine', checkCallerIdName("O'Neil (UK)"), { ok: true });
is('an empty name is fine when not required', checkCallerIdName(''), { ok: true });
is('an empty name is refused when required', checkCallerIdName('', true).code, 'EMPTY');

is(`more than ${CALLER_ID_NAME_MAX} characters is refused`,
  checkCallerIdName('Acme Corporation Limited').code, 'TOO_LONG');
ok('the refusal says how long it is',
  checkCallerIdName('Acme Corporation Limited').message.includes('24'));

is('exactly the limit is accepted', checkCallerIdName('123456789012345'.replace(/1/, 'A')), { ok: true });

is('angle brackets are refused', checkCallerIdName('Acme <Ltd>').code, 'CHARACTERS');
is('an ampersand is refused, because the switch would strip it',
  checkCallerIdName('Acme & Sons').code, 'CHARACTERS');
is('a double quote is refused', checkCallerIdName('Acme "Ltd"').code, 'CHARACTERS');
is('digits only is refused', checkCallerIdName('442071234').code, 'DIGITS_ONLY');
is('CONTROL: digits with a letter are fine', checkCallerIdName('Acme 24'), { ok: true });

/* ---- Trimming and the XML-safety strip ----------------------------------- */

is('leading and trailing space is trimmed', normaliseCallerIdName('  Acme  '), 'Acme');
is('runs of space collapse', normaliseCallerIdName('Acme   Ltd'), 'Acme Ltd');
is('a non-string is not a name', normaliseCallerIdName(null), '');

is('the four characters that break dialplan XML are stripped',
  stripUnsafe('Ac<m>e&"'), 'Ac m e');
is('CONTROL: a safe name passes through the strip unchanged',
  stripUnsafe('Acme Sons'), 'Acme Sons');

/* Validation and the switch's strip must agree, or a name is shown as saved and
   sent as something else. Every name the checker accepts survives the strip. */
['Acme Ltd', "O'Neil (UK)", 'Acme 24', 'A-B Co.', 'Team +1'].forEach((name) => {
  ok(`accepted and unchanged by the strip: ${name}`,
    checkCallerIdName(name).ok === true && stripUnsafe(name) === name);
});

/* ---- The honesty the screen has to carry --------------------------------- */

ok('the caveat says the receiving carrier decides',
  CALLER_ID_DISPLAY_CAVEAT.toLowerCase().includes('phone company'));
ok('the caveat names CNAM as a separate registration',
  CALLER_ID_DISPLAY_CAVEAT.includes('CNAM'));
ok('the caveat says we do not do that registration',
  CALLER_ID_DISPLAY_CAVEAT.includes('we do not do'));

console.log(`caller-id-name: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
