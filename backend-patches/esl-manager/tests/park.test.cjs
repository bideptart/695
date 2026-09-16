/* ParkController unit tests (source). Run:
   npx esbuild /root/UCAAS/mcm-repos/esl-manager/src/controllers/ParkController.ts --bundle --platform=node --format=cjs --external:./ESLController --outfile=/tmp/park.cjs
   PARK=/tmp/park.cjs node --test backend-patches/esl-manager/tests/park.test.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const calls = [];
const answers = {};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { if (request === './ESLController') return 'ESL_STUB'; return origResolve.call(this, request, ...rest); };
require.cache['ESL_STUB'] = { id: 'ESL_STUB', filename: 'ESL_STUB', loaded: true, exports: { fsServer: 'fs-a', ESLController: { api: async (cmd, arg) => { calls.push([cmd, arg]); return answers[`${cmd} ${arg}`] ?? ''; } } } };
const { parseValetInfo, secondsSince, lotNameFor, ParkController } = require(process.env.PARK || '/tmp/park.cjs');

const LOT = 'park-1785851118409.mycountrymobile.com';
/* Real shape captured from production 14 Sep 2026: <extension uuid="…">71</extension>; the
   name-attribute forms are kept so either spelling parses. */
const XML = `<lots>\n  <lot name="park-other.mycountrymobile.com">\n    <extension uuid="zzz">71</extension>\n  </lot>\n  <lot name="${LOT}">\n    <extension uuid="u-72">72</extension>\n    <extension uuid="u-71" name="71"></extension>\n    <extension name="73" uuid="u-73"/>\n  </lot>\n</lots>\n`;

test('parses only the requested lot, any attribute order, either tag form', () => {
  assert.deepEqual(parseValetInfo(XML, LOT), [{ slot: '72', uuid: 'u-72' }, { slot: '71', uuid: 'u-71' }, { slot: '73', uuid: 'u-73' }]);
});
test('an empty or foreign reply yields nothing', () => {
  assert.deepEqual(parseValetInfo('<lots>\n</lots>', LOT), []);
  assert.deepEqual(parseValetInfo('', LOT), []);
  assert.deepEqual(parseValetInfo('-ERR no such lot', LOT), []);
  assert.deepEqual(parseValetInfo(XML, 'park-nobody'), []);
});
test('seconds since a FreeSWITCH microsecond timestamp, never negative, 0 when unknown', () => {
  const now = 1_700_000_000_000;
  assert.equal(secondsSince(String((now - 42_000) * 1000), now), 42);
  assert.equal(secondsSince(String((now + 5_000) * 1000), now), 0);
  assert.equal(secondsSince('', now), 0); assert.equal(secondsSince(undefined, now), 0); assert.equal(secondsSince('-ERR', now), 0);
});
test('lot name is park-<domain>', () => assert.equal(lotNameFor(' 1785851118409.mycountrymobile.com '), LOT));
test('parkLots reads the tenant lot, enriches each slot, sorts by slot, and only ever reads', async () => {
  calls.length = 0;
  answers[`valet_info ${LOT}`] = XML;
  answers['uuid_getvar u-71 caller_id_number'] = '+14155550100';
  answers['uuid_getvar u-71 caller_id_name'] = 'QA Caller';
  answers['uuid_getvar u-71 created_time'] = String((Date.now() - 30_000) * 1000);
  answers['uuid_getvar u-72 caller_id_number'] = '-ERR No such channel!';
  answers['uuid_getvar u-73 caller_id_number'] = '2002_p1'; answers['uuid_getvar u-73 caller_id_name'] = '2002_p1';
  const r = await ParkController.parkLots({ domain: '1785851118409.mycountrymobile.com' });
  assert.equal(r.ok, true); assert.equal(r.lot, LOT);
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows.map((x) => x.slot), ['71', '72', '73']);
  assert.equal(r.rows[0].caller_number, '+14155550100'); assert.equal(r.rows[0].caller_name, 'QA Caller');
  assert.ok(r.rows[0].seconds >= 29 && r.rows[0].seconds <= 31); assert.equal(r.rows[0].pickup, '*71');
  assert.equal(r.rows[1].caller_number, ''); assert.equal(r.rows[1].seconds, 0);
  assert.equal(r.rows[2].caller_number, '2002', 'a phone login shows as its extension'); assert.equal(r.rows[2].caller_name, '2002');
  assert.ok(calls.every(([cmd]) => cmd === 'valet_info' || cmd === 'uuid_getvar'), 'read-only commands only');
});
test('no tenant → refused without touching the switch', async () => {
  calls.length = 0;
  const r = await ParkController.parkLots({ domain: '' });
  assert.equal(r.ok, false); assert.equal(calls.length, 0);
});
