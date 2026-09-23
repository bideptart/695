#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const bundle = process.env.ESL_BUNDLE || process.argv[2];
if (!bundle) throw new Error('Pass the deployed ESL bundle path');
const source = fs.readFileSync(bundle, 'utf8');
const start = source.indexOf('const __mcmConfCtl=');
const endMark = '/*MCM_CONF_MEMBER_CTL_END*/';
const end = source.indexOf(endMark, start);
assert.ok(start >= 0 && end > start, 'conference control block exists');

const snippet = source.slice(start, end);
const context = { process: { env: {} }, result: null };
vm.createContext(context);
vm.runInContext(`${snippet};result=__mcmConfCtl;`, context);
const decide = context.result.decide;

const members = [
  { uniqueId: 'local', memberId: '1', domain: 'tenant.example', userNumber: '1000_web', userName: 'Agent' },
  { uniqueId: 'pstn', memberId: '2', domain: '38.147.130.91', userNumber: '+918149461034', userName: 'Customer' },
];

const base = { confId: 'conference-1', uniqueId: 'pstn', action: 'mute', domain: 'tenant.example', requested_extension: '1000' };
assert.equal(decide(members, base).ok, true, 'tenant conference member can control a PSTN participant');
assert.equal(decide(members, { ...base, domain: 'other.example' }).reason, 'requester-not-in-conference');
assert.equal(decide(members, { ...base, requested_extension: '2000' }).reason, 'requester-not-in-conference');
assert.equal(decide(members, { ...base, uniqueId: 'missing' }).reason, 'not-a-member');
assert.equal(decide(members, { ...base, action: 'unknown' }).reason, 'bad-request');
assert.deepEqual(Array.from(decide(members, base).commands), ['conference-1 mute 2']);
console.log('conference member tenant guard tests passed');
