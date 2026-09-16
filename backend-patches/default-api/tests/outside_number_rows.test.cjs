/* Unit tests for default-api/src/helpers/outsideNumberRows.ts (the outside-number
   row rule applied on every call_forwarding save). Run:
     npx esbuild /root/UCAAS/mcm-repos/default-api/src/helpers/outsideNumberRows.ts --bundle --platform=node --format=cjs --outfile=/tmp/onr.cjs \
       && ONR=/tmp/onr.cjs node --test backend-patches/default-api/tests/outside_number_rows.test.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { outsideNumberDigits, normaliseForwardingRows } = require(process.env.ONR || '/tmp/onr.cjs');

const cf = (rows, extra = {}) => ({ forward_calls: { type: 'none' }, incoming_calls: { type: 'simultaneous', device_options: rows, ...extra } });

test('a formatted number is stored as digits only, exactly what the switch dials', () => {
  const r = normaliseForwardingRows(cf([{ type: 'pstn', status: true, number: '+1 (415) 555-0100', timeout: 20 }]));
  assert.equal(r.value.incoming_calls.device_options[0].number, '14155550100');
  assert.equal(r.value.incoming_calls.device_options[0].status, true);
  assert.equal(r.changed.length, 1);
});

test('a row switched on with no number is switched off, so the store never claims to ring', () => {
  const r = normaliseForwardingRows(cf([{ type: 'pstn', status: true, timeout: 20 }]));
  assert.equal(r.value.incoming_calls.device_options[0].status, false);
  assert.match(r.changed.join(' '), /switched off/);
});

test('the live shape today: status:true and no number key on every tenant -> off', () => {
  const r = normaliseForwardingRows(cf([{ type: 'web', status: true, timeout: 30, value: '1000' }, { type: 'pstn', status: true, timeout: 30, value: '1000' }]));
  assert.equal(r.value.incoming_calls.device_options[1].status, false);
  assert.deepEqual(r.value.incoming_calls.device_options[0], { type: 'web', status: true, timeout: 30, value: '1000' });
});

test('an unusable number (too short / letters) is cleared and the row goes off', () => {
  const r = normaliseForwardingRows(cf([{ type: 'pstn', status: true, number: '12345' }, { type: 'pstn', status: 1, number: 'call me' }]));
  for (const row of r.value.incoming_calls.device_options) { assert.equal(row.number, ''); assert.equal(row.status, false); }
});

test('a row already off keeps its number text untouched when it is unusable and is not reported', () => {
  const r = normaliseForwardingRows(cf([{ type: 'pstn', status: false }]));
  assert.equal(r.changed.length, 0);
  assert.equal(r.value.incoming_calls.device_options[0].status, false);
});

test('digits-only numbers that are already right change nothing (idempotent)', () => {
  const input = cf([{ type: 'pstn', status: true, number: '447700900123' }, { type: 'desk', status: true, device: 'aabb' }]);
  const r = normaliseForwardingRows(input);
  assert.equal(r.changed.length, 0);
  assert.equal(r.value, input, 'same object returned when nothing changed');
});

test('the input is never mutated', () => {
  const input = cf([{ type: 'pstn', status: true, number: '+61 412 345 678' }]);
  const snapshot = JSON.stringify(input);
  normaliseForwardingRows(input);
  assert.equal(JSON.stringify(input), snapshot);
});

test('other rows, other keys, missing lists and non-objects pass through unchanged', () => {
  for (const v of [null, undefined, 'x', 42, [], {}, { incoming_calls: null }, { incoming_calls: { device_options: 'nope' } }, cf([{ type: 'mobile', status: true }])]) {
    const r = normaliseForwardingRows(v);
    assert.equal(r.value, v); assert.equal(r.changed.length, 0);
  }
});

test('outsideNumberDigits: 7 to 15 digits or nothing; a leading + is dropped', () => {
  assert.equal(outsideNumberDigits('+14155550100'), '14155550100');
  assert.equal(outsideNumberDigits('1234567'), '1234567');
  assert.equal(outsideNumberDigits('123456'), '');
  assert.equal(outsideNumberDigits('1234567890123456'), '');
  assert.equal(outsideNumberDigits(null), '');
});
