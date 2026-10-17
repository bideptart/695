import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directCallBanner, type CallLike } from './campaign-direct-call';

const call = (over: Partial<CallLike>): CallLike => ({
  id: 'a',
  status: 'ringing',
  direction: 'incoming',
  kind: 'direct',
  who: 'Rahul Mehta',
  ...over,
});
const base = { campaignName: 'Renewals Q4', mode: 'blended' as const, flag: 'idle' as const };

test('nothing to say without a direct call', () => {
  assert.equal(directCallBanner({ ...base, calls: [] }), null);
  assert.equal(directCallBanner({ ...base, calls: [call({ kind: 'campaign' })] }), null);
  assert.equal(directCallBanner({ ...base, calls: [call({ kind: 'queue' })] }), null);
  assert.equal(directCallBanner({ ...base, calls: [call({ direction: 'outgoing' })] }), null);
  assert.equal(directCallBanner({ ...base, calls: [call({ status: 'ended' })] }), null);
});

test('a direct call ringing with nothing else on: the campaign waits', () => {
  const banner = directCallBanner({ ...base, calls: [call({})] });
  assert.equal(banner?.state, 'ringing');
  assert.equal(banner?.callId, 'a');
  assert.match(String(banner?.title), /Rahul Mehta/);
  assert.match(String(banner?.detail), /Renewals Q4 waits/);
  assert.equal(banner?.note, null);
});

test('a direct call during a campaign call is call waiting, never "queued"', () => {
  const banner = directCallBanner({
    ...base,
    calls: [call({ id: 'c', kind: 'campaign', status: 'accepted', direction: 'outgoing' }), call({})],
  });
  assert.equal(banner?.state, 'waiting');
  assert.match(String(banner?.detail), /voicemail/);
  assert.doesNotMatch(String(banner?.title), /queued/i);
});

test('a connected direct call pauses the campaign', () => {
  const banner = directCallBanner({ ...base, calls: [call({ status: 'accepted' })] });
  assert.equal(banner?.state, 'live');
  assert.match(String(banner?.detail), /paused/);
});

test('Protected explains why a call still rang', () => {
  const on = directCallBanner({ ...base, mode: 'protected', flag: 'on', calls: [call({})] });
  assert.match(String(on?.note), /colleagues/);
  const missing = directCallBanner({ ...base, mode: 'protected', flag: 'not_installed', calls: [call({})] });
  assert.match(String(missing?.note), /not switched on/);
});
