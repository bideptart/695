import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_LEFT_STORAGE_KEY,
  CAMPAIGN_STARTED_STORAGE_KEY,
  clearCampaignStartedMarks,
  forgetCampaignStartedByMe,
  rememberCampaignStartedByMe,
  wasCampaignStartedByMe,
  CAMPAIGN_TABS_STORAGE_KEY,
  RUN_STATE_LABEL,
  TAB_STALE_MS,
  AUTO_JOIN_ENABLED,
  JOIN_BY_HAND_WHY,
  autoJoinDecision,
  campaignRunningNotice,
  runningInboundForMember,
  campaignRunState,
  checkHeldRingRecord,
  clearCampaignLeftMarks,
  dropRingTab,
  electRingOwner,
  forgetCampaignLeft,
  hasCampaignLeft,
  isCampaignMember,
  mergeCampaignRows,
  pickAutoJoinCampaign,
  publishRingTab,
  readRingTabs,
  rememberCampaignLeft,
  shouldDropHeldRing,
  splitAssignedCampaigns,
  withoutCampaignIds,
} from './campaign-auto-join';

const memoryStore = () => {
  const bag: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in bag ? bag[key] : null),
    setItem: (key: string, value: string) => {
      bag[key] = value;
    },
    removeItem: (key: string) => {
      delete bag[key];
    },
    bag,
  };
};

const ME = 'user-1000';

const campaign = (over: Record<string, any> = {}) => ({
  _id: 'c1',
  name: 'wwwwwwwwww',
  campaignStatus: 'PROCESSING',
  dialMethod: 'PREVIEW',
  members: [{ user_uuid: ME }],
  ...over,
});

const ready = (over: Record<string, any> = {}) => ({
  campaign: campaign(),
  userUuid: ME,
  isServerDialled: false,
  duty: 'on_duty' as const,
  joinedCampaignId: null,
  isBusy: false,
  isRegistered: true,
  hasSipContact: true,
  microphoneGranted: true,
  leftByHand: false,
  ownsRing: true,
  ...over,
});

/* The automatic join is OFF (owner, 3 Nov 2026). Its gates are still tested
   through this, so they hold if the switch is ever turned back on. */
const dormant = (over: Record<string, any> = {}) => ready({ autoJoinEnabled: true, ...over });

/* ── what state a campaign is in ─────────────────────────────────────────── */

test('every campaign status an agent can be assigned to has a state and a word', () => {
  assert.equal(campaignRunState('PROCESSING'), 'running');
  assert.equal(campaignRunState('new'), 'not_started');
  assert.equal(campaignRunState('PAUSE'), 'paused');
  assert.equal(campaignRunState('COMPLETED'), 'completed');
  assert.equal(campaignRunState('COMPLETE'), 'completed');
  assert.equal(campaignRunState(undefined), 'unknown');
  assert.equal(RUN_STATE_LABEL.not_started, 'Not started');
  assert.equal(RUN_STATE_LABEL.paused, 'Paused — waiting for an administrator');
});

test('the assigned list keeps running and not-running campaigns and drops completed ones', () => {
  const rows = [
    campaign({ _id: 'run', campaignStatus: 'PROCESSING' }),
    campaign({ _id: 'new', campaignStatus: 'NEW' }),
    campaign({ _id: 'paused', campaignStatus: 'PAUSE' }),
    campaign({ _id: 'done', campaignStatus: 'COMPLETED' }),
  ];
  const { running, notRunning } = splitAssignedCampaigns(rows);
  assert.deepEqual(
    running.map((row: any) => row._id),
    ['run'],
  );
  assert.deepEqual(
    notRunning.map((row: any) => `${row.campaign._id}:${row.label}`),
    ['new:Not started', 'paused:Paused — waiting for an administrator'],
  );
});

test('membership is read off the campaign, not assumed', () => {
  assert.equal(isCampaignMember(campaign(), ME), true);
  assert.equal(isCampaignMember(campaign({ members: [{ user_uuid: 'someone-else' }] }), ME), false);
  assert.equal(isCampaignMember(campaign({ members: undefined }), ME), false);
  assert.equal(isCampaignMember(campaign(), ''), false);
});

test('merging the running list with the assigned list never doubles a campaign', () => {
  const merged = mergeCampaignRows(
    [campaign({ _id: 'a' }), campaign({ _id: 'b' })],
    [campaign({ _id: 'b', name: 'second copy' }), campaign({ _id: 'c' })],
    null,
  );
  assert.deepEqual(
    merged.map((row: any) => row._id),
    ['a', 'b', 'c'],
  );
  assert.equal((merged[1] as any).name, 'wwwwwwwwww');
});

/* ── nobody is joined automatically (owner, 3 Nov 2026) ─────────────────── */

test('the automatic join is switched off', () => {
  assert.equal(AUTO_JOIN_ENABLED, false);
});

test('a member on duty, idle, registered, with the microphone allowed, is NOT joined, whatever the dial method', () => {
  for (const dialMethod of ['PREVIEW', 'PROGRESSIVE', 'PREDICTIVE', 'INBOUND']) {
    const decision = autoJoinDecision(
      ready({ campaign: campaign({ dialMethod }), isServerDialled: dialMethod === 'PROGRESSIVE' || dialMethod === 'PREDICTIVE' }),
    );
    assert.equal(decision.join, false, dialMethod);
    assert.equal(decision.block, 'join_by_hand', dialMethod);
    assert.equal(decision.why, JOIN_BY_HAND_WHY, dialMethod);
  }
});

test('nothing is ever picked for an automatic join, so no dialer opens by itself', () => {
  const rows = [campaign({ _id: 'a' }), campaign({ _id: 'b', dialMethod: 'INBOUND' }), campaign({ _id: 'c', dialMethod: 'PREDICTIVE' })];
  const picked = pickAutoJoinCampaign(rows, (row: any) =>
    autoJoinDecision(ready({ campaign: row, isServerDialled: row.dialMethod === 'PREDICTIVE' })),
  );
  assert.equal(picked, null);
});

test('a join the agent made is still theirs: already joined stays already joined', () => {
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: 'c1' })).block, 'already_joined');
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: 'other' })).block, 'other_campaign');
});

test('the running notice names the campaign and says Join', () => {
  assert.equal(campaignRunningNotice('QA Preview'), 'QA Preview is running — Join to take its calls');
  assert.equal(campaignRunningNotice(''), 'A campaign is running — Join to take its calls');
});

/* ── the dormant automatic-join gates (only if the switch is turned on) ─── */

test('a member of a running server-dialled campaign, on duty and idle, is NOT joined by itself (16 Oct)', () => {
  const decision = autoJoinDecision(ready({ campaign: campaign({ dialMethod: 'PREDICTIVE' }), isServerDialled: true }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'join_by_hand');
  assert.match(decision.why, /Press Join in Campaign workspace/);
});

test('somebody who is not a member is never auto-joined', () => {
  const decision = autoJoinDecision(
    ready({ campaign: campaign({ members: [{ user_uuid: 'another' }] }) }),
  );
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'not_member');
});

test('a campaign that is not running is never auto-joined', () => {
  ['NEW', 'PAUSE', 'COMPLETED'].forEach((status) => {
    const decision = autoJoinDecision(ready({ campaign: campaign({ campaignStatus: status }) }));
    assert.equal(decision.join, false, status);
    assert.equal(decision.block, 'not_running', status);
  });
});

test('dormant: a preview campaign would be joined, and the sentence says records come when asked for', () => {
  const decision = autoJoinDecision(dormant({ isServerDialled: false }));
  assert.equal(decision.join, true);
  assert.equal(decision.block, 'ok');
  assert.match(decision.why, /take the next contact when you are ready/);
});

test('duty, not presence, decides: off duty and on break are both refused', () => {
  assert.equal(autoJoinDecision(dormant({ duty: 'off_duty' })).block, 'off_duty');
  assert.equal(autoJoinDecision(dormant({ duty: 'on_break' })).block, 'on_break');
  assert.equal(autoJoinDecision(dormant({ duty: '' })).block, 'duty_unknown');
  assert.equal(autoJoinDecision(dormant({ duty: null })).block, 'duty_unknown');
});

test('nobody is auto-joined during a call or a wrap-up', () => {
  const decision = autoJoinDecision(dormant({ isBusy: true }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'busy');
});

test('a window that cannot take a call does not claim one', () => {
  assert.equal(autoJoinDecision(dormant({ isRegistered: false })).block, 'not_registered');
  assert.equal(autoJoinDecision(dormant({ hasSipContact: false })).block, 'not_registered');
  assert.equal(autoJoinDecision(dormant({ microphoneGranted: false })).block, 'no_microphone');
});

test('an explicit Leave suppresses the auto-join until duty changes or Join is pressed', () => {
  const decision = autoJoinDecision(dormant({ leftByHand: true }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'left_by_hand');
  assert.match(decision.why, /go off duty and back on/);
  /* Coming back on duty is modelled by clearing the mark, not by a special
     case in the rule. */
  assert.equal(autoJoinDecision(dormant({ leftByHand: false })).join, true);
});

test('a tab that does not own the ring never auto-claims it', () => {
  const decision = autoJoinDecision(dormant({ ownsRing: false }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'ring_elsewhere');
});

test('a campaign already being worked is not re-joined, and a second one is not started', () => {
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: 'c1' })).block, 'already_joined');
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: 'other' })).block, 'other_campaign');
});

test('exactly one campaign is picked, in the order the server returned them', () => {
  const rows = [
    campaign({ _id: 'paused', campaignStatus: 'PAUSE' }),
    campaign({ _id: 'first' }),
    campaign({ _id: 'second' }),
  ];
  const picked = pickAutoJoinCampaign(rows, (row: any) =>
    autoJoinDecision(dormant({ campaign: row, isServerDialled: row.dialMethod !== 'PREVIEW' })),
  );
  assert.equal((picked?.campaign as any)?._id, 'first');
});

test('nothing is picked when nothing qualifies', () => {
  const rows = [campaign({ _id: 'a' })];
  const picked = pickAutoJoinCampaign(rows, (row: any) =>
    autoJoinDecision(dormant({ campaign: row, duty: 'off_duty' })),
  );
  assert.equal(picked, null);
});

/* ── which tab owns the ring ─────────────────────────────────────────────── */

const now = 1_700_000_000_000;

test('the visible tab owns the ring even when a hidden one checked in later', () => {
  const owner = electRingOwner(
    [
      { tabId: 'hidden', visible: false, lastSeen: now },
      { tabId: 'visible', visible: true, lastSeen: now - 4000 },
    ],
    now,
  );
  assert.equal(owner, 'visible');
});

test('with no tab on screen the most recently active one owns the ring', () => {
  const owner = electRingOwner(
    [
      { tabId: 'old', visible: false, lastSeen: now - 9000 },
      { tabId: 'recent', visible: false, lastSeen: now - 1000 },
    ],
    now,
  );
  assert.equal(owner, 'recent');
});

test('two equally fresh visible tabs still elect one winner, and every tab agrees', () => {
  const tabs = [
    { tabId: 'bbb', visible: true, lastSeen: now },
    { tabId: 'aaa', visible: true, lastSeen: now },
  ];
  assert.equal(electRingOwner(tabs, now), 'aaa');
  assert.equal(electRingOwner([...tabs].reverse(), now), 'aaa');
});

test('a tab that stopped checking in loses the ring', () => {
  const owner = electRingOwner(
    [
      { tabId: 'gone', visible: true, lastSeen: now - TAB_STALE_MS - 1 },
      { tabId: 'here', visible: false, lastSeen: now },
    ],
    now,
  );
  assert.equal(owner, 'here');
});

test('with no live tabs nobody owns the ring', () => {
  assert.equal(electRingOwner([], now), '');
  assert.equal(electRingOwner([{ tabId: 'x', visible: true, lastSeen: 0 }], now), '');
});

test('tabs publish, prune and withdraw themselves', () => {
  const store = memoryStore();
  publishRingTab('a', true, now, store);
  publishRingTab('b', false, now - 1000, store);
  assert.equal(readRingTabs(store, now).length, 2);
  assert.equal(electRingOwner(readRingTabs(store, now), now), 'a');

  /* b goes quiet; a's next heartbeat prunes it. */
  publishRingTab('a', true, now + TAB_STALE_MS + 1, store);
  const live = readRingTabs(store, now + TAB_STALE_MS + 1);
  assert.deepEqual(
    live.map((tab) => tab.tabId),
    ['a'],
  );

  dropRingTab('a', store);
  assert.deepEqual(readRingTabs(store, now + TAB_STALE_MS + 1), []);
  assert.ok(CAMPAIGN_TABS_STORAGE_KEY in store.bag);
});

/* ── remembering an explicit Leave ───────────────────────────────────────── */

test('a Leave is remembered per campaign and forgotten on Join', () => {
  const store = memoryStore();
  rememberCampaignLeft('c1', now, store);
  assert.equal(hasCampaignLeft('c1', now, store), true);
  assert.equal(hasCampaignLeft('c2', now, store), false);
  forgetCampaignLeft('c1', store);
  assert.equal(hasCampaignLeft('c1', now, store), false);
});

test('going off duty and back on forgets every Leave', () => {
  const store = memoryStore();
  rememberCampaignLeft('c1', now, store);
  rememberCampaignLeft('c2', now, store);
  clearCampaignLeftMarks(store);
  assert.equal(hasCampaignLeft('c1', now, store), false);
  assert.equal(hasCampaignLeft('c2', now, store), false);
  assert.equal(store.bag[CAMPAIGN_LEFT_STORAGE_KEY], undefined);
});

test('a Leave does not outlive the day', () => {
  const store = memoryStore();
  rememberCampaignLeft('c1', now, store);
  assert.equal(hasCampaignLeft('c1', now + 11 * 60 * 60 * 1000, store), true);
  assert.equal(hasCampaignLeft('c1', now + 13 * 60 * 60 * 1000, store), false);
});

test('storage that throws never stops the screen', () => {
  const angry = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.doesNotThrow(() => publishRingTab('a', true, now, angry));
  assert.deepEqual(readRingTabs(angry, now), []);
  assert.equal(hasCampaignLeft('c1', now, angry), false);
  assert.doesNotThrow(() => clearCampaignLeftMarks(angry));
});

/* ── the held ring record has to earn the right to block a join ──────────── */

const HELD = {
  record: { campaignId: 'held', at: now },
  workableCampaignIds: ['held', 'other'],
  listIsKnown: true,
  now,
};

test('a held campaign that is still assigned and still running is valid', () => {
  const verdict = checkHeldRingRecord(HELD);
  assert.equal(verdict, 'valid');
  assert.equal(shouldDropHeldRing(verdict), false);
});

test('a held campaign that has been deleted no longer blocks anything', () => {
  /* 13 Sep: mcm_campaign_ring held 6aa68597…, the campaign was deleted, and
     every later join was refused with "you are working another campaign". */
  const verdict = checkHeldRingRecord({ ...HELD, workableCampaignIds: ['1234sk'] });
  assert.equal(verdict, 'campaign_gone');
  assert.equal(shouldDropHeldRing(verdict), true);
});

test('a held campaign that completed or paused is dropped the same way', () => {
  /* Completed and paused campaigns are simply not in the workable list. */
  assert.equal(checkHeldRingRecord({ ...HELD, workableCampaignIds: [] }), 'campaign_gone');
});

test('a held campaign this person is no longer a member of is dropped', () => {
  assert.equal(
    checkHeldRingRecord({ ...HELD, workableCampaignIds: ['somebody-elses-campaign'] }),
    'campaign_gone',
  );
});

test('a record older than a shift is not evidence of anything', () => {
  assert.equal(
    checkHeldRingRecord({ ...HELD, now: now + 13 * 60 * 60 * 1000 }),
    'expired',
  );
  assert.equal(checkHeldRingRecord({ ...HELD, record: { campaignId: 'held' } }), 'expired');
  assert.equal(
    checkHeldRingRecord({ ...HELD, record: { campaignId: 'held', at: 0 } }),
    'expired',
  );
  /* Still inside the shift, still valid. */
  assert.equal(checkHeldRingRecord({ ...HELD, now: now + 11 * 60 * 60 * 1000 }), 'valid');
});

test('nothing is judged while the list has not arrived', () => {
  const verdict = checkHeldRingRecord({ ...HELD, listIsKnown: false, workableCampaignIds: [] });
  assert.equal(verdict, 'unknown');
  assert.equal(shouldDropHeldRing(verdict), false);
});

test('an empty record is empty, not a problem to fix', () => {
  assert.equal(checkHeldRingRecord({ ...HELD, record: null }), 'empty');
  assert.equal(checkHeldRingRecord({ ...HELD, record: { campaignId: '  ' } }), 'empty');
  assert.equal(shouldDropHeldRing('empty'), false);
});

test('a dropped record lets the very join it was blocking through', () => {
  /* The whole point: the guard reads the held campaign, so once the record is
     gone the decision is taken on the campaign in front of the agent. */
  const blocked = autoJoinDecision(dormant({ joinedCampaignId: 'a-deleted-campaign' }));
  assert.equal(blocked.block, 'other_campaign');
  const afterDrop = autoJoinDecision(dormant({ joinedCampaignId: '' }));
  assert.equal(afterDrop.join, true);
  /* With the switch off (today) the dropped record leaves a Join button. */
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: '' })).block, 'join_by_hand');
});

/* ── one campaign, one place ─────────────────────────────────────────────── */

test('a campaign on a running card is never also in the assigned list', () => {
  /* The owner saw "1234sk · Processing" and "1234sk · Not started" at once,
     because the company read was taken before the campaign was started. */
  const companyRows = [
    campaign({ _id: '1234sk', campaignStatus: 'NEW' }),
    campaign({ _id: 'other', campaignStatus: 'PAUSE' }),
  ];
  const { notRunning } = splitAssignedCampaigns(withoutCampaignIds(companyRows, ['1234sk']));
  assert.deepEqual(
    notRunning.map((row: any) => row.campaign._id),
    ['other'],
  );
});

test('dropping ids ignores blanks and leaves everything else alone', () => {
  const rows = [campaign({ _id: 'a' }), campaign({ _id: 'b' })];
  assert.equal(withoutCampaignIds(rows, []).length, 2);
  assert.equal(withoutCampaignIds(rows, ['', null, undefined]).length, 2);
  assert.equal(withoutCampaignIds(rows, ['a']).length, 1);
});

/* ── a clock that runs ahead must not keep the ring for ever ─────────────── */

test('a heartbeat from the future is not fresh', () => {
  const owner = electRingOwner(
    [
      { tabId: 'future', visible: true, lastSeen: now + TAB_STALE_MS * 3 },
      { tabId: 'here', visible: false, lastSeen: now },
    ],
    now,
  );
  assert.equal(owner, 'here');
});

test('Progressive and Predictive are never joined automatically: the agent presses Join (16 Oct)', () => {
  for (const dialMethod of ['PROGRESSIVE', 'PREDICTIVE']) {
    const decision = autoJoinDecision(ready({ campaign: campaign({ dialMethod }), isServerDialled: true }));
    assert.equal(decision.join, false);
    assert.equal(decision.block, 'join_by_hand');
  }
  /* Someone who already joined by hand stays joined. */
  assert.equal(autoJoinDecision(ready({ isServerDialled: true, joinedCampaignId: 'c1' })).block, 'already_joined');
  /* Preview no longer joins by itself either (3 Nov); it did while dormant. */
  assert.equal(autoJoinDecision(ready({ isServerDialled: false })).join, false);
  assert.equal(autoJoinDecision(dormant({ isServerDialled: false })).join, true);
});

test('running Inbound campaigns the person is on are added from the company list', () => {
  const me = 'u1';
  const rows = [
    { _id: 'a', dialMethod: 'INBOUND', campaignStatus: 'PROCESSING', members: [{ user_uuid: 'u1' }] },
    { _id: 'b', dialMethod: 'INBOUND', campaignStatus: 'PAUSE', members: [{ user_uuid: 'u1' }] },
    { _id: 'c', dialMethod: 'INBOUND', campaignStatus: 'PROCESSING', members: [{ user_uuid: 'u2' }] },
    { _id: 'd', dialMethod: 'PROGRESSIVE', campaignStatus: 'PROCESSING', members: [{ user_uuid: 'u1' }] },
  ];
  assert.deepEqual(runningInboundForMember(rows, me).map((r: any) => r._id), ['a']);
  assert.deepEqual(runningInboundForMember(rows, ''), []);
});

test('pressing Start on the Campaigns pages never joins the person who pressed it (21 Oct)', () => {
  /* An Inbound campaign the administrator is on, everything else ready. */
  const inbound = campaign({ dialMethod: 'INBOUND' });
  const started = autoJoinDecision(ready({ campaign: inbound, startedByMe: true }));
  assert.equal(started.join, false);
  assert.equal(started.block, 'started_by_me');
  assert.match(started.why, /Press Join/);
  /* Preview too: no campaign joins the person because they started it. */
  assert.equal(autoJoinDecision(ready({ startedByMe: true })).block, 'started_by_me');
  /* Without the mark: a Join button today, the old rules when dormant. */
  assert.equal(autoJoinDecision(ready({ campaign: inbound })).block, 'join_by_hand');
  assert.equal(autoJoinDecision(dormant({ campaign: inbound })).join, true);
  assert.equal(autoJoinDecision(dormant({ campaign: inbound, startedByMe: false })).join, true);
  /* Somebody already joined by hand stays joined. */
  assert.equal(autoJoinDecision(ready({ startedByMe: true, joinedCampaignId: 'c1' })).block, 'already_joined');
});

test('the "started by me" mark: remembered, forgotten by Join or Pause, cleared on duty, and it expires', () => {
  const store = memoryStore();
  const t0 = 1_000_000_000_000;
  assert.equal(wasCampaignStartedByMe('c1', t0, store), false);
  rememberCampaignStartedByMe('c1', t0, store);
  rememberCampaignStartedByMe('c2', t0, store);
  assert.ok(store.bag[CAMPAIGN_STARTED_STORAGE_KEY]);
  assert.equal(wasCampaignStartedByMe('c1', t0 + 1000, store), true);
  forgetCampaignStartedByMe('c1', store);
  assert.equal(wasCampaignStartedByMe('c1', t0 + 1000, store), false);
  assert.equal(wasCampaignStartedByMe('c2', t0 + 1000, store), true);
  /* A shift later it means nothing. */
  assert.equal(wasCampaignStartedByMe('c2', t0 + 13 * 60 * 60 * 1000, store), false);
  clearCampaignStartedMarks(store);
  assert.equal(wasCampaignStartedByMe('c2', t0 + 1000, store), false);
  assert.equal(wasCampaignStartedByMe('', t0, store), false);
});
