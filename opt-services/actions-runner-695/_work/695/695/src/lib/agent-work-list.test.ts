import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOARD_MAX_AGE_MS,
  buildAgentWorkList,
  describeWait,
  rowsOffScreen,
  waitSeverity,
  workListHeading,
  workRowAction,
  type AgentReadiness,
  type AgentWorkRow,
} from './agent-work-list';

const NOW = 1_789_300_000_000;

const ready: AgentReadiness = {
  duty: 'on',
  busy: false,
  registered: true,
  offersStopped: false,
  ringIsElsewhere: false,
};

const emptyInput = {
  sessions: {},
  liveCalls: [],
  myQueueIds: [],
  queueNames: {},
  campaignRows: [],
  campaignName: '',
  campaignBoardAgeMs: 0,
  nowMs: NOW,
};

const row = (over: Partial<AgentWorkRow>): AgentWorkRow => ({
  id: 'r',
  kind: 'waiting',
  source: 'queue',
  who: 'Ada',
  number: '+12135550100',
  where: 'Sales',
  waitingSinceMs: NOW - 30_000,
  ...over,
});

/* ---------- the wait, in words ---------- */

test('a wait reads as seconds, then minutes, then hours', () => {
  assert.equal(describeWait(NOW - 1_000, NOW), 'just now');
  assert.equal(describeWait(NOW - 18_000, NOW), '18s');
  assert.equal(describeWait(NOW - 124_000, NOW), '2m 04s');
  assert.equal(describeWait(NOW - 4_320_000, NOW), '1h 12m');
});

test('a wait with no start time says nothing rather than guessing', () => {
  assert.equal(describeWait(null, NOW), '');
  assert.equal(describeWait(Number.NaN, NOW), '');
});

test('a clock skew never produces a negative wait', () => {
  assert.equal(describeWait(NOW + 5_000, NOW), 'just now');
});

test('severity steps up at twenty seconds and at a minute', () => {
  assert.equal(waitSeverity(NOW - 5_000, NOW), 'fresh');
  assert.equal(waitSeverity(NOW - 25_000, NOW), 'waiting');
  assert.equal(waitSeverity(NOW - 65_000, NOW), 'long');
  assert.equal(waitSeverity(null, NOW), 'fresh');
});

/* ---------- what the agent may do ---------- */

test('a ringing call and a held call both get a real button', () => {
  assert.equal(workRowAction(row({ kind: 'ringing' }), ready).kind, 'answer');
  assert.equal(workRowAction(row({ kind: 'held' }), ready).kind, 'resume');
});

test('a parked call is picked up by its own star code, and the hint says which', () => {
  const action = workRowAction(row({ kind: 'parked', parkSlot: '73' }), ready);
  assert.equal(action.kind, 'pickup');
  assert.match(action.hint, /\*73/);
});

test('a waiting caller never gets a button, because nothing can carry it', () => {
  const action = workRowAction(row({ kind: 'waiting' }), ready);
  assert.equal(action.kind, 'none');
  assert.equal(action.label, '');
});

/* Two buttons a finger apart used to read "Take the call". One answers a call
   already ringing on this device; the other asks the switch to move a caller it
   has not offered yet. An agent who pressed the wrong one saw nothing happen. */
test('the four actions never share a label', () => {
  const labels = [
    workRowAction(row({ kind: 'ringing' }), ready).label,
    workRowAction(row({ kind: 'held' }), ready).label,
    workRowAction(row({ kind: 'parked', parkSlot: '73' }), ready).label,
    workRowAction(row({ kind: 'waiting', callId: 'abc' }), ready).label,
  ];
  assert.equal(new Set(labels).size, labels.length, `labels collide: ${labels.join(' / ')}`);
});

test('a waiting caller the switch names by id can be brought to this phone', () => {
  const action = workRowAction(row({ kind: 'waiting', callId: 'abc' }), ready);
  assert.equal(action.kind, 'take');
  assert.notEqual(action.label, 'Take the call');
});

test('the reason a waiting call is not reaching you is the true one, most actionable first', () => {
  const reason = (over: Partial<AgentReadiness>) => {
    const action = workRowAction(row({}), { ...ready, ...over });
    assert.equal(action.kind, 'none');
    return action.kind === 'none' ? action.repair : '';
  };
  assert.equal(reason({ registered: false, duty: 'off' }), 'register');
  assert.equal(reason({ duty: 'off' }), 'go-on-duty');
  assert.equal(reason({ duty: 'break' }), 'go-on-duty');
  assert.equal(reason({ offersStopped: true }), 'ready-again');
  assert.equal(reason({ busy: true }), 'finish-this-call');
  assert.equal(reason({ ringIsElsewhere: true }), 'ring-this-tab');
  assert.equal(reason({}), 'wait');
});

test('being busy is reported before the ring target, because it is the real cause', () => {
  const action = workRowAction(row({}), { ...ready, busy: true, ringIsElsewhere: true });
  assert.equal(action.kind === 'none' && action.repair, 'finish-this-call');
});

/* ---------- building the list ---------- */

test('an empty world produces an empty list and an honest heading', () => {
  assert.deepEqual(buildAgentWorkList(emptyInput), []);
  assert.equal(workListHeading([]), 'Nothing is waiting for you');
});

test("this browser's inbound ringing session becomes a row that can be answered", () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    sessions: {
      s1: {
        id: 's1',
        status: 'incoming',
        direction: 'incoming',
        remoteName: 'Ada Lovelace',
        remoteNumber: '+12135550100',
        startedAt: NOW - 4_000,
      },
    },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'ringing');
  assert.equal(rows[0].sessionId, 's1');
  assert.equal(rows[0].who, 'Ada Lovelace');
});

test('a call this agent put on hold is listed, and held beats waiting in the order', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    sessions: {
      s1: {
        id: 's1',
        status: 'confirmed',
        direction: 'outgoing',
        isOnHold: true,
        remoteNumber: '+12135550111',
        connectedAt: NOW - 40_000,
      },
    },
    liveCalls: [
      {
        status: 'waiting',
        queue_uuid: 'q1',
        contact_name: 'Someone',
        caller_number: '+12135550999',
        sip_call_id: 'c9',
        start_time: NOW - 5_000,
      },
    ],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['held', 'waiting'],
  );
});

test('an ended session is not work', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    sessions: { s1: { id: 's1', status: 'ended', direction: 'incoming' } },
  });
  assert.deepEqual(rows, []);
});

test('a queue call already bridged to an agent belongs to that agent, not to this list', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [
      {
        status: 'answered',
        queue_uuid: 'q1',
        agent_extension: '1001',
        sip_call_id: 'c1',
      },
    ],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.deepEqual(rows, []);
});

test("a queue this agent is not in is somebody else's problem", () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [{ status: 'waiting', queue_uuid: 'q9', sip_call_id: 'c1' }],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.deepEqual(rows, []);
});

test('the queue can be named by forward_value as well as queue_uuid', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [{ status: 'waiting', forward_value: 'q1', sip_call_id: 'c1' }],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Support' },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].where, 'Support');
});

test('a campaign customer who answered and is holding is listed with the campaign', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    campaignRows: [
      { state: 'answered', callId: 'k1', contactName: 'Grace', phone: '+15551234567', answeredAt: NOW - 12_000 },
      { state: 'offering', callId: 'k2', phone: '+15551230000', answeredAt: NOW - 3_000 },
      { state: 'completed', callId: 'k3', phone: '+15550000000' },
      { state: 'dialling', callId: 'k4', phone: '+15551111111' },
    ],
    campaignName: 'Autumn outreach',
    campaignBoardAgeMs: 2_000,
  });
  assert.deepEqual(
    rows.map((r) => r.who),
    ['Grace', '+15551230000'],
  );
  assert.equal(rows[0].where, 'Autumn outreach');
  assert.equal(rows[0].callId, 'k1');
});

test('15 Oct: a campaign lead held for, offered to or talking to another agent is not waiting for this one', () => {
  const D = '1788355756574.mycountrymobile.com';
  const board = [
    /* Neel Sahani (the lead), dialled for 1000, answered and holding. */
    { state: 'answered', status: 'answered', sipCallId: 'b79', key: 'b79', callId: 'b79', contactName: 'Neel Sahani',
      phone: '+919004583988', reservedAgent: `1000@${D}`, reservedAgentName: 'hamza user', answeredAt: NOW - 5_000 },
    /* Offered to 1000 after a fallback. */
    { state: 'offering', status: 'offering', callId: 'x2', contactName: 'Asha', phone: '+15550001', agentExtension: '1000',
      reservedAgent: `8706@${D}` },
    /* Dialled for 8706 and still waiting for them. */
    { state: 'answered', status: 'answered', callId: 'b80', contactName: 'Umar Ansari', phone: '+15550002',
      reservedAgent: `8706@${D}` },
    /* Held for nobody (Predictive): anybody's. */
    { state: 'answered', status: 'answered', callId: 'p1', contactName: 'Imran Ali', phone: '+15550003' },
  ];
  const rows = buildAgentWorkList({
    ...emptyInput,
    /* The same customer on the domain feed: the board decides for it. */
    liveCalls: [{ status: 'waiting', forward_value: 'cq', sip_call_id: 'b79', contact_name: 'Neel Sahani' }],
    myQueueIds: ['cq'],
    campaignRows: board,
    campaignName: 'Test Progressive Campaign 3',
    campaignBoardAgeMs: 1_000,
    me: { extension: '8706', sipContact: 'sip:6u3tr29a72@6u3tr29a72.invalid;transport=ws' },
    campaignAgents: [{ name: 'hamza user', extension: '1000', login: `1000@${D}` }],
  });
  assert.deepEqual(rows.map((r) => r.who), ['Umar Ansari', 'Imran Ali']);
});

test('a stale board makes no claim about who is waiting now', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    campaignRows: [{ state: 'answered', callId: 'k1', phone: '+1555' }],
    campaignName: 'Autumn outreach',
    campaignBoardAgeMs: BOARD_MAX_AGE_MS + 1,
  });
  assert.deepEqual(rows, []);
});

test('the longest wait comes first inside a group', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [
      { status: 'waiting', queue_uuid: 'q1', sip_call_id: 'new', start_time: NOW - 5_000 },
      { status: 'waiting', queue_uuid: 'q1', sip_call_id: 'old', start_time: NOW - 90_000 },
    ],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.deepEqual(
    rows.map((r) => r.callId),
    ['old', 'new'],
  );
});

test('the same call reported twice is listed once', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [
      { status: 'waiting', queue_uuid: 'q1', sip_call_id: 'c1', start_time: NOW - 5_000 },
      { status: 'ringing', queue_uuid: 'q1', sip_call_id: 'c1', start_time: NOW - 5_000 },
    ],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.equal(rows.length, 1);
});

test('an unnamed caller falls back to their number, never to the word Unknown', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [
      {
        status: 'waiting',
        queue_uuid: 'q1',
        contact_name: 'Unknown',
        caller_number: '+12135550100',
        sip_call_id: 'c1',
      },
    ],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.equal(rows[0].who, '+12135550100');
});

test('a start time in seconds is read as seconds, not as 1970', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [
      { status: 'waiting', queue_uuid: 'q1', sip_call_id: 'c1', start_time: Math.floor(NOW / 1000) },
    ],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.equal(rows[0].waitingSinceMs, NOW);
});

test('an ISO start time is read too', () => {
  const iso = new Date(NOW - 30_000).toISOString();
  const rows = buildAgentWorkList({
    ...emptyInput,
    liveCalls: [{ status: 'waiting', queue_uuid: 'q1', sip_call_id: 'c1', start_time: iso }],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.equal(rows[0].waitingSinceMs, NOW - 30_000);
});

test('the heading counts, and is singular for one', () => {
  assert.equal(workListHeading([row({})]), '1 call is waiting for you');
  assert.equal(workListHeading([row({ id: 'a' }), row({ id: 'b' })]), '2 calls are waiting for you');
});

test('an Inbound campaign lists none of its own callers: its queue offers them', () => {
  const inbound = buildAgentWorkList({
    ...emptyInput,
    campaignRows: [{ state: 'answered', callId: 'k1', phone: '16592427181' }],
    campaignName: 'Test Inbound 2',
    liveCalls: [
      { status: 'waiting', queue_uuid: 'qIn', sip_call_id: 'c1' },
      { status: 'waiting', queue_uuid: 'qOther', sip_call_id: 'c2' },
    ],
    myQueueIds: ['qIn', 'qOther'],
    inboundCampaign: true,
    inboundQueueIds: ['qIn'],
  });
  assert.deepEqual(inbound.map((r) => r.callId), ['c2']);

  const outbound = buildAgentWorkList({
    ...emptyInput,
    campaignRows: [{ state: 'answered', callId: 'k1', phone: '+1555' }],
    campaignName: 'Autumn outreach',
  });
  assert.equal(outbound.length, 1);
});

/* Owner, 20 Oct 2026: the dialer showed the ringing lead's card and, under it,
   "1 call is waiting for you" for the same call; the campaign screen listed a
   held call that its calls list already showed. */
const ringingLead = {
  id: 'L1',
  direction: 'incoming',
  status: 'incoming',
  remoteNumber: '+12135103420',
  remoteName: 'USA Number',
  startedAt: NOW - 5000,
  headers: { 'X-CampaignInbound': ['1'], 'X-ContactType': ['LEAD'], 'X-LeadContactName': ['Priya%20Nair'] },
  liveCallData: { contact_name: 'sushil yadav' },
  campaignMetaData: { response: { name: 'Test Inbound 2' } },
};
const heldCall = {
  id: 'H1',
  direction: 'incoming',
  status: 'confirmed',
  isOnHold: true,
  remoteNumber: '+919004583988',
  startedAt: NOW - 60000,
};

test('a call the dialer already shows is not listed again under it', () => {
  const rows = buildAgentWorkList({ ...emptyInput, sessions: { L1: ringingLead, H1: heldCall } });
  assert.deepEqual(rows.map((r) => r.id), ['ringing:L1', 'held:H1']);
  /* Only the ringing call is on screen: the held one is still listed. */
  assert.deepEqual(rowsOffScreen(rows, ['L1']).map((r) => r.id), ['held:H1']);
  /* Two calls: the switcher / calls list shows both, so nothing is left. */
  assert.deepEqual(rowsOffScreen(rows, ['L1', 'H1']), []);
});

test('rows that are not this browser\'s calls always stay', () => {
  const rows = buildAgentWorkList({
    ...emptyInput,
    sessions: { H1: heldCall },
    liveCalls: [{ status: 'waiting', queue_uuid: 'q1', sip_call_id: 'c9', caller_number: '+447700900123' }],
    myQueueIds: ['q1'],
    queueNames: { q1: 'Sales' },
  });
  assert.deepEqual(rowsOffScreen(rows, ['H1']).map((r) => r.id), ['waiting:c9']);
});

test('nothing on screen, or blank ids, hides nothing', () => {
  const rows = buildAgentWorkList({ ...emptyInput, sessions: { L1: ringingLead } });
  assert.equal(rowsOffScreen(rows, undefined), rows);
  assert.equal(rowsOffScreen(rows, [null, undefined, '']), rows);
  assert.deepEqual(rowsOffScreen(rows, [' L1 ']), []);
});

test('a ringing lead is named by the switch\'s lead name, never the agent\'s own', () => {
  const [ringing] = buildAgentWorkList({ ...emptyInput, sessions: { L1: ringingLead }, myName: 'sushil yadav' });
  assert.equal(ringing.who, 'Priya Nair');
  const noLeadName = { ...ringingLead, headers: { 'X-CampaignInbound': ['1'], 'X-ContactType': ['LEAD'] } };
  const [plain] = buildAgentWorkList({ ...emptyInput, sessions: { L1: noLeadName }, myName: 'Sushil Yadav' });
  assert.equal(plain.who, 'USA Number');
  const unnamed = { ...heldCall, liveCallData: { contact_name: 'Unknown Contact' } };
  const [held] = buildAgentWorkList({ ...emptyInput, sessions: { H1: unnamed } });
  assert.equal(held.who, '+919004583988');
});
