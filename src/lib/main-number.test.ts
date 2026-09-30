/* node:test — run: npx esbuild src/lib/main-number.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/main-number.test.cjs && node --test /tmp/main-number.test.cjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMainNumber, mainNumberSettings, MAIN_NUMBER_SECTION } from './main-number';

test('the section name is the one the switch reads', () => assert.equal(MAIN_NUMBER_SECTION, 'numbers'));
test('saving keeps uuid and number', () => assert.deepEqual(mainNumberSettings({ uuid: 'u1', did_number: '+14155550100' }), { main_did_uuid: 'u1', main_did_number: '+14155550100' }));
test('a row is main by uuid, or by digits regardless of the plus', () => {
  const s = { main_did_uuid: 'u1', main_did_number: '+14155550100' };
  assert.equal(isMainNumber(s, { uuid: 'u1', did_number: '+14155550100' }), true);
  assert.equal(isMainNumber({ main_did_number: '14155550100' }, { uuid: 'zz', did_number: '+14155550100' }), true);
  assert.equal(isMainNumber(s, { uuid: 'u2', did_number: '+14155550199' }), false);
});
test('unset means nobody is main', () => {
  assert.equal(isMainNumber(null, { uuid: 'u1', did_number: '+1' }), false);
  assert.equal(isMainNumber({}, { uuid: 'u1', did_number: '+1' }), false);
  assert.equal(isMainNumber({ main_did_number: '' }, { uuid: '', did_number: '' }), false);
});
