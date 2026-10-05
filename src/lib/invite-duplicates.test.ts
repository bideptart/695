import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainTakenEmail, findInviteClashes, summariseClashes } from './invite-duplicates';

const roster = [{ uuid: 'u1', first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.com', extension: '1002', site: { name: 'London' } }];
const removed = [{ uuid: 'g1', first_name: 'Rita', last_name: 'Removed', email: 'rita@example.com', extension: '1777' }];

test('somebody removed recently still holds their address, with a Restore hint', () => {
  const clashes = findInviteClashes({ rows: [{ email: 'Rita@Example.com ' }], roster, removed });
  assert.equal(clashes.length, 1);
  assert.equal(clashes[0].kind, 'email-removed');
  assert.equal(clashes[0].blocking, true);
  assert.match(clashes[0].message, /Restore them from the Removed tab/);
  assert.match(summariseClashes(clashes), /already on the account/);
});

test('an active colleague wins over a removed person with the same address', () => {
  const clashes = findInviteClashes({
    rows: [{ email: 'grace@example.com' }],
    roster,
    removed: [{ first_name: 'Old', last_name: 'Grace', email: 'grace@example.com' }],
  });
  assert.equal(clashes[0].kind, 'email-taken');
});

test('without a removed list nothing changes', () => {
  assert.equal(findInviteClashes({ rows: [{ email: 'rita@example.com' }], roster }).length, 0);
});

test('the server\'s "already exists" is explained for a removed person', () => {
  assert.match(explainTakenEmail('rita@example.com', roster, removed), /was removed recently/);
  assert.match(explainTakenEmail('nobody@example.com', roster, removed), /cannot be used for a new person here/);
});
