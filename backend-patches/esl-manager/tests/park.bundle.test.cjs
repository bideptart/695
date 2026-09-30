/* Runs the __mcmPark helpers exactly as they sit in a PATCHED bundle copy.
   Run: BUNDLE=/path/to/patched/index.js node --test backend-patches/esl-manager/tests/park.bundle.test.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const vm = require('vm');
const src = fs.readFileSync(process.env.BUNDLE, 'utf8');
const a = src.indexOf('const __mcmPark={'); const b = src.indexOf('/*MCM_PARK_HELPERS_END*/');
assert.ok(a > 0 && b > a, 'helpers block present');
const ctx = { console, Date, Number, String, RegExp, Promise, Math, isFinite };
vm.runInNewContext(src.slice(a, b) + ';globalThis.__mcmPark=__mcmPark;', ctx);
const P = ctx.__mcmPark;
const LOT = 'park-1785851118409.mycountrymobile.com';
const XML = `<lots>\n  <lot name="park-other">\n    <extension uuid="zzz">71</extension>\n  </lot>\n  <lot name="${LOT}">\n    <extension uuid="u-72">72</extension>\n    <extension uuid="u-71" name="71"></extension>\n  </lot>\n</lots>`;
test('bundle parser: only the requested lot, any attribute order', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(P.parseValetInfo(XML, LOT))), [{ slot: '72', uuid: 'u-72' }, { slot: '71', uuid: 'u-71' }]);
  assert.equal(P.parseValetInfo('<lots>\n</lots>', LOT).length, 0); assert.equal(P.parseValetInfo('-ERR', LOT).length, 0);
});
test('bundle parkLots: read-only walk, enriched, sorted', async () => {
  const calls = []; const ans = { [`valet_info ${LOT}`]: XML, 'uuid_getvar u-71 caller_id_number': '+14155550100', 'uuid_getvar u-71 caller_id_name': 'QA', 'uuid_getvar u-71 created_time': String((Date.now() - 30000) * 1000), 'uuid_getvar u-72 caller_id_number': '-ERR No such channel!' };
  const sw = { api: async (c, a2) => { calls.push(c); return ans[`${c} ${a2}`] ?? ''; } };
  const r = await P.parkLots({ domain: '1785851118409.mycountrymobile.com' }, sw, 'fs-a');
  assert.equal(r.ok, true); assert.equal(r.rows.map((x) => x.slot).join(','), '71,72');
  assert.equal(r.rows[0].caller_number, '+14155550100'); assert.ok(r.rows[0].seconds >= 29 && r.rows[0].seconds <= 31); assert.equal(r.rows[0].pickup, '*71');
  assert.equal(r.rows[1].caller_number, ''); assert.ok(calls.every((c) => c === 'valet_info' || c === 'uuid_getvar'));
  const none = await P.parkLots({ domain: '' }, sw, 'fs-a'); assert.equal(none.ok, false);
});
