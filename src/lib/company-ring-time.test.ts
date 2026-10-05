import test from 'node:test';
import assert from 'node:assert/strict';
import { ringSeconds, seedDeviceRingTime } from './company-ring-time';

test('ringSeconds reads a plain value as whole seconds', () => {
  assert.equal(ringSeconds('30'), 30);
  assert.equal(ringSeconds(15), 15);
  assert.equal(ringSeconds('20.4'), 20);
});

test('ringSeconds unwraps the one- and two-layer objects the old drawer stored', () => {
  assert.equal(ringSeconds({ label: '3 times / 15 secs', value: '15' }), 15);
  assert.equal(ringSeconds({ label: 'x', value: { label: 'x', value: '30' } }), 30);
});

test('ringSeconds is null when there is nothing usable', () => {
  assert.equal(ringSeconds(undefined), null);
  assert.equal(ringSeconds(null), null);
  assert.equal(ringSeconds(''), null);
  assert.equal(ringSeconds('soon'), null);
  assert.equal(ringSeconds(0), null);
  assert.equal(ringSeconds({ label: 'x' }), null);
});

test('a stored wrapped ring time seeds a single option, not an option inside an option', () => {
  const seeded = seedDeviceRingTime({ label: '3 times / 15 secs', value: ringSeconds({ value: { value: '15' } }) }, null);
  assert.deepEqual(seeded, { label: '3 times / 15 secs', value: '15' });
});
