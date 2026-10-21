import assert from 'node:assert/strict';
import test from 'node:test';
import { inboundCampaignCallOf, isInboundLeadCall } from './inbound-campaign-call';
import {
  campaignScreenFor,
  holdsRingingPopup,
  isCampaignScreenPath,
  leadCallWords,
  leadListNames,
  listLabel,
  ringsOnCampaignScreen,
} from './inbound-lead-screen';

/* The agent's leg on 20 Oct 2026 07:19 UTC (fs-xml-api log): a lead of
   "Test Campaign 1" rang the number of the joined Inbound campaign
   "Test Inbound 2" (MCM_INBOUND_DELIVERY_V2). */
const JOINED = '6ad5ad43aef992403f3fe574';
const LEAD_FROM_ANOTHER_CAMPAIGN = {
  'X-CampaignInbound': ['1'],
  'X-CampaignRoute': ['LEAD'],
  'X-ContactType': ['LEAD'],
  'X-CampaignUuid': [JOINED],
  'X-CampaignName': ['Test%20Inbound%202'],
  'X-CampaignType': ['INBOUND'],
  'X-LeadCampaignUuid': ['6ad37b9db1c21b18eeaa4430'],
  'X-LeadCampaignName': ['Test%20Campaign%201'],
  'X-LeadRowUuid': ['6ad715830f7d6b43734ae6ae'],
  'X-LeadContactName': ['Priya%20Nair'],
};
const lead = inboundCampaignCallOf(LEAD_FROM_ANOTHER_CAMPAIGN);
const unknown = inboundCampaignCallOf({ ...LEAD_FROM_ANOTHER_CAMPAIGN, 'X-ContactType': ['UNKNOWN'], 'X-CampaignRoute': ['NUMBER'] });
const ordinary = inboundCampaignCallOf({ 'X-ForwardType': ['DID'] });

test('the leg names the campaign that was rung, decoded', () => {
  assert.equal(lead.campaignId, JOINED);
  assert.equal(lead.campaignName, 'Test Inbound 2');
  assert.equal(isInboundLeadCall(lead), true);
  assert.equal(isInboundLeadCall(unknown), false);
  assert.equal(isInboundLeadCall(ordinary), false);
  assert.equal(inboundCampaignCallOf({ ...LEAD_FROM_ANOTHER_CAMPAIGN, 'X-CampaignUuid': ['not-an-id'] }).campaignId, '');
});

test('a lead calling the joined campaign is worked on the campaign screen', () => {
  assert.deepEqual(campaignScreenFor({ call: lead, joinedCampaignId: JOINED }), {
    open: true,
    campaignId: JOINED,
    restoreJoin: false,
  });
});

test('a tab that forgot its join (a reload) restores it from the call', () => {
  assert.deepEqual(campaignScreenFor({ call: lead, joinedCampaignId: null }), {
    open: true,
    campaignId: JOINED,
    restoreJoin: true,
  });
  assert.equal(campaignScreenFor({ call: lead, joinedCampaignId: '  ' }).restoreJoin, true);
});

test('the session campaign stands in when the leg names none', () => {
  const noId = inboundCampaignCallOf({ ...LEAD_FROM_ANOTHER_CAMPAIGN, 'X-CampaignUuid': [] as string[] });
  assert.equal(campaignScreenFor({ call: noId, sessionCampaignId: JOINED, joinedCampaignId: JOINED }).open, true);
  assert.equal(campaignScreenFor({ call: noId, sessionCampaignId: '', joinedCampaignId: JOINED }).open, false);
});

test('a tab joined to another campaign, a caller who is not a lead and an ordinary call keep Phone', () => {
  assert.equal(campaignScreenFor({ call: lead, joinedCampaignId: '6ad5ad43aef992403f3fe999' }).open, false);
  assert.equal(campaignScreenFor({ call: unknown, joinedCampaignId: JOINED }).open, false);
  assert.equal(campaignScreenFor({ call: ordinary, joinedCampaignId: JOINED }).open, false);
  assert.equal(campaignScreenFor({ call: ordinary, joinedCampaignId: null }).open, false);
});

test('a call into the joined campaign rings on the campaign screen, lead or not (owner, 21 Oct 2026)', () => {
  assert.equal(ringsOnCampaignScreen({ call: lead, joinedCampaignId: JOINED }), true);
  assert.equal(ringsOnCampaignScreen({ call: unknown, joinedCampaignId: JOINED }), true);
  /* The session's campaign stands in when the leg names none. */
  const noId = inboundCampaignCallOf({ ...LEAD_FROM_ANOTHER_CAMPAIGN, 'X-CampaignUuid': [] as string[] });
  assert.equal(ringsOnCampaignScreen({ call: noId, sessionCampaignId: JOINED, joinedCampaignId: JOINED }), true);
  assert.equal(ringsOnCampaignScreen({ call: noId, joinedCampaignId: JOINED }), false);
});

test('no join, another campaign, an ordinary call or another live call: no jump', () => {
  assert.equal(ringsOnCampaignScreen({ call: lead, joinedCampaignId: null }), false);
  assert.equal(ringsOnCampaignScreen({ call: lead, joinedCampaignId: '  ' }), false);
  assert.equal(ringsOnCampaignScreen({ call: lead, joinedCampaignId: '6ad5ad43aef992403f3fe999' }), false);
  assert.equal(ringsOnCampaignScreen({ call: ordinary, joinedCampaignId: JOINED }), false);
  assert.equal(ringsOnCampaignScreen({ call: ordinary, sessionCampaignId: JOINED, joinedCampaignId: JOINED }), false);
  assert.equal(ringsOnCampaignScreen({ call: lead, joinedCampaignId: JOINED, otherCallLive: true }), false);
});

test('a ringing lead stays a pop-up off the campaign screen only when it does not ring there', () => {
  /* Joined tab: the campaign screen, wherever the agent is. */
  assert.equal(holdsRingingPopup({ call: lead, pathname: '/messenger', joinedCampaignId: JOINED }), false);
  assert.equal(holdsRingingPopup({ call: lead, pathname: '/campaign/all-campaigns', joinedCampaignId: JOINED }), false);
  /* Join lost, another campaign, or on another call: the pop-up. */
  assert.equal(holdsRingingPopup({ call: lead, pathname: '/messenger', joinedCampaignId: null }), true);
  assert.equal(holdsRingingPopup({ call: lead, pathname: '/directory', joinedCampaignId: '6ad5ad43aef992403f3fe999' }), true);
  assert.equal(
    holdsRingingPopup({ call: lead, pathname: '/messenger', joinedCampaignId: JOINED, otherCallLive: true }),
    true,
  );
  /* On the campaign screen it is offered on the full page as before. */
  for (const path of ['/campaign/my-campaigns', '/campaign/my-campaigns/', '/my-campaigns']) {
    assert.equal(holdsRingingPopup({ call: lead, pathname: path, joinedCampaignId: null }), false);
  }
  /* Callers who are not leads keep their own rule. */
  assert.equal(holdsRingingPopup({ call: unknown, pathname: '/messenger', joinedCampaignId: null }), false);
  assert.equal(holdsRingingPopup({ call: ordinary, pathname: '/messenger', joinedCampaignId: null }), false);
  assert.equal(isCampaignScreenPath('/campaign/my-campaigns-old'), false);
  assert.equal(isCampaignScreenPath(undefined), false);
});

test('lead and rung campaign in words', () => {
  assert.deepEqual(leadCallWords(lead), { leadOf: 'Lead of Test Campaign 1', calling: 'Calling Test Inbound 2' });
  /* A switch before V2 sent only this campaign's own leads. */
  const own = inboundCampaignCallOf({ ...LEAD_FROM_ANOTHER_CAMPAIGN, 'X-LeadCampaignUuid': [], 'X-LeadCampaignName': [] } as any);
  assert.deepEqual(leadCallWords(own), { leadOf: 'Lead of Test Inbound 2', calling: 'Calling Test Inbound 2' });
  /* A lead campaign named by id only is not guessed. */
  const unnamed = inboundCampaignCallOf({ ...LEAD_FROM_ANOTHER_CAMPAIGN, 'X-LeadCampaignName': [] } as any);
  assert.equal(leadCallWords(unnamed).leadOf, 'Lead of one of your campaigns');
  const bare = inboundCampaignCallOf({ 'X-CampaignInbound': ['1'], 'X-ContactType': ['LEAD'] });
  assert.deepEqual(leadCallWords(bare, 'From the session'), { leadOf: 'Lead of From the session', calling: 'Calling From the session' });
  assert.deepEqual(leadCallWords(bare), { leadOf: 'Lead of one of your campaigns', calling: '' });
});

test('the lead list is the lead campaign’s list, by name', () => {
  const groups = [
    { _id: '6ad37b9db1c21b18eeaa0001', groupName: 'Q4 renewals' },
    { _id: '6ad37b9db1c21b18eeaa0002', groupName: 'Walk-ins' },
    { _id: '6ad37b9db1c21b18eeaa0003', groupName: { bad: 1 } },
  ];
  assert.deepEqual(leadListNames({ campaignGroupIds: ['6ad37b9db1c21b18eeaa0001'], groups }), ['Q4 renewals']);
  /* The wizard stores {label, value} pairs on some campaigns. */
  assert.deepEqual(
    leadListNames({ campaignGroupIds: [{ value: '6ad37b9db1c21b18eeaa0002' }, '6ad37b9db1c21b18eeaa0001'], groups }),
    ['Walk-ins', 'Q4 renewals'],
  );
  /* The contact's own lists narrow a many-list campaign to theirs. */
  assert.deepEqual(
    leadListNames({
      campaignGroupIds: ['6ad37b9db1c21b18eeaa0001', '6ad37b9db1c21b18eeaa0002'],
      groups,
      contactGroupIds: ['6ad37b9db1c21b18eeaa0002', '6ad37b9db1c21b18eeaa9999'],
    }),
    ['Walk-ins'],
  );
  /* ...but never down to nothing. */
  assert.deepEqual(
    leadListNames({ campaignGroupIds: ['6ad37b9db1c21b18eeaa0001'], groups, contactGroupIds: ['6ad37b9db1c21b18eeaa9999'] }),
    ['Q4 renewals'],
  );
  assert.deepEqual(leadListNames({ campaignGroupIds: ['6ad37b9db1c21b18eeaa0003', 'junk', null], groups }), []);
  assert.deepEqual(leadListNames({ campaignGroupIds: undefined, groups: null }), []);
});

test('list labels stay short', () => {
  assert.equal(listLabel([]), '');
  assert.equal(listLabel(['Q4 renewals']), 'Q4 renewals');
  assert.equal(listLabel(['A', 'B']), 'A, B');
  assert.equal(listLabel(['A', 'B', 'C']), 'A +2 more');
  assert.equal(listLabel([' ', 'A']), 'A');
});
