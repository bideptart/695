'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requestOwnedCallHangup } = require('./owned-call-hangup.cjs');

const AGENT = 'f8941784-8a62-410c-ba89-779e74eea6c7';
const PEER = '08ea7665-6bed-4ead-a5ef-833f92b17161';
const OTHER = 'bed7196b-cf53-4ba3-b720-142df3d2f006';
const DOMAIN = '1788249250757.mycountrymobile.com';
const CALL_ID = 'm56cs7ds9qqm8pf2dbio';
const agent = () => ({ uuid: AGENT, call_uuid: AGENT, name: `sofia/internal/1000@${DOMAIN}`, application: 'bridge', callstate: 'ACTIVE' });
const peer = () => ({ uuid: PEER, call_uuid: AGENT, name: 'sofia/external-carrier/number@carrier.test', application: 'bridge', callstate: 'ACTIVE' });

function fixture(rows = [agent(), peer()], vars = {}) {
  const calls = [];
  const values = {
    [`${AGENT} sip_call_id`]: CALL_ID,
    [`${AGENT} sip_contact_uri`]: 'sip:libu59jra4@libu59jra4.invalid',
    [`${AGENT} bridge_uuid`]: PEER,
    ...vars,
  };
  const switchApi = async (command, arg) => {
    calls.push([command, arg]);
    if (command === 'show channels as json') return JSON.stringify({ rows });
    if (command === 'uuid_getvar') return values[arg] ?? '_undef_';
    if (command === 'uuid_kill') return '+OK';
    throw new Error('unexpected command');
  };
  return { calls, switchApi, identity: { domain: DOMAIN, extension: '1000' }, sipCallId: CALL_ID };
}

function kills(f) { return f.calls.filter(([command]) => command === 'uuid_kill'); }

test('matching two-party browser call is only inspected by default', async () => {
  const f = fixture();
  const result = await requestOwnedCallHangup(f);
  assert.equal(result.reason, 'disabled_pending_live_proof');
  assert.deepEqual(kills(f), []);
});

test('explicitly enabled path kills only exact agent UUID after second check', async () => {
  const f = fixture();
  const result = await requestOwnedCallHangup({ ...f, enabled: true });
  assert.equal(result.action, 'agent_leg_hangup_requested');
  assert.deepEqual(kills(f), [['uuid_kill', `${AGENT} NORMAL_CLEARING`]]);
  assert.equal(f.calls.filter(([command]) => command === 'show channels as json').length, 2);
});

test('another tenant, extension, or SIP Call-ID cannot select the call', async () => {
  for (const changed of [
    { identity: { domain: 'other.mycountrymobile.com', extension: '1000' } },
    { identity: { domain: DOMAIN, extension: '1001' } },
    { sipCallId: 'other-call-id' },
  ]) {
    const f = fixture();
    const result = await requestOwnedCallHangup({ ...f, ...changed, enabled: true });
    assert.equal(result.ok, false);
    assert.deepEqual(kills(f), []);
  }
});

test('desk phone or carrier contact cannot be ended as browser owner', async () => {
  const f = fixture(undefined, { [`${AGENT} sip_contact_uri`]: 'sip:1000@deskphone.example' });
  const result = await requestOwnedCallHangup({ ...f, enabled: true });
  assert.equal(result.reason, 'no_owned_live_call');
  assert.deepEqual(kills(f), []);
});

test('recording announcement, conference and three-party topology fail closed', async () => {
  const cases = [
    [{ ...agent(), application: 'playback' }, peer()],
    [{ ...agent(), application: 'conference' }, peer()],
    [agent(), { ...peer(), application: 'conference' }],
    [agent(), peer(), { ...peer(), uuid: OTHER }],
  ];
  for (const rows of cases) {
    const f = fixture(rows);
    const result = await requestOwnedCallHangup({ ...f, enabled: true });
    assert.equal(result.reason, 'complex_call_topology');
    assert.deepEqual(kills(f), []);
  }
});

test('bridge change and switch failure fail closed', async () => {
  const changed = fixture(undefined, { [`${AGENT} bridge_uuid`]: OTHER });
  assert.equal((await requestOwnedCallHangup({ ...changed, enabled: true })).reason, 'bridge_changed');
  assert.deepEqual(kills(changed), []);
  const failed = fixture();
  failed.switchApi = async () => { throw new Error('offline'); };
  assert.equal((await requestOwnedCallHangup({ ...failed, enabled: true })).reason, 'switch_unavailable');
});

test('topology changing between validation and kill is refused', async () => {
  const f = fixture();
  let snapshots = 0;
  const original = f.switchApi;
  f.switchApi = (command, arg) => {
    if (command === 'show channels as json' && ++snapshots === 2) {
      f.calls.push([command, arg]);
      return JSON.stringify({ rows: [{ ...agent(), application: 'conference' }, peer()] });
    }
    return original(command, arg);
  };
  const result = await requestOwnedCallHangup({ ...f, enabled: true });
  assert.equal(result.reason, 'call_changed_before_hangup');
  assert.deepEqual(kills(f), []);
});

test('empty or malformed auth identity fails before querying switch', async () => {
  const f = fixture();
  const result = await requestOwnedCallHangup({ ...f, identity: { domain: 'bad;kill', extension: '1000' }, enabled: true });
  assert.equal(result.reason, 'invalid_identity_or_call_id');
  assert.deepEqual(f.calls, []);
});
