/* Raw supplier errors become sentences. Bundled by tests/run-stage-d.sh;
   run with node --test. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPLIER_KEY_REFUSED_TEXT,
  SUPPLIER_UNAVAILABLE_TEXT,
  humaniseServerMessage,
  isRawUpstreamError,
} from './upstream-error-text';

const SEEN_ON_UNIFIED =
  'Axios Error: {"status":401,"data":[{"msg":"The provided API-KEY is invalid."}],"ip_address":"104.131.68.96"}';

test('the access-key refusal seen on 19 Oct is said in words, without the JSON or the IP', () => {
  const said = humaniseServerMessage(SEEN_ON_UNIFIED);
  assert.equal(said, SUPPLIER_KEY_REFUSED_TEXT);
  assert.doesNotMatch(String(said), /104\.131|API-KEY|\{/);
});

test('any other raw supplier error is a plain "try again"', () => {
  assert.equal(humaniseServerMessage('Axios Error: "socket hang up"'), SUPPLIER_UNAVAILABLE_TEXT);
  assert.equal(humaniseServerMessage('axios error: {"status":500}'), SUPPLIER_UNAVAILABLE_TEXT);
});

test('ordinary messages are left exactly as they were', () => {
  for (const message of ['Name is required', '"is_default" is not allowed', '', undefined, 42]) {
    assert.equal(humaniseServerMessage(message), message);
  }
  assert.equal(isRawUpstreamError('An Axios Error happened'), false);
});
