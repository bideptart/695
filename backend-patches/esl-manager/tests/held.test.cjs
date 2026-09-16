/* HeldController unit tests (source). Run:
   npx esbuild /root/UCAAS/mcm-repos/esl-manager/src/controllers/HeldController.ts --bundle --platform=node --format=cjs --external:./ESLController --outfile=/tmp/held.cjs
   HELD=/tmp/held.cjs node --test backend-patches/esl-manager/tests/held.test.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const calls = []; const answers = {};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { if (request === './ESLController') return 'ESL_STUB'; return origResolve.call(this, request, ...rest); };
require.cache['ESL_STUB'] = { id: 'ESL_STUB', filename: 'ESL_STUB', loaded: true, exports: { fsServer: 'fs-a', ESLController: { api: async (cmd, arg) => { calls.push([cmd, arg]); return answers[`${cmd} ${arg}`.trim()] ?? ''; } } } };
const { buildHeldRows, HeldController } = require(process.env.HELD || '/tmp/held.cjs');
const D = '1785851118409.mycountrymobile.com';
const ch = (uuid, name, callstate, call_uuid, cid_num, direction = 'inbound', dest = '') => ({ uuid, call_uuid, name, direction, state: 'CS_EXECUTE', callstate, context: 'internal', cid_num, dest, accountcode: '', domain: name.includes('@') ? name.split('@')[1].split(':')[0] : '', extension: /sofia\/internal\/(\d+)/.exec(name) ? /sofia\/internal\/(\d+)/.exec(name)[1] : '' });

test('a held call shows the holder, the waiting caller and how long, only for the tenant', () => {
  const seen = new Map(); const t0 = 1_700_000_000_000;
  const channels = [
    ch('h1', `sofia/internal/4061_p1@${D}`, 'HELD', 'call-1', '4061_p1'),
    ch('c1', 'sofia/external/+14155550100@carrier', 'ACTIVE', 'call-1', '+14155550100'),
    ch('h2', 'sofia/internal/1000_p1@9999999999999.mycountrymobile.com', 'HELD', 'call-2', '1000_p1'),
    ch('a1', `sofia/internal/2002_p1@${D}`, 'ACTIVE', 'call-3', '2002_p1'),
  ];
  const rows = buildHeldRows(channels, D, t0, seen);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { holder_uuid: 'h1', holder_extension: '4061', caller_uuid: 'c1', caller_number: '+14155550100', caller_name: '', seconds: 0 });
  const later = buildHeldRows(channels, D, t0 + 42_000, seen);
  assert.equal(later[0].seconds, 42, 'held time counts from when the hold was first seen');
  const resumed = buildHeldRows(channels.filter((c) => c.uuid !== 'h1'), D, t0 + 50_000, seen);
  assert.equal(resumed.length, 0); assert.equal(seen.has('h1'), false, 'forgotten once resumed');
});
test('the real shape: the agent leg the switch placed is named by the phone IP, the caller leg by the tenant', () => {
  const chans = [ch('a', `sofia/internal/2002_p1@${D}`, 'ACTIVE', 'k', '2002_p1'), ch('h', 'sofia/internal/4061_p1@134.119.214.215', 'HELD', 'k', '2002', 'outbound', '4061')];
  const rows = buildHeldRows(chans, D, 1, new Map());
  assert.equal(rows.length, 1); assert.equal(rows[0].holder_extension, '4061'); assert.equal(rows[0].caller_uuid, 'a'); assert.equal(rows[0].caller_number, '2002');
  const outside = [ch('a2', 'sofia/external/+14155550100@carrier', 'ACTIVE', 'j', '+14155550100'), ch('h2', 'sofia/internal/4061_p1@134.119.214.215', 'HELD', 'j', '+14155550100', 'outbound', '4061')];
  assert.equal(buildHeldRows(outside, D, 1, new Map()).length, 0, 'a carrier caller + IP-named agent leg cannot be placed in a tenant from names alone');
});
test('a colleague on hold shows as an extension, not a phone login', () => {
  const rows = buildHeldRows([ch('h', `sofia/internal/4061_p1@${D}`, 'HELD', 'k', '4061_p1'), ch('p', `sofia/internal/2002_p1@${D}`, 'ACTIVE', 'k', '2002_p1')], D, 1, new Map());
  assert.equal(rows[0].caller_number, '2002');
});
test('no tenant, no channels, or a carrier leg on hold -> nothing', () => {
  assert.deepEqual(buildHeldRows([], D, 1, new Map()), []);
  assert.deepEqual(buildHeldRows([ch('x', 'sofia/external/+1@carrier', 'HELD', 'k', '+1')], D, 1, new Map()), []);
  assert.deepEqual(buildHeldRows([ch('h', `sofia/internal/4061_p1@${D}`, 'HELD', 'k', '4061_p1')], '', 1, new Map()), []);
});
test('heldCalls reads the switch read-only and names the caller', async () => {
  calls.length = 0;
  answers['show channels as json'] = JSON.stringify({ rows: [
    { uuid: 'h1', call_uuid: 'k', name: `sofia/internal/4061_p1@${D}`, callstate: 'HELD', cid_num: '4061_p1' },
    { uuid: 'c1', call_uuid: 'k', name: 'sofia/external/+14155550100@carrier', callstate: 'ACTIVE', cid_num: '+14155550100' } ] });
  answers['uuid_getvar c1 caller_id_name'] = 'QA Caller';
  const r = await HeldController.heldCalls({ domain: D });
  assert.equal(r.ok, true); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].caller_name, 'QA Caller');
  assert.ok(calls.every(([c]) => c === 'show channels as json' || c === 'uuid_getvar'));
  const none = await HeldController.heldCalls({ domain: '' }); assert.equal(none.ok, false);
});
