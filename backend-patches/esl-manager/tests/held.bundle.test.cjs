/* Runs the __mcmHeld helpers exactly as they sit in a PATCHED bundle copy (needs __mcmMonitor's
   normalizeDomain/parseShowChannels, stubbed here). BUNDLE=/path node --test held.bundle.test.cjs */
const { test } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const vm = require('vm');
const src = fs.readFileSync(process.env.BUNDLE, 'utf8');
const a = src.indexOf('const __mcmHeldSince=new Map();'); const b = src.indexOf('/*MCM_HELD_HELPERS_END*/');
assert.ok(a > 0 && b > a, 'helpers present');
const ctx = { console, Date, Number, String, RegExp, Promise, Math, Map, Set, Array, JSON, __mcmMonitor: {
  normalizeDomain: (v) => String(v || '').trim().toLowerCase(),
  parseShowChannels: (body) => JSON.parse(body).rows.map((r) => ({ ...r, domain: (r.name.split('@')[1] || '').split(':')[0], extension: (/sofia\/internal\/(\d+)/.exec(r.name) || [])[1] || '' })) } };
vm.runInNewContext(src.slice(a, b) + ';globalThis.__mcmHeld=__mcmHeld;', ctx);
const H = ctx.__mcmHeld; const D = '1785851118409.mycountrymobile.com';
const ch = (uuid, name, callstate, call_uuid, cid_num, direction = 'inbound', dest = '') => ({ uuid, call_uuid, name, callstate, cid_num, direction, dest, domain: (name.split('@')[1] || '').split(':')[0], extension: (/sofia\/internal\/(\d+)/.exec(name) || [])[1] || '' });
test('bundle: held rows for the tenant with holder, caller and duration', () => {
  const seen = new Map(); const t0 = 1_700_000_000_000;
  const chans = [ch('h1', `sofia/internal/4061_p1@${D}`, 'HELD', 'k', '4061_p1'), ch('c1', 'sofia/external/+14155550100@x', 'ACTIVE', 'k', '+14155550100'), ch('h2', 'sofia/internal/1000_p1@other.mycountrymobile.com', 'HELD', 'z', '1000_p1')];
  const rows = JSON.parse(JSON.stringify(H.buildHeldRows(chans, D, t0, seen)));
  assert.equal(rows.length, 1); assert.equal(rows[0].holder_extension, '4061'); assert.equal(rows[0].caller_number, '+14155550100'); assert.equal(rows[0].seconds, 0);
  assert.equal(H.buildHeldRows(chans, D, t0 + 30000, seen)[0].seconds, 30);
});
test('bundle: the real shape (agent leg named by phone IP) is placed in the tenant via its partner', () => {
  const chans = [ch('a', `sofia/internal/2002_p1@${D}`, 'ACTIVE', 'k', '2002_p1'), ch('h', 'sofia/internal/4061_p1@134.119.214.215', 'HELD', 'k', '2002', 'outbound', '4061')];
  const rows = JSON.parse(JSON.stringify(H.buildHeldRows(chans, D, 1, new Map())));
  assert.equal(rows.length, 1); assert.equal(rows[0].holder_extension, '4061'); assert.equal(rows[0].caller_number, '2002');
});
test('bundle: heldCalls reads the switch read-only and names the caller', async () => {
  const calls = []; const sw = { api: async (c, arg) => { calls.push(c); if (c === 'show channels as json') return JSON.stringify({ rows: [{ uuid: 'h', call_uuid: 'k', name: `sofia/internal/4061_p1@${D}`, callstate: 'HELD', cid_num: '4061_p1' }, { uuid: 'c', call_uuid: 'k', name: 'sofia/external/+1@x', callstate: 'ACTIVE', cid_num: '+14155550100' }] }); return 'QA Caller'; } };
  const r = await H.heldCalls({ domain: D }, sw, 'fs'); assert.equal(r.ok, true); assert.equal(r.rows[0].caller_name, 'QA Caller');
  assert.ok(calls.every((c) => c === 'show channels as json' || c === 'uuid_getvar'));
  assert.equal((await H.heldCalls({ domain: '' }, sw, 'fs')).ok, false);
});
