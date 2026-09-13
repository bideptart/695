import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_LEFT_STORAGE_KEY,
  CAMPAIGN_TABS_STORAGE_KEY,
  RUN_STATE_LABEL,
  TAB_STALE_MS,
  autoJoinDecision,
  campaignRunState,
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
  splitAssignedCampaigns,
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
  dialMethod: 'PREDICTIVE',
  members: [{ user_uuid: ME }],
  ...over,
});

const ready = (over: Record<string, any> = {}) => ({
  campaign: campaign(),
  userUuid: ME,
  isServerDialled: true,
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

/* ── who auto-joins ──────────────────────────────────────────────────────── */

test('a member of a running server-dialled campaign, on duty and idle, is joined', () => {
  const decision = autoJoinDecision(ready());
  assert.equal(decision.join, true);
  assert.equal(decision.block, 'ok');
  assert.equal(decision.why, 'Joined automatically — you are on duty');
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

test('a preview campaign keeps its Join button, because joining it locks leads', () => {
  const decision = autoJoinDecision(ready({ isServerDialled: false }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'agent_dialled');
  assert.match(decision.why, /ready to take the first record/);
});

test('duty, not presence, decides: off duty and on break are both refused', () => {
  assert.equal(autoJoinDecision(ready({ duty: 'off_duty' })).block, 'off_duty');
  assert.equal(autoJoinDecision(ready({ duty: 'on_break' })).block, 'on_break');
  assert.equal(autoJoinDecision(ready({ duty: '' })).block, 'duty_unknown');
  assert.equal(autoJoinDecision(ready({ duty: null })).block, 'duty_unknown');
});

test('nobody is auto-joined during a call or a wrap-up', () => {
  const decision = autoJoinDecision(ready({ isBusy: true }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'busy');
});

test('a window that cannot take a call does not claim one', () => {
  assert.equal(autoJoinDecision(ready({ isRegistered: false })).block, 'not_registered');
  assert.equal(autoJoinDecision(ready({ hasSipContact: false })).block, 'not_registered');
  assert.equal(autoJoinDecision(ready({ microphoneGranted: false })).block, 'no_microphone');
});

test('an explicit Leave suppresses the auto-join until duty changes or Join is pressed', () => {
  const decision = autoJoinDecision(ready({ leftByHand: true }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'left_by_hand');
  assert.match(decision.why, /go off duty and back on/);
  /* Coming back on duty is modelled by clearing the mark, not by a special
     case in the rule. */
  assert.equal(autoJoinDecision(ready({ leftByHand: false })).join, true);
});

test('a tab that does not own the ring never auto-claims it', () => {
  const decision = autoJoinDecision(ready({ ownsRing: false }));
  assert.equal(decision.join, false);
  assert.equal(decision.block, 'ring_elsewhere');
});

test('a campaign already being worked is not re-joined, and a second one is not started', () => {
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: 'c1' })).block, 'already_joined');
  assert.equal(autoJoinDecision(ready({ joinedCampaignId: 'other' })).block, 'other_campaign');
});

test('exactly one campaign is picked, in the order the server returned them', () => {
  const rows = [
    campaign({ _id: 'preview', dialMethod: 'PREVIEW' }),
    campaign({ _id: 'first' }),
    campaign({ _id: 'second' }),
  ];
  const picked = pickAutoJoinCampaign(rows, (row: any) =>
    autoJoinDecision(ready({ campaign: row, isServerDialled: row.dialMethod !== 'PREVIEW' })),
  );
  assert.equal((picked?.campaign as any)?._id, 'first');
});

test('nothing is picked when nothing qualifies', () => {
  const rows = [campaign({ _id: 'a' })];
  const picked = pickAutoJoinCampaign(rows, (row: any) =>
    autoJoinDecision(ready({ campaign: row, duty: 'off_duty' })),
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
