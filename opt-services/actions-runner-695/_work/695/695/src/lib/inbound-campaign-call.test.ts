import assert from 'node:assert/strict';
import test from 'node:test';
import {
  callerKind,
  inboundBoardFigures,
  inboundCampaignCallOf,
  inboundCampaignCallOfSession,
  lenientDecode,
  mmss,
  offerAutoAcceptSeconds,
  rowWaitedSeconds,
  shouldAutoAcceptOffer,
  waitedSeconds,
} from './inbound-campaign-call';

/* What the switch puts on the agent's INVITE for a customer who dialled the
   Inbound campaign's number (MCM_INBOUND_CAMPAIGN_V1, live probe 15 Oct 2026). */
const NUMBER_CALL = {
  'X-CampaignUuid': ['6ad0852c7e1b8fc9021fbee0'],
  'X-CampaignName': ['Test%20Inbound'],
  'X-CampaignType': ['INBOUND'],
  'X-ContactUuid': ['6abf5b33317131aa2b9276c3'],
  'X-ContactName': ['Umar%20Ansari'],
  'X-ContactType': ['CONTACT'],
  'X-CampaignInbound': ['1'],
  'X-CampaignRoute': ['NUMBER'],
  'X-QueueEnteredAt': ['1792052227'],
  'X-ContactNumber': ['+919004583988'],
  'X-DisplayNumber': ['+919004583988'],
};

test('an inbound campaign call is recognised and described', () => {
  const call = inboundCampaignCallOf(NUMBER_CALL);
  assert.equal(call.inbound, true);
  assert.equal(call.route, 'NUMBER');
  assert.equal(call.contactType, 'CONTACT');
  assert.equal(call.vip, false);
  assert.equal(call.enteredAtMs, 1792052227000);
  assert.equal(call.campaignType, 'INBOUND');
});

test('header names are matched whatever their case, and extra-header lines count', () => {
  const lower = Object.fromEntries(Object.entries(NUMBER_CALL).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(inboundCampaignCallOf(lower).inbound, true);
  const viaLines = inboundCampaignCallOf({}, ['X-CampaignInbound: 1', 'X-ContactVip: 1', 'X-CampaignRoute: LEAD']);
  assert.equal(viaLines.inbound, true);
  assert.equal(viaLines.vip, true);
  assert.equal(viaLines.route, 'LEAD');
  assert.equal(inboundCampaignCallOfSession({ headers: NUMBER_CALL }).route, 'NUMBER');
});

test('CONTROL a call the dialler placed, or any other call, is not inbound', () => {
  const dialled = { 'X-CampaignUuid': ['c1'], 'X-ForwardType': ['CAMPAIGN'], 'X-ContactName': ['Umar'] };
  assert.equal(inboundCampaignCallOf(dialled).inbound, false);
  assert.equal(inboundCampaignCallOf(null).inbound, false);
  assert.equal(inboundCampaignCallOfSession(null).inbound, false);
  assert.equal(inboundCampaignCallOf({ 'X-CampaignInbound': ['0'] }).inbound, false);
});

test('CONTROL nonsense values are dropped, not guessed', () => {
  const call = inboundCampaignCallOf({ 'X-CampaignInbound': ['1'], 'X-CampaignRoute': ['SIDEWAYS'], 'X-ContactType': ['ROBOT'], 'X-QueueEnteredAt': ['soon'] });
  assert.equal(call.route, '');
  assert.equal(call.contactType, '');
  assert.equal(call.enteredAtMs, null);
});

test('waited: from the switch when it said, else from the ring', () => {
  const call = inboundCampaignCallOf(NUMBER_CALL);
  assert.equal(waitedSeconds(call, 1792052227000 + 41_500), 41);
  /* the switch's clock 2 s ahead of this browser's */
  assert.equal(waitedSeconds(call, 1792052227000 + 41_500, null, 2000), 43);
  const unsaid = inboundCampaignCallOf({ 'X-CampaignInbound': ['1'] });
  assert.equal(waitedSeconds(unsaid, 10_000, 4_000), 6);
  assert.equal(waitedSeconds(unsaid, 10_000, null), 0);
  assert.equal(waitedSeconds(call, 1792052227000 - 5000), 0, 'never negative');
});

test('mm:ss', () => {
  assert.equal(mmss(41), '00:41');
  assert.equal(mmss(725), '12:05');
  assert.equal(mmss(3725), '1:02:05');
  assert.equal(mmss(-3), '00:00');
});

test('who the caller is, in words', () => {
  assert.equal(callerKind(inboundCampaignCallOf(NUMBER_CALL), 'Test Inbound'), 'a saved contact');
  assert.equal(
    callerKind(inboundCampaignCallOf({ 'X-CampaignInbound': ['1'], 'X-ContactType': ['LEAD'], 'X-CampaignRoute': ['NUMBER'] }), 'Test Inbound'),
    'a lead of Test Inbound',
  );
  assert.equal(
    callerKind(inboundCampaignCallOf({ 'X-CampaignInbound': ['1'], 'X-ContactType': ['LEAD'], 'X-CampaignRoute': ['LEAD'] }), 'Renewals'),
    'one of Renewals’s leads, calling back',
  );
  assert.equal(callerKind(inboundCampaignCallOf({ 'X-CampaignInbound': ['1'], 'X-ContactType': ['UNKNOWN'] }), 'x'), 'a new caller');
  assert.equal(callerKind(inboundCampaignCallOf({}), 'x'), '');
});

test('an inbound offer never accepts itself on the outbound Automatic answer switch', () => {
  /* What "Test Inbound 2" carried on 21 Oct 2026: every new campaign is saved
     with auto_answering ON (2 s), and the Inbound wizard never shows it. */
  assert.equal(offerAutoAcceptSeconds({ auto_answering: { enable: true, timeout: 2 } }), null);
  assert.equal(offerAutoAcceptSeconds({ auto_answering: { enabled: true, timeout: 12 } }), null);
  assert.equal(offerAutoAcceptSeconds(null), null);
  assert.equal(offerAutoAcceptSeconds('yes'), null);
  assert.equal(offerAutoAcceptSeconds({}), null);
});

test('only an explicit inbound auto-accept an admin turned on starts the countdown', () => {
  assert.equal(offerAutoAcceptSeconds({ inbound_auto_accept: { enabled: true, seconds: 12 } }), 12);
  assert.equal(offerAutoAcceptSeconds({ inbound_auto_accept: { enabled: true } }), 8);
  assert.equal(offerAutoAcceptSeconds({ inbound_auto_accept: { enabled: true, seconds: 600 } }), 30);
  /* Anything short of a real yes is no. */
  assert.equal(offerAutoAcceptSeconds({ inbound_auto_accept: { enabled: 'true', seconds: 5 } }), null);
  assert.equal(offerAutoAcceptSeconds({ inbound_auto_accept: { enabled: false, seconds: 5 } }), null);
  assert.equal(offerAutoAcceptSeconds({ inbound_auto_accept: { enable: true, seconds: 5 } }), null);
});

test('the left column figures come from the board, on the board clock', () => {
  const receivedAt = 1_000_000;
  const board = {
    receivedAt,
    serverEpoch: receivedAt + 3000, // the server is 3 s ahead
    agents: { idle: 1, total: 2 },
    calls: {
      rows: [
        { status: 'answered', dialedAt: receivedAt + 3000 - 41_000 },
        { status: 'offering', dialedAt: receivedAt + 3000 - 14_000 },
        { status: 'talking', dialedAt: receivedAt - 300_000 },
        { status: 'ended', dialedAt: receivedAt - 900_000 },
      ],
    },
  };
  const figures = inboundBoardFigures(board, receivedAt);
  assert.equal(figures.waiting, 2);
  assert.equal(figures.longestWaitSeconds, 41);
  assert.equal(figures.talking, 1);
  assert.equal(figures.agentsFree, '1 of 2');
  assert.equal(rowWaitedSeconds(board.calls.rows[1], board, receivedAt), 14);
  assert.equal(rowWaitedSeconds({}, board, receivedAt), null);
  const empty = inboundBoardFigures(null, receivedAt);
  assert.deepEqual(empty, { waiting: 0, longestWaitSeconds: null, talking: 0, agentsFree: '' });
});

test('a lead of another campaign: which campaign and their row are read', () => {
  const call = inboundCampaignCallOf({}, [
    'X-CampaignInbound: 1',
    'X-CampaignRoute: NUMBER',
    'X-ContactType: LEAD',
    'X-LeadCampaignUuid: 6ad0614a7e1b8fc902162b69',
    'X-LeadCampaignName: Renewals%20Q4',
    'X-LeadRowUuid: 6acc930f0e3b180eec6a3df0',
    'X-LeadContactName: John%20Carter',
  ]);
  assert.equal(call.contactType, 'LEAD');
  assert.equal(call.leadCampaignName, 'Renewals Q4');
  assert.equal(call.leadRowId, '6acc930f0e3b180eec6a3df0');
  assert.equal(call.leadName, 'John Carter');
  assert.equal(inboundCampaignCallOf({}, ['X-CampaignInbound: 1', 'X-LeadRowUuid: nope']).leadRowId, '');
});

test('a broken %-sequence in a lead header keeps only the broken part raw', () => {
  const call = inboundCampaignCallOf({
    'X-CampaignInbound': ['1'],
    'X-ContactType': ['LEAD'],
    'X-LeadCampaignName': ['Renewals%20Q4%20%E0%A4'],
    'X-LeadContactName': ['Priya%20N%C3%A1ir%ZZ'],
  });
  assert.equal(call.leadCampaignName, 'Renewals Q4 %E0%A4');
  assert.equal(call.leadName, 'Priya Náir%ZZ');
  assert.equal(lenientDecode('%'), '%');
  assert.equal(lenientDecode('Ada+Lovelace'), 'Ada Lovelace');
});

test('the offer countdown accepts a ring once, and never a leg already answered', () => {
  const accepted = new Set<string>();
  const ask = (o: Partial<Parameters<typeof shouldAutoAcceptOffer>[0]>) =>
    shouldAutoAcceptOffer({ acceptLeft: 0, sessionId: 'a', status: 'incoming', hasAnswered: false, alreadyAccepted: (id) => accepted.has(id), ...o });
  assert.equal(ask({}), true);
  assert.equal(ask({ acceptLeft: 3 }), false);
  assert.equal(ask({ acceptLeft: null }), false);
  assert.equal(ask({ sessionId: '' }), false);
  /* Answered, still "incoming" until the switch says accepted: the remounted
     offer must not answer it again (JsSIP throws InvalidStateError). */
  assert.equal(ask({ hasAnswered: true }), false);
  assert.equal(ask({ status: 'accepted' }), false);
  assert.equal(ask({ status: 'failed' }), false);
  accepted.add('a');
  assert.equal(ask({}), false);
  assert.equal(ask({ sessionId: 'b' }), true);
});
