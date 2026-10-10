/* The read-after-write primitive (sheet row 57).
 *
 * The DND suite in dnd-regression.test.cjs still guards the one screen that
 * uses it. This guards the rule itself, so the next screen inherits proven
 * behaviour rather than a copied function.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { saveConfirmed, SaveNotConfirmedError, UNREADABLE, UNCONFIRMED } =
  require('./save-confirmed.build.cjs');

const what = { subject: 'Do Not Disturb', record: 'call handling' };

/** A tiny fake of a settings endpoint: read returns the store, write replaces it. */
const store = (initial) => {
  const state = { value: initial, reads: 0, writes: 0 };
  return {
    state,
    read: async () => { state.reads++; return { setting: state.value }; },
    write: async (payload) => { state.writes++; state.value = payload.setting; },
  };
};

const spec = (fake, expected, extra = {}) => ({
  what,
  read: fake.read,
  write: fake.write,
  build: (current) => ({ setting: expected, kept: current.setting }),
  observe: (record) => record.setting,
  expected,
  ...extra,
});

test('a confirmed save reads, writes, and reads back exactly once each', async () => {
  const fake = store('off');
  assert.equal(await saveConfirmed(spec(fake, 'on')), 'on');
  assert.equal(fake.state.reads, 2);
  assert.equal(fake.state.writes, 1);
});

test('an unreadable record is never written over', async () => {
  let writes = 0;
  await assert.rejects(
    saveConfirmed({ ...spec(store('off'), 'on'), read: async () => null, write: async () => { writes++; } }),
    (error) => error instanceof SaveNotConfirmedError
      && error.code === UNREADABLE
      && /Unable to read current call handling\./.test(error.message),
  );
  assert.equal(writes, 0, 'a record we could not read must not be replaced');
});

test('undefined counts as unreadable, not as an empty record', async () => {
  let writes = 0;
  await assert.rejects(
    saveConfirmed({ ...spec(store('off'), 'on'), read: async () => undefined, write: async () => { writes++; } }),
    { code: UNREADABLE },
  );
  assert.equal(writes, 0);
});

test('a failed write never reports success', async () => {
  const fake = store('off');
  await assert.rejects(
    saveConfirmed({ ...spec(fake, 'on'), write: async () => { throw new Error('write failed'); } }),
    /write failed/,
  );
  assert.equal(fake.state.value, 'off');
});

test('a write the read-back disagrees with never reports success', async () => {
  const fake = store('off');
  await assert.rejects(
    saveConfirmed({ ...spec(fake, 'on'), write: async () => { /* silently drops it */ } }),
    (error) => error.code === UNCONFIRMED
      && /Do Not Disturb could not be confirmed\. Please try again\./.test(error.message),
  );
});

test('a read-back that comes back empty is a failure, not a pass', async () => {
  let reads = 0;
  await assert.rejects(
    saveConfirmed({
      ...spec(store('off'), 'on'),
      read: async () => (++reads === 1 ? { setting: 'off' } : null),
      write: async () => {},
    }),
    { code: UNCONFIRMED },
  );
});

test('retries re-read but never re-write', async () => {
  const fake = store('off');
  let writes = 0;
  let reads = 0;
  const waits = [];
  assert.equal(
    await saveConfirmed({
      ...spec(fake, 'on'),
      // One read before the write, then two read-backs that still say "off" —
      // a reader behind a cache — and a third that finally agrees.
      read: async () => { reads++; return { setting: reads >= 4 ? 'on' : 'off' }; },
      write: async () => { writes++; },
      attempts: 3,
      wait: async (attempt) => { waits.push(attempt); },
    }),
    'on',
  );
  assert.equal(writes, 1, 'the write is never repeated');
  assert.equal(reads, 4);
  assert.deepEqual(waits, [1, 2], 'waits between read-backs, not after the last one');
});

test('retries give up rather than report an unproven save', async () => {
  let reads = 0;
  await assert.rejects(
    saveConfirmed({
      ...spec(store('off'), 'on'),
      read: async () => { reads++; return { setting: 'off' }; },
      write: async () => {},
      attempts: 3,
      wait: async () => {},
    }),
    { code: UNCONFIRMED },
  );
  assert.equal(reads, 4, 'one read before the write, then three read-backs');
});

test('attempts below one still read back once', async () => {
  const fake = store('off');
  assert.equal(await saveConfirmed({ ...spec(fake, 'on'), attempts: 0 }), 'on');
  assert.equal(fake.state.reads, 2);
});

test('an object-valued setting compares structurally, not by reference', async () => {
  const fake = store({ dnd: false, ring_time: 25 });
  const expected = { dnd: true, ring_time: 25 };
  assert.deepEqual(await saveConfirmed(spec(fake, expected)), expected);
});

test('a caller may supply its own comparison', async () => {
  const fake = store('OFF');
  assert.equal(
    await saveConfirmed(spec(fake, 'on', { same: (a, b) => String(a).toLowerCase() === String(b).toLowerCase() })),
    'on',
  );
});

test('the error carries the subject, so a caller can say which save failed', async () => {
  await assert.rejects(
    saveConfirmed({ ...spec(store('off'), 'on'), write: async () => {} }),
    (error) => error.what === 'Do Not Disturb' && error.name === 'SaveNotConfirmedError',
  );
});
