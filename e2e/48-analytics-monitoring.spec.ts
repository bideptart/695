import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics › Contact centre › Monitoring, rebuilt as the approved prototype
 * (Layout B v8): five tiles, a strip with each queue right now, and the tabs
 * Live report (the default), All calls, By queue, By agent, Just ended and Sessions.
 *
 * Every figure here comes from a mocked source the page really reads:
 *  - calls in progress: dash-live-calls-response rows in the call manager's
 *    tracked-call shape (call_uuid, b_leg_uuid, sip_call_id, caller_number,
 *    called_number, direction, forward_type/forward_value/forward_name,
 *    queue_uuid, campaign_uuid, context_path, current_context, did_number,
 *    contact_name, agent_extension, start_time, answered_time - esl-manager
 *    __buildTrackedCallPayload);
 *  - presence: user-presence-list; free agents per queue: the presence
 *    service's dash-live-queue-calls-response (uuid, name, available_count);
 *  - people: POST /api/user/list; groups: the departments list;
 *  - queues: POST /api/call-queue/list and the queue-involvement list;
 *    campaigns: POST /api/campaign/member-based;
 *  - calls that just ended: POST /api/tenant/report/calls/list (capability
 *    "calls-list"), in the contract's row shape (CONTRACT-calls-list.md);
 *  - Live report: the queue service-level series (POST
 *    /api/tenant/report/call-queue/series), the agent-day summary and breaks
 *    (POST /api/call-queue/agent-day/summary|breaks) and the duty list (POST
 *    /api/call-queue/agent/duty/list).
 */

const PLAN = (moves: Record<string, boolean>) => ({
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  monitoring_features: { IS_SHOW: true, action: moves },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
});
const NO_TAKEOVER = { listen: true, whisper: true, barge: true, intercept: false, hangup: false };
const EVERY_MOVE = { listen: true, whisper: true, barge: true, intercept: true, hangup: true };

type Json = Record<string, unknown>;
const ok = (result: unknown) => ({ status: true, message: 'Success', data: { result } });
const envelope = (result: unknown) => ({ success: true, data: { message: 'Success.', result } });
const answer = (page: Page, pattern: RegExp, body: unknown) =>
  page.route(pattern, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));

/* Every time is taken from when the test opens the page, so timers read the same in each test. */
let NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const person = (uuid: string, first: string, last: string, extension: string, role = 'AGENT') => ({
  uuid,
  first_name: first,
  last_name: last,
  email: `${first.toLowerCase()}@example.invalid`,
  role,
  role_data: { name: role },
  extension,
  user_info: { extension },
  state: 'ACTIVE',
});
const ROSTER = [
  person(ME_UUID, 'Ada', 'Lovelace', '1001', 'ACCOUNT_OWNER'),
  person(OTHER_UUID, 'Grace', 'Hopper', '1002'),
  person('u-3', 'Alan', 'Turing', '1003'),
  person('u-4', 'Katherine', 'Johnson', '1004'),
  person('u-5', 'Linus', 'Torvalds', '1005'),
  person('u-6', 'Mary', 'Jackson', '1006'),
];
const DEPARTMENTS = [
  {
    uuid: 'dep-sales',
    name: 'Sales',
    members: JSON.stringify([
      { label: 'Grace Hopper', value: '1002', user_uuid: OTHER_UUID },
      { label: 'Alan Turing', value: '1003', user_uuid: 'u-3' },
    ]),
  },
  { uuid: 'dep-support', name: 'Support team', members: JSON.stringify([{ label: 'Katherine Johnson', value: '1004', user_uuid: 'u-4' }]) },
];
const QUEUES = [
  {
    uuid: 'q-1',
    name: 'Support',
    members: JSON.stringify([
      { name: 'Grace Hopper', extension: '1002', user_uuid: OTHER_UUID },
      { name: 'Katherine Johnson', extension: '1004', user_uuid: 'u-4' },
      { name: 'Mary Jackson', extension: '1006', user_uuid: 'u-6' },
    ]),
    settings: { after_call: { service_level: { enabled: true, percent: 80, seconds: 20 } } },
  },
  { uuid: 'q-2', name: 'Billing', members: JSON.stringify([{ name: 'Linus Torvalds', extension: '1005', user_uuid: 'u-5' }]) },
];
const CAMPAIGNS = [
  {
    _id: 'camp-1',
    name: 'Renewals push',
    dialMethod: 'PROGRESSIVE',
    campaignStatus: 'PROCESSING',
    members: [{ name: 'Alan Turing', extension: '1003', user_uuid: 'u-3' }],
  },
];

const timeObj = { holiday_start_date: null, holiday_end_date: null };
const signIn = (minutesAgo: number) => ({ device_type: 'browser', browser_version: 'Chrome - 129', os_version: 'windows', joinTimestamp: ago(minutesAgo) });
const presenceNow = () => [
  { userId: '1001', onCall: false, online: true, status: 'online', timeObj, sessions: [signIn(25)] },
  { userId: '1002', onCall: true, online: true, status: 'online', timeObj, sessions: [signIn(190)] },
  { userId: '1003', onCall: true, online: true, status: 'online', timeObj, sessions: [signIn(125)] },
  { userId: '1004', onCall: false, online: true, status: 'online', timeObj, sessions: [signIn(50)] },
  { userId: '1005', onCall: false, online: false, status: 'online', timeObj, sessions: [] },
  { userId: '1006', onCall: false, online: true, status: 'online', timeObj, sessions: [signIn(70)] },
];

/* Grace is talking to a Support caller; one more caller waits in Support; Alan
   has a campaign callee on hold; Katherine's phone is ringing with a direct call. */
const boardNow = () => {
const TALKING = {
    call_uuid: 'c-a',
    b_leg_uuid: 'b-a',
    sip_call_id: 'sip-a',
    status: 'answered',
    direction: 'inbound',
    call_type: 'direct',
    caller_number: '+447700900123',
    called_number: '1002',
    agent_extension: '1002',
    contact_name: 'Priya Sharma',
    did_number: '+13155550100',
    forward_type: 'QUEUE',
    forward_value: 'q-1',
    forward_name: 'Support',
    queue_uuid: 'q-1',
    context_path: ['Main menu', 'Support'],
    current_context: 'Support',
    start_time: NOW - 250_000,
    answered_time: NOW - 185_000,
  };
  const WAITING = {
    call_uuid: 'c-b',
    status: 'waiting',
    direction: 'inbound',
    caller_number: '+447700900777',
    did_number: '+13155550100',
    forward_type: 'QUEUE',
    forward_value: 'q-1',
    forward_name: 'Support',
    queue_uuid: 'q-1',
    context_path: ['Main menu', 'Support'],
    start_time: NOW - 40_000,
  };
  const HELD = {
    call_uuid: 'c-c',
    b_leg_uuid: 'b-c',
    status: 'on_hold',
    direction: 'outbound',
    caller_number: '1003',
    called_number: '+447700900555',
    agent_extension: '1003',
    contact_name: 'Omar Haddad',
    forward_type: 'CAMPAIGN',
    campaign_uuid: 'camp-1',
    campaign_name: 'Renewals push',
    start_time: NOW - 90_000,
    answered_time: NOW - 60_000,
  };
  const RINGING = {
    call_uuid: 'c-d',
    status: 'ringing',
    direction: 'inbound',
    caller_number: '+447700900888',
    called_number: '1004',
    agent_extension: '1004',
    did_number: '+13155550199',
    start_time: NOW - 5_000,
  };
  return [TALKING, WAITING, HELD, RINGING] as Json[];
};


/* Calls/list rows (contract shape), newest start first. */
const ended = (i: number, endMin: number, extra: Json) => ({
  id: `sip-e${i}`,
  sipcall_id: `sip-e${i}`,
  start: ago(endMin + 4),
  end: ago(endMin),
  direction: 'in',
  outcome: 'answered',
  from: { number: `+44770090100${i}`, name: `Caller ${i}`, extension: null },
  to: { number: '+13155550100', name: 'Main line', extension: '1002' },
  did: '+13155550100',
  route: null,
  agent: { extension: null, name: null },
  talk_seconds: 0,
  wait_seconds: null,
  mos: null,
  charge: null,
  has_recording: false,
  legs: 1,
  ...extra,
});
const endedNow = () => [
  ended(1, 3, { route: { type: 'QUEUE', id: 'q-1', name: 'Support' }, agent: { extension: '1002', name: 'Grace Hopper' }, talk_seconds: 143, wait_seconds: 46, has_recording: true }),
  ended(2, 12, { outcome: 'missed', from: { number: '+447700901002', name: null, extension: null } }),
  ended(3, 45, { outcome: 'abandoned', route: { type: 'QUEUE', id: 'q-1', name: 'Support' }, wait_seconds: 26 }),
  ended(4, 50, {
    direction: 'out',
    from: { number: '+13155550100', name: 'Alan Turing', extension: '1003' },
    to: { number: '+447700901004', name: 'Omar Haddad', extension: null },
    agent: { extension: '1003', name: 'Alan Turing' },
    talk_seconds: 189,
  }),
  ended(5, 80, { agent: { extension: '1004', name: 'Katherine Johnson' }, talk_seconds: 60 }),
];

const listBodies: Json[] = [];
const agentBodies: Json[] = [];
/* Today's figures per extension, as POST /api/tenant/report/agents answers (tenant-api reportAgents). */
const day = (extension: string, total: number, incoming: number, incomingAnswered: number, outgoing: number, answered: number, talk: number) => ({
  extension,
  total_calls: total,
  incoming_calls: incoming,
  incoming_answered_calls: incomingAnswered,
  outgoing_calls: outgoing,
  answered_calls: answered,
  time_on_calls_raw: talk,
  time_on_calls_minutes: Math.floor(talk / 60),
  time_on_calls_seconds: talk % 60,
});
const AGENT_DAY = [day('1001', 9, 6, 5, 3, 7, 1260), day('1002', 14, 12, 10, 2, 12, 2880), day('1003', 4, 0, 0, 4, 3, 300), day('1004', 3, 3, 0, 0, 0, 0)];

/* Live report. Today's queue figures, in the series report's shape: Support
   answered 28 of 38 judged calls within 20 s (74%, under its 80% goal) and lost
   4 of 40 (10%); Billing answered all 10 in time. */
let seriesStatus = 200;
const counts = (offered: number, answered: number, within: number, abandoned: number, short: number, voicemail: number, asa: number) => ({
  offered,
  answered,
  answered_measured: answered,
  answered_unmeasured: 0,
  answered_within_target: within,
  answered_wait_total: asa * answered,
  abandoned,
  short_abandons: short,
  voicemail,
  flow_outs: 0,
  service_level_percent: answered + abandoned ? (within / (answered + abandoned)) * 100 : null,
  abandon_percent: offered ? (abandoned / offered) * 100 : null,
  asa_seconds: answered ? asa : null,
  waiting: 0,
});
const hourOf = (back: number) => {
  const d = new Date(Date.now() - back * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:00`;
};
const seriesNow = () => {
  const support = counts(40, 34, 28, 4, 2, 2, 18);
  const billing = counts(10, 10, 10, 0, 0, 0, 6);
  const total = counts(50, 44, 38, 4, 2, 2, 672 / 44);
  /* Today's hours so far: everything landed in the current hour. */
  const series = [{ bucket: hourOf(0), ...total }];
  return {
    granularity: 'hour',
    timezone: 'UTC',
    from: hourOf(0).slice(0, 10),
    to: hourOf(0).slice(0, 10),
    buckets: series.map((b) => b.bucket),
    queues: [
      { queue_uuid: 'q-1', queue_name: 'Support', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: support, series: [{ bucket: hourOf(0), ...support }] },
      { queue_uuid: 'q-2', queue_name: 'Billing', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: billing, series: [{ bucket: hourOf(0), ...billing }] },
    ],
    totals: { totals: total, series },
  };
};
/* Agent time today (agent-day summary): Grace 4800 s talk + 600 s wrap-up over
   12 calls (AHT 7:30) and 3600 s free (occupancy 60%); Katherine 1800 + 300 over
   6 (5:50), 2100 free (50%); Mary all free, on a lunch break now. */
const work = (user_uuid: string, signed: number, talk: number, wrap: number, free: number, brk: number, calls: number) => ({
  user_uuid,
  date: hourOf(0).slice(0, 10),
  signed_in_s: signed,
  on_duty_s: talk + wrap + free,
  on_call_s: talk,
  wrapup_s: wrap,
  free_s: free,
  break_s: brk,
  missed_s: 0,
  connected_calls: calls,
  occupancy_pct: talk + wrap + free ? ((talk + wrap) / (talk + wrap + free)) * 100 : null,
});
const WORK_DAY = [work(OTHER_UUID, 10800, 4800, 600, 3600, 1200, 12), work('u-4', 5400, 1800, 300, 2100, 600, 6), work('u-6', 3600, 0, 0, 1800, 900, 0)];
/* The queue duty list: Grace and Katherine on duty, Mary at lunch, Linus taken off after 3 unanswered calls. */
const duty = (user_uuid: string, extension: string, name: string, state: string, extra: Json = {}) => ({
  user_uuid,
  extension,
  name,
  duty: state,
  on_call: false,
  reason: '',
  reason_id: '',
  since: Math.floor((Date.now() - 3_600_000) / 1000),
  pending: null,
  no_answer_count: 0,
  max_no_answer: 3,
  missed_too_many: false,
  queues: 1,
  ...extra,
});
const dutyNow = () => [
  duty(OTHER_UUID, '1002', 'Grace Hopper', 'on_duty'),
  duty('u-4', '1004', 'Katherine Johnson', 'on_duty'),
  duty('u-6', '1006', 'Mary Jackson', 'on_break', { reason: 'Lunch', reason_id: 'r-lunch', since: Math.floor((Date.now() - 40 * 60_000) / 1000) }),
  duty('u-5', '1005', 'Linus Torvalds', 'off_duty', { no_answer_count: 3, missed_too_many: true }),
];
const breaksNow = () => [
  { user_uuid: 'u-6', name: 'Mary Jackson', reason: 'Lunch', reason_id: 'r-lunch', source: 'agent', started: Date.now() - 40 * 60_000, ended: null, seconds: 2400, allowance_minutes: 30, over_by_s: 600 },
];

const open = async (
  page: Page,
  path: string,
  { theme, moves = NO_TAKEOVER, board, caps, extra }: { theme?: 'light' | 'dark'; moves?: Record<string, boolean>; board?: Json[]; caps?: Record<string, boolean>; extra?: (page: Page) => Promise<void> } = {},
) => {
  listBodies.length = 0;
  agentBodies.length = 0;
  seriesStatus = 200;
  NOW = Date.now();
  const ENDED = endedNow();
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: PLAN(moves), socket: {} });
  await answer(page, /\/api\/user\/list$/, ok({ rows: ROSTER, totalItems: ROSTER.length, totalPages: 1, page: 1, limit: 500 }));
  await answer(page, /\/api\/tenant\/department\/role-based-list/, ok(DEPARTMENTS));
  await answer(page, /\/api\/call-queue\/list$/, ok({ rows: QUEUES, totalItems: QUEUES.length }));
  await answer(page, /\/api\/call-queue\/queue-involvement/, ok([]));
  await answer(page, /\/api\/campaign\/member-based/, ok({ rows: CAMPAIGNS, count: 1 }));
  await answer(page, /\/api\/analytics\/capabilities/, envelope({ 'calls-list': true, 'calls-summary': true, ...(caps || {}) }));
  await page.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
    const body = (route.request().postDataJSON() || {}) as Json;
    listBodies.push(body);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(envelope({ page: body.page, limit: body.limit, total: ENDED.length, totals: { calls: 5, in: 4, out: 1, internal: 0 }, rows: body.page === 1 ? ENDED : [] })),
    });
  });
  await page.route(/\/api\/tenant\/report\/agents$/, (route) => {
    agentBodies.push((route.request().postDataJSON() || {}) as Json);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(envelope({ rows: AGENT_DAY })) });
  });
  await page.route(/\/api\/tenant\/report\/history\//, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(envelope({ rows: [], totalItems: 0 })) }),
  );
  await page.route(/\/api\/tenant\/report\/call-queue\/series$/, (route) =>
    seriesStatus === 200
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(envelope(seriesNow())) })
      : route.fulfill({ status: seriesStatus, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Not found' }) }),
  );
  await page.route(/\/api\/call-queue\/agent-day\/summary$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { rows: WORK_DAY, now: Date.now(), truncated: false } }) }),
  );
  await page.route(/\/api\/call-queue\/agent-day\/breaks$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { rows: breaksNow(), truncated: false } }) }),
  );
  await page.route(/\/api\/call-queue\/agent\/duty\/list$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { rows: dutyNow() } }) }),
  );
  if (extra) await extra(page);
  if (theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, theme);
  await signedIn(page);
  await page.goto(path);
  await expect.poll(() => socketConnected(page), { timeout: 15_000, message: 'the page never connected its socket' }).toBe(true);
  NOW = Date.now();
  socketEmits(page, 'user-presence-list', presenceNow());
  socketEmits(page, 'dash-live-queue-calls-response', { data: { result: [{ uuid: 'q-1', name: 'Support', available_count: 1 }] } });
  socketEmits(page, 'dash-live-calls-response', { data: { result: board ?? boardNow() } });
};

const tile = (page: Page, label: string) =>
  page.getByTestId('cc-monitoring-summary').locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
};

/** Neither the page nor any table scrolls sideways at 1366 wide. */
const fits = async (page: Page) => {
  const over = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    const pageOver = main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
    const tables = [...document.querySelectorAll('.ab-tw')].map((el) => el.scrollWidth - el.clientWidth);
    return Math.max(pageOver, document.documentElement.scrollWidth - window.innerWidth, ...tables, 0);
  });
  expect(over, 'nothing scrolls sideways at 1366 wide').toBeLessThanOrEqual(2);
};

const liveTable = (page: Page) => page.getByTestId('mon-live-table');
const liveRow = (page: Page, id: string) => liveTable(page).locator(`tr[data-call="${id}"]`);
const M = '/analytics/contact-centre/monitoring';
/* All calls; Monitoring opens on the Live report. */
const ALL = `${M}?tab=all`;

test('tiles and the queue strip: live board, presence feed and the calls that ended in the last hour', async ({ page }) => {
  await open(page, ALL);
  await expect(tile(page, 'Calls now').locator('.ab-kv')).toHaveText('4');
  await expect(tile(page, 'Calls now')).toContainText('1 talking · 1 ringing');
  await expect(tile(page, 'Longest call').locator('.ab-kv')).toHaveText(/^3:0\d$/);
  await expect(tile(page, 'On hold').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Waiting in a queue').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Waiting in a queue')).toContainText('2 calls through a queue');
  /* calls/list: today, newest first, counted over the last 60 minutes (4 of 5), 2 missed or abandoned. */
  await expect(tile(page, 'Ended, last hour').locator('.ab-kv')).toHaveText('4');
  await expect(tile(page, 'Ended, last hour')).toContainText('2 missed or abandoned');
  expect(listBodies[0]).toMatchObject({ sort: 'time_desc', direction: 'all', page: 1, limit: 100 });
  expect(String(listBodies[0].to)).toBe(new Date().toLocaleDateString('en-CA'));

  const strip = page.getByTestId('mon-queue-strip');
  const support = strip.locator('[data-queue="q-1"]');
  await expect(support).toContainText('Support');
  await expect(support).toContainText('80/20');
  await expect(support).toContainText(/Waiting\s*1/);
  await expect(support).toContainText(/On calls\s*1/);
  await expect(support).toContainText(/Free\s*1/);
  await expect(support).toContainText(/Longest\s*0:4\d/);
  /* Billing has no feed row: free counted from its member's presence (Linus is offline). */
  await expect(strip.locator('[data-queue="q-2"]')).toContainText(/Free\s*0/);
  await expect(page.locator('.ab-page')).not.toContainText(/sentiment/i);
  await fits(page);
  await shot(page, '48-monitor-all');
});

test('All calls: columns, route path, agent link, reasons, filters and the live side panel', async ({ page }) => {
  await open(page, ALL);
  const t = liveTable(page);
  await expect(t.locator('thead th')).toHaveText(['Caller', 'Direction', 'Route path', 'Agent', 'State', 'Duration', 'Wait', 'Actions']);
  await expect(t.locator('tbody tr')).toHaveCount(4);
  /* Held first, then talking, ringing, waiting. */
  await expect(t.locator('tbody tr').first()).toHaveAttribute('data-call', 'c-c');
  await expect(t.locator('tbody tr').last()).toHaveAttribute('data-call', 'c-b');

  const grace = liveRow(page, 'c-a');
  await expect(grace).toContainText('Priya Sharma');
  await expect(grace).toContainText('+447700900123');
  await expect(grace).toContainText('Inbound');
  await expect(grace).toContainText('Main menu › Support');
  await expect(grace).toContainText('Talking');
  await expect(grace.locator('td').nth(5)).toContainText(/3:0\d/);
  /* Wait: from the call's start to the answer, 65 s. */
  await expect(grace.locator('td').nth(6)).toHaveText('1:05');
  await expect(grace.getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}`);
  await expect(grace.getByRole('button', { name: /Listen to Grace Hopper's call/ })).toBeVisible();
  await expect(grace.getByRole('button', { name: /Whisper into/ })).toBeVisible();
  await expect(grace.getByRole('button', { name: /Barge into/ })).toBeVisible();

  const held = liveRow(page, 'c-c');
  await expect(held).toContainText('Omar Haddad');
  await expect(held).toContainText('Outbound');
  await expect(held).toContainText('On hold');
  await expect(held).toContainText('Campaign: Renewals push');
  await expect(held.locator('td').nth(6)).toHaveText('No queue');
  await expect(held).toContainText('Not offered while the call is on hold');

  await expect(liveRow(page, 'c-d')).toContainText('Offered once the call is answered');
  await expect(liveRow(page, 'c-b')).toContainText('Waiting for an agent');
  await expect(liveRow(page, 'c-b').locator('td').nth(5)).toContainText(/0:4\d/);
  await expect(page.locator('.ab-page')).not.toContainText('---');

  /* Filters. */
  const filter = (name: string) => page.getByRole('combobox', { name: `Filter by ${name}` });
  await filter('direction').selectOption('out');
  await expect(t.locator('tbody tr')).toHaveCount(1);
  await filter('direction').selectOption('all');
  await filter('state').selectOption('waiting');
  await expect(t.locator('tbody tr')).toHaveCount(1);
  await expect(t.locator('tbody tr')).toHaveAttribute('data-call', 'c-b');
  await filter('state').selectOption('all');
  await filter('queue').selectOption('q-1');
  await expect(t.locator('tbody tr')).toHaveCount(2);
  await filter('queue').selectOption('all');
  await filter('group').selectOption('dep-sales');
  await expect(t.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('searchbox', { name: 'Search live calls' }).fill('priya');
  await expect(t.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search live calls' }).fill('nobody here');
  await expect(page.getByText('No call matches these filters')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(t.locator('tbody tr')).toHaveCount(4);
  await fits(page);

  /* The side panel: route so far, legs, actions; then the call ends. */
  await grace.locator('td').first().click();
  const panel = page.getByTestId('mon-live-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Incoming call');
  await expect(panel.getByTestId('mon-live-route')).toContainText('+13155550100');
  await expect(panel.getByTestId('mon-live-route')).toContainText('Main menu');
  await expect(panel.getByTestId('mon-live-route')).toContainText('Answered by');
  await expect(panel.getByRole('button', { name: /Listen to Grace Hopper's call/ })).toBeVisible();
  await expect(panel.getByRole('link', { name: /Open Grace's reports/ })).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}`);
  await shot(page, '48-monitor-live-panel');
  socketEmits(page, 'callcenter.call-end', { call_uuid: 'c-a', b_leg_uuid: 'b-a', sip_call_id: 'sip-a' });
  await expect(panel.getByTestId('mon-live-ended')).toContainText('This call has ended');
  await expect(panel.getByRole('link', { name: "the call's details" })).toHaveAttribute('href', '/analytics/phone/calls?tab=calls&call=sip-a');
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(t.locator('tbody tr')).toHaveCount(3);

  /* An agent's name leads to their page. */
  await liveRow(page, 'c-c').getByRole('link', { name: 'Alan Turing' }).click();
  await expect(page).toHaveURL(/\/analytics\/people\/u-3$/);
});

test('plan without intercept and hang up: not offered on any tab', async ({ page }) => {
  await open(page, ALL);
  const grace = liveRow(page, 'c-a');
  await expect(grace.getByRole('button', { name: /Listen to/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Intercept/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Hang up/ })).toHaveCount(0);
  await page.getByRole('tab', { name: 'By queue' }).click();
  await expect(page.getByTestId('mon-members').locator('tr[data-member="1002"]').getByRole('button', { name: /Listen to/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Intercept/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Hang up/ })).toHaveCount(0);
  await page.getByRole('tab', { name: 'By agent' }).click();
  await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Cards' }).click();
  await expect(page.getByTestId('mon-agent-cards').getByRole('button', { name: /Listen to Grace/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Intercept/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Hang up/ })).toHaveCount(0);
});

test('plan with intercept and hang up: offered, each named for what it does, on every tab', async ({ page }) => {
  await open(page, ALL, { moves: EVERY_MOVE });
  const check = async (scope: ReturnType<Page['locator']>) => {
    await expect(scope.getByRole('button', { name: "Intercept Grace Hopper's call" })).toHaveAttribute('title', 'Intercept: take the call over');
    await expect(scope.getByRole('button', { name: "Hang up Grace Hopper's call" })).toHaveAttribute('title', 'Hang up the call');
    await expect(scope.getByRole('button', { name: "Whisper into Grace Hopper's call" })).toHaveAttribute('title', 'Whisper: only the agent hears you');
  };
  await check(liveRow(page, 'c-a'));
  await page.getByRole('tab', { name: 'By queue' }).click();
  await check(page.getByTestId('mon-members').locator('tr[data-member="1002"]'));
  await page.getByRole('tab', { name: 'By agent' }).click();
  await check(page.getByTestId('mon-agent-report').locator('[data-person="1002"]'));
  await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Cards' }).click();
  await check(page.getByTestId('mon-agent-cards').locator('[data-person="1002"]'));
});

test('By queue: strip opens the queue; waiting callers, calls in progress, members with presence; campaigns too', async ({ page }) => {
  await open(page, ALL);
  await page.getByTestId('mon-queue-strip').locator('[data-queue="q-1"]').click();
  await expect(page).toHaveURL(/tab=queues/);
  await expect(page).toHaveURL(/q=q-1/);
  await expect(page.getByRole('tab', { name: 'By queue' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('combobox', { name: 'Queue or campaign' })).toHaveValue('q-1');
  await expect(page.getByText('Goal 80% answered within 20 s')).toBeVisible();
  await expect(page.getByTestId('mon-waiting-table').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('mon-waiting-table')).toContainText('+447700900777');
  await expect(page.getByTestId('mon-queue-calls').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('mon-queue-calls')).toContainText('Priya Sharma');
  const members = page.getByTestId('mon-members');
  await expect(members.locator('tr[data-member="1002"]')).toContainText('On a call');
  await expect(members.locator('tr[data-member="1002"]')).toContainText('Priya Sharma');
  /* Katherine is ringing with a call outside this queue. */
  await expect(members.locator('tr[data-member="1004"]')).toContainText('Ringing');
  await expect(members.locator('tr[data-member="1004"]')).toContainText('On another call');
  await expect(members.locator('tr[data-member="1006"]')).toContainText('Available');
  await expect(members.getByRole('link', { name: 'Mary Jackson' })).toHaveAttribute('href', '/analytics/people/u-6');
  await fits(page);
  await shot(page, '48-monitor-by-queue');

  /* Billing is quiet: said once, members with presence only. */
  await page.getByRole('combobox', { name: 'Queue or campaign' }).selectOption('q-2');
  await expect(page.getByTestId('monitoring-idle')).toContainText('No calls in progress');
  await expect(page.getByTestId('mon-members').locator('thead th')).toHaveText(['Members', 'Status']);
  await expect(page.getByTestId('mon-members')).toContainText('Offline');

  /* The campaign: Alan's held call with its actions. */
  await page.getByRole('combobox', { name: 'Queue or campaign' }).selectOption('camp:camp-1');
  await expect(page.getByText('Progressive · Processing')).toBeVisible();
  await expect(page.getByTestId('mon-members').locator('tr[data-member="1003"]')).toContainText('Omar Haddad');
  await expect(page.getByTestId('mon-members').locator('tr[data-member="1003"]')).toContainText('Not offered while the call is on hold');

  /* The old address for the campaign monitor lands here too. */
  await page.goto(`${M}?tab=campaigns`);
  await expect(page.getByRole('combobox', { name: 'Queue or campaign' })).toHaveValue('camp:camp-1');
});

test('By agent cards: who is on what, presence for the rest, status chips, name to the person page', async ({ page }) => {
  await open(page, `${M}?tab=agents&view=cards`);
  const cards = page.getByTestId('mon-agent-cards');
  await expect(cards.locator('[data-person]')).toHaveCount(6);
  const grace = cards.locator('[data-person="1002"]');
  await expect(grace).toContainText('On a call');
  await expect(grace).toContainText(/With Priya Sharma · Support · 3:0\d/);
  await expect(grace.getByRole('button', { name: /Listen to Grace/ })).toBeVisible();
  await expect(cards.locator('[data-person="1003"]')).toContainText(/Calling Omar Haddad/);
  await expect(cards.locator('[data-person="1001"]')).toContainText(/Free · signed in 2[45]m ago/);
  await expect(cards.locator('[data-person="1005"]')).toContainText('Signed out');
  /* Busy people first. */
  await expect(cards.locator('[data-person]').first()).toHaveAttribute('data-person', '1002');
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /Available/ }).click();
  await expect(cards.locator('[data-person]')).toHaveCount(2);
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /Everyone/ }).click();
  await fits(page);
  await shot(page, '48-monitor-by-agent');
  await grace.getByRole('link', { name: 'Grace Hopper' }).click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
});

test('By agent: the live agent report - floor tiles, status, call in progress and today per person', async ({ page }) => {
  await open(page, `${M}?tab=agents`);
  const kpi = (label: string) => page.getByTestId('mon-agent-kpis').locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
  await expect(kpi('Signed in').locator('.ab-kv')).toHaveText('5 of 6');
  await expect(kpi('On a call').locator('.ab-kv')).toHaveText('3');
  await expect(kpi('Calls today').locator('.ab-kv')).toHaveText('30');
  await expect(kpi('Calls today')).toContainText('22 answered · 6 missed');
  await expect(kpi('Talk time today').locator('.ab-kv')).toHaveText('1h 14m');
  /* Only the people in scope are asked for, by extension, for today. */
  expect(agentBodies[0]?.extensions).toEqual(['1001', '1002', '1003', '1004', '1005', '1006']);
  expect((agentBodies[0]?.filter_date as Json)?.from).toBe(new Date().toLocaleDateString('en-CA'));

  const t = page.getByTestId('mon-agent-report');
  await expect(t.locator('thead th')).toHaveText(['Agent', 'Status ↑', 'Doing now', 'Calls', 'Answered', 'Missed', 'Out', 'Talk', 'Avg', 'Actions']);
  await expect(t.locator('tbody tr')).toHaveCount(6);
  const grace = t.locator('tr[data-person="1002"]');
  await expect(grace).toContainText('On a call');
  await expect(grace).toContainText('Priya Sharma');
  await expect(grace).toContainText('Support');
  await expect(grace.locator('td.n')).toHaveText(['14', '12', '2', '2', '48m 00s', '4:00']);
  await expect(grace.getByRole('button', { name: /Listen to Grace/ })).toBeVisible();
  await expect(t.locator('tr[data-person="1001"]')).toContainText(/Available\s*signed in 2[45]m ago/);
  await expect(t.locator('tr[data-person="1001"]')).toContainText('Not on a call');
  await expect(t.locator('tr[data-person="1005"]')).toContainText('Signed out');
  /* Busy people first; a header sorts, biggest first. */
  await expect(t.locator('tbody tr').first()).toHaveAttribute('data-person', '1002');
  await t.getByRole('button', { name: 'Sort by Calls' }).click();
  await expect(t.locator('tbody tr').nth(1)).toHaveAttribute('data-person', '1001');
  await t.getByRole('button', { name: 'Sort by Missed' }).click();
  await expect(t.locator('tbody tr').first()).toHaveAttribute('data-person', '1004');
  /* The queue filter keeps a queue's members; the search finds a name. */
  await page.getByRole('combobox', { name: 'Show the members of a queue' }).selectOption('q-1');
  await expect(kpi('Signed in').locator('.ab-kv')).toHaveText('3 of 3');
  await expect(t.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('combobox', { name: 'Show the members of a queue' }).selectOption('all');
  await page.getByRole('searchbox', { name: 'Find a person by name or extension' }).fill('grace');
  await expect(t.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Find a person by name or extension' }).fill('');
  await expect(page.getByTestId('mon-agent-updated')).toContainText("today's figures at");
  /* Export gives a CSV of the rows shown. */
  const dl = page.waitForEvent('download');
  await page.locator('.mon-agright').getByRole('button', { name: 'Export' }).click();
  expect((await dl).suggestedFilename()).toMatch(/^agent-live-report-.*\.csv$/);
  await fits(page);
  await shot(page, '48-monitor-agent-report');
});

test('By agent: when today\'s report fails, status stays live and the tiles say so', async ({ page }) => {
  await open(page, `${M}?tab=agents`, {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/agents$/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    },
  });
  await expect(page.getByTestId('mon-agent-updated')).toContainText("Today's figures could not be loaded");
  await expect(page.getByTestId('mon-agent-kpis')).toContainText('Not available');
  await expect(page.getByTestId('mon-agent-report').locator('tr[data-person="1002"]')).toContainText('On a call');
});

test('Just ended: 30 and 60 minute windows from calls/list, a row opens the call details', async ({ page }) => {
  await open(page, `${M}?tab=ended`);
  const table = page.getByTestId('mon-ended-table');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: /Just ended/ })).toContainText('2');
  await expect(table.locator('thead th')).toHaveText(['Ended', 'Caller', 'Direction', 'Queue or route', 'Agent', 'Talk', 'Wait', 'Outcome', 'Recording']);
  const first = table.locator('tbody tr').first();
  await expect(first).toContainText('3 min ago');
  await expect(first).toContainText('Caller 1');
  await expect(first).toContainText('Support');
  await expect(first).toContainText('2:23');
  await expect(first).toContainText('0:46');
  await expect(first).toContainText('Answered');
  await expect(first).toContainText('Recorded');
  await expect(first.getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}`);
  await expect(table.locator('tbody tr').nth(1)).toContainText('Missed');

  await page.getByRole('group', { name: 'Ended within' }).getByRole('button', { name: /Last 60 min/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await expect(table).toContainText('Abandoned');
  await expect(table).toContainText('Omar Haddad');
  await fits(page);
  await shot(page, '48-monitor-just-ended');

  await first.locator('td').nth(1).click();
  await expect(page).toHaveURL(/call=sip-e1/);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Sessions: says 695 keeps no monitoring record; lists only this browser\'s own requests', async ({ page }) => {
  await open(page, ALL);
  await page.getByRole('tab', { name: 'Sessions' }).click();
  const note = page.getByTestId('mon-needs-backend');
  await expect(note).toContainText('Needs backend work');
  await expect(note).toContainText('695 keeps no record of monitoring');
  await expect(page.getByTestId('mon-my-requests')).toHaveCount(0);
  await shot(page, '48-monitor-sessions');

  await page.getByRole('tab', { name: /All calls/ }).click();
  await liveRow(page, 'c-a').getByRole('button', { name: /Listen to Grace Hopper's call/ }).click();
  await page.getByRole('tab', { name: 'Sessions' }).click();
  const mine = page.getByTestId('mon-my-requests');
  await expect(mine.locator('tbody tr')).toHaveCount(1);
  await expect(mine).toContainText('Listen');
  await expect(mine).toContainText('Grace Hopper');
  await expect(mine).toContainText('Priya Sharma');
  await expect(page.getByText('Only yours, from this browser')).toBeVisible();
});

test('Sessions with the server log ("monitor-sessions"): who monitored which agent, for how long, and no backend note', async ({ page }) => {
  const asked: Json[] = [];
  await open(page, `${M}?tab=sessions`, {
    caps: { 'monitor-sessions': true },
    extra: async (p) => {
      await p.route(/\/api\/call-queue\/monitor\/sessions/, (route) => {
        asked.push((route.request().postDataJSON() || {}) as Json);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            envelope({
              rows: [
                { id: 'ms-1', company_uuid: 'c', actor_uuid: ME_UUID, actor_name: 'Ada Lovelace', action: 'listen', call_id: 'c-a', target_agent_uuid: OTHER_UUID, queue_uuid: 'q-1', started_at: ago(20), ended_at: ago(17) },
                { id: 'ms-2', company_uuid: 'c', actor_uuid: ME_UUID, actor_name: 'Ada Lovelace', action: 'whisper', call_id: 'c-b', target_agent_uuid: 'u-3', queue_uuid: null, started_at: ago(5), ended_at: null },
              ],
              totals: { sessions: 2 },
            }),
          ),
        });
      });
    },
  });
  const table = page.getByTestId('mon-sessions');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr').first()).toContainText('Whisper');
  await expect(table.locator('tbody tr').first()).toContainText('Alan Turing');
  await expect(table.locator('tbody tr').first()).toContainText('Now');
  await expect(table.locator('tbody tr').nth(1)).toContainText('Grace Hopper');
  await expect(table.locator('tbody tr').nth(1)).toContainText('3:00');
  await expect(table.getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('mon-needs-backend')).toHaveCount(0);
  expect(asked[0]?.from, 'asked for today').toBeTruthy();
  await page.getByRole('button', { name: 'Last 7 days' }).click();
  await expect.poll(() => asked.length).toBeGreaterThan(1);
  await fits(page);
  await shot(page, '48-monitor-sessions-on');
});

const rtile = (page: Page, group: 'service' | 'people', label: string) =>
  page.getByTestId(`mon-report-${group}`).locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`) }) });

test('Live report (the default tab): service level, speed of answer, abandon rate, occupancy, handle time, alerts and the scorecard', async ({ page }) => {
  await open(page, M);
  await expect(page.getByRole('tab', { name: 'Live report' })).toHaveAttribute('aria-selected', 'true');
  const report = page.getByTestId('mon-report');
  await expect(report).toBeVisible();

  /* Queues today: 38 of 48 judged calls in goal = 79%; 4 of 50 abandoned = 8.0%; ASA 672 s over 44 answered = 0:15. */
  await expect(rtile(page, 'service', 'Service level').locator('.ab-kv')).toHaveText('79%');
  await expect(rtile(page, 'service', 'Service level')).toHaveClass(/warn/);
  await expect(rtile(page, 'service', 'Speed of answer').locator('.ab-kv')).toHaveText('0:15');
  await expect(rtile(page, 'service', 'Abandon rate').locator('.ab-kv')).toHaveText('8.0%');
  await expect(rtile(page, 'service', 'Abandon rate')).toContainText('4 hung up · 2 short, not counted');
  await expect(rtile(page, 'service', 'Offered today').locator('.ab-kv')).toHaveText('50');
  await expect(rtile(page, 'service', 'Offered today')).toContainText('44 answered · 2 sent on');
  await expect(rtile(page, 'service', 'Waiting now').locator('.ab-kv')).toHaveText('1');
  await expect(rtile(page, 'service', 'Longest wait now').locator('.ab-kv')).toHaveText(/^0:4\d$/);
  await expect(rtile(page, 'service', 'Longest wait now')).toHaveClass(/crit/);

  /* People today, over the 4 queue agents: talk 6600 s + wrap-up 900 s over 18 calls = 6:57; 7500 ÷ 15000 = 50%. */
  await expect(rtile(page, 'people', 'On duty now').locator('.ab-kv')).toHaveText('2');
  await expect(rtile(page, 'people', 'On duty now')).toContainText('2 on calls · 0 free');
  await expect(rtile(page, 'people', 'On break now').locator('.ab-kv')).toHaveText('1');
  await expect(rtile(page, 'people', 'On break now')).toContainText('Lunch');
  await expect(rtile(page, 'people', 'Occupancy today').locator('.ab-kv')).toHaveText('50%');
  await expect(rtile(page, 'people', 'Handle time (AHT)').locator('.ab-kv')).toHaveText('6:57');
  await expect(rtile(page, 'people', 'Handled today').locator('.ab-kv')).toHaveText('18');
  await expect(rtile(page, 'people', 'Handled today')).toContainText('1h 50m talk · 15m wrap-up');
  await expect(rtile(page, 'people', 'Missed today').locator('.ab-kv')).toHaveText('5');

  await shot(page, '48-monitor-live-report-top');

  /* Needs attention: the critical ones first. */
  const alerts = page.getByTestId('mon-report-alerts').locator('li');
  await expect(alerts).toHaveCount(5);
  await expect(alerts.nth(0)).toHaveAttribute('data-alert', 'wait-q-1');
  await expect(alerts.nth(0)).toContainText(/Support: a caller has waited 0:4\d/);
  await expect(alerts.nth(1)).toHaveAttribute('data-alert', 'stop-u-5');
  await expect(alerts.nth(1)).toContainText('Linus Torvalds was taken off the queues');
  await expect(page.locator('[data-alert="sl-q-1"]')).toContainText('Support: service level 74% today');
  await expect(page.locator('[data-alert="ab-q-1"]')).toContainText('Support: 10% of callers hung up waiting');
  await expect(page.locator('[data-alert="brk-u-6"]')).toContainText("Mary Jackson's lunch is 10 min over");

  /* Each queue: live and today. */
  const queues = page.getByTestId('mon-report-queues');
  const support = queues.locator('tr[data-queue="q-1"]');
  await expect(support).toContainText('Goal 80% within 20 s');
  await expect(support.locator('td').nth(1)).toHaveText('1');
  await expect(support.locator('td').nth(3)).toHaveText('1 free · 1 on');
  await expect(support.locator('td').nth(4)).toHaveText('40');
  await expect(support.locator('td').nth(5)).toHaveText('34');
  await expect(support.locator('td').nth(6)).toHaveText('4 · 10%');
  await expect(support.locator('td').nth(7)).toContainText('74% · Near goal');
  await expect(support.locator('td').nth(8)).toHaveText('0:18');
  await expect(queues.locator('tr[data-queue="q-2"] td').nth(7)).toContainText('100% · On goal');
  await expect(queues.locator('tfoot')).toContainText('All queues');

  /* The scorecard: queue agents by default, live state with duty and today's time. */
  const card = page.getByTestId('mon-report-agents');
  await expect(card.locator('tbody tr')).toHaveCount(4);
  const grace = card.locator('tr[data-person="1002"]');
  await expect(grace.locator('td').nth(1)).toContainText('On a call');
  await expect(grace.locator('td').nth(2)).toHaveText('12');
  await expect(grace.locator('td').nth(3)).toHaveText('7:30');
  await expect(grace.locator('td').nth(4)).toHaveText('1h 20m');
  await expect(grace.locator('td').nth(5)).toHaveText('10m');
  await expect(grace.locator('td').nth(6)).toHaveText('60%');
  await expect(grace.locator('td').nth(7)).toHaveText('20m');
  await expect(grace.locator('td').nth(8)).toHaveText('3h 00m');
  await expect(grace.locator('td').nth(9)).toHaveText('2');
  await expect(card.locator('tr[data-person="1006"] td').nth(1)).toContainText('Break · Lunch');
  await expect(card.locator('tr[data-person="1006"] td').nth(6)).toHaveText('0%');
  await expect(card.locator('tr[data-person="1004"] td').nth(9)).toHaveText('3');

  await card.getByRole('button', { name: 'Sort by AHT' }).click();
  await expect(card.locator('tbody tr').first()).toHaveAttribute('data-person', '1002');
  await page.getByRole('combobox', { name: 'Who to show' }).selectOption('all');
  await expect(card.locator('tbody tr')).toHaveCount(6);
  await page.getByRole('searchbox', { name: 'Find an agent by name or extension' }).fill('kath');
  await expect(card.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Find an agent by name or extension' }).fill('');

  const download = page.waitForEvent('download');
  await page.getByTestId('mon-report').getByRole('button', { name: 'Export' }).click();
  expect((await download).suggestedFilename()).toMatch(/^agent-scorecard-.*\.csv$/);

  await expect(page.getByTestId('mon-report-defs')).toContainText('How these figures are worked out');
  await fits(page);
  await shot(page, '48-monitor-live-report');
});

test('Live report: when the queue report does not answer, it says so and the live parts keep working', async ({ page }) => {
  await open(page, M, {
    extra: async () => {
      seriesStatus = 404;
    },
  });
  await expect(rtile(page, 'service', 'Service level').locator('.ab-kv')).toHaveText('Not available');
  await expect(rtile(page, 'service', 'Service level')).toContainText('the queue report did not answer');
  await expect(rtile(page, 'service', 'Waiting now').locator('.ab-kv')).toHaveText('1');
  await expect(page.getByTestId('mon-report')).toContainText("The queue report did not answer, so today's queue figures are not shown.");
  await expect(rtile(page, 'people', 'Occupancy today').locator('.ab-kv')).toHaveText('50%');
  await fits(page);
});

test('old address ?tab=all-calls opens All calls; no calls is one clear empty state', async ({ page }) => {
  await open(page, `${M}?tab=all-calls`, { board: [] });
  await expect(page.getByRole('tab', { name: /All calls/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('No calls in progress')).toBeVisible();
  await expect(tile(page, 'Calls now').locator('.ab-kv')).toHaveText('0');
  await fits(page);
});

test('dark mode at 1366 x 768: every tab fits without sideways scroll', async ({ page }) => {
  await open(page, ALL, { theme: 'dark', moves: EVERY_MOVE });
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(liveTable(page).locator('tbody tr')).toHaveCount(4);
  await fits(page);
  await shot(page, '48-monitor-dark-all');
  for (const name of ['Live report', 'By queue', 'By agent', 'Just ended', 'Sessions']) {
    await page.getByRole('tab', { name: new RegExp(`^${name}`) }).click();
    await fits(page);
  }
  await page.getByRole('tab', { name: 'By queue' }).click();
  await shot(page, '48-monitor-dark-queue');
});
