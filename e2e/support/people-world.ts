import { expect, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, socketConnected, socketEmits } from './api-mock';

/*
 * The world behind Analytics › People and a person's page (e2e/47 and e2e/49):
 * a roster, groups, presence, duty, agent-day, schedules, calls, SMS, AI
 * quality, meetings and Copilot, answered in the shapes those services send and
 * cut to the caller's reach. `open` signs in as a role and installs it all;
 * `caps` adds server capabilities and `extra` lets a spec answer more routes
 * before the page loads.
 */
export const PLAN = {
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

export type Role = 'ADMIN' | 'MANAGER' | 'SUB-ADMIN' | 'AGENT';
/* A location admin sits at London (users.site_uuid): with nothing stored, that office is their reach. */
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
          ...(role === 'MANAGER' ? { site_uuid: 'site-London' } : {}),
        },
      };

export const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
export const ok = (result: unknown) => json({ success: true, status: true, message: 'Success', data: { message: 'Success', result } });

export const ALAN = 'cccccccc-2222-0000-0000-000000000003';
export const KATH = 'cccccccc-2222-0000-0000-000000000004';
export const DOT = 'cccccccc-2222-0000-0000-000000000005';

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
export const EVERYONE = [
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
export const world = () => {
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

export type Seen = { callsList: any[]; users: any[]; quality: number; intervals: any[] };

/** Signs in as a role, with every People route answered as the server would for that reach. */
export interface OpenOptions {
  theme?: 'dark';
  roster?: any[];
  /** More capability keys the server says it has. */
  caps?: Record<string, boolean>;
  /** More captain-api capability keys. */
  captainCaps?: Record<string, unknown>;
  /** Socket acks by event name (e.g. user-activity-list). */
  acks?: Record<string, unknown>;
  /** More routes, installed after the defaults (so they win). */
  extra?: (page: Page, w: ReturnType<typeof world>) => Promise<void>;
  /** The level report/calls/users says it cut the answer to (`result.scope.level`); left out, it says nothing. */
  usersScope?: 'company' | 'location' | 'group' | 'own';
}

export const open = async (page: Page, role: Role, path: string, o: OpenOptions = {}) => {
  const w = world();
  const seen: Seen = { callsList: [], users: [], quality: 0, intervals: [] };
  const roster = o.roster || (role === 'AGENT' ? EVERYONE.filter((p) => p.uuid === ME_UUID) : EVERYONE);
  const inScope = new Set(roster.map((p) => p.uuid));
  const mine = <T extends { user_uuid: string }>(list: T[]) => list.filter((r) => inScope.has(r.user_uuid));
  const recorder = await mockApi(page, { planFeatures: PLAN, myRecord: asRole(role), socket: { acks: o.acks || {} } });
  await page.route(/\/api\/analytics\/capabilities/, (route) =>
    route.fulfill(ok({ 'calls-users': true, 'calls-list': true, 'calls-summary': true, 'meetings-report': true, 'queue-series': true, ...(o.caps || {}) })),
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
    const rows = o.usersScope === 'own' ? w.usersRows.filter((r) => r.user_uuid === ME_UUID) : mine(w.usersRows);
    return route.fulfill(ok({ rows, ...(o.usersScope ? { scope: { level: o.usersScope, role } } : {}) }));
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
  await page.route(/\/captain-api\/api\/captain\/reports\/capabilities/, (route) => route.fulfill(json({ data: { 'captain-copilot': true, installed_at: '2026-10-17T03:44:13+00:00', ...(o.captainCaps || {}) } })));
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
  if (o.extra) await o.extra(page, w);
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
  return { w, seen, recorder };
};

export const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
};

/** Neither the page nor a table scrolls sideways at 1366 wide. */
export const fits = async (page: Page, what: string) => {
  await expect(page.getByText(/Something went wrong|Error Occurred/i)).toHaveCount(0);
  const over = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    const pageOver = main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
    const tables = [...document.querySelectorAll('.ab-main .ab-tw')].map((el) => el.scrollWidth - el.clientWidth);
    return Math.max(pageOver, ...tables, 0);
  });
  expect(over, `${what} has no sideways scroll at 1366×768`).toBeLessThanOrEqual(2);
};

export const tile = (page: Page, label: string) => page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
export const menu = (page: Page) => page.getByRole('complementary', { name: 'Analytics menu' });

