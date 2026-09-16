import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_RING_STORAGE_KEY,
  clearCampaignRingContact,
  describeCampaignJoin,
  normalizeSipContact,
  readCampaignRingContact,
  sameSipContact,
  writeCampaignRingContact,
} from './campaign-join-state';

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

const TAB_A = 'sip:abc123xyz0@abc123xyz0.invalid;transport=ws';
const TAB_B = 'sip:qqq999www1@qqq999www1.invalid;transport=ws';

test('a contact is compared on user@host, not on its parameters', () => {
  assert.equal(normalizeSipContact(TAB_A), 'abc123xyz0@abc123xyz0.invalid');
  assert.equal(normalizeSipContact('<SIP:ABC123XYZ0@abc123xyz0.invalid>'), 'abc123xyz0@abc123xyz0.invalid');
  assert.equal(sameSipContact(TAB_A, 'sip:abc123xyz0@abc123xyz0.invalid'), true);
  assert.equal(sameSipContact(TAB_A, TAB_B), false);
  assert.equal(sameSipContact('', ''), false);
});

test('not joined offers a plain Join', () => {
  const result = describeCampaignJoin({ campaignId: 'c1', myContact: TAB_A });
  assert.equal(result.state, 'not_joined');
  assert.equal(result.isJoined, false);
  assert.equal(result.buttonLabel, 'Join Campaign');
  assert.equal(result.action, 'join');
});

test('joined from this tab says Joined and opens the dialer', () => {
  const result = describeCampaignJoin({
    campaignId: 'c1',
    joinedCampaignId: 'c1',
    lastJoinedContact: TAB_A,
    myContact: TAB_A,
  });
  assert.equal(result.state, 'joined_here');
  assert.equal(result.ringsHere, true);
  assert.equal(result.action, 'open');
  assert.equal(result.note, '');
});

test('joined from another tab says so and offers to move the ring', () => {
  const result = describeCampaignJoin({
    campaignId: 'c1',
    joinedCampaignId: 'c1',
    lastJoinedContact: TAB_B,
    myContact: TAB_A,
  });
  assert.equal(result.state, 'joined_other_tab');
  assert.equal(result.ringsHere, false);
  assert.equal(result.buttonLabel, 'Ring this tab instead');
  assert.equal(result.action, 'ring_here');
  assert.match(result.note, /another tab/i);
});

test('the server roster alone still counts as joined, with the tab unknown', () => {
  const result = describeCampaignJoin({
    campaignId: 'c1',
    rosterCampaignId: 'c1',
    myContact: TAB_A,
  });
  assert.equal(result.state, 'joined_unknown_tab');
  assert.equal(result.isJoined, true);
  assert.equal(result.action, 'ring_here');
  assert.match(result.note, /not from this window/i);
});

test('an unregistered tab is never claimed to hold the ring', () => {
  const result = describeCampaignJoin({
    campaignId: 'c1',
    joinedCampaignId: 'c1',
    lastJoinedContact: TAB_A,
    myContact: '',
  });
  assert.equal(result.ringsHere, false);
  assert.equal(result.action, 'ring_here');
});

test('being on another campaign offers a switch rather than a dead end', () => {
  const result = describeCampaignJoin({
    campaignId: 'c1',
    joinedCampaignId: 'c2',
    myContact: TAB_A,
  });
  assert.equal(result.state, 'joined_other_campaign');
  /* It used to be 'none' - a sentence telling the agent to go and do something
     elsewhere, with no button. One press is the whole ask. */
  assert.equal(result.action, 'switch');
  assert.equal(result.buttonLabel, 'Switch to this campaign');
  assert.match(result.note, /another campaign/i);
});

test('the switch note names the campaign that currently holds the ring', () => {
  const result = describeCampaignJoin({
    campaignId: 'c1',
    joinedCampaignId: 'c2',
    otherCampaignName: 'DILSE1234',
    myContact: TAB_A,
  });
  assert.match(result.note, /DILSE1234/);
  assert.equal(result.action, 'switch');
});

test('a request in flight parks the button so a second press cannot fire', () => {
  const joining = describeCampaignJoin({ campaignId: 'c1', myContact: TAB_A, isPending: true });
  assert.equal(joining.action, 'none');
  assert.equal(joining.buttonLabel, 'Joining…');

  const moving = describeCampaignJoin({
    campaignId: 'c1',
    joinedCampaignId: 'c1',
    lastJoinedContact: TAB_B,
    myContact: TAB_A,
    isPending: true,
  });
  assert.equal(moving.action, 'none');
  assert.equal(moving.buttonLabel, 'Moving the ring…');
});

test('the ring record is per campaign and survives a read from another tab', () => {
  const store = memoryStore();
  assert.equal(readCampaignRingContact('c1', store), '');
  writeCampaignRingContact('c1', TAB_A, store);
  assert.equal(readCampaignRingContact('c1', store), TAB_A);
  /* A different campaign must not inherit the record. */
  assert.equal(readCampaignRingContact('c2', store), '');
  assert.ok(store.bag[CAMPAIGN_RING_STORAGE_KEY]);
  clearCampaignRingContact(store);
  assert.equal(readCampaignRingContact('c1', store), '');
});

test('a corrupt ring record reads as no record rather than throwing', () => {
  const store = memoryStore();
  store.setItem(CAMPAIGN_RING_STORAGE_KEY, 'not json');
  assert.equal(readCampaignRingContact('c1', store), '');
});
