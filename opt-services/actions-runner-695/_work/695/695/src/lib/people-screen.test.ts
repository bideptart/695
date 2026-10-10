import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastSeenText, lastSignInMap, matchesLastSeen, nextSort, pendingInviteMap, personTab, planOffLabel, sortPeople } from './people-screen';

const now = new Date('2026-09-10T12:00:00Z');

test('last signed in reads as a person would say it', () => {
  assert.equal(lastSeenText(null, now), 'Never');
  assert.equal(lastSeenText('not a date', now), 'Never');
  assert.match(lastSeenText(new Date('2026-09-10T09:14:00Z'), now), /^Today \d\d:\d\d$/);
  assert.match(lastSeenText(new Date('2026-09-09T17:40:00Z'), now), /^Yesterday /);
  assert.equal(lastSeenText(new Date('2026-09-03T10:00:00Z'), now), '3 Sep');
  assert.equal(lastSeenText(new Date('2025-12-03T10:00:00Z'), now), '3 Dec 2025');
});

test('the last-signed-in filter buckets', () => {
  const d = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86400000);
  assert.equal(matchesLastSeen(null, 'never', now), true);
  assert.equal(matchesLastSeen(null, '7d', now), false);
  assert.equal(matchesLastSeen(d(0.1), 'today', now), true);
  assert.equal(matchesLastSeen(d(3), '7d', now), true);
  assert.equal(matchesLastSeen(d(20), '7d', now), false);
  assert.equal(matchesLastSeen(d(20), '30d', now), true);
  assert.equal(matchesLastSeen(d(45), 'over30', now), true);
  assert.equal(matchesLastSeen(d(45), '30d', now), false);
  assert.equal(matchesLastSeen(d(45), 'any', now), true);
});

test('pending invites map by person, from a flag or a timestamp, and never throw', () => {
  const map = pendingInviteMap([
    { user_uuid: 'u1', expired: false, expires_at: '2026-09-12T10:00:00Z' },
    { user_uuid: 'u2', expires_at: '2026-09-01T10:00:00Z' },
    { uuid: 'u3' },
    null,
    { user_uuid: '' },
  ], now);
  assert.equal(map.size, 3);
  assert.equal(map.get('u1')?.expired, false);
  assert.equal(map.get('u2')?.expired, true);
  assert.equal(map.get('u3')?.expired, false);
  assert.equal(map.get('u3')?.expiresText, '');
  assert.equal(pendingInviteMap(undefined).size, 0);
});

test('a person with an invite, or PENDING, sits on the Pending tab; everyone else on Active', () => {
  const invites = pendingInviteMap([{ user_uuid: 'u1', expired: true }], now);
  assert.equal(personTab({ uuid: 'u1', state: 'ACTIVE' }, invites), 'pending');
  assert.equal(personTab({ uuid: 'u9', state: 'PENDING' }, invites), 'pending');
  assert.equal(personTab({ uuid: 'u2', state: 'SUSPENDED' }, invites), 'active');
  assert.equal(personTab({ uuid: 'u3', state: null }, invites), 'active');
});

test('last sign-in comes from the dropdown rows, and is unknown when the column is missing', () => {
  const map = lastSignInMap([{ uuid: 'a', last_login_at: '2026-09-30T09:00:00Z' }, { uuid: 'b', last_login_at: null }]);
  assert.equal(map?.get('a'), '2026-09-30T09:00:00Z');
  assert.equal(map?.get('b'), null);
  assert.equal(lastSignInMap([{ uuid: 'a' }]), null);
  assert.equal(lastSignInMap([]), null);
  assert.equal(lastSignInMap(undefined), null);
});

test('a person the plan turned off is named for it, not as suspended', () => {
  assert.equal(planOffLabel('INACTIVE'), 'Off: plan inactive');
  assert.equal(planOffLabel('expired'), 'Off: plan expired');
  assert.equal(planOffLabel('SUSPENDED'), null);
  assert.equal(planOffLabel(undefined), null);
});

test('sorting by a column, blanks last, and the three-step heading', () => {
  const rows = [
    { uuid: '1', name: 'Grace Hopper', roleLabel: 'Agent', location: 'Head office' },
    { uuid: '2', name: 'Ada Lovelace', roleLabel: 'Account owner', location: '—' },
    { uuid: '3', name: 'Katherine Johnson', roleLabel: 'Agent', location: 'Remote' },
  ];
  assert.deepEqual(sortPeople(rows, { key: 'name', desc: false }).map((r) => r.uuid), ['2', '1', '3']);
  assert.deepEqual(sortPeople(rows, { key: 'name', desc: true }).map((r) => r.uuid), ['3', '1', '2']);
  assert.deepEqual(sortPeople(rows, { key: 'location', desc: false }).map((r) => r.uuid), ['1', '3', '2']);
  const seen: Record<string, string | null> = { '1': '2026-09-01T00:00:00Z', '2': null, '3': '2026-09-20T00:00:00Z' };
  assert.deepEqual(sortPeople(rows, { key: 'lastSeen', desc: true }, (r) => seen[r.uuid]).map((r) => r.uuid), ['3', '1', '2']);
  assert.deepEqual(sortPeople(rows, null).map((r) => r.uuid), ['1', '2', '3']);
  assert.deepEqual(nextSort(null, 'name'), { key: 'name', desc: false });
  assert.deepEqual(nextSort({ key: 'name', desc: false }, 'name'), { key: 'name', desc: true });
  assert.equal(nextSort({ key: 'name', desc: true }, 'name'), null);
  assert.deepEqual(nextSort({ key: 'name', desc: true }, 'role'), { key: 'role', desc: false });
});
