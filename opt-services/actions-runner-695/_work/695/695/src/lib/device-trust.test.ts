/* Tests for the browser half of the trusted-device secret.
 *
 * Bundled with esbuild and run under node --test, the same way the other
 * src/lib tests in this repo are run:
 *
 *   npx esbuild src/lib/device-trust.test.ts --bundle --platform=node \
 *     --format=cjs --outfile=/tmp/dt.test.cjs && node --test /tmp/dt.test.cjs
 */
import test from 'node:test';
import assert from 'node:assert';

import {
  DEVICE_SECRET_KEY,
  absorbDeviceSecret,
  clearDeviceSecret,
  readDeviceSecret,
  secretFromResponse,
  writeDeviceSecret,
} from './device-trust';

/* A localStorage good enough for these tests, plus a mode where every call
   throws - which is what a browser in a strict privacy mode really does, and
   the case that must never take the sign-in page down. */
const installStorage = (mode: 'ok' | 'throws' = 'ok') => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => {
      if (mode === 'throws') throw new Error('denied');
      return store.has(k) ? store.get(k)! : null;
    },
    setItem: (k: string, v: string) => {
      if (mode === 'throws') throw new Error('denied');
      store.set(k, v);
    },
    removeItem: (k: string) => {
      if (mode === 'throws') throw new Error('denied');
      store.delete(k);
    },
  };
  return store;
};

test('a stored secret is what gets presented at sign-in', () => {
  installStorage();
  assert.strictEqual(readDeviceSecret(), '', 'nothing stored yet');
  writeDeviceSecret('abc123');
  assert.strictEqual(readDeviceSecret(), 'abc123');
});

test('blank writes are ignored rather than wiping a good secret', () => {
  installStorage();
  writeDeviceSecret('real-secret');
  writeDeviceSecret('');
  writeDeviceSecret('   ');
  writeDeviceSecret(null);
  writeDeviceSecret(undefined);
  assert.strictEqual(readDeviceSecret(), 'real-secret', 'the good one survives');
});

test('surrounding whitespace never reaches the server', () => {
  installStorage();
  writeDeviceSecret('  padded  ');
  assert.strictEqual(readDeviceSecret(), 'padded');
});

test('clearing means clearing', () => {
  installStorage();
  writeDeviceSecret('abc123');
  clearDeviceSecret();
  assert.strictEqual(readDeviceSecret(), '');
});

test('the secret is read from either shape the server sends', () => {
  assert.strictEqual(secretFromResponse({ data: { device_token: 'top' } }), 'top');
  assert.strictEqual(secretFromResponse({ data: { data: { device_token: 'nested' } } }), 'nested');
  assert.strictEqual(secretFromResponse({ device_token: 'bare' }), 'bare');
  assert.strictEqual(secretFromResponse({ data: { result: { device_token: 'result' } } }), 'result');
});

test('a response with no secret says so instead of returning rubbish', () => {
  assert.strictEqual(secretFromResponse(undefined), '');
  assert.strictEqual(secretFromResponse(null), '');
  assert.strictEqual(secretFromResponse({}), '');
  assert.strictEqual(secretFromResponse({ data: {} }), '');
  assert.strictEqual(secretFromResponse({ data: { otp_required: true } }), '');
});

test('rotation: a response carrying a new secret replaces the old one', () => {
  installStorage();
  writeDeviceSecret('old');
  const absorbed = absorbDeviceSecret({ data: { device_token: 'new' } });
  assert.strictEqual(absorbed, true);
  assert.strictEqual(readDeviceSecret(), 'new', 'the rotated secret is kept');
});

test('a response with no secret leaves the stored one alone', () => {
  installStorage();
  writeDeviceSecret('keep-me');
  const absorbed = absorbDeviceSecret({ data: { otp_required: true } });
  assert.strictEqual(absorbed, false);
  assert.strictEqual(readDeviceSecret(), 'keep-me', 'an ordinary answer is not a revocation');
});

test('storage that throws never takes the sign-in page down', () => {
  installStorage('throws');
  assert.doesNotThrow(() => readDeviceSecret());
  assert.doesNotThrow(() => writeDeviceSecret('x'));
  assert.doesNotThrow(() => clearDeviceSecret());
  assert.doesNotThrow(() => absorbDeviceSecret({ data: { device_token: 'x' } }));
  assert.strictEqual(readDeviceSecret(), '', 'and it reads as "no secret", so a code is asked for');
});

test('the credential is kept under its own key, not the device id', () => {
  assert.strictEqual(DEVICE_SECRET_KEY, 'ucaas-device-secret');
  assert.notStrictEqual(DEVICE_SECRET_KEY, 'ucaas-device-id');
});
