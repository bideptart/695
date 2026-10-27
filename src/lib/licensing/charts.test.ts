import test from 'node:test';
import assert from 'node:assert/strict';
import { areaPath, arcPath, donutSegments, pctOf, ringDash } from './charts';

test('donutSegments: shares add up to one and keep their order', () => {
  const s = donutSegments([10, 10, 20]);
  assert.equal(s[0].from, 0);
  assert.equal(s[0].to, 0.25);
  assert.equal(s[2].to, 1);
  assert.deepEqual(donutSegments([0, 0]).map((x) => x.to), [0, 0]);
  assert.equal(donutSegments([-5, 5])[1].to, 1);
});

test('arcPath: empty slice has no path, a full circle still draws', () => {
  assert.equal(arcPath(50, 50, 40, 25, 0.2, 0.2), '');
  assert.match(arcPath(50, 50, 40, 25, 0, 1), /^M/);
  assert.match(arcPath(50, 50, 40, 25, 0, 0.75), /A40 40 0 1 1/);
});

test('ringDash: clamps and splits the circumference', () => {
  const r = ringDash(10, 50);
  assert.ok(Math.abs(r.length - 62.83) < 0.01);
  assert.equal(ringDash(10, 150).dash.split(' ')[1], '0');
  assert.equal(ringDash(10, -3).dash.split(' ')[0], '0');
  assert.equal(ringDash(10, Number.NaN).dash.split(' ')[0], '0');
});

test('areaPath: line starts at the first point and the area closes along the base', () => {
  const a = areaPath([0, 5, 10], 100, 40);
  assert.ok(a.line.startsWith('M2 38'));
  assert.ok(a.area.endsWith('Z'));
  assert.equal(areaPath([], 100, 40).area, '');
  assert.ok(areaPath([3], 100, 40).line.startsWith('M2'));
});

test('pctOf: rounds and never divides by zero', () => {
  assert.equal(pctOf(1, 3), 33);
  assert.equal(pctOf(5, 0), 0);
});
