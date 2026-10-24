/* Who forwarding can send a call to. Bundled by tests/run-stage-d.sh;
   run with node --test. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeByUuid, mergePeopleByExtension } from './forwarding-people';

const ada = { first_name: 'Ada', extension: '1001' };
const sam = { first_name: 'Sam', extension: '1002' };
const lin = { first_name: 'Lin', extension: '2001' };

test('a number with no location still offers the company', () => {
  assert.deepEqual(mergePeopleByExtension(undefined, [ada, sam]), [ada, sam]);
});

test('the location comes first, then everybody else, once each', () => {
  assert.deepEqual(
    mergePeopleByExtension([lin], [ada, { ...lin, first_name: 'Lin again' }, sam]),
    [lin, ada, sam],
  );
});

test('rows that cannot take a call are left out', () => {
  const rows = [ada, { first_name: 'No ext' }, { first_name: 'Fax', extension: '3001', is_fax_line: true }, { extension: 'abc' }];
  assert.deepEqual(mergePeopleByExtension([], rows), [ada]);
});

test('without the company list the location list is what it was', () => {
  assert.deepEqual(mergePeopleByExtension([ada, sam], []), [ada, sam]);
  assert.deepEqual(mergePeopleByExtension(null, null), []);
});

test('mergeByUuid keeps the location first, adds the rest once, drops rows without a uuid', () => {
  const sales = { uuid: 'g1', name: 'Sales' };
  const help = { uuid: 'g2', name: 'Help desk' };
  assert.deepEqual(mergeByUuid(undefined, [sales, help]), [sales, help]);
  assert.deepEqual(
    mergeByUuid([help], [sales, { ...help, name: 'Help again' }, { name: 'no id' }]),
    [help, sales],
  );
});
