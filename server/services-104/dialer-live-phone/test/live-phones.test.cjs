'use strict';
/* MCM_DIALER_LIVE_PHONE_V1 - the helper's pure rules. No switch needed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../mcm-live-phones.cjs');

const NOW = Date.UTC(2026, 9, 10, 12, 0, 0);
const sec = (ms) => Math.floor(ms / 1000);
const CSV = [
  'reg_user,realm,token,url,expires,network_ip,network_port,network_proto,hostname,metadata',
  `1731_web,1787814329776.mycountrymobile.com,t1,sofia/internal/sip:a@a.invalid;transport=ws,${sec(NOW + 60000)},127.0.0.1,4060,tcp,server,JsSIP`,
  `9773_web,1787814329776.mycountrymobile.com,t2,sofia/internal/sip:b@b.invalid,${sec(NOW + 60000)},127.0.0.1,4060,tcp,server,`,
  `5901,1787814329776.mycountrymobile.com,t3,sofia/internal/sip:c@1.2.3.4,${sec(NOW - 1000)},1.2.3.4,5060,udp,server,Yealink`,
  `1000,OtherCo.MyCountryMobile.com,t4,sofia/internal/sip:d@5.6.7.8,0,5.6.7.8,5060,udp,server,`,
  '4 total.',
].join('\n');

test('a browser phone (_web) counts for its extension; the realm is kept', () => {
  const set = H.parse(CSV, NOW);
  assert.ok(set.has('1731@1787814329776.mycountrymobile.com'));
  assert.ok(set.has('9773@1787814329776.mycountrymobile.com'));
});

test('an expired registration is not a live phone; one with no expiry is', () => {
  const set = H.parse(CSV, NOW);
  assert.equal(set.has('5901@1787814329776.mycountrymobile.com'), false);
  assert.ok(set.has('1000@otherco.mycountrymobile.com'));
});

test('an agent row name is matched case-insensitively, on extension and domain', () => {
  const set = H.parse(CSV, NOW);
  assert.equal(H.hasLivePhone(set, '1731@1787814329776.mycountrymobile.com'), true);
  assert.equal(H.hasLivePhone(set, '7964@1787814329776.mycountrymobile.com'), false, 'no phone registered');
  assert.equal(H.hasLivePhone(set, '1731@another.mycountrymobile.com'), false, 'same extension, other company');
  assert.equal(H.hasLivePhone(set, '1000@OTHERCO.mycountrymobile.com'), true);
});

test('when the switch could not be asked, nobody is ruled out', () => {
  assert.equal(H.hasLivePhone(null, '7964@1787814329776.mycountrymobile.com'), true);
  assert.equal(H.hasLivePhone(new Set(), ''), true, 'an unnamed row is left to the other rules');
});

test('no switch settings: livePhones answers null and never throws', async () => {
  H._reset();
  assert.equal(await H.livePhones({}), null);
});

test('baseUser strips only a word suffix', () => {
  assert.equal(H.baseUser('1000_web'), '1000');
  assert.equal(H.baseUser('1000'), '1000');
  assert.equal(H.baseUser('sales_team'), 'sales');
  assert.equal(H.baseUser('1000_2'), '1000_2');
});
