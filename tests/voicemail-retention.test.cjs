const assert = require('node:assert/strict');
const {
  readVoicemailRetention,
  voicemailDeletionDate,
  voicemailDeletionLabel,
  voicemailRetentionSummary,
} = require('./voicemail-retention.build.cjs');

assert.deepEqual(readVoicemailRetention(null), { mode: 'indefinite', days: null });
assert.deepEqual(
  readVoicemailRetention({
    company_policies: { data_retention: { voicemails: { mode: 'days', days: '30' } } },
  }),
  { mode: 'days', days: 30 },
);
assert.deepEqual(
  readVoicemailRetention(
    JSON.stringify({
      company_policies: { data_retention: { voicemails: { mode: 'immediate' } } },
    }),
  ),
  { mode: 'immediate', days: null },
);
assert.deepEqual(
  readVoicemailRetention({
    company_policies: { data_retention: { voicemails: { mode: 'days', days: 0 } } },
  }),
  { mode: 'indefinite', days: null },
);

const policy = { mode: 'days', days: 30 };
assert.equal(
  voicemailDeletionDate(policy, '2026-09-18T10:00:00Z').toISOString(),
  '2026-10-18T10:00:00.000Z',
);
assert.match(
  voicemailDeletionLabel(
    policy,
    '2026-09-18T10:00:00Z',
    'UTC',
    new Date('2026-09-20T00:00:00Z'),
  ),
  /^Deletes (18 Oct|Oct 18,?) 2026$/,
);
assert.equal(
  voicemailDeletionLabel(policy, '2026-08-01T00:00:00Z', 'UTC', new Date('2026-09-20Z')),
  'Scheduled for deletion',
);
assert.match(voicemailRetentionSummary(policy), /kept for 30 days/i);
assert.match(
  voicemailRetentionSummary({ mode: 'indefinite', days: null }),
  /kept until someone deletes them/i,
);

console.log('Voicemail retention tests passed.');
