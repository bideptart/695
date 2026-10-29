import test from 'node:test';
import assert from 'node:assert/strict';
import { bestActivePath, isUnder } from './sidebar-active';

const entries = [
  { path: '/admin-settings/numbers' },
  { path: '/admin-settings/numbers/number-list' },
  { path: '/admin-settings/billing/my-plans' },
  { path: '/admin-settings/billing/purchase' },
  { path: '/admin-settings/people' },
  { path: '/admin-settings/people/desk-phones' },
  { path: '/admin-settings/company', extraActiveTab: ['/office-hours'] },
];

test('an address is under a path only at a segment boundary', () => {
  assert.equal(isUnder('/a/b', '/a'), true);
  assert.equal(isUnder('/a', '/a'), true);
  assert.equal(isUnder('/ab', '/a'), false);
  assert.equal(isUnder(undefined, '/a'), false);
});

test('a deeper page keeps its sidebar entry highlighted', () => {
  assert.equal(bestActivePath('/admin-settings/billing/my-plans/status', entries), '/admin-settings/billing/my-plans');
  assert.equal(bestActivePath('/admin-settings/numbers/number-list/edit/12', entries), '/admin-settings/numbers/number-list');
});

test('the longest matching path wins over its parent', () => {
  assert.equal(bestActivePath('/admin-settings/people/desk-phones', entries), '/admin-settings/people/desk-phones');
  assert.equal(bestActivePath('/admin-settings/people/roles', entries), '/admin-settings/people');
});

test('moving between pages of one section moves the highlight with the page', () => {
  assert.equal(bestActivePath('/admin-settings/billing/purchase', entries), '/admin-settings/billing/purchase');
  assert.equal(bestActivePath('/admin-settings/billing/my-plans', entries), '/admin-settings/billing/my-plans');
});

test('extra address pieces still light their entry, and unknown addresses light nothing', () => {
  assert.equal(bestActivePath('/admin-settings/company/office-hours/x', entries), '/admin-settings/company');
  assert.equal(bestActivePath('/admin-settings/unknown', entries), '');
  assert.equal(bestActivePath('/admin-settings/peopleX', entries), '');
});
