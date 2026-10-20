import { expect, test, type Page, type Request } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics › People (owner-approved prototype Layout B v8): the People list
 * and one person's report page, read only from the server's real routes:
 *
 *   POST /api/user/list                              the people in the viewer's scope
 *   GET  /api/tenant/department/role-based-list       groups
 *   socket user-presence-list / dash-live-calls-response   presence and calls now
 *   POST /api/call-queue/agent/duty/list              the queue duty list
 *   POST /api/call-queue/agent-day/summary|breaks|intervals   today and the range
 *   POST /api/call-queue/workforce/schedule/list|timeoff/list
 *   POST /api/tenant/report/calls/users               calls, missed, talk per person
 *   POST /api/tenant/report/calls/list                one person's calls (user_uuids)
 *   POST /api/call-queue/list, /api/tenant/report/call-queue/series
 *   POST /api/ai/quality/report, /api/v1/sms/logs, /api/video/report/meetings
 *   captain-api reports/copilot
 *
 * The answers have the shapes those services send, cut to the caller's reach
 * the way the server cuts them. Times are built around the moment the test
 * runs, in UTC.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  monitoring_features: { IS_SHOW: true, action: { listen: true, whisper: true, barge: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
  chat: { IS_SHOW: true, action: { view: true } },
};

type Role = 'ADMIN' | 'MANAGER' | 'AGENT';
const asRole = (role: Role) =>
  role === 'ADMIN'
    ? {}
    : {
        user_info: {
          uuid: ME_UUID,
          extension: '1001',
          first_name: 'Ada',
          last_name: 'Lovelace',
          email: 'ada@example.invalid',
          role,
          role_data: { name: role, permission: { plan_features: PLAN } },
        },
      };

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const ok = (result: unknown) => json({ success: true, status: true, message: 'Success', data: { message: 'Success', result } });

const ALAN = 'cccccccc-2222-0000-0000-000000000003';
const KATH = 'cccccccc-2222-0000-0000-000000000004';
const DOT = 'cccccccc-2222-0000-0000-000000000005';

const person = (uuid: string, first: string, last: string, extension: string, role: string, site: string) => ({
  uuid,
  first_name: first,
  last_name: last,
  email: `${first.toLowerCase()}@example.invalid`,
  role,
  role_data: { name: role },
  extension,
  user_info: { extension },
  site_uuid: `site-${site}`,
  site: { uuid: `site-${site}`, name: site },
  state: 'ACTIVE',
});
const EVERYONE = [
  person(ME_UUID, 'Ada', 'Lovelace', '1001', 'ADMIN', 'London'),
  person(OTHER_UUID, 'Grace', 'Hopper', '1002', 'AGENT', 'London'),
  person(ALAN, 'Alan', 'Turing', '1003', 'AGENT', 'New York'),
  person(KATH, 'Katherine', 'Johnson', '1004', 'AGENT', 'New York'),
  person(DOT, 'Dorothy', 'Vaughan', '1005', 'AGENT', 'London'),
];

const DEPARTMENTS = [
  { uuid: 'dep-sales', name: 'Sales', members: JSON.stringify([{ label: 'Grace Hopper', value: '1002', user_uuid: OTHER_UUID }, { label: 'Alan Turing', value: '1003', user_uuid: ALAN }]) },
  { uuid: 'dep-support', name: 'Support', members: JSON.stringify([{ label: 'Ada Lovelace', value: '1001', user_uuid: ME_UUID }, { label: 'Katherine Johnson', value: '1004', user_uuid: KATH }]) },
];

const BREAK_REASONS = {
  schema_version: 2,
  reasons: [
    { id: 'break', name: 'Break', category: 'break', limit_minutes: 15, max_per_day: null, built_in: true },
    { id: 'lunch', name: 'Lunch', category: 'meal', limit_minutes: 30, max_per_day: 1, built_in: true },
    { id: 'vacation', name: 'Vacation', category: 'time_off', limit_minutes: null, max_per_day: null, built_in: false },
  ],
};

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Everything the server would answer, built around the minute the test runs. */
const world = () => {
  const nowMs = Date.now();
  const now = new Date(nowMs);
  const today = now.toISOString().slice(0, 10);
  const dayStart = Date.parse(`${today}T00:00:00.000Z`);
  const m = now.getUTCHours() * 60 + now.getUTCMinutes();
  /* A time earlier today, never before midnight. */
  const ago = (minutes: number) => Math.max(dayStart + 60_000, nowMs - minutes * 60_000);
  const iso = (minutes: number) => new Date(ago(minutes)).toISOString();
  const s = Math.max(0, m - 120);
  const e = Math.min(1440, m + 120);
  const usersRows = [
    { user_uuid: OTHER_UUID, extension: '1002', in: 10, out: 2, internal: 0, missed: 1, voicemail: 0, talk_seconds: 3600, sms_sent: null, sms_received: null },
    { user_uuid: ALAN, extension: '1003', in: 5, out: 1, internal: 1, missed: 0, voicemail: 0, talk_seconds: 1500, sms_sent: null, sms_received: null },
    { user_uuid: KATH, extension: '1004', in: 2, out: 0, internal: 0, missed: 2, voicemail: 1, talk_seconds: 300, sms_sent: null, sms_received: null },
  ];
  const day = (uuid: string, extra: Record<string, unknown>) => ({
    user_uuid: uuid, name: '', extension: '', date: today,
    signed_in_s: 0, on_duty_s: 0, on_call_s: 0, wrapup_s: 0, free_s: 0, break_s: 0, missed_s: 0, connected_calls: 0,
    first_start: null, last_end: null, adherence: null, adherence_reason: 'needs schedules', exceptions: [],
    ...extra,
  });
  const summary = [
    day(OTHER_UUID, {
      signed_in_s: 14400, on_duty_s: 12000, on_call_s: 6000, wrapup_s: 600, free_s: 4000, break_s: 1200, connected_calls: 12,
      first_start: ago(240), last_end: nowMs, adherence: 92, adherence_reason: '', scheduled_s: 7200, in_adherence_s: 6624,
      scheduled_on_queue_s: 7200, worked_on_queue_s: 6900, conformance_pct: 95.8,
      exceptions: [{ start: hhmm(s + 10), end: hhmm(s + 19), expected: 'on_queue', actual: 'on_break', seconds: 540 }],
    }),
    day(ALAN, { signed_in_s: 7200, on_duty_s: 7000, on_call_s: 1500, wrapup_s: 300, free_s: 5000, break_s: 200, connected_calls: 6, first_start: ago(120), last_end: nowMs }),
  ];
  return {
    nowMs,
    today,
    dayStart,
    iso,
    usersRows,
    summary,
    schedules: [
      { user_uuid: OTHER_UUID, date: today, timezone: 'UTC', published: true, blocks: [{ start: hhmm(s), end: hhmm(e), code: 'on_queue' }] },
      { user_uuid: ALAN, date: today, timezone: 'UTC', published: true, blocks: [{ start: hhmm(s), end: hhmm(e), code: 'on_queue' }] },
    ],
    duty: [
      { user_uuid: OTHER_UUID, extension: '1002', name: 'Grace Hopper', duty: 'on_duty', on_call: true, reason: '', reason_id: '', since: Math.round(ago(90) / 1000), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 },
      { user_uuid: ALAN, extension: '1003', name: 'Alan Turing', duty: 'off_duty', on_call: false, reason: '', reason_id: '', since: Math.round(ago(30) / 1000), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 },
    ],
    breaks: [
      { user_uuid: OTHER_UUID, name: 'Grace Hopper', extension: '1002', reason: 'Lunch', reason_id: 'lunch', source: 'agent', started: ago(150), ended: ago(110), seconds: 2400, allowance_minutes: 30, over_by_s: 600 },
    ],
    intervals: [
      { user_uuid: OTHER_UUID, date: today, start: ago(210), end: ago(180), signed_in_s: 1800, on_duty_s: 1800, break_s: 0, on_call_s: 900, wrapup_s: 60 },
      { user_uuid: OTHER_UUID, date: today, start: ago(150), end: ago(120), signed_in_s: 1800, on_duty_s: 0, break_s: 1800, on_call_s: 0, wrapup_s: 0 },
    ],
    calls: [
      {
        id: 'call-a', sipcall_id: 'call-a', start: iso(20), end: iso(16), direction: 'in', outcome: 'answered',
        from: { number: '+447700900123', name: 'Priya Sharma', extension: null }, to: { number: '+13155550100', name: 'Support line', extension: '1002' },
        did: '+13155550100', route: { type: 'QUEUE', id: 'q-support', name: 'Support' }, agent: { extension: '1002', name: 'Grace Hopper' },
        talk_seconds: 240, wait_seconds: 12, mos: 4.3, charge: 0.02, has_recording: true, legs: 2,
      },
      {
        id: 'call-b', sipcall_id: 'call-b', start: iso(45), end: iso(43), direction: 'out', outcome: 'answered',
        from: { number: '+13155550100', name: 'Grace Hopper', extension: '1002' }, to: { number: '+15125550109', name: 'Lena Fox', extension: null },
        did: '+13155550100', route: null, agent: { extension: '1002', name: 'Grace Hopper' },
        talk_seconds: 95, wait_seconds: null, mos: 3.2, charge: 0.01, has_recording: false, legs: 1,
      },
      {
        id: 'call-c', sipcall_id: 'call-c', start: iso(70), end: iso(69), direction: 'in', outcome: 'missed',
        from: { number: '+447700900999', name: null, extension: null }, to: { number: '+13155550100', name: 'Support line', extension: null },
        did: '+13155550100', route: { type: 'QUEUE', id: 'q-support', name: 'Support' }, agent: { extension: null, name: null },
        talk_seconds: 0, wait_seconds: 40, mos: null, charge: null, has_recording: false, legs: 1,
      },
    ],
    timeOff: [
      { id: 'to-1', user_uuid: OTHER_UUID, code: 'vacation', date_from: today, date_to: today, note: 'Dentist', status: 'approved', decided_by: ME_UUID, decided_at: iso(600), decision_note: '', created_at: iso(900) },
    ],
  };
};

type Seen = { callsList: any[]; users: any[]; quality: number; intervals: any[] };

/** Signs in as a role, with every People route answered as the server would for that reach. */
const open = async (page: Page, role: Role, path: string, o: { theme?: 'dark'; roster?: any[] } = {}) => {
  const w = world();
  const seen: Seen = { callsList: [], users: [], quality: 0, intervals: [] };
  const roster = o.roster || (role === 'AGENT' ? EVERYONE.filter((p) => p.uuid === ME_UUID) : EVERYONE);
  const inScope = new Set(roster.map((p) => p.uuid));
  const mine = <T extends { user_uuid: string }>(list: T[]) => list.filter((r) => inScope.has(r.user_uuid));
  await mockApi(page, { planFeatures: PLAN, myRecord: asRole(role), socket: {} });
  await page.route(/\/api\/analytics\/capabilities/, (route) =>
    route.fulfill(ok({ 'calls-users': true, 'calls-list': true, 'calls-summary': true, 'meetings-report': true, 'queue-series': true })),
  );
  await page.route('**/api/user/list', (route) => route.fulfill(ok({ rows: roster, totalItems: roster.length, total: roster.length, totalPages: 1 })));
  await page.route(/\/api\/tenant\/department\/role-based-list/, (route) => route.fulfill(ok(DEPARTMENTS)));
  await page.route('**/api/site/list', (route) => route.fulfill(ok({ rows: [{ uuid: 'site-London', name: 'London', is_main: true, timezone: 'UTC' }], total: 1 })));
  await page.route('**/api/tenant/user/company-settings/get', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.section !== 'break_reasons') return route.fallback();
    return route.fulfill(json({ status: true, message: 'Success', data: { result: { section: 'break_reasons', settings: BREAK_REASONS, version: 3 } } }));
  });
  await page.route('**/api/call-queue/workforce/schedule/list', (route) => route.fulfill(json({ success: true, data: { rows: mine(w.schedules) } })));
  await page.route('**/api/call-queue/agent/duty/list', (route) => route.fulfill(json({ success: true, data: { rows: mine(w.duty) } })));
  await page.route('**/api/call-queue/agent-day/summary', (route) => {
    const b = route.request().postDataJSON() || {};
    const rows = b.date_from <= w.today && w.today <= b.date_to ? mine(w.summary) : [];
    return route.fulfill(json({ success: true, data: { rows, range: { date_from: b.date_from, date_to: b.date_to, timezone: 'UTC', days: 1 }, now: Date.now(), truncated: false } }));
  });
  await page.route('**/api/call-queue/agent-day/breaks', (route) => route.fulfill(json({ success: true, data: { rows: mine(w.breaks), truncated: false } })));
  await page.route('**/api/call-queue/agent-day/intervals', (route) => {
    const b = route.request().postDataJSON() || {};
    seen.intervals.push(b);
    const want = new Set<string>(b.user_uuids || []);
    return route.fulfill(json({ success: true, data: { rows: mine(w.intervals).filter((r) => !want.size || want.has(r.user_uuid)), truncated: false } }));
  });
  await page.route('**/api/call-queue/workforce/timeoff/list', (route) => route.fulfill(json({ success: true, data: { rows: mine(w.timeOff) } })));
  await page.route(/\/api\/tenant\/report\/calls\/users/, (route) => {
    seen.users.push(route.request().postDataJSON() || {});
    return route.fulfill(ok({ rows: mine(w.usersRows) }));
  });
  await page.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
    const b = route.request().postDataJSON() || {};
    seen.callsList.push(b);
    const forGrace = (b.user_uuids || []).includes(OTHER_UUID) && inScope.has(OTHER_UUID);
    const rows = forGrace ? w.calls : [];
    return route.fulfill(ok({ range: { from: b.from, to: b.to, tz: b.tz }, scope: { level: 'company' }, page: b.page, limit: b.limit, total: rows.length, totals: { calls: rows.length, in: 2, out: 1, internal: 0 }, rows }));
  });
  await page.route(/\/api\/call-queue\/list/, (route) =>
    route.fulfill(ok({ rows: [{ uuid: 'q-support', name: 'Support', members: JSON.stringify([{ user_uuid: OTHER_UUID, extension: '1002' }]) }], totalItems: 1 })),
  );
  await page.route(/\/api\/tenant\/report\/call-queue\/series/, (route) =>
    route.fulfill(ok({ granularity: 'day', timezone: 'UTC', from: w.today, to: w.today, buckets: [], totals: null, queues: [{ queue_uuid: 'q-support', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: { answered: 4, offered: 5 }, series: [] }] })),
  );
  await page.route(/\/api\/ai\/quality\/report/, (route) => {
    seen.quality += 1;
    return route.fulfill(
      ok({
        summary: { evaluated: 2 },
        rows: [
          { call_uuid: 'call-a', agent_uuid: OTHER_UUID, agent_name: 'Grace Hopper', occurred_at: w.iso(15), contact: 'Priya Sharma', issue_resolved: true, policy_adherence: true, escalation_needed: false, sentiment: 'positive', predicted_csat: 3.5, confidence: 0.8 },
          { call_uuid: 'call-z', agent_uuid: ALAN, agent_name: 'Alan Turing', occurred_at: w.iso(25), contact: 'Someone Else', issue_resolved: false, policy_adherence: false, escalation_needed: true, sentiment: 'negative', predicted_csat: 1, confidence: 0.6 },
        ],
      }),
    );
  });
  await page.route(/\/api\/v1\/sms\/logs/, (route) =>
    route.fulfill(
      ok({
        rows: [
          { _id: 's1', fromName: 'Grace Hopper', direction: 'outbound', createdAt: w.iso(30), dlrStatus: 'Delivered', messages: [{ from: '+13155550100', to: '+447700900123', metaData: { direction: 'outbound', timestamp: w.iso(30) } }] },
          { _id: 's2', fromName: 'Grace Hopper', direction: 'outbound', createdAt: w.iso(31), dlrStatus: 'Failed', messages: [{ from: '+13155550100', to: '+447700900124', metaData: { direction: 'outbound', timestamp: w.iso(31) } }] },
          { _id: 's3', fromName: 'Alan Turing', direction: 'outbound', createdAt: w.iso(32), dlrStatus: 'Delivered', messages: [{ from: '+13155550100', to: '+447700900125', metaData: { direction: 'outbound', timestamp: w.iso(32) } }] },
        ],
        totalItems: 3,
      }),
    ),
  );
  await page.route(/\/api\/video\/report\/meetings/, (route) =>
    route.fulfill(ok({ total: 4, minutes: 120, avg_participants: 3, recorded: 1, by_day: [], by_host: [{ user_uuid: OTHER_UUID, meetings: 3, minutes: 95, recorded: 1 }, { user_uuid: ALAN, meetings: 1, minutes: 25, recorded: 0 }] })),
  );
  await page.route(/\/captain-api\/api\/captain\/reports\/capabilities/, (route) => route.fulfill(json({ data: { 'captain-copilot': true, installed_at: '2026-10-17T03:44:13+00:00' } })));
  await page.route(/\/captain-api\/api\/captain\/reports\/copilot/, (route) =>
    route.fulfill(
      json({
        data: {
          requests: 9, succeeded: 8, failed: 1, by_action: [], by_day: [], cards: { shown: 6, up: 3, down: 0 },
          people: [
            { user_uuid: OTHER_UUID, requests: 7, ok: 6, failed: 1, by_action: { rewrite: 2, ask: 3, suggest_reply: 1 }, cards_shown: 6, cards_up: 3, cards_down: 0, last_at: w.iso(10) },
            { user_uuid: ALAN, requests: 2, ok: 2, failed: 0, by_action: { summary: 2 }, cards_shown: 0, cards_up: 0, cards_down: 0, last_at: w.iso(50) },
          ],
        },
      }),
    ),
  );
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, o.theme);
  await signedIn(page);
  await page.goto(path);
  await expect.poll(() => socketConnected(page), { timeout: 15_000, message: 'the page never connected its socket' }).toBe(true);
  socketEmits(page, 'user-presence-list', [
    { userId: '1001', onCall: false, online: true, status: 'online', timeObj: {}, sessions: [{ device_type: 'browser', joinTimestamp: w.iso(30) }] },
    { userId: '1002', onCall: true, online: true, status: 'online', timeObj: {}, sessions: [{ device_type: 'desktop', joinTimestamp: w.iso(240) }] },
    { userId: '1003', onCall: false, online: true, status: 'online', timeObj: {}, sessions: [{ device_type: 'browser', joinTimestamp: w.iso(120) }] },
    { userId: '1004', onCall: false, online: false, status: 'online', timeObj: {}, sessions: [] },
    { userId: '1005', onCall: false, online: false, status: 'online', timeObj: {}, sessions: [] },
  ]);
  socketEmits(page, 'dash-live-calls-response', {
    data: {
      result: [
        { call_uuid: 'live-1', b_leg_uuid: 'b-1', status: 'answered', direction: 'inbound', caller_number: '+447700900123', called_number: '1002', agent_extension: '1002', contact_name: 'Priya Sharma', answered_time: Date.now() - 185_000 },
      ],
    },
  });
  return { w, seen };
};

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
};

/** Neither the page nor a table scrolls sideways at 1366 wide. */
const fits = async (page: Page, what: string) => {
  await expect(page.getByText(/Something went wrong|Error Occurred/i)).toHaveCount(0);
  const over = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    const pageOver = main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
    const tables = [...document.querySelectorAll('.ab-main .ab-tw')].map((el) => el.scrollWidth - el.clientWidth);
    return Math.max(pageOver, ...tables, 0);
  });
  expect(over, `${what} has no sideways scroll at 1366×768`).toBeLessThanOrEqual(2);
};

const tile = (page: Page, label: string) => page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
const menu = (page: Page) => page.getByRole('complementary', { name: 'Analytics menu' });

test('admin: People lists everyone in scope with what they are doing now and today’s figures', async ({ page }) => {
  const { seen } = await open(page, 'ADMIN', '/analytics/people');
  await expect(menu(page).getByRole('link', { name: 'People', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  const table = page.getByTestId('people-table');
  await expect(table.locator('tbody tr')).toHaveCount(5);

  const grace = table.locator(`tr[data-person="${OTHER_UUID}"]`);
  await expect(grace).toContainText('Grace Hopper');
  await expect(grace).toContainText('Sales · London · Ext 1002');
  await expect(grace).toContainText('On a call');
  await expect(grace).toContainText('With Priya Sharma');
  await expect(grace).toContainText('On schedule');
  await expect(grace.locator('td').nth(3)).toContainText('12');
  await expect(grace.locator('td').nth(3)).toContainText('1h 00m talk');
  await expect(grace.locator('td').nth(4)).toHaveText('1');
  /* Handle time = (on call 6000 s + wrap-up 600 s) ÷ 12 connected calls; occupancy = 6600 ÷ (6600 + 4000). */
  await expect(grace.locator('td').nth(5)).toHaveText('9:10');
  await expect(grace.locator('td').nth(6)).toHaveText('62%');
  await expect(grace.locator('td').nth(7)).toHaveText('92%');

  const alan = table.locator(`tr[data-person="${ALAN}"]`);
  await expect(alan).toContainText('Available');
  await expect(alan).toContainText(/Off ·/);

  await expect(tile(page, 'People').locator('.ab-kv')).toHaveText('5');
  await expect(tile(page, 'On a call').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Out of adherence').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Missed today').locator('.ab-kv')).toHaveText('3');
  expect(seen.users.length, 'calls by person was asked for today').toBeGreaterThan(0);

  /* Filters: a group chip and the search. */
  await page.getByRole('group', { name: 'Group' }).getByRole('button', { name: /^Sales/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('group', { name: 'Group' }).getByRole('button', { name: /^Everyone/ }).click();
  await page.getByRole('searchbox', { name: 'Find a person' }).fill('kath');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Find a person' }).fill('');
  await fits(page, 'People');
  await shot(page, '01-people-admin');

  await grace.getByRole('link', { name: /Grace Hopper/ }).click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
  await expect(page.getByTestId('person-page')).toBeVisible();
});

test('admin: a person’s page renders every tab from real-shaped data, and Calls asks for that person only', async ({ page }) => {
  test.setTimeout(120_000);
  const { seen } = await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}`);
  const pp = page.getByTestId('person-page');
  await expect(pp.getByRole('heading', { name: 'Grace Hopper', level: 1 })).toBeVisible();
  const head = page.locator('.pp-head');
  await expect(head).toContainText('Ext 1002');
  await expect(head).toContainText('Group Sales');
  await expect(head).toContainText('Office London');
  await expect(head).toContainText('Queues Support');
  await expect(page.getByTestId('person-now')).toContainText('On a call');
  await expect(page.getByTestId('person-now').getByRole('button', { name: /Listen to Grace Hopper/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Message' })).toHaveAttribute('href', `/messenger?chatId=${OTHER_UUID}&chatType=chat`);

  /* Today. */
  const strip = page.getByTestId('person-today-strip');
  await expect(strip).toContainText('Calls12');
  await expect(strip).toContainText('Adherence today92%');
  await expect(strip).toContainText('Occupancy62%');
  const events = page.getByTestId('person-events');
  await expect(events).toContainText('Answered a call from Priya Sharma (Support) · 4:00');
  await expect(events).toContainText('Called Lena Fox · 1:35');
  await expect(events).toContainText('Missed a call from +447700900999 (Support)');
  await expect(events).toContainText('On break · Lunch (allowance 30 min)');
  await expect(page.getByTestId('person-doing-now')).toContainText('In adherence');
  expect(seen.intervals.some((b) => (b.user_uuids || []).includes(OTHER_UUID)), 'half-hour duty intervals asked for this person').toBe(true);
  expect(seen.callsList.every((b) => JSON.stringify(b.user_uuids) === JSON.stringify([OTHER_UUID])), 'every call list request is for this person').toBe(true);
  await fits(page, 'person › Today');
  await shot(page, '02-person-today');

  const tabs = page.getByRole('tablist');
  /* Calls: the All calls table, asked with user_uuids. */
  const before = seen.callsList.length;
  await tabs.getByRole('tab', { name: 'Calls' }).click();
  await expect(page).toHaveURL(/tab=calls/);
  const table = page.getByTestId('calls-table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect.poll(() => seen.callsList.slice(before).some((b) => b.direction === 'all' && b.limit === 25 && JSON.stringify(b.user_uuids) === JSON.stringify([OTHER_UUID]))).toBe(true);
  await expect(tile(page, 'Answered').locator('.ab-kv')).toHaveText('10');
  await expect(tile(page, 'Missed').locator('.ab-kv')).toHaveText('1');
  await fits(page, 'person › Calls');
  await shot(page, '03-person-calls');

  await tabs.getByRole('tab', { name: 'Performance' }).click();
  const cmp = page.getByTestId('person-compare');
  await expect(cmp.locator('tr', { hasText: 'Calls answered' })).toContainText('10');
  await expect(cmp.locator('tr', { hasText: 'Average handle time' })).toContainText('9:10');
  await fits(page, 'person › Performance');
  await shot(page, '04-person-performance');

  await tabs.getByRole('tab', { name: 'Queues' }).click();
  const q = page.getByTestId('person-queues');
  await expect(q.locator('tbody tr', { hasText: 'Support' })).toContainText('25%');
  await expect(tile(page, 'Queue calls answered').locator('.ab-kv')).toHaveText('1');
  await fits(page, 'person › Queues');

  await tabs.getByRole('tab', { name: 'Workforce' }).click();
  await expect(page.getByTestId('person-timeoff')).toContainText('Vacation');
  await expect(page.getByTestId('person-timeoff')).toContainText('Approved');
  await fits(page, 'person › Workforce');
  await shot(page, '05-person-workforce');

  await tabs.getByRole('tab', { name: 'Quality' }).click();
  const card = page.getByTestId('person-scorecard');
  await expect(card.locator('tbody tr')).toHaveCount(1);
  await expect(card).toContainText('Priya Sharma');
  await expect(card).not.toContainText('Someone Else');
  await expect(tile(page, 'Average MOS').locator('.ab-kv')).toHaveText('3.75');
  await fits(page, 'person › Quality');
  await shot(page, '06-person-quality');

  await tabs.getByRole('tab', { name: 'Messages' }).click();
  await expect(tile(page, 'SMS sent').locator('.ab-kv')).toHaveText('2');
  await expect(tile(page, 'SMS failed').locator('.ab-kv')).toHaveText('1');
  await expect(page.getByTestId('person-sms').locator('tbody tr')).toHaveCount(2);
  await expect(page.getByText('Needs backend work').first()).toBeVisible();
  await fits(page, 'person › Messages');

  await tabs.getByRole('tab', { name: 'Captain' }).click();
  await expect(tile(page, 'Copilot requests').locator('.ab-kv')).toHaveText('7');
  await expect(tile(page, 'Rewrites').locator('.ab-kv')).toHaveText('2');
  await fits(page, 'person › Captain');

  await tabs.getByRole('tab', { name: 'Meetings' }).click();
  await expect(tile(page, 'Hosted').locator('.ab-kv')).toHaveText('3');
  await fits(page, 'person › Meetings');
});

test('location admin: only their people are listed, and anyone else is outside their scope', async ({ page }) => {
  const scoped = EVERYONE.filter((p) => [ME_UUID, OTHER_UUID, DOT].includes(p.uuid));
  const { seen } = await open(page, 'MANAGER', '/analytics/people', { roster: scoped });
  await expect(page.getByTestId('people-table').locator('tbody tr')).toHaveCount(3);
  await expect(page.getByTestId('people-table')).not.toContainText('Katherine Johnson');
  await expect(tile(page, 'Missed today').locator('.ab-kv')).toHaveText('1');

  await page.goto(`/analytics/people/${KATH}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
  await expect(page.getByTestId('person-out-of-scope')).toContainText('This person is outside your scope');
  expect(seen.callsList.some((b) => (b.user_uuids || []).includes(KATH)), 'nothing is asked about a person out of scope').toBe(false);
  await shot(page, '07-person-out-of-scope');

  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Grace Hopper', level: 1 })).toBeVisible();
});

test('agent: the menu says My reports and opens only their own page', async ({ page }) => {
  await open(page, 'AGENT', '/analytics/people');
  await expect(menu(page).getByRole('link', { name: 'My reports' })).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'People', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'My reports', level: 1 })).toBeVisible();
  await expect(page.getByTestId('person-page')).toHaveAttribute('data-person', ME_UUID);
  await expect(page.getByRole('link', { name: 'Message' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Back to People/ })).toHaveCount(0);
  await fits(page, 'My reports');
  await shot(page, '08-agent-my-reports');

  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
});

test('names on Calls & presence and on Contact centre › Agents open the person’s page', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/live');
  const row = page.getByTestId('presence-table').first().locator('tr[data-person="1002"]');
  await row.getByRole('link', { name: /Grace Hopper/ }).click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
  await expect(page.getByRole('heading', { name: 'Grace Hopper', level: 1 })).toBeVisible();

  await page.goto('/analytics/contact-centre/agents-live');
  const link = page.getByRole('link', { name: 'Grace Hopper', exact: true }).first();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
});

test('dark mode: People and a person’s page draw on the dark tokens and fit at 1366×768', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people', { theme: 'dark' });
  await expect(page.getByTestId('people-table').locator('tbody tr')).toHaveCount(5);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.pp-tbl')!.closest('.ab-panel')!).backgroundColor);
  const [r, g, b] = (bg.match(/\d+/g) || ['255', '255', '255']).map(Number);
  expect(r + g + b, `the panel is dark (${bg})`).toBeLessThan(200);
  await fits(page, 'People (dark)');
  await shot(page, '09-people-dark');
  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-today-strip')).toContainText('Calls12');
  const head = await page.evaluate(() => getComputedStyle(document.querySelector('.pp-head')!).backgroundColor);
  const [hr, hg, hb] = (head.match(/\d+/g) || ['255', '255', '255']).map(Number);
  expect(hr + hg + hb, `the person card is dark (${head})`).toBeLessThan(200);
  await fits(page, 'person (dark)');
  await shot(page, '10-person-dark');
});
