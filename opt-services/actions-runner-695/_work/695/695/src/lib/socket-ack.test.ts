import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ackTimeoutMessage, emitWithAck } from './socket-ack';

/* A fake clock, so a 10 second timeout costs nothing to prove. */
const makeClock = () => {
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  let now = 0;
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id: any) => {
      pending.delete(id);
    },
    advance: (ms: number) => {
      now += ms;
      for (const [id, entry] of [...pending.entries()]) {
        if (entry.at <= now) {
          pending.delete(id);
          entry.fn();
        }
      }
    },
    pendingCount: () => pending.size,
  };
};

test('an acknowledgement in time is passed straight through', () => {
  const clock = makeClock();
  const acks: any[] = [];
  const timeouts: string[] = [];
  emitWithAck((onAck) => onAck({ rows: [1, 2] }), {
    onAck: (res) => acks.push(res),
    onTimeout: (message) => timeouts.push(message),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  assert.deepEqual(acks, [{ rows: [1, 2] }]);
  assert.deepEqual(timeouts, []);
  /* The timer is cleared, so nothing is left ticking. */
  assert.equal(clock.pendingCount(), 0);
});

test('silence is retried once and then reported in plain words', () => {
  const clock = makeClock();
  let emits = 0;
  const retries: number[] = [];
  const timeouts: string[] = [];
  emitWithAck(
    () => {
      emits += 1;
    },
    {
      what: 'join the campaign',
      onAck: () => assert.fail('should not acknowledge'),
      onTimeout: (message) => timeouts.push(message),
      onRetry: (n) => retries.push(n),
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    },
  );
  assert.equal(emits, 1);
  clock.advance(10_000);
  assert.equal(emits, 2, 'one retry');
  assert.deepEqual(retries, [1]);
  assert.deepEqual(timeouts, []);
  clock.advance(10_000);
  assert.equal(emits, 2, 'no second retry');
  assert.deepEqual(timeouts, [ackTimeoutMessage('join the campaign')]);
  assert.match(timeouts[0], /did not answer when trying to join the campaign/);
});

test('a slow server that answers on the retry is still a success', () => {
  const clock = makeClock();
  let emits = 0;
  const acks: any[] = [];
  const timeouts: string[] = [];
  emitWithAck(
    (onAck) => {
      emits += 1;
      if (emits === 2) onAck({ ok: true });
    },
    {
      onAck: (res) => acks.push(res),
      onTimeout: (m) => timeouts.push(m),
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    },
  );
  clock.advance(10_000);
  assert.deepEqual(acks, [{ ok: true }]);
  assert.deepEqual(timeouts, []);
  clock.advance(60_000);
  assert.deepEqual(timeouts, [], 'the cleared timer does not fire later');
});

test('a late acknowledgement after the give-up is ignored', () => {
  const clock = makeClock();
  let late: ((res: any) => void) | null = null;
  const acks: any[] = [];
  const timeouts: string[] = [];
  emitWithAck(
    (onAck) => {
      late = onAck;
    },
    {
      retries: 0,
      onAck: (res) => acks.push(res),
      onTimeout: (m) => timeouts.push(m),
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    },
  );
  clock.advance(10_000);
  assert.equal(timeouts.length, 1);
  (late as unknown as (res: any) => void)({ rows: [] });
  assert.deepEqual(acks, [], 'the screen has already moved on');
});

test('cancelling stops the timers and silences a later answer', () => {
  const clock = makeClock();
  let late: ((res: any) => void) | null = null;
  const acks: any[] = [];
  const timeouts: string[] = [];
  const handle = emitWithAck(
    (onAck) => {
      late = onAck;
    },
    {
      onAck: (res) => acks.push(res),
      onTimeout: (m) => timeouts.push(m),
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    },
  );
  handle.cancel();
  assert.equal(clock.pendingCount(), 0);
  clock.advance(60_000);
  (late as unknown as (res: any) => void)({ rows: [] });
  assert.deepEqual(acks, []);
  assert.deepEqual(timeouts, []);
});

test('the message stands on its own when the caller names no action', () => {
  assert.equal(
    ackTimeoutMessage(),
    'The campaign service did not answer. Check your connection and try again.',
  );
});
