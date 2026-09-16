/* Queue alerts: the screen's copy of the vocabulary and its helpers.
 *
 *   npx esbuild src/lib/queue-alerts.ts --format=cjs --outfile=tests/queue-alerts.build.cjs
 *   node tests/queue-alerts-test.cjs
 */
const qa = require('./queue-alerts.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- the vocabulary matches the server ---');
t('six metrics in the server order', qa.QUEUE_ALERT_METRICS.map((m) => m.key).join(',') ===
  'service_level_percent,abandon_percent,asa_seconds,agents_on_duty,longest_wait_seconds,waiting');
t('every metric is measured, including the two read off the switch', qa.QUEUE_ALERT_METRICS.every((m) => m.evaluated));
t('the two live-queue metrics need no calls and are the live ones', qa.QUEUE_ALERT_METRICS.filter((m) => qa.isLiveQueueMetric(m.key)).map((m) => `${m.key}:${m.needs_calls}`).join(',') === 'longest_wait_seconds:false,waiting:false');
t('calls waiting has no window in its sentence', qa.describeQueueAlertRule({ metric: 'waiting', operator: '>', threshold: 5, window_minutes: 15 }) === 'Calls waiting right now goes above 5 calls');
t('longest wait has no window in its sentence', qa.describeQueueAlertRule({ metric: 'longest_wait_seconds', operator: '>', threshold: 120, window_minutes: 5 }) === 'Longest wait right now goes above 120 seconds');
t('four comparisons, three windows', qa.QUEUE_ALERT_OPERATORS.length === 4 && qa.QUEUE_ALERT_WINDOWS.map((w) => w.value).join(',') === '5,15,60');
t('section name is the server\'s', qa.QUEUE_ALERTS_SECTION === 'queue_alerts');
t('no competitor name anywhere in the catalogue', !/dialpad|genesys|ringcentral|openphone|five9/i.test(JSON.stringify(qa.QUEUE_ALERT_METRICS)));

console.log('  --- a rule reads as a sentence ---');
t('service level', qa.describeQueueAlertRule({ metric: 'service_level_percent', operator: '<', threshold: 80, window_minutes: 15 }) === 'Service level drops below 80% over the last 15 minutes');
t('agents on duty has no window', qa.describeQueueAlertRule({ metric: 'agents_on_duty', operator: '<', threshold: 1, window_minutes: 5 }) === 'Agents on duty drops below 1 agent');
t('seconds pluralise', qa.describeQueueAlertRule({ metric: 'asa_seconds', operator: '>=', threshold: 1, window_minutes: 60 }) === 'Average speed of answer is at or above 1 second over the last 60 minutes');
t('a value is written like the threshold', qa.formatQueueAlertValue('abandon_percent', 12.34) === '12.3%' && qa.formatQueueAlertValue('waiting', null) === 'no data');

console.log('  --- a blank rule starts sensibly ---');
const blank = qa.blankQueueAlertRule();
t('service level below 80 over 15 minutes, all queues', blank.metric === 'service_level_percent' && blank.operator === '<' && blank.threshold === 80 && blank.window_minutes === 15 && blank.queue_uuids.length === 0);
t('all admins, email only, SMS off', blank.recipients.mode === 'admins' && blank.channel.email === true && blank.channel.sms === false);
t('enabled with one call minimum', blank.enabled === true && blank.min_calls === 1);
t('a metric change brings its own default', qa.blankQueueAlertRule('agents_on_duty').threshold === 1);
t('ids differ', qa.newQueueAlertRuleId() !== qa.newQueueAlertRuleId());

console.log('  --- normalise keeps rules and drops junk ---');
const rules = qa.normaliseQueueAlertRules({ rules: [
  { id: 'a', metric: 'abandon_percent', threshold: '12.5', window_minutes: 7, operator: '??' },
  { metric: 'made_up', threshold: 1 }, null, 'x', { metric: 'asa_seconds', threshold: -1 },
  { id: 'a', metric: 'asa_seconds', threshold: 5 },
]});
t('one rule survives', rules.length === 1 && rules[0].id === 'a');
t('bad window and comparison fall back', rules[0].window_minutes === 15 && rules[0].operator === '>');
t('threshold parsed', rules[0].threshold === 12.5);
t('a duplicate id keeps the first', rules[0].metric === 'abandon_percent');
t('nothing from nothing', qa.normaliseQueueAlertRules(null).length === 0 && qa.normaliseQueueAlertRules({ rules: 'x' }).length === 0);

console.log('  --- what stops a save, in plain words ---');
const ok = { ...blank };
t('a good rule has no problem', qa.queueAlertRuleProblem(ok) === null);
t('a percentage over 100', /above 100/.test(qa.queueAlertRuleProblem({ ...ok, threshold: 120 })));
t('no channel at all', /email or text/.test(qa.queueAlertRuleProblem({ ...ok, channel: { email: false, sms: false } })));
t('custom with nobody', /at least one email/.test(qa.queueAlertRuleProblem({ ...ok, recipients: { mode: 'custom', emails: [], phones: [] } })));
t('custom with a bad address names it', /“nope” is not an email/.test(qa.queueAlertRuleProblem({ ...ok, recipients: { mode: 'custom', emails: ['nope'], phones: [] } })));
t('custom by text with a bad number', /not a phone number/.test(qa.queueAlertRuleProblem({ ...ok, channel: { email: false, sms: true }, recipients: { mode: 'custom', emails: [], phones: ['abc'] } })));
t('custom by text with a good number', qa.queueAlertRuleProblem({ ...ok, channel: { email: false, sms: true }, recipients: { mode: 'custom', emails: [], phones: ['+15551234567'] } }) === null);
t('a negative number', /zero or more/.test(qa.queueAlertRuleProblem({ ...ok, threshold: -3 })));

console.log('  --- helpers ---');
t('addresses split on commas, spaces and newlines, de-duplicated', qa.splitAddresses(' a@x.io, A@x.io\nb@x.io;c@x.io ').join('|') === 'a@x.io|b@x.io|c@x.io');
const names = { q1: 'Sales', q2: 'Support', q3: 'Billing', q4: 'Night' };
t('scope: all queues', qa.describeQueueAlertScope({ ...ok, queue_uuids: [] }, names) === 'All queues');
t('scope: three named', qa.describeQueueAlertScope({ ...ok, queue_uuids: ['q1', 'q2', 'q3'] }, names) === 'Sales, Support, Billing');
t('scope: more than three', qa.describeQueueAlertScope({ ...ok, queue_uuids: ['q1', 'q2', 'q3', 'q4'] }, names) === 'Sales, Support, Billing and 1 more');
t('scope: a removed queue is said so', qa.describeQueueAlertScope({ ...ok, queue_uuids: ['gone'] }, names) === 'a removed queue');
t('recipients: admins by email', qa.describeQueueAlertRecipients(ok) === 'All admins and supervisors, by email');
t('recipients: chosen people by email and text', qa.describeQueueAlertRecipients({ ...ok, channel: { email: true, sms: true }, recipients: { mode: 'custom', emails: ['a@x.io'], phones: ['+1555'] } }) === '2 chosen people, by email and text');
const now = new Date('2026-09-09T14:30:00');
t('when: just now', qa.describeWhen(new Date(now.getTime() - 20000).toISOString(), now) === 'just now');
t('when: minutes ago', qa.describeWhen(new Date(now.getTime() - 5 * 60000).toISOString(), now) === '5 minutes ago');
t('when: today at', qa.describeWhen(new Date(now.getTime() - 3 * 3600000).toISOString(), now) === 'today at 11:30');
t('when: yesterday at', /^yesterday at /.test(qa.describeWhen(new Date(now.getTime() - 26 * 3600000).toISOString(), now)));
t('when: nothing from nothing', qa.describeWhen(null, now) === '' && qa.describeWhen('junk', now) === '');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
