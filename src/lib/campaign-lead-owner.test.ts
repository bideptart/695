import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boardRowForCall,
  campaignLegNotMine,
  describeCampaignLine,
  endedLegPlan,
  offerEndKind,
  isMe,
} from './campaign-lead-owner';

/* 15 Oct 2026, "Test Progressive Campaign 3": 8706 is Neel Sahani, 1000 is
   hamza user; lead ...b78 (Umar Ansari) was dialled for 8706 and ...b79
   (Neel Sahani, the lead) for 1000. */
const DOMAIN = '1788355756574.mycountrymobile.com';
const AGENTS = [
  { name: 'Neel Sahani', extension: '8706', login: `8706@${DOMAIN}` },
  { name: 'hamza user', extension: '1000', login: `1000@${DOMAIN}` },
];
const ME_8706 = { extension: '8706', sipContact: 'sip:6u3tr29a72@6u3tr29a72.invalid;transport=ws' };
const ME_1000 = { extension: '1000', sipContact: 'sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws' };
const umar = (over: Record<string, unknown> = {}) => ({
  key: '6bd50aae-6627-4c93-aa03-aeeab4a622db',
  sipCallId: '6bd50aae-6627-4c93-aa03-aeeab4a622db',
  campaignNumberId: '6ad0614a7e1b8fc902162b78',
  contactName: 'Umar Ansari',
  reservedAgent: `8706@${DOMAIN}`,
  reservedAgentName: 'Neel Sahani',
  ...over,
});

test('isMe matches the extension, a queue login and this tab’s SIP contact user', () => {
  assert.equal(isMe('8706', ME_8706), true);
  assert.equal(isMe(`8706@${DOMAIN}`, ME_8706), true);
  assert.equal(isMe('6u3tr29a72', ME_8706), true);
  assert.equal(isMe('1000', ME_8706), false);
  assert.equal(isMe('', ME_8706), false);
  assert.equal(isMe('8706', {}), false);
});

test('a lead talking to the agent it was dialled for: "Connected to you" for them, named for the other', () => {
  const row = umar({ status: 'talking', agentExtension: '8706', agentName: 'Neel Sahani', answeredBy: '8706' });
  const mine = describeCampaignLine(row, ME_8706, AGENTS);
  assert.equal(mine.label, 'Connected to you');
  assert.equal(mine.mine, true);
  assert.equal(mine.forSomeoneElse, false);
  assert.equal(mine.detail, 'Dialled for you');
  const theirs = describeCampaignLine(row, ME_1000, AGENTS);
  assert.equal(theirs.label, 'Connected to Neel Sahani (ext 8706)');
  assert.equal(theirs.forSomeoneElse, true);
  assert.equal(theirs.detail, 'Dialled for Neel Sahani (ext 8706)');
});

test('15 Oct as it happened: the lead for 8706 talking to 1000’s browser contact', () => {
  const row = umar({ status: 'talking', agentExtension: 'j9lg1t16mp', agentName: '+16592427181' });
  assert.equal(describeCampaignLine(row, ME_1000, AGENTS).label, 'Connected to you');
  const other = describeCampaignLine(row, ME_8706, AGENTS);
  assert.equal(other.label, 'Connected to another agent');
  assert.equal(other.forSomeoneElse, true);
});

test('a name that is a phone number is no name; the board’s agent list supplies one', () => {
  const row = umar({ status: 'offering', agentExtension: '1000', agentName: '+16592427181' });
  assert.equal(describeCampaignLine(row, ME_8706, AGENTS).label, 'Being offered to hamza user (ext 1000)');
  assert.equal(describeCampaignLine(row, ME_1000, AGENTS).label, 'Offered to you');
});

test('answered and waiting: only the agent it was dialled for may treat it as theirs', () => {
  const row = umar({ status: 'answered' });
  assert.equal(describeCampaignLine(row, ME_8706, AGENTS).forSomeoneElse, false);
  assert.equal(describeCampaignLine(row, ME_8706, AGENTS).heldForMe, true);
  assert.equal(describeCampaignLine(row, ME_1000, AGENTS).forSomeoneElse, true);
  assert.equal(describeCampaignLine(row, ME_1000, AGENTS).label, 'Answered');
});

test('a predictive line held for nobody is nobody else’s', () => {
  const row = { status: 'answered', contactName: 'Imran Ali' };
  const owner = describeCampaignLine(row, ME_8706, AGENTS);
  assert.equal(owner.forSomeoneElse, false);
  assert.equal(owner.detail, '');
});

test('the board row for a leg: by sip id first, then the newest attempt at the lead', () => {
  const rows = [
    umar({ status: 'ended', dialedAt: 1 }),
    umar({ key: 'k2', sipCallId: 'k2', status: 'talking', dialedAt: 5 }),
    { key: 'x', sipCallId: 'x', campaignNumberId: 'other' },
  ];
  assert.equal(boardRowForCall(rows, { sipCallId: 'k2' })?.key, 'k2');
  assert.equal(boardRowForCall(rows, { leadId: '6ad0614a7e1b8fc902162b78' })?.key, 'k2');
  assert.equal(boardRowForCall(rows, { sipCallId: 'none', leadId: 'none' }), null);
});

test('a leg cancelled because another phone won is not this agent’s call', () => {
  assert.equal(
    campaignLegNotMine({ status: 'failed', direction: 'incoming', cause: 'Canceled', sipReasonHeaderText: 'Call completed elsewhere', q850Cause: 200, q850Protocol: 'SIP' }),
    'answered elsewhere',
  );
  assert.equal(campaignLegNotMine({ status: 'failed', direction: 'incoming', cause: 'Canceled' }), 'cancelled before it was put through');
  assert.equal(campaignLegNotMine({ status: 'ended', direction: 'incoming', cause: 'Terminated', q850Cause: 502, sipReasonHeaderText: 'LOSE_RACE', q850Protocol: 'Q.850', connectedAt: 5 }), 'answered elsewhere');
});

test('an auto-answer the switch never accepted is not a call', () => {
  assert.equal(campaignLegNotMine({ status: 'ended', direction: 'incoming', cause: 'Terminated' }), 'never put through');
});

test('a real conversation keeps its wrap-up', () => {
  const leg = { status: 'ended', direction: 'incoming', cause: 'Terminated', connectedAt: 1000 };
  assert.equal(campaignLegNotMine(leg), '');
  const mineRow = umar({ status: 'ended', answeredBy: '8706', agentExtension: '8706' });
  assert.equal(campaignLegNotMine(leg, { row: mineRow, me: ME_8706, agents: AGENTS }), '');
  /* Still live: not judged. */
  assert.equal(campaignLegNotMine({ status: 'confirmed', direction: 'incoming' }), '');
});

test('the board says the lead is talking to somebody else: not this agent’s wrap-up', () => {
  const leg = { status: 'ended', direction: 'incoming', cause: 'Terminated', connectedAt: 1000 };
  const row = umar({ status: 'talking', agentExtension: '1000', agentName: 'hamza user', answeredBy: '1000' });
  assert.equal(campaignLegNotMine(leg, { row, me: ME_8706, agents: AGENTS }), 'answered by hamza user (ext 1000)');
  assert.equal(campaignLegNotMine(leg, { row, me: ME_1000, agents: AGENTS }), '');
  /* An agent who does not know their own extension is never told it was someone else's. */
  assert.equal(campaignLegNotMine(leg, { row, me: {}, agents: AGENTS }), '');
});

test('an answer that crossed the switch\'s CANCEL was never put through (21 Oct 2026)', () => {
  /* 8706 pressed Accept (200 OK sent, JsSIP "accepted" -> connectedAt) a moment
     after 1000 won the ring-all; the switch had already cancelled the leg
     (LOSE_RACE), JsSIP ignored the CANCEL and the leg ended with a bare BYE. */
  const crossed = { status: 'ended', direction: 'incoming', cause: 'BYE', connectedAt: 1000, confirmedAt: null };
  assert.equal(campaignLegNotMine(crossed), 'never put through');
  assert.equal(offerEndKind(crossed), 'not-reached');
  assert.equal(campaignLegNotMine({ ...crossed, cause: 'No ACK' }), 'never put through');
  /* A real conversation: the switch acknowledged the answer. */
  const real = { ...crossed, confirmedAt: 1200 };
  assert.equal(campaignLegNotMine(real), '');
  assert.equal(offerEndKind(real), '');
  /* Callers that do not pass confirmedAt keep the old rule. */
  assert.equal(campaignLegNotMine({ status: 'ended', direction: 'incoming', cause: 'BYE', connectedAt: 1000 }), '');
});

test('how an offer ended: colleague, caller hung up, rang out', () => {
  const ring = { status: 'failed', direction: 'incoming', cause: 'Canceled', sipStatusCode: undefined, confirmedAt: null };
  assert.equal(
    offerEndKind({ ...ring, sipReasonHeaderText: 'Call completed elsewhere', q850Cause: 200, q850Protocol: 'SIP' }),
    'colleague',
  );
  assert.equal(offerEndKind({ ...ring, sipReasonHeaderText: 'LOSE_RACE', q850Cause: 26, q850Protocol: 'Q.850' }), 'colleague');
  assert.equal(
    offerEndKind({ ...ring, sipReasonHeaderText: 'ORIGINATOR_CANCEL', q850Cause: 487, q850Protocol: 'Q.850' }),
    'caller-left',
  );
  assert.equal(offerEndKind({ ...ring, sipReasonHeaderText: 'NO_ANSWER', q850Cause: 19, q850Protocol: 'Q.850' }), 'missed');
  assert.equal(offerEndKind({ ...ring }), 'missed');
  /* Still ringing: not judged. */
  assert.equal(offerEndKind({ status: 'incoming', direction: 'incoming' }), '');
  /* The wrap-up gate agrees: none of these is the agent's call. */
  assert.equal(campaignLegNotMine({ ...ring, sipReasonHeaderText: 'ORIGINATOR_CANCEL', q850Cause: 487, q850Protocol: 'Q.850' }), 'cancelled before it was put through');
});

test('the ended-leg plan: no wrap-up for a ring this agent never had', () => {
  const cancel = { status: 'failed', direction: 'incoming', cause: 'Canceled', confirmedAt: null };
  /* 8706's leg on 21 Oct 09:37:26: rang, never answered, cancelled - LOSE_RACE. */
  const elsewhere = endedLegPlan({
    facts: { ...cancel, sipReasonHeaderText: 'Call completed elsewhere', q850Cause: 200, q850Protocol: 'SIP' },
    isCampaignCall: true,
    answeredHere: false,
  });
  assert.deepEqual(elsewhere, { notMineReason: 'answered elsewhere', clear: true, countAsMissed: false, offerEnd: 'colleague' });
  /* The caller hung up while it rang. */
  const left = endedLegPlan({
    facts: { ...cancel, sipReasonHeaderText: 'ORIGINATOR_CANCEL', q850Cause: 487, q850Protocol: 'Q.850' },
    isCampaignCall: true,
    answeredHere: false,
  });
  assert.equal(left.clear, true);
  assert.equal(left.offerEnd, 'caller-left');
  /* Answered here, but the answer crossed the CANCEL: cleared, not missed. */
  const crossed = endedLegPlan({
    facts: { status: 'ended', direction: 'incoming', cause: 'BYE', connectedAt: 5, confirmedAt: null },
    isCampaignCall: true,
    answeredHere: true,
  });
  assert.deepEqual(crossed, { notMineReason: 'never put through', clear: true, countAsMissed: false, offerEnd: 'not-reached' });
  /* A real call that ends: kept, so the wrap-up opens as before. */
  const real = endedLegPlan({
    facts: { status: 'ended', direction: 'incoming', cause: 'BYE', connectedAt: 5, confirmedAt: 6 },
    isCampaignCall: true,
    answeredHere: true,
  });
  assert.deepEqual(real, { notMineReason: '', clear: false, countAsMissed: false, offerEnd: null });
  /* A plain incoming call nobody answered: cleared and missed, as before. */
  const plain = endedLegPlan({ facts: { ...cancel }, isCampaignCall: false, answeredHere: false });
  assert.deepEqual(plain, { notMineReason: '', clear: true, countAsMissed: true, offerEnd: null });
  /* An outgoing call is never cleared. */
  assert.equal(endedLegPlan({ facts: { status: 'ended', direction: 'outgoing', cause: 'BYE' }, isCampaignCall: true, answeredHere: false }).clear, false);
});
