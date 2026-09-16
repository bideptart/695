import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignPreflight } from './campaign-preflight';

/* Sunday 13 September 2026, 14:25 UTC - the moment the real campaign had been
   "Running" for half an hour with nothing dialled. */
const NOW = new Date('2026-09-13T14:25:00.000Z');

const openAllWeek = {
  value: Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [
      day,
      { open: true, start: '00:00', end: '23:59' },
    ]),
  ),
  holidays: [],
};

/* DILSE1234 as it actually stood: preview, open all weekend, 3 contacts due
   since 12:44, one person assigned to the queue and nobody joined. */
const dilse = {
  dialMethod: 'PREVIEW',
  timezone: 'Asia/Kolkata',
  settings: { operational_hours: openAllWeek },
};
const dilseBoard = {
  leads: { due: 3, pending: 3, total: 3 },
  agents: { total: 1, idle: 0, notJoined: 1 },
};

test('the real 13 Sep campaign is called out before it is started', () => {
  const result = campaignPreflight({ campaign: dilse, board: dilseBoard, now: NOW });
  assert.equal(result.tone, 'crit');
  assert.equal(result.confirmLabel, 'Start anyway');
  assert.match(result.headline, /Nobody has joined the campaign yet/);
  /* The contacts were never the problem, and the panel must not imply they were. */
  const contacts = result.checks.find((check) => check.key === 'contacts');
  assert.equal(contacts?.state, 'ok');
  assert.match(contacts?.text ?? '', /3 contacts are ready/);
});

test('preview always says the system will not dial, even when it is healthy', () => {
  const result = campaignPreflight({
    campaign: dilse,
    board: { leads: { due: 3 }, agents: { total: 2, idle: 2, notJoined: 0 } },
    now: NOW,
  });
  const mode = result.checks.find((check) => check.key === 'mode');
  assert.match(mode?.text ?? '', /will not dial/);
  /* Healthy preview is a warning, not a block: it is how preview works. */
  assert.equal(result.tone, 'warn');
  assert.equal(result.confirmLabel, 'Start campaign');
});

test('a progressive campaign with free agents and contacts is simply ready', () => {
  const result = campaignPreflight({
    campaign: { ...dilse, dialMethod: 'PROGRESSIVE' },
    board: { leads: { due: 12 }, agents: { total: 3, idle: 2, notJoined: 0 } },
    now: NOW,
  });
  assert.equal(result.tone, 'good');
  assert.equal(result.headline, 'The campaign will start dialling.');
  assert.equal(result.serverDials, true);
});

test('progressive with nobody free is a warning, not a block - it self-corrects', () => {
  const result = campaignPreflight({
    campaign: { ...dilse, dialMethod: 'PROGRESSIVE' },
    board: { leads: { due: 12 }, agents: { total: 3, idle: 0, notJoined: 0 } },
    now: NOW,
  });
  assert.equal(result.tone, 'warn');
  assert.match(result.headline, /No agent is free right now/);
});

test('a shut calling window blocks whatever else is true', () => {
  const result = campaignPreflight({
    campaign: {
      dialMethod: 'PROGRESSIVE',
      timezone: 'Asia/Kolkata',
      settings: {
        operational_hours: {
          value: { sunday: { open: false, start: '', end: '' } },
          holidays: [],
        },
      },
    },
    board: { leads: { due: 12 }, agents: { total: 3, idle: 3, notJoined: 0 } },
    now: NOW,
  });
  assert.equal(result.tone, 'crit');
  assert.match(result.headline, /Closed on Sundays/);
  assert.match(result.headline, /will not place a call/);
});

test('no contacts left is a block and says so', () => {
  const result = campaignPreflight({
    campaign: { ...dilse, dialMethod: 'PROGRESSIVE' },
    board: { leads: { due: 0, pending: 0 }, agents: { total: 2, idle: 2, notJoined: 0 } },
    now: NOW,
  });
  assert.match(result.headline, /no contact left to call/);
});

test('contacts all waiting on a retry time is a warning, not "none left"', () => {
  const result = campaignPreflight({
    campaign: { ...dilse, dialMethod: 'PROGRESSIVE' },
    board: { leads: { due: 0, pending: 4 }, agents: { total: 2, idle: 2, notJoined: 0 } },
    now: NOW,
  });
  assert.equal(result.tone, 'warn');
  assert.match(result.headline, /4 contacts are waiting for a retry time/);
});

test('with no board yet nothing is invented: counts read as not known', () => {
  const result = campaignPreflight({ campaign: dilse, board: null, now: NOW });
  const contacts = result.checks.find((check) => check.key === 'contacts');
  const agents = result.checks.find((check) => check.key === 'agents');
  assert.equal(contacts?.state, 'unknown');
  assert.equal(agents?.state, 'unknown');
  /* An unknown must never masquerade as a block. */
  assert.equal(result.tone, 'warn');
  assert.match(result.headline, /will not dial/);
});

test('nobody assigned at all is a block, separate from nobody joined', () => {
  const result = campaignPreflight({
    campaign: dilse,
    board: { leads: { due: 3 }, agents: { total: 0, idle: 0, notJoined: 0 } },
    now: NOW,
  });
  assert.match(result.headline, /Nobody is assigned to this campaign/);
});

test('an inbound line is never accused of not dialling', () => {
  const result = campaignPreflight({
    campaign: { ...dilse, dialMethod: 'INBOUND' },
    board: { leads: { due: 0, pending: 0 }, agents: { total: 2, idle: 2, notJoined: 0 } },
    now: NOW,
  });
  assert.equal(result.tone, 'good');
  assert.equal(result.headline, 'The line will be open to callers.');
});

test('one contact and one agent are counted in the singular', () => {
  const result = campaignPreflight({
    campaign: { ...dilse, dialMethod: 'PROGRESSIVE' },
    board: { leads: { due: 1 }, agents: { total: 1, idle: 1, notJoined: 0 } },
    now: NOW,
  });
  const contacts = result.checks.find((check) => check.key === 'contacts');
  const agents = result.checks.find((check) => check.key === 'agents');
  assert.match(contacts?.text ?? '', /1 contact is ready/);
  assert.match(agents?.text ?? '', /1 agent is free/);
});
