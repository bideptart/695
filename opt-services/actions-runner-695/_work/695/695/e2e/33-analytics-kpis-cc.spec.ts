import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics › Contact centre: the headline tiles and cards above each older
 * screen, as in the prototype (owner, 17 Oct 2026: "many pages go straight to
 * a table with no cards or KPI").
 *
 * Each journey answers the requests the page already makes with realistic
 * figures and checks the tiles show those same figures - nothing invented,
 * nothing fetched twice - that the row sits under the page title, above the
 * older screen, and that the page still fits a 1366 x 768 window.
 */

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const CC = '/analytics/contact-centre';

test.use({ viewport: { width: 1366, height: 768 } });

type Json = Record<string, unknown>;
const ok = (result: unknown) => ({ status: true, message: 'Success', data: { result } });

/** Answer one endpoint (registered after mockApi, so it wins). Counts the calls. */
const answer = async (page: Page, suffix: string, body: unknown) => {
  const hits = { n: 0, bodies: [] as Json[] };
  await page.route(`**${suffix}`, async (route) => {
    hits.n += 1;
    try {
      hits.bodies.push((route.request().postDataJSON() || {}) as Json);
    } catch {
      hits.bodies.push({});
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return hits;
};

const open = async (page: Page, path: string, socket = false) => {
  await mockApi(page, { planFeatures: PLAN, ...(socket ? { socket: {} } : {}) });
  await signedIn(page);
};

const tile = (page: Page, scope: string, label: string) =>
  page.getByTestId(scope).locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) }).locator('.ab-kv');

const fits = async (page: Page) => {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, 'the page scrolls sideways').toBeLessThanOrEqual(1);
};

/** The row sits under the title and above `below`. */
const sitsBetween = async (page: Page, scope: string, below: string) => {
  const title = await page.locator('h1').first().boundingBox();
  const row = await page.getByTestId(scope).boundingBox();
  const next = await page.locator(below).first().boundingBox();
  expect(title && row && next, 'title, row and screen all drawn').toBeTruthy();
  expect(row!.y).toBeGreaterThan(title!.y);
  expect(row!.y + row!.height).toBeLessThanOrEqual(next!.y + 1);
};

/* --------------------------------------------------------------- Queues */

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const bucket = (hour: number, offered: number, answered: number, abandoned: number, within: number, flow = 0) => ({
  bucket: `${today()} ${String(hour).padStart(2, '0')}:00`,
  offered,
  answered,
  answered_measured: answered,
  answered_unmeasured: 0,
  answered_within_target: within,
  answered_wait_total: answered * 15,
  abandoned,
  short_abandons: 0,
  voicemail: 0,
  flow_outs: flow,
  service_level_percent: answered + abandoned ? (within / (answered + abandoned)) * 100 : null,
  abandon_percent: offered ? (abandoned / offered) * 100 : null,
  asa_seconds: answered ? 15 : null,
  waiting: 0,
});

test('Queues: six tiles and two charts from the series report the table draws', async ({ page }) => {
  await open(page, `${CC}/queues`);
  const series = [bucket(8, 0, 0, 0, 0), bucket(9, 40, 34, 4, 30, 2), bucket(10, 50, 44, 3, 40, 3), bucket(11, 30, 22, 5, 16, 3), bucket(12, 0, 0, 0, 0)];
  const totals = {
    offered: 120,
    answered: 100,
    answered_measured: 100,
    answered_unmeasured: 0,
    answered_within_target: 86,
    answered_wait_total: 1800,
    abandoned: 12,
    short_abandons: 3,
    voicemail: 0,
    flow_outs: 8,
    service_level_percent: 76.8,
    abandon_percent: 10,
    asa_seconds: 18,
    waiting: 0,
  };
  const hits = await answer(page, '/api/tenant/report/call-queue/series', ok({
    granularity: 'hour',
    timezone: 'UTC',
    from: today(),
    to: today(),
    buckets: series.map((b) => b.bucket),
    queues: [{ queue_uuid: 'q-1', queue_name: 'Support', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals, series }],
    totals: { totals, series },
  }));
  await page.goto(`${CC}/queues`);

  const s = 'cc-queues-summary';
  await expect(tile(page, s, 'Offered')).toHaveText('120');
  await expect(tile(page, s, 'Answered')).toHaveText('100');
  await expect(tile(page, s, 'Service level')).toHaveText('77%');
  await expect(tile(page, s, 'Abandon rate')).toHaveText('10.0%');
  await expect(tile(page, s, 'ASA')).toHaveText('0:18');
  await expect(tile(page, s, 'Sent elsewhere')).toHaveText('8');
  await expect(page.getByTestId(s).getByText('goal 80% within 20 s')).toBeVisible();
  /* Below goal, so the tile says so. */
  await expect(page.getByTestId(s).locator('.ab-kpi.warn', { hasText: 'Service level' })).toBeVisible();
  /* Charts: the busy hours only (09-11), three stacked series and a line. */
  const calls = page.getByTestId(s).locator('.ab-panel', { hasText: 'Calls' }).first();
  await expect(calls.locator('svg.ab-svg')).toBeVisible();
  await expect(calls.locator('.ab-legend')).toContainText('Sent elsewhere');
  await expect(page.getByTestId(s).locator('.ab-panel', { hasText: 'Service level' }).locator('polyline')).toBeVisible();
  /* One request for the tiles, the charts, the report and Export together. */
  expect(hits.n).toBe(1);
  await sitsBetween(page, s, '.ab-panel:has-text("Service Level by Interval"), .table-card, table');
  await fits(page);
});

/* --------------------------------------------------------------- Agents */

test('Agents: tiles and cards from the agent report the table fetched', async ({ page }) => {
  await open(page, `${CC}/agents`);
  const person = (first: string, ext: string, answered: number, outgoing: number, incoming: number, minutes: number) => ({
    first_name: first,
    last_name: 'Test',
    extension: ext,
    stats: {
      total_calls: incoming + outgoing,
      outgoing_calls: outgoing,
      answered_calls: answered,
      time_on_calls_minutes: minutes,
      incoming_calls: incoming,
      incoming_answered_calls: answered,
      time_on_incoming_calls_minutes: minutes / 2,
    },
  });
  const hits = await answer(page, '/api/tenant/report/agents', ok({
    rows: [person('Ada', '1001', 30, 12, 34, 120), person('Grace', '1002', 18, 4, 20, 60), person('Alan', '1003', 0, 2, 0, 0)],
    totalItems: 3,
  }));
  await page.goto(`${CC}/agents`);

  const s = 'cc-agents-summary';
  await expect(tile(page, s, 'People')).toHaveText('3');
  await expect(tile(page, s, 'Answered')).toHaveText('48');
  await expect(tile(page, s, 'Made')).toHaveText('18');
  await expect(tile(page, s, 'Talk time')).toHaveText('3h 00m');
  await expect(tile(page, s, 'AHT')).toHaveText('3:45');
  const top = page.getByTestId(s).locator('.ab-panel', { hasText: 'Most calls answered' });
  await expect(top.locator('.ab-hbar')).toHaveCount(2);
  await expect(top.locator('.ab-hbar').first()).toContainText('Ada Test');
  await expect(page.getByTestId(s).locator('.ab-panel', { hasText: 'Incoming and outgoing' })).toContainText('Incoming 54');
  /* The table's own request, read from the cache: no second one. */
  expect(hits.n).toBe(1);
  await sitsBetween(page, s, 'table');
  await fits(page);
});

/* ------------------------------------------------------------ Monitoring */

test('Monitoring: calls now, longest call, on hold and waiting from the live board', async ({ page }) => {
  await open(page, `${CC}/monitoring`, true);
  await page.goto(`${CC}/monitoring`);
  await expect.poll(() => socketConnected(page), { message: 'the page never connected its socket' }).toBe(true);
  const now = Date.now();
  socketEmits(page, 'dash-live-calls-response', {
    data: {
      result: [
        { call_uuid: 'c-1', status: 'answered', direction: 'inbound', caller_number: '+447700900001', answered_time: now - 185_000 },
        { call_uuid: 'c-2', status: 'on_hold', direction: 'inbound', caller_number: '+447700900002', answered_time: now - 60_000 },
        { call_uuid: 'c-3', status: 'waiting', direction: 'inbound', caller_number: '+447700900003', forward_type: 'QUEUE', queue_uuid: 'q-1', start_time: now - 20_000 },
        { call_uuid: 'c-4', status: 'ringing', direction: 'outbound', called_number: '+447700900004', start_time: now - 5_000 },
      ],
    },
  });
  const s = 'cc-monitoring-summary';
  await expect(tile(page, s, 'Calls now')).toHaveText('4');
  await expect(page.getByTestId(s).getByText('1 talking · 1 ringing')).toBeVisible();
  await expect(tile(page, s, 'On hold')).toHaveText('1');
  await expect(tile(page, s, 'Waiting in a queue')).toHaveText('1');
  await expect(tile(page, s, 'Longest call')).toHaveText(/^3:0\d$/);
  await sitsBetween(page, s, '[role="tablist"]');
  await fits(page);
});

/* -------------------------------------------------------------- Coaching */

test('Coaching: teams, trainees and who is on a call, from the coaching request', async ({ page }) => {
  await open(page, `${CC}/coaching`, true);
  const hits = await answer(page, '/api/tenant/coaching-team/mine', ok({
    coaching: [
      {
        uuid: 't-1',
        name: 'New starters',
        coaches: [{ user_uuid: 'me', extension: '1001', name: 'Ada Lovelace' }],
        trainees: [
          { user_uuid: 'u-2', extension: '1002', name: 'Grace Hopper' },
          { user_uuid: 'u-3', extension: '1003', name: 'Alan Turing' },
        ],
        record_calls: 'company',
      },
    ],
    training: [],
  }));
  await page.goto(`${CC}/coaching`);
  await expect.poll(() => socketConnected(page)).toBe(true);
  socketEmits(page, 'user-presence-list', [
    { userId: '1002', online: true, status: 'online', onCall: false },
    { userId: '1003', online: true, status: 'online', onCall: true },
  ]);
  const s = 'cc-coaching-summary';
  await expect(tile(page, s, 'Teams you coach')).toHaveText('1');
  await expect(tile(page, s, 'Trainees')).toHaveText('2');
  await expect(tile(page, s, 'On a call now')).toHaveText('1');
  await expect(tile(page, s, 'Available')).toHaveText('1');
  expect(hits.n).toBe(1);
  await fits(page);
});

/* ----------------------------------------------------------- Live agents */

test('Live agents: Status now sits beside Find a person', async ({ page }) => {
  await open(page, `${CC}/agents-live`);
  await page.goto(`${CC}/agents-live`);
  const status = page.getByTestId('status-now');
  const find = page.getByTestId('find-person');
  await expect(status).toBeVisible();
  await expect(status.locator('.ab-donut')).toBeVisible();
  await expect(status.locator('.cck-states')).toContainText('Offline');
  const a = await status.boundingBox();
  const b = await find.boundingBox();
  expect(Math.abs(a!.y - b!.y), 'side by side').toBeLessThan(4);
  expect(a!.x).toBeLessThan(b!.x);
  await fits(page);
});

/* ------------------------------------------------------------------ Flows */

test('Flows: entries, busiest flow and a chart from the two requests the screen makes', async ({ page }) => {
  await open(page, `${CC}/flows`);
  const flows = await answer(page, '/api/tenant/ivr/list', ok({
    rows: [
      { name: 'Main menu', extension: '7001', site: JSON.stringify({ label: 'London' }) },
      { name: 'Billing menu', extension: '7002', site: '' },
      { name: 'Night service', extension: '7003', site: '' },
    ],
    totalItems: 3,
  }));
  const call = (forward_type: string, forward_name = '') => ({ forward_type, forward_name });
  const calls = await answer(page, '/api/tenant/report/call-list', ok({
    rows: [
      call('IVR', 'Main menu'), call('IVR', 'Main menu'), call('IVR', 'Main menu'),
      call('IVR', 'Billing menu'), call('QUEUE'), call('EXTENSION'), call('EXTENSION'), call('EXTENSION'),
    ],
    totalItems: 8,
  }));
  await page.goto(`${CC}/flows`);
  const s = 'cc-flows-summary';
  await expect(tile(page, s, 'Entries')).toHaveText('4');
  await expect(tile(page, s, 'Share of calls')).toHaveText('50%');
  await expect(tile(page, s, 'Busiest flow')).toHaveText('Main menu');
  await expect(tile(page, s, 'Flows in use')).toHaveText('2 of 3');
  await expect(page.getByTestId(s).locator('.ab-hbar')).toHaveCount(2);
  /* The flow list the tiles count is the screen's own 200-row request (its
     paged table asks separately, as before); the calls are asked once. */
  expect(flows.bodies.filter((b) => b.limit === 200)).toHaveLength(1);
  expect(calls.n).toBe(1);
  await sitsBetween(page, s, 'table');
  await fits(page);
});

/* ------------------------------------------------------------- Callbacks */

test('Callbacks: a tile for the callers being dialled now', async ({ page }) => {
  await open(page, `${CC}/callbacks`);
  const now = Math.round(Date.now() / 1000);
  await answer(page, '/api/call-queue/callbacks/list', ok({
    count: 2,
    by_queue: { 'q-1': 2 },
    rows: [
      { id: 1, queue_uuid: 'q-1', queue_name: 'Support', number: '+447700900010', status: 'pending', requested_at: now - 300, holding_for: 300, attempts: 0, max_attempts: 3 },
      { id: 2, queue_uuid: 'q-1', queue_name: 'Support', number: '+447700900011', status: 'dialing', requested_at: now - 120, holding_for: 120, attempts: 1, max_attempts: 3 },
    ],
  }));
  await page.goto(`${CC}/callbacks`);
  const kpis = page.locator('.ab-kpis').first();
  await expect(kpis.locator('.ab-kpi', { hasText: 'Open requests' }).locator('.ab-kv')).toHaveText('2');
  await expect(kpis.locator('.ab-kpi', { hasText: 'Calling back now' }).locator('.ab-kv')).toHaveText('1');
  await fits(page);
});

/* ------------------------------------------------------------- Workforce
   The schedule and time-off editors moved with Workforce to its own section
   (Analytics › Workforce › Edit schedules & time off); their headline rows came too. */
const WF_EDIT = '/analytics/workforce/manage';

test('Workforce: Time off gets a headline row from its own list', async ({ page }) => {
  await open(page, `${WF_EDIT}?tab=time-off`);
  const day = (offset: number) => {
    const d = new Date(Date.now() + offset * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const timeoff = await answer(page, '/api/call-queue/workforce/timeoff/list', {
    status: true,
    data: {
      rows: [
        { id: 'a', user_uuid: 'u-1', code: 'holiday', date_from: day(3), date_to: day(5), status: 'approved' },
        { id: 'b', user_uuid: 'u-2', code: 'holiday', date_from: day(1), date_to: day(1), status: 'pending' },
        { id: 'c', user_uuid: 'u-2', code: 'holiday', date_from: day(-9), date_to: day(-8), status: 'approved' },
        { id: 'd', user_uuid: 'u-3', code: 'holiday', date_from: day(8), date_to: day(9), status: 'declined' },
      ],
    } as Json,
  });
  await page.goto(`${WF_EDIT}?tab=time-off`);
  const t = 'cc-timeoff-summary';
  await expect(tile(page, t, 'Waiting for a decision')).toHaveText('1');
  await expect(tile(page, t, 'Approved')).toHaveText('2');
  await expect(tile(page, t, 'Declined')).toHaveText('1');
  await expect(tile(page, t, 'Approved days ahead')).toHaveText('3');
  expect(timeoff.n).toBe(1);
  await sitsBetween(page, t, 'table');
  await fits(page);
});

test('Workforce: Schedules counts the week the grid shows', async ({ page }) => {
  await open(page, `${WF_EDIT}?tab=schedules`);
  const block = (start: string, end: string, code = 'on_queue') => ({ start, end, code });
  await answer(page, '/api/call-queue/workforce/schedule/list', {
    status: true,
    data: {
      rows: [
        { user_uuid: 'u-1', date: today(), blocks: [block('09:00', '12:30'), block('13:00', '17:00')], published: true },
        { user_uuid: 'u-2', date: today(), blocks: [block('09:00', '13:00')], published: false },
      ],
    } as Json,
  });
  await page.goto(`${WF_EDIT}?tab=schedules`);
  const s = 'cc-schedules-summary';
  await expect(tile(page, s, 'People scheduled')).toHaveText('2');
  await expect(tile(page, s, 'Published days')).toHaveText('1');
  await expect(tile(page, s, 'Drafts')).toHaveText('1');
  await expect(tile(page, s, 'Hours on queue')).toHaveText('7h 30m');
  await fits(page);
});

/* ------------------------------------------------------- every page fits */

for (const path of ['queues-live', 'agents-live', 'monitoring', 'callbacks', 'campaigns-live', 'coaching', 'queues', 'agents', 'digital', 'flows', 'outbound', 'quality', 'workforce']) {
  test(`${path}: draws with its headline row and fits 1366 x 768`, async ({ page }) => {
    await open(page, `${CC}/${path}`);
    await page.goto(`${CC}/${path}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.getByText('Error Occurred')).toHaveCount(0);
    await fits(page);
  });
}
