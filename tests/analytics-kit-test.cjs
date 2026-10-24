/* Analytics kit formats shared by every Analytics page (src/pages/analytics/kit).
   Built from kit/format.ts by scripts/test-core-regressions.mjs. */
const assert = require('node:assert/strict');
const f = require('./analytics-kit-format.build.cjs');

/* P2: phone numbers print like the Number column. */
assert.equal(f.fmtPhone('13159616248'), '+13159616248');
assert.equal(f.fmtPhone('919004583988'), '+919004583988');
assert.equal(f.fmtPhone('+447700900123'), '+447700900123');
assert.equal(f.fmtPhone('+44 7700 900123'), '+44 7700 900123');
assert.equal(f.fmtPhone('1000'), '1000');
assert.equal(f.fmtPhone('911'), '911');
assert.equal(f.fmtPhone(''), '');
assert.equal(f.fmtPhone(null), '');
assert.equal(f.fmtPhone('anonymous'), 'anonymous');

/* P5: a share as a whole phrase, never "none shown of shown". */
assert.equal(f.ofShare(0, 0, 'of shown', 'none shown yet'), 'none shown yet');
assert.equal(f.ofShare(2, 5, 'of shown', 'none shown yet'), '40% of shown');
assert.equal(f.ofShare(0, 3, 'of calls', 'no calls'), '0% of calls');
assert.equal(f.ofShare(null, undefined, 'answered', 'no requests'), 'no requests');

/* P4: chart axis steps are round, unique and whole for counts. */
const s = require('./analytics-kit-scale.build.cjs');
const unique = (a) => new Set(a).size === a.length;
assert.deepEqual(s.axisTicks(0), [0, 1]);
assert.deepEqual(s.axisTicks(1), [0, 1]);
assert.deepEqual(s.axisTicks(2), [0, 1, 2]);
assert.deepEqual(s.axisTicks(3), [0, 1, 2, 3]);
assert.deepEqual(s.axisTicks(6), [0, 2, 4, 6]);
assert.deepEqual(s.axisTicks(7), [0, 2, 4, 6, 8]);
assert.deepEqual(s.axisTicks(10), [0, 2, 4, 6, 8, 10]);
assert.deepEqual(s.axisTicks(23), [0, 5, 10, 15, 20, 25]);
assert.deepEqual(s.axisTicks(1500), [0, 500, 1000, 1500]);
assert.deepEqual(s.axisTicks(100), [0, 20, 40, 60, 80, 100]);
for (let peak = 0; peak <= 2000; peak += 1) {
  const t = s.axisTicks(peak);
  assert.ok(t.every(Number.isInteger), `whole ticks for ${peak}`);
  assert.ok(t[t.length - 1] >= peak && t.length <= 6 && unique(t), `ticks for ${peak}: ${t}`);
}
const gbp = (v) => `£${v.toFixed(2)}`;
assert.deepEqual(s.axisTicks(0.4, { whole: false, format: gbp }), [0, 0.1, 0.2, 0.3, 0.4]);
const tiny = s.axisTicks(0.004, { whole: false, format: gbp });
assert.ok(unique(tiny.map(gbp)), `unique money labels ${tiny}`);
const tenth = (v) => v.toFixed(1);
assert.ok(unique(s.axisTicks(0.13, { whole: false, format: tenth }).map(tenth)));
assert.deepEqual(s.axisTicks(6, { lo: 0, whole: true }), [0, 2, 4, 6]);

console.log('analytics kit formats: ok');
