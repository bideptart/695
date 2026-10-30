import test from 'node:test';
import assert from 'node:assert/strict';
import { alignOf, ariaSort, compareValues, filterRows, matchesQuery, needsPager, nextSort, pageSlice, pageWindow, rangeText, sortRows } from './table';

test('a heading click cycles ascending, descending, unsorted', () => {
  let s = nextSort(null, 'qty');
  assert.deepEqual(s, { key: 'qty', dir: 'asc' });
  s = nextSort(s, 'qty');
  assert.deepEqual(s, { key: 'qty', dir: 'desc' });
  s = nextSort(s, 'qty');
  assert.equal(s, null);
  assert.deepEqual(nextSort({ key: 'qty', dir: 'desc' }, 'name'), { key: 'name', dir: 'asc' });
  assert.equal(ariaSort({ key: 'qty', dir: 'asc' }, 'qty'), 'ascending');
  assert.equal(ariaSort({ key: 'qty', dir: 'desc' }, 'qty'), 'descending');
  assert.equal(ariaSort({ key: 'qty', dir: 'asc' }, 'name'), 'none');
  assert.equal(ariaSort(null, 'name'), 'none');
});

test('numbers compare as numbers, text with a collator', () => {
  assert.ok(compareValues(9, 10) < 0);
  assert.ok(compareValues('9', '10') < 0, 'numeric collation of text');
  assert.ok(compareValues('Seat 9', 'Seat 10') < 0);
  assert.equal(compareValues('alpha', 'ALPHA'), 0);
  assert.ok(compareValues(new Date('2026-01-01'), new Date('2026-02-01')) < 0);
  assert.ok(compareValues(false, true) < 0);
});

test('sorting is stable and keeps blanks last both ways', () => {
  const rows = [
    { id: 'a', n: 2 },
    { id: 'b', n: null },
    { id: 'c', n: 1 },
    { id: 'd', n: 2 },
    { id: 'e', n: undefined },
    { id: 'f', n: 1 },
  ];
  const asc = sortRows(rows, (r) => r.n, 'asc').map((r) => r.id);
  assert.deepEqual(asc, ['c', 'f', 'a', 'd', 'b', 'e']);
  const desc = sortRows(rows, (r) => r.n, 'desc').map((r) => r.id);
  assert.deepEqual(desc, ['a', 'd', 'c', 'f', 'b', 'e']);
  assert.deepEqual(rows.map((r) => r.id), ['a', 'b', 'c', 'd', 'e', 'f'], 'input untouched');
  const text = sortRows([{ s: 'b' }, { s: '' }, { s: 'A' }, { s: 'c' }], (r) => r.s, 'desc').map((r) => r.s);
  assert.deepEqual(text, ['c', 'b', 'A', '']);
});

test('search: every word must match, case-insensitive', () => {
  assert.ok(matchesQuery('Ada Lovelace ada@x.io London', 'ada lond'));
  assert.ok(!matchesQuery('Ada Lovelace', 'ada paris'));
  assert.ok(matchesQuery('anything', '   '));
  const rows = [{ t: 'INV-0001 Paid' }, { t: 'INV-0002 Due' }];
  assert.deepEqual(filterRows(rows, 'due', (r) => r.t), [rows[1]]);
  assert.equal(filterRows(rows, '', (r) => r.t).length, 2);
});

test('paging: slices, clamps and labels', () => {
  assert.deepEqual(pageSlice(42, 0, 10), { page: 0, pages: 5, start: 0, end: 10 });
  assert.deepEqual(pageSlice(42, 4, 10), { page: 4, pages: 5, start: 40, end: 42 });
  assert.deepEqual(pageSlice(42, 9, 10), { page: 4, pages: 5, start: 40, end: 42 }, 'clamped to the last page');
  assert.deepEqual(pageSlice(0, 3, 10), { page: 0, pages: 1, start: 0, end: 0 });
  assert.equal(rangeText(42, 10, 20), 'Showing 11–20 of 42');
  assert.equal(rangeText(0, 0, 0), 'Showing 0 of 0');
  assert.equal(needsPager(10, [10, 25, 50]), false);
  assert.equal(needsPager(11, [10, 25, 50]), true);
  assert.equal(needsPager(100, []), false);
});

test('page numbers around the current page', () => {
  assert.deepEqual(pageWindow(0, 3), [0, 1, 2]);
  assert.deepEqual(pageWindow(0, 10), [0, 1, 2, 3, 4]);
  assert.deepEqual(pageWindow(5, 10), [3, 4, 5, 6, 7]);
  assert.deepEqual(pageWindow(9, 10), [5, 6, 7, 8, 9]);
});

test('alignment defaults to left', () => {
  assert.equal(alignOf(undefined), 'left');
  assert.equal(alignOf('right'), 'right');
});
