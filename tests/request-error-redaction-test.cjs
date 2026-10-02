/* A failed request is handed to its caller without the session token or the
 * body that was sent (src/lib/request-error-redaction.ts).
 *
 * The portal prints failed requests in several hundred places. The token is in
 * the request's Authorization header and the sign-in body holds a password, so
 * the object is cleaned once, where every failure passes, and these check that
 * what is left is still what a caller reads: the status, the server's answer,
 * the address.
 *
 * Run by the core gate against a fresh bundle:
 *   npx esbuild src/lib/request-error-redaction.ts --bundle --platform=node --format=cjs --outfile=tests/request-error-redaction.build.cjs
 */
const { redactRequestError, redactRequestRecord, errorText, REDACTED } = require('./request-error-redaction.build.cjs');

let passed = 0;
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}${detail ? `\n     ${detail}` : ''}`);
};

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.e2UyZS1mYWtlfQ.c2lnbmF0dXJl';

/* The HTTP client's own header object: names match without regard to case,
   and it is asked to forget one rather than edited. */
class ClientHeaders {
  constructor(seed) { Object.assign(this, seed); }
  delete(name) {
    for (const key of Object.keys(this)) if (key.toLowerCase() === String(name).toLowerCase()) delete this[key];
    return true;
  }
}

const failure = (headers, data) => {
  const config = { url: '/api/login', method: 'post', headers, data };
  return { message: 'Request failed with status code 401', config, response: { status: 401, data: { message: 'Wrong password' }, config } };
};

{
  const error = failure(new ClientHeaders({ Accept: 'application/json', Authorization: `Bearer ${TOKEN}`, 'X-ORG-ID': 'org' }), JSON.stringify({ email: 'a@example.invalid', password: 'CorrectHorse1!' }));
  const same = redactRequestError(error);
  const printed = JSON.stringify(same);
  check('the same object is handed back', same === error);
  check('the token is gone', !printed.includes(TOKEN) && !/bearer/i.test(printed), printed);
  check('the password is gone', !printed.includes('CorrectHorse1!') && !printed.includes('a@example.invalid'), printed);
  check('the body says it was removed', error.config.data === REDACTED);
  check('the status and the answer are kept', error.response.status === 401 && error.response.data.message === 'Wrong password');
  check('the address and the method are kept', error.config.url === '/api/login' && error.config.method === 'post');
  check('a header that is not a secret is kept', error.config.headers.Accept === 'application/json' && error.config.headers['X-ORG-ID'] === 'org');
}

{
  /* A plain header object, and the name in another case. */
  const error = failure({ authorization: `Bearer ${TOKEN}`, Cookie: 'sid=1', 'x-access-token': TOKEN }, { otp: '123456' });
  redactRequestError(error);
  const printed = JSON.stringify(error);
  check('a plain header object is cleaned too, whatever the case', !printed.includes(TOKEN) && !printed.includes('sid=1'), printed);
  check('an object body is removed as well', error.config.data === REDACTED && !printed.includes('123456'));
}

{
  /* The response's copy of the request, when it is a different object. */
  const error = failure({ Authorization: `Bearer ${TOKEN}` }, 'x');
  error.response.config = { url: '/api/login', headers: { Authorization: `Bearer ${TOKEN}` }, data: 'y' };
  redactRequestError(error);
  check('the copy on the response is cleaned', !JSON.stringify(error).includes(TOKEN) && error.response.config.data === REDACTED);
}

{
  /* A request with no body keeps having none, and an error that is not a
     request error is handed back untouched. */
  const error = failure({ Authorization: `Bearer ${TOKEN}` }, undefined);
  redactRequestError(error);
  check('no body stays no body', error.config.data === undefined);
  const plain = new Error('boom');
  check('an ordinary error is left alone', redactRequestError(plain) === plain && plain.message === 'boom');
  check('nothing at all does not throw', redactRequestError(null) === null && redactRequestError(undefined) === undefined && redactRequestError('text') === 'text');
  const hostile = { get config() { throw new Error('no'); } };
  let threw = false;
  try { redactRequestError(hostile); } catch { threw = true; }
  check('an object that cannot be read does not throw', !threw);
}

/* ---- an answer that succeeded ----------------------------------------------- */
/* A response carries its request exactly as an error does, and five lines were
   printing one whole on success paths. */
{
  const config = { url: '/api/call-queue/available', method: 'post', headers: new ClientHeaders({ Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' }), data: JSON.stringify({ sip_contact: 'x' }) };
  const response = { status: 200, data: { success: true, data: { message: 'Saved' } }, headers: { 'content-type': 'application/json' }, config };
  const same = redactRequestRecord(response);
  const printed = JSON.stringify(same);
  check('a response is handed back as the same object', same === response);
  check('with no token in it', !printed.includes(TOKEN) && !/bearer/i.test(printed), printed);
  check('and no posted body', response.config.data === REDACTED && !printed.includes('sip_contact'));
  check('its status, body and address are untouched', response.status === 200 && response.data.data.message === 'Saved' && response.config.url === '/api/call-queue/available');
  check('a response with no request on it does not throw', redactRequestRecord({ status: 204 }).status === 204 && redactRequestRecord(null) === null);
}

/* ---- what a console line may say about a failure ----------------------------- */
{
  const apiFailure = failure(new ClientHeaders({ Authorization: `Bearer ${TOKEN}` }), JSON.stringify({ password: 'CorrectHorse1!' }));
  const words = errorText(apiFailure);
  check('the server\'s sentence and the status', words === 'Wrong password (401)', words);
  check('and nothing of the request', !words.includes(TOKEN) && !words.includes('CorrectHorse1!'));
  check('an ordinary error is its message', errorText(new Error('boom')) === 'boom');
  check('a message nested the other way is read too', errorText({ response: { status: 500, data: { error: { message: 'Database is down' } } } }) === 'Database is down (500)');
  check('text is text', errorText('timed out') === 'timed out');
  check('and nothing is "unknown error", never an object', errorText(null) === 'unknown error' && errorText({}) === 'unknown error' && typeof errorText({ response: { data: { message: { nested: TOKEN } } } }) === 'string' && !errorText({ response: { data: { message: { nested: TOKEN } } } }).includes(TOKEN));
}

console.log(`request-error-redaction: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
