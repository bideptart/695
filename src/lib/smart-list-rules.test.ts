import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criteriaToDrafts, isSmartList, ruleToRequest, rulesToCriteria } from './smart-list-rules';

test('typed values become the request the server takes', () => {
  assert.deepEqual(ruleToRequest({ field: 'city', op: 'eq', value: ' Mumbai ' }), { field: 'city', op: 'eq', value: 'Mumbai' });
  assert.deepEqual(ruleToRequest({ field: 'country', op: 'in', value: 'IN, AE,,US' }), { field: 'country', op: 'in', value: ['IN', 'AE', 'US'] });
  assert.deepEqual(ruleToRequest({ field: 'is_vip', op: 'eq', value: 'true' }), { field: 'is_vip', op: 'eq', value: true });
  assert.deepEqual(ruleToRequest({ field: 'created_days_ago', op: 'lt', value: '30' }), { field: 'created_days_ago', op: 'lt', value: 30 });
  assert.deepEqual(ruleToRequest({ field: 'email_domain', op: 'exists', value: '' }), { field: 'email_domain', op: 'exists' });
});

test('missing or wrong values are said in words', () => {
  assert.match(String(ruleToRequest({ field: 'city', op: 'eq', value: '' })), /Give a value/);
  assert.match(String(ruleToRequest({ field: 'created', op: 'eq', value: '2026-10-01' })), /does not apply/);
  assert.match(String(ruleToRequest({ field: 'created_days_ago', op: 'gt', value: 'x' })), /needs a number/);
  assert.deepEqual(rulesToCriteria('all', []), { error: 'Add at least one rule.' });
});

test('a saved rule comes back into the editor', () => {
  const back = criteriaToDrafts({ match: 'any', rules: [{ field: 'country', op: 'in', value: ['IN', 'AE'] }, { field: 'is_dnc', op: 'eq', value: false }] });
  assert.equal(back.match, 'any');
  assert.deepEqual(back.drafts[0], { field: 'country', op: 'in', value: 'IN, AE' });
  assert.deepEqual(back.drafts[1], { field: 'is_dnc', op: 'eq', value: 'false' });
  const again = rulesToCriteria(back.match, back.drafts);
  assert.deepEqual(again, { filterCriteria: { match: 'any', rules: [{ field: 'country', op: 'in', value: ['IN', 'AE'] }, { field: 'is_dnc', op: 'eq', value: false }] } });
  assert.equal(isSmartList({ groupMode: 'SMART' }), true);
  assert.equal(isSmartList({}), false);
});
