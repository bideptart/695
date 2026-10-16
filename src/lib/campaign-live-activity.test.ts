import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeCampaignActivity } from './campaign-live-activity';

const NOW = 1_760_000_000_000;

const board = (rows: any[], overrides: Record<string, unknown> = {}) => ({
  campaignId: 'camp1',
  receivedAt: NOW - 2000,
  calls: { rows },
  ...overrides,
});

test('no board at all makes no claim about the present', () => {
  const result = describeCampaignActivity({
    live: null,
    campaignId: 'camp1',
    idleReason: 'Outside this campaign’s calling hours.',
    now: NOW,
  });
  assert.equal(result.phase, 'unknown');
  assert.equal(result.headline, '');
  assert.equal(result.fromLiveBoard, false);
  assert.equal(result.detail, 'Outside this campaign’s calling hours.');
});

test('a stale board is history, not the present', () => {
  const result = describeCampaignActivity({
    live: board([{ status: 'ringing', contactName: 'Owner test 3' }], { receivedAt: NOW - 60_000 }),
    campaignId: 'camp1',
    now: NOW,
  });
  assert.equal(result.phase, 'unknown');
  assert.equal(result.headline, '');
});

test('a board for another campaign is ignored', () => {
  const result = describeCampaignActivity({
    live: board([{ status: 'ringing', contactName: 'Someone else' }], { campaignId: 'other' }),
    campaignId: 'camp1',
    now: NOW,
  });
  assert.equal(result.phase, 'unknown');
});

test('a call being offered to THIS agent outranks everything else', () => {
  const result = describeCampaignActivity({
    live: board([
      { status: 'talking', contactName: 'Someone else', agentExtension: '1001' },
      { status: 'offering', contactName: 'Owner test 3', agentExtension: '1000' },
    ]),
    campaignId: 'camp1',
    myExtension: '1000',
    now: NOW,
  });
  assert.equal(result.phase, 'offering_me');
  assert.equal(result.headline, 'Offering you a call');
  assert.match(result.detail, /Owner test 3/);
});

test('this agent already talking is reported as connected', () => {
  const result = describeCampaignActivity({
    live: board([{ status: 'talking', contactName: 'Owner test 1', agentExtension: '1000' }]),
    campaignId: 'camp1',
    myExtension: '1000',
    now: NOW,
  });
  assert.equal(result.phase, 'talking');
  assert.equal(result.headline, 'Connected — Owner test 1');
});

test('dialling, ringing and answering are each named, taking the furthest call', () => {
  const dialing = describeCampaignActivity({
    live: board([{ status: 'dialing', contactName: 'Lead A' }]),
    campaignId: 'camp1',
    now: NOW,
  });
  assert.equal(dialing.headline, 'Calling Lead A…');

  const ringing = describeCampaignActivity({
    live: board([
      { status: 'dialing', contactName: 'Lead A' },
      { status: 'ringing', contactName: 'Lead B' },
    ]),
    campaignId: 'camp1',
    now: NOW,
  });
  assert.equal(ringing.phase, 'ringing');
  assert.equal(ringing.headline, 'Ringing Lead B…');
  assert.equal(ringing.detail, '(+1 more out)');

  const answered = describeCampaignActivity({
    live: board([
      { status: 'ringing', contactName: 'Lead B' },
      { status: 'answered', contactName: 'Lead C' },
    ]),
    campaignId: 'camp1',
    now: NOW,
  });
  assert.equal(answered.phase, 'answered');
  assert.equal(answered.headline, 'Lead C answered');
});

test('ended calls do not count as activity, and the idle reason is carried through', () => {
  const result = describeCampaignActivity({
    live: board([{ status: 'ended', contactName: 'Lead A' }]),
    campaignId: 'camp1',
    idleReason: '2 contacts are scheduled for later.',
    now: NOW,
  });
  assert.equal(result.phase, 'idle');
  assert.equal(result.headline, 'Standing by');
  assert.equal(result.detail, '2 contacts are scheduled for later.');
});

test('a contact with no name falls back to its number, never to "Unknown"', () => {
  const result = describeCampaignActivity({
    live: board([{ status: 'ringing', phone: '+919824540215' }]),
    campaignId: 'camp1',
    now: NOW,
  });
  assert.equal(result.headline, 'Ringing +919824540215…');
});

test('15 Oct: the board names who took a lead - "Connected" for them, the name for everyone else', () => {
  const rows = [
    {
      status: 'talking',
      contactName: 'Umar Ansari',
      agentExtension: '8706',
      agentName: 'Neel Sahani',
      reservedAgent: '8706@1788355756574.mycountrymobile.com',
    },
  ];
  const mine = describeCampaignActivity({ live: board(rows), campaignId: 'camp1', myExtension: '8706', now: NOW });
  assert.equal(mine.phase, 'talking');
  assert.equal(mine.headline, 'Connected — Umar Ansari');
  const other = describeCampaignActivity({ live: board(rows), campaignId: 'camp1', myExtension: '1000', now: NOW });
  assert.equal(other.headline, 'Umar Ansari is talking to Neel Sahani (ext 8706)');
  /* The switch named the browser leg, not the person: still this tab's call. */
  const byContact = describeCampaignActivity({
    live: board([{ status: 'talking', contactName: 'Umar Ansari', agentExtension: 'j9lg1t16mp' }]),
    campaignId: 'camp1',
    myExtension: '1000',
    mySipContact: 'sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws',
    now: NOW,
  });
  assert.equal(byContact.headline, 'Connected — Umar Ansari');
});

test('an answered lead dialled for one agent says so, instead of "looking for a free agent"', () => {
  const rows = [{ status: 'answered', contactName: 'Neel Sahani', reservedAgent: '8706@d', reservedAgentName: 'Neel Sahani' }];
  const other = describeCampaignActivity({ live: board(rows), campaignId: 'camp1', myExtension: '1000', now: NOW });
  assert.equal(other.detail, 'Dialled for Neel Sahani (ext 8706).');
  const mine = describeCampaignActivity({ live: board(rows), campaignId: 'camp1', myExtension: '8706', now: NOW });
  assert.equal(mine.detail, 'Dialled for you — putting you through.');
  const nobody = describeCampaignActivity({ live: board([{ status: 'answered', contactName: 'Imran' }]), campaignId: 'camp1', now: NOW });
  assert.equal(nobody.detail, 'Looking for a free agent.');
});
