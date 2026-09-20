/* The honest state of a CRM integration.
 *
 * Every fixture below is a REAL row, read from `crm_tokens` and from the live
 * `CRMRepository.isConnected` aggregation on 104.194.8.181 (`reliablesite`) on
 * 20 September 2026. The two expired ones are the actual reason this module
 * exists: on that day the screen said "Connected" for both.
 *
 *   ZOHO     expiredAt 2026-09-19T01:10:01.796Z   is_connected true
 *   HUBSPOT  expiredAt 2026-09-19T10:54:52.141Z   is_connected true
 *   ODOO     expiredAt 2126-08-14T06:05:49.582Z   is_connected true
 *   ESPOCRM  expiredAt 2126-08-12T10:35:52.523Z   is_connected true
 *
 * All four belong to company a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5 and all four
 * carry lastSyncedAt: null.
 */

const {
  findIntegrationRow,
  integrationHealth,
  integrationsNeedingAttention,
  titleCase,
  EXPIRY_WARNING_DAYS,
} = require('./integration-health.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* -------------------------------------------------- the real rows from 181 */

/** What the server sends TODAY, unpatched. Four rows, no health fields at all. */
const liveUnpatched = [
  { is_connected: true, is_integrated: true, type: 'ZOHO' },
  { is_connected: true, is_integrated: true, type: 'HUBSPOT' },
  { is_connected: true, is_integrated: true, type: 'ESPOCRM' },
  { is_connected: true, is_integrated: true, type: 'ODOO' },
];

/** What the same four rows become once crm-integration-api carries the patch. */
const livePatched = [
  {
    is_connected: true,
    is_integrated: true,
    type: 'ZOHO',
    expires_at: '2026-09-19T01:10:01.796Z',
    last_synced_at: null,
    token_expired: true,
  },
  {
    is_connected: true,
    is_integrated: true,
    type: 'ODOO',
    expires_at: '2126-08-14T06:05:49.582Z',
    last_synced_at: null,
    token_expired: false,
  },
  {
    is_connected: true,
    is_integrated: true,
    type: 'ESPOCRM',
    expires_at: '2126-08-12T10:35:52.523Z',
    last_synced_at: null,
    token_expired: false,
  },
  {
    is_connected: true,
    is_integrated: true,
    type: 'HUBSPOT',
    expires_at: '2026-09-19T10:54:52.141Z',
    last_synced_at: null,
    token_expired: true,
  },
];

/** The default answer for a user with no tokens, also read from the live code. */
const liveEmpty = [
  { is_connected: false, is_integrated: false, type: 'HUBSPOT' },
  {
    is_connected: false,
    is_integrated: false,
    type: 'MONDAY',
    app_url: 'https://auth.monday.com/oauth2/authorize?client_id=x&response_type=install',
  },
];

/* 20 September 2026, the day the rows above were read. */
const now = new Date('2026-09-20T07:40:00.000Z');

/* ------------------------------------------------- the defect, and the fix */

is(
  'TODAY: an expired Zoho token reports connected and the screen cannot know better',
  integrationHealth(liveUnpatched[0], now).state,
  'unknown',
);

is(
  'TODAY: the badge still says Connected, because that is what the row says',
  integrationHealth(liveUnpatched[0], now).label,
  'Connected',
);

ok(
  'TODAY: the screen is told plainly that it cannot vouch for the link',
  integrationHealth(liveUnpatched[0], now).detail.includes('cannot say whether it still works'),
);

is(
  'PATCHED: the same Zoho row is expired',
  integrationHealth(livePatched[0], now).state,
  'expired',
);

is(
  'PATCHED: and asks to be reconnected',
  integrationHealth(livePatched[0], now).label,
  'Reconnect needed',
);

ok(
  'PATCHED: the sentence names the real date the link died',
  integrationHealth(livePatched[0], now).detail.includes('19 September 2026'),
);

is(
  'PATCHED: HubSpot, expired 9 hours after Zoho, is expired too',
  integrationHealth(livePatched[3], now).state,
  'expired',
);

is(
  "PATCHED: Odoo's hundred-year expiry is simply healthy, with no special case",
  integrationHealth(livePatched[1], now).state,
  'healthy',
);

is('PATCHED: EspoCRM likewise', integrationHealth(livePatched[2], now).state, 'healthy');

/* ------------------------------------ is_connected is passed through, never changed */

ok(
  'an expired integration still reports connected=true, exactly as the row said',
  integrationHealth(livePatched[0], now).connected === true,
);

ok(
  'nothing this module returns can change what the AI knowledge-base filter reads',
  livePatched.every((row) => integrationHealth(row, now).connected === row.is_connected),
);

/* --------------------------------------------- last_synced_at never decides */

ok(
  'all four live rows have last_synced_at null',
  livePatched.every((row) => row.last_synced_at === null),
);

is(
  'a null last_synced_at does NOT make a healthy integration look broken',
  integrationHealth(livePatched[1], now).state,
  'healthy',
);

is(
  'last_synced_at is still reported for a screen that wants to show it',
  integrationHealth({ ...livePatched[1], last_synced_at: '2026-09-18T09:00:00.000Z' }, now).lastSyncedAt.toISOString(),
  '2026-09-18T09:00:00.000Z',
);

is(
  'and a fresh sync does not change the state either',
  integrationHealth({ ...livePatched[0], last_synced_at: '2026-09-20T07:00:00.000Z' }, now).state,
  'expired',
);

/* ------------------------------------------------------------ the warning band */

const expiringIn = (days) => ({
  is_connected: true,
  is_integrated: true,
  type: 'HUBSPOT',
  expires_at: new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString(),
  last_synced_at: null,
  token_expired: false,
});

is('eight days out is still just healthy', integrationHealth(expiringIn(8), now).state, 'healthy');
is('seven days out starts the warning', integrationHealth(expiringIn(7), now).state, 'expiring');
is('the warning band is seven days', EXPIRY_WARNING_DAYS, 7);
is('one day out warns', integrationHealth(expiringIn(1), now).state, 'expiring');
ok('one day out says "1 day", not "1 days"', integrationHealth(expiringIn(1), now).detail.includes('in 1 day.'));
ok('three days out says "3 days"', integrationHealth(expiringIn(3), now).detail.includes('in 3 days.'));

/* A token expiring in four hours: still valid, so not expired, but "in 0 days"
   would read as broken English and "expires today" is what a person means. */
const inFourHours = {
  is_connected: true,
  is_integrated: true,
  type: 'ZOHO',
  expires_at: new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString(),
  token_expired: false,
};
is('four hours left is expiring, not expired', integrationHealth(inFourHours, now).state, 'expiring');
ok('and it says so in words a person uses', integrationHealth(inFourHours, now).detail.includes('expires today'));
ok('expiring does not demand a reconnect, because it still works', integrationHealth(inFourHours, now).needsReconnect === false);
ok('expired does demand one', integrationHealth(livePatched[0], now).needsReconnect === true);

/* The boundary: a token whose expiry is this very instant is gone, not expiring. */
const exactlyNow = { is_connected: true, is_integrated: true, type: 'ZOHO', expires_at: now.toISOString() };
is('expiry at this exact instant counts as expired', integrationHealth(exactlyNow, now).state, 'expired');

/* ------------------------------------------------------------- not connected */

is('a row with neither flag set is not connected', integrationHealth(liveEmpty[0], now).state, 'not-connected');
is('Monday with an install URL is still not connected', integrationHealth(liveEmpty[1], now).state, 'not-connected');
is('a missing row is not connected', integrationHealth(null, now).state, 'not-connected');
is('an undefined row is not connected', integrationHealth(undefined, now).state, 'not-connected');
is('a not-connected card says nothing extra', integrationHealth(liveEmpty[0], now).detail, '');

/* is_integrated true with is_connected false must NOT read as "no integration
   here" — it means a row exists whose token this server would not vouch for. */
is(
  'integrated-but-not-connected is a known integration, not an empty card',
  integrationHealth({ type: 'ZOHO', is_connected: false, is_integrated: true }, now).state,
  'unknown',
);

/* ------------------------------------------------------ token_expired alone */

is(
  'token_expired true is believed even when expires_at did not survive the wire',
  integrationHealth({ type: 'ZOHO', is_connected: true, is_integrated: true, token_expired: true }, now).state,
  'expired',
);

ok(
  'and the sentence still works without a date in it',
  integrationHealth({ type: 'ZOHO', is_connected: true, is_integrated: true, token_expired: true }, now).detail.includes(
    'has expired',
  ),
);

/* ----------------------------------------------------------- rubbish values */

is(
  'an unparseable expiry is unknown, not healthy',
  integrationHealth({ type: 'ZOHO', is_connected: true, expires_at: 'not a date' }, now).state,
  'unknown',
);

is(
  'an empty-string expiry is unknown, not the epoch',
  integrationHealth({ type: 'ZOHO', is_connected: true, expires_at: '' }, now).state,
  'unknown',
);

is(
  'a Date object works as well as an ISO string',
  integrationHealth({ type: 'ZOHO', is_connected: true, expires_at: new Date('2026-09-19T01:10:01.796Z') }, now).state,
  'expired',
);

is(
  'is_connected of the string "true" is not a boolean and is not trusted',
  integrationHealth({ type: 'ZOHO', is_connected: 'true' }, now).state,
  'not-connected',
);

/* --------------------------------------------------------------- row lookup */

is('the Odoo card finds the ODOO row', findIntegrationRow(livePatched, 'Odoo').type, 'ODOO');
is('the EspoCRM card finds the ESPOCRM row', findIntegrationRow(livePatched, 'EspoCRM').type, 'ESPOCRM');
is('a card with no row gets null', findIntegrationRow(livePatched, 'Salesforce'), null);
is('no rows at all gets null', findIntegrationRow([], 'Odoo'), null);
is('a null list gets null', findIntegrationRow(null, 'Odoo'), null);
is('a nameless card gets null', findIntegrationRow(livePatched, ''), null);

/* A row whose type is empty must never match every card — the bug that an
   `includes('')` predicate walks straight into. */
is(
  'a row with an empty type matches nothing',
  findIntegrationRow([{ type: '', is_connected: true }], 'Odoo'),
  null,
);

/* ------------------------------------------------------- the page-level list */

const attention = integrationsNeedingAttention(livePatched, now);
is('two of the four live integrations need attention', attention.length, 2);
is('both are expired', attention.map((a) => a.state), ['expired', 'expired']);
is('named, worst first, then alphabetically', attention.map((a) => a.type), ['HUBSPOT', 'ZOHO']);

is(
  'an unpatched server raises no alarm at all',
  integrationsNeedingAttention(liveUnpatched, now).length,
  0,
);

is('an empty registry raises nothing', integrationsNeedingAttention([], now).length, 0);
is('a null registry raises nothing', integrationsNeedingAttention(null, now).length, 0);

const mixed = integrationsNeedingAttention([...livePatched, expiringIn(2)], now);
is('an expiring one joins the list', mixed.length, 3);
is('and sorts after the expired ones', mixed[2].state, 'expiring');

/* ------------------------------------------------------------------ wording */

is('MS_TEAMS reads as Ms Teams', titleCase('MS_TEAMS'), 'Ms Teams');
is('HUBSPOT reads as Hubspot', titleCase('HUBSPOT'), 'Hubspot');
is('an empty type does not crash the sentence', titleCase(''), '');

console.log(`integration-health: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
