const assert = require('node:assert/strict');
const { conferenceMemberIdentity } = require('./conference-member-identity.build.cjs');

const directory = { '8706': 'Neel Sahani', '1000': 'hamza user' };
const contacts = { '919004583988': 'Umar Ansari' };
const resolveName = (n) => directory[n] || contacts[String(n).replace(/\D/g, '')] || '';
const realName = (v) => {
  const t = String(v ?? '').trim();
  return ['unknown', 'unknown contact', 'unknown caller'].includes(t.toLowerCase()) ? '' : t;
};
const lookups = { resolveName, realName };

assert.deepEqual(
  conferenceMemberIdentity({ name: 'Unknown Contact', number: '8706', uniqueId: 'a' }, lookups),
  { name: 'Neel Sahani', number: '8706' },
  'an extension is named from the users directory, not the switch placeholder',
);
assert.deepEqual(
  conferenceMemberIdentity({ name: 'Unknown Contact', number: '919004583988', uniqueId: 'b' }, lookups),
  { name: 'Umar Ansari', number: '919004583988' },
  'an outside number is named from the saved contacts',
);
assert.deepEqual(
  conferenceMemberIdentity({ name: 'Unknown Contact', number: '+16059713935', uniqueId: 'c' }, lookups),
  { name: '+16059713935', number: '+16059713935' },
  'an unknown number shows the number, never "Unknown Contact"',
);

const calls = { neelLeg: { name: 'Neel Sahani', number: '8706' } };
assert.deepEqual(
  conferenceMemberIdentity(
    { name: 'Unknown Contact', number: 'e4pl6y6b0g', uniqueId: 'neelLeg' },
    { ...lookups, callForLeg: (id) => calls[id] || null },
  ),
  { name: 'Neel Sahani', number: '8706' },
  'a browser-phone contact id is replaced by the call it was before the merge',
);
assert.deepEqual(
  conferenceMemberIdentity({ name: 'Unknown Contact', number: 'e4pl6y6b0g', uniqueId: 'x' }, lookups),
  { name: 'e4pl6y6b0g', number: 'e4pl6y6b0g' },
  'with nothing to go on the raw id is shown rather than a made-up name',
);
assert.deepEqual(
  conferenceMemberIdentity({ name: 'Priya (front desk)', number: '+441234567890', uniqueId: 'd' }, lookups),
  { name: 'Priya (front desk)', number: '+441234567890' },
  'a real name from the switch is kept when the console knows nothing better',
);
assert.deepEqual(
  conferenceMemberIdentity(
    { name: 'Unknown Contact', number: '+16059713935', uniqueId: 'e' },
    { ...lookups, callForLeg: () => ({ name: '+16059713935', number: '+16059713935' }) },
  ).name,
  '+16059713935',
  'a call labelled only by its number does not count as a name',
);
console.log('Conference member names: directory, contacts, browser-phone legs and fallbacks pass.');
