// node:test — run: npx tsx --test src/pages/admin-settings/captain/conversation-assist-rules.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  messagesSince, unansweredCustomerMessageId, shouldAutoSuggest, sentimentLabel, AssistMessage,
} from './conversation-assist-rules';

const msg = (id: string, role: string, message_type = 'text', pending = false): AssistMessage => ({ id, role, message_type, pending });
const idle = { loading: false, replyToMessageId: null, failedForMessageId: null };

test('a summary goes stale by the chat messages and notes saved after it, not activity lines', () => {
  const thread = [msg('10', 'visitor'), msg('11', 'assistant'), msg('12', 'activity', 'activity'), msg('13', 'note', 'note'), msg('14', 'visitor')];
  assert.equal(messagesSince(thread, '11'), 2);
  assert.equal(messagesSince(thread, '14'), 0);
});

test('an unsent optimistic message does not make a summary stale', () => {
  assert.equal(messagesSince([msg('10', 'visitor'), msg('tmp-99', 'agent', 'text', true)], '10'), 0);
});

test('no summary yet means nothing to count', () => {
  assert.equal(messagesSince([msg('10', 'visitor')], null), 0);
});

test('the customer is waiting when their message is the last chat message, ignoring notes and activity', () => {
  const thread = [msg('1', 'visitor'), msg('2', 'assistant'), msg('3', 'visitor'), msg('4', 'note', 'note'), msg('5', 'activity', 'activity')];
  assert.equal(unansweredCustomerMessageId(thread), '3');
});

test('nobody is waiting once the AI or an agent has replied, or while an agent reply is sending', () => {
  assert.equal(unansweredCustomerMessageId([msg('1', 'visitor'), msg('2', 'assistant')]), null);
  assert.equal(unansweredCustomerMessageId([msg('1', 'visitor'), msg('tmp-1', 'agent', 'text', true)]), null);
  assert.equal(unansweredCustomerMessageId([]), null);
});

test('drafts automatically once for each new customer message', () => {
  const thread = [msg('1', 'visitor')];
  assert.equal(shouldAutoSuggest(thread, idle), true);
  assert.equal(shouldAutoSuggest(thread, { ...idle, replyToMessageId: '1' }), false);
  assert.equal(shouldAutoSuggest([...thread, msg('2', 'agent'), msg('3', 'visitor')], { ...idle, replyToMessageId: '1' }), true);
});

test('does not retry a message whose draft failed, and never doubles up while loading', () => {
  const thread = [msg('1', 'visitor')];
  assert.equal(shouldAutoSuggest(thread, { ...idle, failedForMessageId: '1' }), false);
  assert.equal(shouldAutoSuggest(thread, { ...idle, loading: true }), false);
});

test('negative sentiment reads as frustrated; unknown sentiment shows nothing', () => {
  assert.equal(sentimentLabel('negative'), 'Frustrated');
  assert.equal(sentimentLabel(null), null);
});
