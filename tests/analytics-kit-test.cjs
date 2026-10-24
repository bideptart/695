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

console.log('analytics kit formats: ok');
