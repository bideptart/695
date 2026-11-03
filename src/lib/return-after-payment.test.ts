import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as unknown as { sessionStorage: Storage }).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
} as unknown as Storage;

import { finishResume, hasPendingResume, rememberResume, takeResume } from './return-after-payment';

test('a note is only handed back once the payment finished, once, and only to its own kind', () => {
  store.clear();
  rememberResume({ kind: 'add-people', path: '/admin-settings/people', payload: { step: 4 } });
  assert.equal(hasPendingResume('add-people'), true);
  assert.equal(takeResume('add-people'), null, 'not finished yet: nothing opens out of the blue');
  assert.equal(finishResume(), '/admin-settings/people');
  assert.equal(takeResume('licensing-dialog'), null, 'another screen does not get it');
  const back = takeResume('add-people');
  assert.deepEqual(back?.payload, { step: 4 });
  assert.equal(takeResume('add-people'), null, 'handed over once');
});

test('a note older than half an hour is dropped', () => {
  store.clear();
  store.set('mcm:resume-after-payment', JSON.stringify({ kind: 'add-people', path: '/x', payload: {}, at: Date.now() - 31 * 60 * 1000, done: true }));
  assert.equal(takeResume('add-people'), null);
  assert.equal(store.size, 0);
});

test('finishing with no note does nothing', () => {
  store.clear();
  assert.equal(finishResume(), null);
});
