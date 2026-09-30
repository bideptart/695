import assert from 'node:assert/strict';
import test from 'node:test';
import { pickDialpadScreen } from './dialpad-screen';

test('no session at all is the idle screen', () => {
  assert.equal(pickDialpadScreen({ activeSession: null, ringingSession: null }), 'idle');
  assert.equal(pickDialpadScreen({ activeSession: undefined, ringingSession: null }), 'idle');
});

test('an ended or failed session goes to wrap-up, whatever else is happening', () => {
  assert.equal(
    pickDialpadScreen({
      activeSession: { id: 'a', status: 'ended' },
      ringingSession: { id: 'b', status: 'incoming' },
    }),
    'ended',
  );
  assert.equal(
    pickDialpadScreen({ activeSession: { id: 'a', status: 'failed' }, ringingSession: null }),
    'ended',
  );
});

test('the first incoming call takes the screen, as it always did', () => {
  assert.equal(
    pickDialpadScreen({
      activeSession: { id: 'a', status: 'incoming' },
      ringingSession: { id: 'a', status: 'incoming' },
    }),
    'ringing',
  );
});

test('a ringing call while nothing is connected still takes the screen', () => {
  assert.equal(
    pickDialpadScreen({
      activeSession: { id: 'a', status: 'calling' },
      ringingSession: { id: 'b', status: 'incoming' },
    }),
    'ringing',
  );
});

test('a SECOND call does not interrupt a live conversation', () => {
  for (const status of ['accepted', 'confirmed', 'connected']) {
    assert.equal(
      pickDialpadScreen({
        activeSession: { id: 'a', status },
        ringingSession: { id: 'b', status: 'incoming' },
      }),
      'connected',
      `status ${status} should keep the call on screen`,
    );
  }
});

test('with nothing ringing, a live session is the connected screen', () => {
  assert.equal(
    pickDialpadScreen({ activeSession: { id: 'a', status: 'confirmed' }, ringingSession: null }),
    'connected',
  );
});

test('status is read case-insensitively', () => {
  assert.equal(
    pickDialpadScreen({
      activeSession: { id: 'a', status: 'CONFIRMED' },
      ringingSession: { id: 'b', status: 'incoming' },
    }),
    'connected',
  );
  assert.equal(
    pickDialpadScreen({ activeSession: { id: 'a', status: 'ENDED' }, ringingSession: null }),
    'ended',
  );
});
