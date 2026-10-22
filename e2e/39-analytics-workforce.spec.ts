import { expect, test, type Page, type Request } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Workforce, the fourth product (owner-approved prototype Layout B
 * v7): Real-time adherence, Adherence & conformance, Occupancy & productive
 * time, Breaks & time away, Schedules, Coverage & staffing and Time off, each
 * read from the server's real routes:
 *
 *   POST /api/call-queue/workforce/schedule/list   agent_schedules rows
 *   POST /api/call-queue/agent/duty/list           the live queue duty list
 *   POST /api/call-queue/agent-day/summary         with the campaign analytics kit
 *   POST /api/call-queue/agent-day/breaks          every break with its allowance
 *   POST /api/call-queue/workforce/coverage        published-only, company zone
 *   POST /api/call-queue/workforce/timeoff/list    time_off_request rows
 *
 * The answers below have the shapes campaign-api sends (read from its build
 * and the analytics kit contract), cut to the caller's reach the way the server
 * cuts them: an agent gets only their own rows. Times are built around the
 * moment the test runs, in UTC (the browser and the company site are both put
 * in UTC), so "now" always falls inside the scheduled blocks.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

type Role = 'ADMIN' | 'MANAGER' | 'SUB-ADMIN' | 'AGENT';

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
          /* A location admin's reach is their own office (users.site_uuid). */
          ...(role === 'MANAGER' ? { site_uuid: 'site-1' } : {}),
        },
      };

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

const ALAN = 'cccccccc-1111-0000-0000-000000000003';
const KATH = 'cccccccc-1111-0000-0000-000000000004';
const DOT = 'cccccccc-1111-0000-0000-000000000005';
const NAMES: Record<string, string> = { [ME_UUID]: 'Ada Lovelace', [OTHER_UUID]: 'Grace Hopper', [ALAN]: 'Alan Turing', [KATH]: 'Katherine Johnson', [DOT]: 'Dorothy Vaughan' };

const BREAK_REASONS = {
  schema_version: 2,
  reasons: [
    { id: 'break', name: 'Break', category: 'break', limit_minutes: 15, max_per_day: null, built_in: true },
    { id: 'lunch', name: 'Lunch', category: 'meal', limit_minutes: 30, max_per_day: 1, built_in: true },
    { id: 'busy', name: 'Busy', category: 'off_queue_work', limit_minutes: null, max_per_day: null, built_in: true },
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
  const m = now.getUTCHours() * 60 + now.getUTCMinutes();
  const s = Math.max(0, m - 60);
  const e = Math.min(1440, m + 60);
  const minutesAgo = (n: number) => Math.floor((nowMs - n * 60000) / 1000);
  const schedules = [
    { user_uuid: ME_UUID, date: today, timezone: 'UTC', published: true, blocks: [{ start: hhmm(s), end: hhmm(e), code: 'on_queue' }] },
    { user_uuid: OTHER_UUID, date: today, timezone: 'UTC', published: true, blocks: [{ start: hhmm(s), end: hhmm(e), code: 'on_queue' }] },
    { user_uuid: ALAN, date: today, timezone: 'UTC', published: true, blocks: [{ start: hhmm(s), end: hhmm(e), code: 'lunch' }] },
    { user_uuid: KATH, date: today, timezone: 'UTC', published: true, blocks: [{ start: '00:00', end: '24:00', code: 'vacation' }] },
    { user_uuid: DOT, date: today, timezone: 'UTC', published: false, blocks: [{ start: hhmm(s), end: hhmm(e), code: 'on_queue' }] },
  ];
  const duty = [
    { user_uuid: ME_UUID, extension: '1001', name: 'Ada Lovelace', duty: 'on_duty', on_call: true, reason: '', reason_id: '', since: minutesAgo(90), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 2 },
    { user_uuid: OTHER_UUID, extension: '1002', name: 'Grace Hopper', duty: 'on_break', on_call: false, reason: 'Break', reason_id: 'break', since: minutesAgo(19), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 },
    { user_uuid: ALAN, extension: '1003', name: 'Alan Turing', duty: 'on_duty', on_call: false, reason: '', reason_id: '', since: minutesAgo(3), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 },
    { user_uuid: KATH, extension: '1004', name: 'Katherine Johnson', duty: 'off_duty', on_call: false, reason: '', reason_id: '', since: minutesAgo(900), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 },
  ];
  const day = (uuid: string, extra: Record<string, unknown>) => ({
    user_uuid: uuid, name: NAMES[uuid], extension: '', date: today,
    signed_in_s: 7200, on_duty_s: 6000, on_call_s: 3600, wrapup_s: 600, free_s: 1800, break_s: 1200, missed_s: 0, other_s: 0, off_duty_s: 0,
    breaks: [], connected_calls: 14, occupancy_pct: 70, productive_pct: 58.3, first_start: nowMs - 7200000, last_end: nowMs - 30000,
    schedule_timezone: 'UTC',
    ...extra,
  });
  const summary = [
    day(ME_UUID, { adherence: 95, adherence_pct: 95, scheduled_s: 3600, in_adherence_s: 3420, conformance_pct: 95, scheduled_on_queue_s: 3600, worked_on_queue_s: 3420,
      exceptions: [{ start: hhmm(s), end: hhmm(s + 3), expected: 'on_queue', actual: 'off_duty', seconds: 180 }] }),
    day(OTHER_UUID, { adherence: 68.3, adherence_pct: 68.3, scheduled_s: 3600, in_adherence_s: 2460, conformance_pct: 68.3, scheduled_on_queue_s: 3600, worked_on_queue_s: 2460, missed_s: 240,
      exceptions: [{ start: hhmm(Math.max(s, m - 19)), end: hhmm(m), expected: 'on_queue', actual: 'on_break', seconds: 1140 }] }),
    day(ALAN, { adherence: 95, adherence_pct: 95, scheduled_s: 3600, in_adherence_s: 3420, conformance_pct: null, scheduled_on_queue_s: 0, worked_on_queue_s: 3420,
      exceptions: [{ start: hhmm(Math.max(s, m - 3)), end: hhmm(m), expected: 'lunch', actual: 'on_duty', seconds: 180 }] }),
    /* A time-off day: the server judges it too (signed out = in adherence); the page leaves it out. */
    day(KATH, { signed_in_s: 0, on_duty_s: 0, on_call_s: 0, wrapup_s: 0, free_s: 0, break_s: 0, connected_calls: 0, first_start: null, last_end: null, occupancy_pct: null, productive_pct: null,
      adherence: 100, adherence_pct: 100, scheduled_s: 3600, in_adherence_s: 3600, conformance_pct: null, scheduled_on_queue_s: 0, worked_on_queue_s: 0, exceptions: [] }),
    day(DOT, { adherence: null, adherence_reason: 'needs schedules' }),
  ];
  const breaks = [
    { user_uuid: OTHER_UUID, name: 'Grace Hopper', extension: '1002', reason: 'Break', reason_id: 'break', source: 'agent', started: nowMs - 19 * 60000, ended: null, seconds: 1140, allowance_minutes: 15, over_by_s: 240 },
    { user_uuid: ME_UUID, name: 'Ada Lovelace', extension: '1001', reason: 'Lunch', reason_id: 'lunch', source: 'agent', started: nowMs - 100 * 60000, ended: nowMs - 67 * 60000, seconds: 1980, allowance_minutes: 30, over_by_s: 180 },
    { user_uuid: ALAN, name: 'Alan Turing', extension: '1003', reason: 'Busy', reason_id: 'busy', source: 'manager', started: nowMs - 50 * 60000, ended: nowMs - 40 * 60000, seconds: 600, allowance_minutes: null, over_by_s: 0 },
  ];
  const nowBucket = Math.floor(m / 30);
  const coverage = {
    message: 'Success', date: today, timezone: 'UTC', weeks_used: 4, handle_seconds: 240, occupancy: 0.85, scheduled_people: 3, published_days: 4, bucket_timezone: 'UTC',
    buckets: Array.from({ length: 48 }, (_, i) => {
      const scheduled = i === nowBucket ? 2 : i >= 16 && i < 36 ? 3 : 0;
      const need = i === nowBucket ? 4 : i >= 18 && i < 34 ? 2 : 0;
      return { start: hhmm(i * 30), scheduled, need, gap: scheduled - need, calls: need ? need * 6.4 : 0 };
    }),
    note: 'Need = average calls of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target.',
  };
  const addDays = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + n)).toISOString().slice(0, 10);
  const timeOff = [
    { id: 'to-1', user_uuid: KATH, code: 'vacation', date_from: today, date_to: today, note: 'Family visit', status: 'approved', decided_by: ME_UUID, decided_at: new Date(nowMs - 5 * 86400000).toISOString(), decision_note: '', created_at: new Date(nowMs - 9 * 86400000).toISOString() },
    { id: 'to-2', user_uuid: DOT, code: 'vacation', date_from: addDays(3), date_to: addDays(5), note: 'Moving house', status: 'pending', decided_by: null, decided_at: null, decision_note: null, created_at: new Date(nowMs - 2 * 86400000).toISOString() },
    { id: 'to-3', user_uuid: ME_UUID, code: 'vacation', date_from: addDays(8), date_to: addDays(8), note: '', status: 'approved', decided_by: OTHER_UUID, decided_at: new Date(nowMs - 86400000).toISOString(), decision_note: '', created_at: new Date(nowMs - 3 * 86400000).toISOString() },
    { id: 'to-4', user_uuid: ALAN, code: 'vacation', date_from: addDays(2), date_to: addDays(2), note: '', status: 'declined', decided_by: ME_UUID, decided_at: new Date(nowMs - 86400000).toISOString(), decision_note: 'Two already off', created_at: new Date(nowMs - 4 * 86400000).toISOString() },
  ];
  return { today, m, schedules, duty, summary, breaks, coverage, timeOff };
};

/** Signs in as a role, with the Workforce routes answered as the server would for that reach. */
const open = async (page: Page, role: Role, path: string) => {
  const w = world();
  const mine = <T extends { user_uuid: string }>(list: T[]) => (role === 'AGENT' ? list.filter((r) => r.user_uuid === ME_UUID) : list);
  await mockApi(page, { planFeatures: PLAN, myRecord: asRole(role) });
  /* The people list: everyone the schedules name. */
  await page.route('**/api/user/list', (route) =>
    route.fulfill(json({
      status: true,
      message: 'Success',
      data: { result: { rows: Object.entries(NAMES).map(([uuid, name], i) => ({ uuid, first_name: name.split(' ')[0], last_name: name.split(' ')[1], name, extension: String(1001 + i), role: 'AGENT', state: 'ACTIVE', site_uuid: 'site-1' })), total: 5, totalPages: 1, count: 5 } },
    })),
  );
  /* The group a group admin runs (its manager), with everyone the schedules name in it:
     the people list is not cut by the server, so the page cuts it to this reach. */
  const members = Object.keys(NAMES).map((uuid, i) => ({ label: NAMES[uuid], value: String(1001 + i), user_uuid: uuid }));
  await page.route(/\/api\/tenant\/department\/role-based-list/, (route) =>
    route.fulfill(json({ status: true, message: 'Success', data: { result: [{ uuid: 'dep-1', name: 'Team', manager: JSON.stringify({ user_uuid: ME_UUID, value: '1001' }), members: JSON.stringify(members) }] } })),
  );
  await page.route('**/api/site/list', (route) =>
    route.fulfill(json({ status: true, message: 'Success', data: { result: { rows: [{ uuid: 'site-1', name: 'Head office', is_main: true, timezone: 'UTC' }], total: 1 } } })),
  );
  await page.route('**/api/tenant/user/company-settings/get', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.section !== 'break_reasons') return route.fallback();
    return route.fulfill(json({ status: true, message: 'Success', data: { result: { section: 'break_reasons', settings: BREAK_REASONS, version: 3 } } }));
  });
  await page.route('**/api/call-queue/workforce/schedule/list', (route) => {
    const b = route.request().postDataJSON() || {};
    return route.fulfill(json({ success: true, data: { rows: mine(w.schedules.filter((r) => r.date >= b.date_from && r.date <= b.date_to)) } }));
  });
  await page.route('**/api/call-queue/agent/duty/list', (route) => route.fulfill(json({ success: true, data: { rows: mine(w.duty) } })));
  const summaries: Request[] = [];
  await page.route('**/api/call-queue/agent-day/summary', (route) => {
    summaries.push(route.request());
    const b = route.request().postDataJSON() || {};
    const rows = b.date_from <= w.today && w.today <= b.date_to ? mine(w.summary) : [];
    return route.fulfill(json({ success: true, data: { rows, range: { date_from: b.date_from, date_to: b.date_to, timezone: 'UTC', days: 1 }, now: Date.now(), sources: { adherence: 'published schedules compared minute by minute with the duty history' }, truncated: false } }));
  });
  const breakCalls: Request[] = [];
  await page.route('**/api/call-queue/agent-day/breaks', (route) => {
    breakCalls.push(route.request());
    const b = route.request().postDataJSON() || {};
    const rows = b.date_from <= w.today && w.today <= b.date_to ? mine(w.breaks) : [];
    return route.fulfill(json({ success: true, data: { rows, truncated: false } }));
  });
  const coverages: Request[] = [];
  await page.route('**/api/call-queue/workforce/coverage', (route) => {
    coverages.push(route.request());
    return route.fulfill(json({ success: true, data: { ...w.coverage, date: (route.request().postDataJSON() || {}).date } }));
  });
  await page.route('**/api/call-queue/workforce/timeoff/list', (route) => route.fulfill(json({ success: true, data: { rows: mine(w.timeOff) } })));
  const decisions: Request[] = [];
  await page.route('**/api/call-queue/workforce/timeoff/decide', (route) => {
    decisions.push(route.request());
    return route.fulfill(json({ success: true, data: { id: 'to-2', status: 'approved', days: 3 } }));
  });
  await signedIn(page);
  await page.goto(path);
  return { w, summaries, breakCalls, coverages, decisions };
};

const fitsTheWindow = async (page: Page, what: string) => {
  await expect(page.getByText(/Something went wrong|Error Occurred/i)).toHaveCount(0);
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return main ? main.scrollWidth - main.clientWidth : 0;
  });
  expect(overflow, `${what} has no sideways scroll at 1366×768`).toBeLessThanOrEqual(2);
};

const tile = (page: Page, label: string) => page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });

const openWorkforceMenu = async (page: Page) => {
  const menu = page.getByRole('complementary', { name: 'Analytics menu' });
  const wf = menu.locator('.ab-prod', { has: page.locator('.ab-pl b', { hasText: /^Workforce$/ }) });
  await expect(wf).toBeVisible();
  if ((await wf.locator('button.ab-pbtn').getAttribute('aria-expanded')) === 'false') await wf.locator('button.ab-pbtn').click();
  return wf;
};

test('admin: the Workforce section sits after Captain with its WFM label and eight pages', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/real-time');
  await expect(page.locator('.ab-pl b')).toHaveText(['Business Phone', 'Contact centre', 'Captain', 'Workforce']);
  const wf = await openWorkforceMenu(page);
  await expect(wf.locator('.ab-pl small')).toHaveText('WFM');
  await expect(wf.locator('.ab-gh > span:first-child')).toHaveText(['Live', 'Performance', 'Planning']);
  await expect(wf.locator('a.ab-link span:not(.ab-b)')).toHaveText([
    'Real-time adherence', 'Adherence & conformance', 'Occupancy & productive time', 'Breaks & time away', 'Schedules', 'Coverage & staffing', 'Time off', 'Edit schedules & time off',
  ]);
  /* Contact centre keeps Quality, under its own heading, and no longer lists Workforce. */
  const cc = page.getByRole('complementary', { name: 'Analytics menu' }).locator('.ab-prod', { has: page.locator('.ab-pl b', { hasText: /^Contact centre$/ }) });
  await cc.locator('button.ab-pbtn').click();
  await expect(cc.locator('.ab-gh', { hasText: /^Quality/ })).toBeVisible();
  await expect(cc.locator('a.ab-link', { hasText: 'Workforce' })).toHaveCount(0);
  /* Two people are off schedule now: the badge says so. */
  await expect(wf.locator('a.ab-link', { hasText: 'Real-time adherence' }).locator('.ab-b')).toHaveText('2');
});

test('admin: Real-time adherence joins today’s published schedule with live duty', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'ADMIN', '/analytics/workforce/real-time');
  await expect(page.getByRole('heading', { name: /Real-time adherence/ })).toBeVisible();
  /* Ada, Grace and Alan are scheduled now; Katherine is on time off and Dorothy's day is a draft. */
  await expect(tile(page, 'Scheduled now')).toContainText('3');
  await expect(tile(page, 'In adherence now')).toContainText('33%');
  await expect(tile(page, 'In adherence now')).toContainText('1 of 3 people');
  await expect(tile(page, 'Out of adherence')).toContainText('2');
  await expect(tile(page, 'Out of adherence')).toContainText('longest Grace');
  /* Today from minutes: (3420 + 2460 + 3420) ÷ (3 × 3600) = 86 %; the time-off day is left out. */
  await expect(tile(page, 'Adherence today')).toContainText('86%');
  await expect(tile(page, 'Scheduled, off duty')).toContainText('0');

  const row = (name: string) => page.locator('tr', { has: page.getByText(name, { exact: true }) });
  await expect(row('Ada Lovelace')).toContainText('On queue');
  await expect(row('Ada Lovelace')).toContainText('In adherence');
  await expect(row('Ada Lovelace')).toContainText('On a call');
  await expect(row('Grace Hopper')).toContainText('On break · Break');
  await expect(row('Grace Hopper')).toContainText(/Out · 1[89]:\d\d/);
  await expect(row('Alan Turing')).toContainText('Lunch');
  await expect(row('Alan Turing')).toContainText('On break');
  await expect(row('Katherine Johnson')).toContainText('Vacation');
  await expect(row('Katherine Johnson')).toContainText('Not judged');
  await expect(row('Dorothy Vaughan')).toContainText('Draft schedule');

  await page.getByRole('button', { name: 'Out of adherence · 2' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await expect(page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Longest exceptions today' }) })).toContainText('Grace Hopper · 19 min');
  await fitsTheWindow(page, 'Real-time adherence');
  expect(errors).toEqual([]);
});

test('admin: Adherence & conformance totals minutes, leaves time off out, and lists exceptions', async ({ page }) => {
  const { summaries } = await open(page, 'ADMIN', '/analytics/workforce/adherence?range=today');
  await expect(tile(page, 'Adherence')).toContainText('86.1%');
  /* On-queue minutes worked, up to those scheduled: (3420 + 2460) ÷ (3600 + 3600); Alan's day has no on-queue time. */
  await expect(tile(page, 'Conformance')).toContainText('81.7%');
  await expect(tile(page, 'Measured days')).toContainText('3');
  await expect(tile(page, 'Measured days')).toContainText('1 need a published schedule');
  await expect(tile(page, 'Measured days')).toContainText('1 time off');
  await expect(tile(page, 'Exceptions')).toContainText('3');
  const agents = page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Agents' }) });
  await expect(agents.locator('tr', { hasText: 'Grace Hopper' })).toContainText('68%');
  await expect(agents.locator('tr', { hasText: 'Katherine Johnson' })).toContainText('Time off');
  await expect(agents.locator('tr', { hasText: 'Dorothy Vaughan' })).toContainText('Needs schedules');
  await expect(agents.locator('tfoot')).toContainText('86%');
  await page.getByRole('tab', { name: /Exceptions/ }).click();
  await expect(page.locator('tr', { hasText: 'Grace Hopper' }).first()).toContainText('On break in on-queue time');
  await expect(page.locator('tr', { hasText: 'Alan Turing' }).first()).toContainText('Worked through a break');
  const body = summaries[summaries.length - 1].postDataJSON();
  expect(body.include_scheduled).toBe(true);
  expect(body.activity_categories).toMatchObject({ break: 'break', lunch: 'meal', vacation: 'time_off' });
  await fitsTheWindow(page, 'Adherence & conformance');
});

test('admin: Occupancy, Breaks, Schedules, Coverage and Time off show their figures', async ({ page }) => {
  const { breakCalls, coverages, decisions } = await open(page, 'ADMIN', '/analytics/workforce/occupancy');
  /* (3 × (3600 + 600)) ÷ (3 × (3600 + 600 + 1800)) = 70 %. */
  await expect(tile(page, 'Occupancy')).toContainText('70%');
  await expect(tile(page, 'On calls & wrap-up')).toContainText('56 connected calls');
  await expect(page.locator('tr', { hasText: 'Grace Hopper' })).toContainText('Missed too many: 4 min');
  await fitsTheWindow(page, 'Occupancy');

  await page.goto('/analytics/workforce/breaks');
  await expect(tile(page, 'Over allowance')).toContainText('2');
  await expect(tile(page, 'Over allowance')).toContainText('7 min over in total');
  await expect(tile(page, 'Longest over')).toContainText('+4 min');
  await expect(tile(page, 'Approved time off')).toContainText('1 day');
  await page.getByRole('tab', { name: /Every break/ }).click();
  await expect(page.locator('tr', { hasText: 'Grace Hopper' })).toContainText('On it now');
  await expect(page.locator('tr', { hasText: 'Alan Turing' })).toContainText('Manager');
  expect(breakCalls[breakCalls.length - 1].postDataJSON().allowances).toMatchObject({ break: 15, lunch: 30 });
  await fitsTheWindow(page, 'Breaks');

  await page.goto('/analytics/workforce/schedules');
  await expect(tile(page, 'Working today')).toContainText('3');
  await expect(tile(page, 'Time off today')).toContainText('Katherine Johnson');
  await expect(tile(page, 'Drafts')).toContainText('1');
  await expect(page.locator('.ab-main').getByRole('link', { name: 'Edit schedules' })).toHaveAttribute('href', '/analytics/workforce/manage');
  await page.getByRole('tab', { name: 'Week' }).click();
  await expect(page.locator('tr', { hasText: 'Dorothy Vaughan' })).toContainText('Draft');
  await fitsTheWindow(page, 'Schedules');

  await page.goto('/analytics/workforce/coverage');
  await expect(tile(page, 'Scheduled people')).toContainText('3');
  await expect(tile(page, 'Peak need')).toContainText('4');
  await expect(page.locator('tr', { has: page.getByText('Now', { exact: true }) })).toContainText('2 short');
  expect(coverages[coverages.length - 1].postDataJSON()).toMatchObject({ timezone: 'UTC', occupancy: 0.85 });
  await fitsTheWindow(page, 'Coverage');

  await page.goto('/analytics/workforce/time-off');
  await expect(tile(page, 'Waiting for a decision')).toContainText('1');
  await expect(tile(page, 'Off today')).toContainText('Katherine Johnson');
  const pending = page.locator('tr[data-request="to-2"]');
  await expect(pending).toContainText('Dorothy Vaughan');
  await pending.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved: 3 days written to the schedule.')).toBeVisible();
  expect(decisions[0].postDataJSON()).toMatchObject({ id: 'to-2', decision: 'approved' });
  await expect(page.locator('tr', { hasText: 'Alan Turing' })).toContainText('Two already off');
  await fitsTheWindow(page, 'Time off');
});

for (const role of ['MANAGER', 'SUB-ADMIN'] as Role[]) {
  test(`${role}: every Workforce page opens, and coverage says it is company-wide`, async ({ page }) => {
    await open(page, role, '/analytics/workforce/real-time');
    const wf = await openWorkforceMenu(page);
    await expect(wf.locator('a.ab-link span:not(.ab-b)')).toHaveText([
      'Real-time adherence', 'Adherence & conformance', 'Occupancy & productive time', 'Breaks & time away', 'Schedules', 'Coverage & staffing', 'Time off', 'Edit schedules & time off',
    ]);
    await expect(tile(page, 'Scheduled now')).toContainText('3');
    for (const [path, label] of [['adherence', 'Adherence'], ['occupancy', 'Occupancy'], ['breaks', 'Breaks taken'], ['schedules', 'Working today'], ['time-off', 'Waiting for a decision']]) {
      await page.goto(`/analytics/workforce/${path}`);
      await expect(tile(page, label)).toBeVisible();
      await fitsTheWindow(page, `${role} ${path}`);
    }
    await page.goto('/analytics/workforce/coverage');
    await expect(page.getByText(/Company-wide: the server cannot cut coverage by office or group yet/)).toBeVisible();
    await expect(tile(page, 'Peak need')).toContainText('4');
  });
}

test('agent: sees their own labels and figures, and no Coverage', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'AGENT', '/analytics/workforce/real-time');
  const wf = await openWorkforceMenu(page);
  await expect(wf.locator('a.ab-link span:not(.ab-b)')).toHaveText(['My adherence now', 'My adherence', 'My occupancy', 'My breaks', 'My schedule', 'My time off', 'Request time off']);
  await expect(page.getByRole('heading', { name: /My adherence now/ })).toBeVisible();
  await expect(tile(page, 'Scheduled now')).toContainText('On queue');
  await expect(tile(page, 'Your duty now')).toContainText('On a call');
  await expect(tile(page, 'Adherence today')).toContainText('95%');
  await expect(tile(page, 'Exceptions today')).toContainText('1');
  await expect(page.getByText('Late start')).toBeVisible();

  await page.goto('/analytics/workforce/adherence?range=today');
  await expect(page.locator('h1', { hasText: /^My adherence\s*Workforce · WFM/ })).toBeVisible();
  await expect(tile(page, 'My adherence')).toContainText('95.0%');
  await expect(page.getByText('Grace Hopper')).toHaveCount(0);

  await page.goto('/analytics/workforce/occupancy');
  await expect(tile(page, 'My occupancy')).toContainText('70%');
  await page.goto('/analytics/workforce/breaks');
  await expect(page.locator('h1', { hasText: /^My breaks\s*Workforce · WFM/ })).toBeVisible();
  await expect(tile(page, 'Over allowance')).toContainText('1');
  await page.goto('/analytics/workforce/schedules');
  await expect(page.locator('h1', { hasText: /^My schedule\s*Workforce · WFM/ })).toBeVisible();
  await expect(page.locator('.ab-main').getByRole('link', { name: 'Request time off' })).toBeVisible();
  await page.goto('/analytics/workforce/time-off');
  await expect(page.locator('h1', { hasText: /^My time off\s*Workforce · WFM/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await expect(tile(page, 'Approved ahead')).toContainText('1 day');

  await page.goto('/analytics/workforce/coverage');
  await expect(page.getByText('This page is not available to you')).toBeVisible();
  await fitsTheWindow(page, 'agent coverage');
  expect(errors).toEqual([]);
});

const REDIRECTS: [string, RegExp][] = [
  ['/analytics/contact-centre/workforce', /\/analytics\/workforce\/adherence$/],
  ['/analytics/contact-centre/workforce?tab=adherence', /\/analytics\/workforce\/adherence$/],
  ['/analytics/contact-centre/workforce?tab=coverage', /\/analytics\/workforce\/coverage$/],
  ['/analytics/contact-centre/workforce?tab=schedules', /\/analytics\/workforce\/schedules$/],
  ['/analytics/contact-centre/workforce?tab=time-off', /\/analytics\/workforce\/time-off$/],
  ['/reports/workforce/adherence', /\/analytics\/workforce\/adherence$/],
  ['/reports/workforce/coverage', /\/analytics\/workforce\/coverage$/],
  ['/reports/workforce/schedules', /\/analytics\/workforce\/schedules$/],
  ['/reports/workforce/time-off', /\/analytics\/workforce\/time-off$/],
  ['/performance?view=reports&report=adherence-summary', /\/analytics\/workforce\/adherence$/],
];

test('old Workforce addresses land on the new pages, and the editors still open', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics');
  for (const [from, to] of REDIRECTS) {
    await page.goto(from);
    await expect(page, `${from} forwards`).toHaveURL(to);
  }
  /* The schedule and time-off editors moved with the section, unchanged. */
  await page.goto('/analytics/workforce/manage?tab=time-off');
  await expect(page.getByText('Ask for time off')).toBeVisible();
  await expect(page.getByRole('link', { name: /Back to Time off/ })).toBeVisible();
});

test('Overview: the Workforce card and what needs attention', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics');
  const card = page.locator('.ab-ov-card[data-product="wfm"]');
  await expect(card).toContainText('Workforce · WFM');
  await expect(card).toContainText('Adherence today');
  await expect(card.locator('.ab-ov-f > span', { hasText: 'Adherence today' })).toContainText('86%');
  await expect(card.locator('.ab-ov-f > span', { hasText: 'Out of adherence now' })).toContainText('2');
  await expect(card.locator('.ab-ov-f > span', { hasText: 'Staffing this half hour' })).toContainText('2 short');
  await expect(card.locator('.ab-ov-f > span', { hasText: 'Breaks over allowance' })).toContainText('2');
  await expect(card.locator('.ab-pill')).toHaveText(/Watch|People off schedule|Act now/);
  await expect(card.locator('.ab-ov-rule')).toContainText('90% goal');
  await expect(card.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/analytics/dashboards?section=wfm');
  await expect(card.getByRole('link', { name: /Reports/ })).toHaveAttribute('href', '/analytics/workforce/real-time');
  const attention = page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Needs attention' }) });
  await expect(attention).toContainText('Short by 2 this half hour');
  await expect(attention).toContainText('Grace Hopper is out of adherence');
  await expect(attention).toContainText('break is over its allowance');
  await expect(page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Your dashboards' }) }).getByRole('link', { name: 'Workforce today' })).toBeVisible();
  await fitsTheWindow(page, 'Overview');
});

test('Dashboards: the Workforce section holds its ready-made boards and live widgets', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/dashboards?section=wfm');
  await expect(page.getByRole('tab', { name: /Workforce.*Adherence, occupancy, breaks, schedules, coverage and time off\./ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Workforce today' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Workforce this week' })).toBeVisible();
  await expect(page.locator('.ab-d-meta')).toContainText('8 Workforce widgets');
  const w = (id: string) => page.locator(`.ab-d-w[data-widget="${id}"]`);
  await expect(w('wf-k-now')).toContainText('33%');
  await expect(w('wf-k-out')).toContainText('2');
  await expect(w('wf-k-gap')).toContainText('2 short');
  await expect(w('wf-k-brk')).toContainText('2');
  await expect(w('wf-t-out')).toContainText('Grace Hopper');
  await expect(w('wf-t-to')).toContainText('Dorothy Vaughan');
  await expect(page.locator('.ab-d-w.locked')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Workforce this week' }).click();
  await expect(w('wf-k-adh')).toContainText('86.1%');
  await fitsTheWindow(page, 'Workforce dashboard');
});

test('agent: My schedule board on Dashboards and the My day card', async ({ page }) => {
  await open(page, 'AGENT', '/analytics/dashboards?section=wfm');
  await expect(page.getByRole('tab', { name: 'My schedule' })).toBeVisible();
  await expect(page.locator('.ab-d-w[data-widget="wf-k-adh"]')).toContainText('95.0%');
  await expect(page.locator('.ab-d-w.locked')).toHaveCount(0);
  await page.goto('/analytics');
  const card = page.locator('.ab-ov-prod[data-product="wfm"]');
  await expect(card).toContainText('My schedule');
  await expect(card).toContainText('95%');
  await expect(card).toContainText('On queue');
});
