/* Proves the fax webhook verifier accepts Telnyx and nobody else.
 *
 * Signed with a real Ed25519 keypair generated here, so this exercises the
 * actual crypto rather than a stub. What it must get right:
 *
 *   a genuine signature passes;
 *   ANY alteration to the body fails - the forged-inbound-fax case;
 *   a replayed old timestamp fails - the signature itself never expires;
 *   a signature from a different key fails;
 *   anything missing or malformed fails CLOSED, never throws.
 *
 * Rebuild the bundle before running:
 *   npx esbuild backend-patches/fax-hardening/default-api/src/helpers/TelnyxWebhookVerifier.ts \
 *     --bundle --platform=node --format=cjs --outfile=tests/telnyx-webhook-verifier.build.cjs
 */

const crypto = require('crypto');
const { verifyTelnyxSignature } = require('./telnyx-webhook-verifier.build.cjs');

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
};

/* A Telnyx-shaped account key: 32 raw bytes, base64, as the portal shows it. */
const makeAccount = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { privateKey, publicKey, base64: raw.toString('base64') };
};

const sign = (privateKey, timestamp, body) =>
  crypto.sign(null, Buffer.from(`${timestamp}|${body}`, 'utf8'), privateKey).toString('base64');

const account = makeAccount();
const other = makeAccount();

const body = JSON.stringify({
  data: { event_type: 'fax.delivered', payload: { direction: 'inbound', from: '+12125550123', to: '+13105550199' } },
});
const now = Date.now();
const timestamp = String(Math.floor(now / 1000));
const signature = sign(account.privateKey, timestamp, body);

const base = { publicKey: account.base64, signature, timestamp, rawBody: body, now };

/* --- the happy path --- */
check('a genuine Telnyx signature passes', verifyTelnyxSignature(base), { valid: true });
check(
  'and passes with the body as a Buffer, which is how express hands it over',
  verifyTelnyxSignature({ ...base, rawBody: Buffer.from(body, 'utf8') }),
  { valid: true },
);
check(
  'a PEM public key is accepted too',
  verifyTelnyxSignature({
    ...base,
    publicKey: account.publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  }),
  { valid: true },
);

/* --- forgery: the reason this file exists --- */

/* One character. This is the forged-inbound-fax case: same envelope, attacker's
   media URL or attacker's sender. */
check(
  'a single altered byte fails',
  verifyTelnyxSignature({ ...base, rawBody: body.replace('+12125550123', '+12125550124') }),
  { valid: false, reason: 'bad_signature' },
);
check(
  'flipping delivered to failed fails - that one refunds money',
  verifyTelnyxSignature({ ...base, rawBody: body.replace('fax.delivered', 'fax.failed') }),
  { valid: false, reason: 'bad_signature' },
);
check(
  'a re-serialised body fails, because the bytes are not the signed bytes',
  verifyTelnyxSignature({ ...base, rawBody: JSON.stringify(JSON.parse(body), null, 2) }),
  { valid: false, reason: 'bad_signature' },
);
check(
  'a signature from another account fails',
  verifyTelnyxSignature({ ...base, signature: sign(other.privateKey, timestamp, body) }),
  { valid: false, reason: 'bad_signature' },
);
check(
  'a valid signature checked against the wrong public key fails',
  verifyTelnyxSignature({ ...base, publicKey: other.base64 }),
  { valid: false, reason: 'bad_signature' },
);

/* --- replay --- */

/* The signature stays valid for ever, so the timestamp is the only thing that
   expires. A capture replayed an hour later must not be accepted. */
const oldTimestamp = String(Math.floor(now / 1000) - 3600);
check(
  'an hour-old replay fails',
  verifyTelnyxSignature({
    ...base,
    timestamp: oldTimestamp,
    signature: sign(account.privateKey, oldTimestamp, body),
    now,
  }),
  { valid: false, reason: 'stale_timestamp' },
);
check(
  'and so does one dated in the future',
  verifyTelnyxSignature({
    ...base,
    timestamp: String(Math.floor(now / 1000) + 3600),
    signature: sign(account.privateKey, String(Math.floor(now / 1000) + 3600), body),
    now,
  }),
  { valid: false, reason: 'stale_timestamp' },
);
check(
  'a replay just inside the window still passes',
  verifyTelnyxSignature({
    ...base,
    timestamp: String(Math.floor(now / 1000) - 299),
    signature: sign(account.privateKey, String(Math.floor(now / 1000) - 299), body),
    now,
  }),
  { valid: true },
);

/* --- fail closed, never throw --- */
check('no public key fails closed', verifyTelnyxSignature({ ...base, publicKey: '' }), {
  valid: false,
  reason: 'missing_public_key',
});
check('no signature header fails closed', verifyTelnyxSignature({ ...base, signature: null }), {
  valid: false,
  reason: 'missing_signature',
});
check('no timestamp header fails closed', verifyTelnyxSignature({ ...base, timestamp: undefined }), {
  valid: false,
  reason: 'missing_timestamp',
});

/* The one that would silently disable the whole check: express handing over a
   parsed object instead of the raw bytes. It must be loud, not lenient. */
check('no raw body fails closed', verifyTelnyxSignature({ ...base, rawBody: '' }), {
  valid: false,
  reason: 'missing_raw_body',
});
check('a non-numeric timestamp fails closed', verifyTelnyxSignature({ ...base, timestamp: 'now' }), {
  valid: false,
  reason: 'malformed_timestamp',
});
check('a truncated public key fails closed', verifyTelnyxSignature({ ...base, publicKey: 'abcd' }), {
  valid: false,
  reason: 'malformed_public_key',
});
check(
  'a garbage signature fails closed',
  verifyTelnyxSignature({ ...base, signature: 'not-base64-!!!' }),
  { valid: false, reason: 'bad_signature' },
);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
