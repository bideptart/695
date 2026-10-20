import assert from 'node:assert/strict';
import test from 'node:test';
import { routeErrorSummary } from './route-error-summary';

test('an Error is its kind and message on one line, without the stack', () => {
  const error = new TypeError('rows.map is not a function\n    at Foo (x.js:1:1)');
  assert.equal(routeErrorSummary(error), 'TypeError: rows.map is not a function at Foo (x.js:1:1)');
  assert.ok(!routeErrorSummary(error).includes('\n'));
  assert.equal(routeErrorSummary(new Error('Boom')), 'Boom');
});

test('a JsSIP-style error object reads by its own name', () => {
  assert.equal(
    routeErrorSummary({ name: 'INVALID_STATE_ERROR', message: 'Invalid status: 4' }),
    'INVALID_STATE_ERROR: Invalid status: 4',
  );
});

test('a route response is its status, and nothing is a blank line', () => {
  assert.equal(routeErrorSummary({ status: 404, statusText: 'Not Found' }, true), '404 Not Found');
  assert.equal(routeErrorSummary(undefined), '');
  assert.equal(routeErrorSummary(null), '');
  assert.equal(routeErrorSummary(42), 'Unknown error');
  assert.equal(routeErrorSummary('  '), 'Unknown error');
});

test('a long message is cut to one short line', () => {
  const summary = routeErrorSummary(new Error('x'.repeat(500)));
  assert.equal(summary.length, 160);
  assert.ok(summary.endsWith('…'));
});
