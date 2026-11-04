import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
} as unknown as Storage;

import { clearDraft, draftPeople, loadDraft, saveDraft, type AddPeopleDraft } from './add-people-draft';

const draft = (n: number): AddPeopleDraft => ({
  form: { users: Array.from({ length: n }, (_, i) => ({ first_name: `P${i}`, email: `p${i}@x.co`, password: '' })) },
  step: 3,
  planPicks: ['a'],
  payWith: 'credits',
  typeOfPassword: 'email',
  licensed: true,
});

test('a saved draft comes back for the same person, with its step and people', () => {
  store.clear();
  assert.equal(saveDraft('u1', draft(2)), true);
  const d = loadDraft('u1');
  assert.equal(d?.draft.step, 3);
  assert.equal(draftPeople(d!), 2);
  assert.equal(loadDraft('u2'), null, 'not another person’s');
});

test('clearing removes it, and an old one is dropped', () => {
  store.clear();
  saveDraft('u1', draft(1));
  clearDraft('u1');
  assert.equal(loadDraft('u1'), null);
  store.set('mcm:add-people-draft:u1', JSON.stringify({ savedAt: Date.now() - 15 * 24 * 60 * 60 * 1000, draft: draft(1) }));
  assert.equal(loadDraft('u1'), null);
  assert.equal(store.size, 0);
});

test('a draft saved before the person was known is found under the fallback key', () => {
  store.clear();
  saveDraft('me', draft(1));
  assert.ok(loadDraft('u9') === null && loadDraft('me') !== null);
});
