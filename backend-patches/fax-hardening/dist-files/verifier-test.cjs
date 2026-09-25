/* Proves the fax webhook signature check against REAL Ed25519 keys.
 *
 * The two things that are easy to get wrong and impossible to eyeball:
 *   - the SPKI DER prefix that turns Telnyx's 32 raw base64 bytes into
 *     something crypto.createPublicKey will accept;
 *   - the signed message being `timestamp|rawBody` over the EXACT bytes
 *     received. Re-serialising the parsed JSON changes key order and escaping,
 *     so a signature over it would never match - there is a test for that.
 */
const crypto = require('crypto');
const { verifyTelnyxSignature } = require('./TelnyxWebhookVerifier.js');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
/* Telnyx shows the key as base64 of the 32 raw bytes, so hand it over that way. */
const rawB64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
const pem = publicKey.export({ format: 'pem', type: 'spki' }).toString();

const now = Date.now();
const ts = String(Math.floor(now / 1000));
const body = Buffer.from(JSON.stringify({ data: { payload: { direction: 'inbound', from: '+12125550100' } } }), 'utf8');
const sign = (timestamp, buf) =>
  crypto.sign(null, Buffer.concat([Buffer.from(`${timestamp}|`, 'utf8'), buf]), privateKey).toString('base64');
const good = sign(ts, body);

const verify = (over) => verifyTelnyxSignature({ publicKey: rawB64, signature: good, timestamp: ts, rawBody: body, now, ...over });

/* --- the real thing --- */
check('a genuine signature verifies (raw base64 key)', verify({}), { valid: true });
check('a genuine signature verifies (PEM key)', verify({ publicKey: pem }), { valid: true });
check('the body may arrive as a string', verify({ rawBody: body.toString('utf8') }), { valid: true });

/* --- the forgeries this exists to stop --- */
check('a tampered body is refused', verify({ rawBody: Buffer.from('{"data":{"payload":{"direction":"inbound"}}}') }), { valid: false, reason: 'bad_signature' });
check('a different key is refused', verify({ publicKey: crypto.generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64') }), { valid: false, reason: 'bad_signature' });
check('a signature for another timestamp is refused', verify({ signature: sign(String(Number(ts) - 10), body) }), { valid: false, reason: 'bad_signature' });

/* Re-serialising the parsed JSON is the mistake the raw-body capture exists to
   prevent: same data, different bytes, signature dead. */
const reserialised = Buffer.from(JSON.stringify(JSON.parse(body.toString('utf8'))).replace('"direction"', ' "direction"'), 'utf8');
check('re-serialised body does not verify', verify({ rawBody: reserialised }), { valid: false, reason: 'bad_signature' });

/* --- replay --- */
check('an old timestamp is stale', verify({ timestamp: String(Math.floor(now / 1000) - 400) }), { valid: false, reason: 'stale_timestamp' });
check('a future timestamp is stale too', verify({ timestamp: String(Math.floor(now / 1000) + 400) }), { valid: false, reason: 'stale_timestamp' });
check('just inside tolerance is accepted', verifyTelnyxSignature({ publicKey: rawB64, signature: sign(String(Math.floor(now/1000) - 290), body), timestamp: String(Math.floor(now/1000) - 290), rawBody: body, now }), { valid: true });

/* --- every way it can be unusable, each named --- */
check('no public key', verify({ publicKey: '' }), { valid: false, reason: 'missing_public_key' });
check('no signature', verify({ signature: '' }), { valid: false, reason: 'missing_signature' });
check('no timestamp', verify({ timestamp: '' }), { valid: false, reason: 'missing_timestamp' });
check('no raw body', verify({ rawBody: null }), { valid: false, reason: 'missing_raw_body' });
check('an empty raw body', verify({ rawBody: Buffer.alloc(0) }), { valid: false, reason: 'missing_raw_body' });
check('a non-numeric timestamp', verify({ timestamp: 'yesterday' }), { valid: false, reason: 'malformed_timestamp' });
check('a key of the wrong length', verify({ publicKey: Buffer.alloc(16).toString('base64') }), { valid: false, reason: 'malformed_public_key' });
check('a signature of the wrong length', verify({ signature: Buffer.alloc(10).toString('base64') }), { valid: false, reason: 'bad_signature' });
check('garbage instead of a key', verify({ publicKey: 'not a key at all' }), { valid: false, reason: 'malformed_public_key' });

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
