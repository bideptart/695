import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics live tables when nobody (or almost nobody) is on a call (owner,
 * 17 Oct 2026: "still table columns are blank and this issue is there in many
 * places"). Calls & presence listed Name | Contact | DID | Duration | Status |
 * Direction | Call path | Actions, and every idle row read "---" / "00:00".
 *
 * The People table is now the prototype's: Person | Group | Status | For |
 * Current call | Device | Listen, filled from sources the app already has:
 *   - people: POST /api/user/list;
 *   - groups: GET /api/tenant/department/role-based-list (members as the
 *     department screen stores them: label, value = extension, user_uuid);
 *   - presence: user-presence-list in the presence service's real shape,
 *     { userId, onCall, online, status, timeObj, sessions } where sessions are
 *     the open sign-ins { device_type, browser_version, os_version,
 *     joinTimestamp } (presence AuthRepository.userPresenceList);
 *   - the call: dash-live-calls-response rows (caller_number, called_number,
 *     agent_extension, answered_time).
 * Monitoring's tabs say "No calls in progress" once instead of drawing rows
 * of dashes, and a queue's members show their presence.
 */

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  /* The plan's supervisor moves, where the monitoring screens read them. */
  monitoring_features: { IS_SHOW: true, action: { listen: true, whisper: true, barge: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

type Json = Record<string, unknown>;
const ok = (result: unknown) => ({ status: true, message: 'Success', data: { result } });
const answer = (page: Page, pattern: RegExp, body: unknown) =>
  page.route(pattern, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));

const NOW = Date.now();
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
const rows = (list: unknown[]) => ok({ rows: list, totalItems: list.length, totalPages: 1, page: 1, limit: 500 });

/* Departments as GET /api/tenant/department/role-based-list sends them: members as a JSON string. */
const DEPARTMENTS = [
  {
    uuid: 'dep-sales',
    name: 'Sales',
    members: JSON.stringify([
      { label: 'Grace Hopper', value: '1002', user_uuid: OTHER_UUID },
      { label: 'Alan Turing', value: '1003', user_uuid: 'u-3' },
    ]),
  },
  {
    uuid: 'dep-support',
    name: 'Support',
    members: JSON.stringify([
      { label: 'Ada Lovelace', value: '1001', user_uuid: ME_UUID },
      { label: 'Katherine Johnson', value: '1004', user_uuid: 'u-4' },
    ]),
  },
];

const holidayEnd = new Date(NOW + 3 * 86_400_000);
const signIn = (device: string, minutesAgo: number, os = 'windows', browser = 'Chrome - 129') => ({
  device_type: device,
  browser_version: browser,
  os_version: os,
  joinTimestamp: ago(minutesAgo),
});
const timeObj = { holiday_start_date: null, holiday_end_date: null };
const PRESENCE = [
  { userId: '1001', onCall: false, online: true, status: 'online', timeObj, sessions: [signIn('browser', 25)] },
  { userId: '1002', onCall: true, online: true, status: 'online', timeObj, sessions: [signIn('desktop', 190, 'macos', 'Electron - 30')] },
  { userId: '1003', onCall: false, online: true, status: 'online', timeObj, sessions: [signIn('browser', 125)] },
  { userId: '1004', onCall: false, online: true, status: 'dnd', timeObj, sessions: [signIn('mobile', 50, 'ios', '')] },
  { userId: '1005', onCall: false, online: false, status: 'online', timeObj, sessions: [] },
  {
    userId: '1006',
    onCall: false,
    online: true,
    status: 'holiday',
    timeObj: { holiday_start_date: ago(60 * 24), holiday_end_date: holidayEnd.toISOString() },
    sessions: [signIn('browser', 300)],
  },
];

/* One answered incoming call on Grace's extension, as the live-call board sends it. */
const GRACE_CALL = {
  call_uuid: 'c-1',
  b_leg_uuid: 'b-1',
  status: 'answered',
  direction: 'inbound',
  caller_number: '+447700900123',
  called_number: '1002',
  agent_extension: '1002',
  contact_name: 'Priya Sharma',
  did_number: '+13155550100',
  answered_time: NOW - 185_000,
};

const open = async (page: Page, path: string, { theme, roster = ROSTER }: { theme?: 'light' | 'dark'; roster?: unknown[] } = {}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: PLAN, socket: {} });
  await answer(page, /\/api\/user\/list$/, rows(roster));
  await answer(page, /\/api\/tenant\/department\/role-based-list/, ok(DEPARTMENTS));
  if (theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, theme);
  await signedIn(page);
  await page.goto(path);
  await expect.poll(() => socketConnected(page), { timeout: 15_000, message: 'the page never connected its socket' }).toBe(true);
};

const live = (page: Page, calls: Json[]) => socketEmits(page, 'dash-live-calls-response', { data: { result: calls } });

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
};

/** Neither the page nor the table scrolls sideways at 1366 wide. */
const fits = async (page: Page) => {
  const over = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    const page = main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
    const tables = [...document.querySelectorAll('.ab-tw')].map((el) => el.scrollWidth - el.clientWidth);
    return Math.max(page, ...tables, 0);
  });
  expect(over, 'nothing scrolls sideways at 1366 wide').toBeLessThanOrEqual(2);
};

const row = (page: Page, ext: string) => page.getByTestId('presence-table').first().locator(`tr[data-person="${ext}"]`);
const cells = (page: Page, ext: string) => row(page, ext).locator('td');

test('Calls & presence: idle people show status, time, device and "none", one person on a call shows the call and Listen', async ({ page }) => {
  await open(page, '/analytics/phone/live');
  socketEmits(page, 'user-presence-list', PRESENCE);
  live(page, [GRACE_CALL]);

  const table = page.getByTestId('presence-table');
  await expect(table.locator('thead th')).toHaveText(['Person', 'Group', 'Status', 'For', 'Current call', 'Device', 'Actions']);

  /* On a call: the pill, the call timer, the caller and Listen. */
  await expect(cells(page, '1002').nth(0)).toContainText('Grace Hopper');
  await expect(cells(page, '1002').nth(0)).toContainText('Ext 1002');
  await expect(cells(page, '1002').nth(1)).toHaveText('Sales');
  await expect(cells(page, '1002').nth(2)).toHaveText('On a call');
  await expect(cells(page, '1002').nth(3)).toContainText(/3:\d\d/);
  await expect(cells(page, '1002').nth(3)).toContainText('on this call');
  await expect(cells(page, '1002').nth(4)).toContainText('Priya Sharma');
  await expect(cells(page, '1002').nth(4)).toContainText('+447700900123');
  await expect(cells(page, '1002').nth(5)).toHaveText('Desktop app');
  await expect(row(page, '1002').getByRole('button', { name: 'Listen' })).toBeVisible();
  /* Busy people come first. */
  await expect(table.locator('tbody tr').first()).toHaveAttribute('data-person', '1002');

  /* Available: time since sign-in, said as such, the browser, no call. */
  await expect(cells(page, '1003').nth(2)).toHaveText('Available');
  await expect(cells(page, '1003').nth(3)).toContainText('2h 05m');
  await expect(cells(page, '1003').nth(3)).toContainText('since sign-in');
  await expect(cells(page, '1003').nth(4)).toHaveText('none');
  await expect(cells(page, '1003').nth(5)).toHaveText('Web browser');
  await expect(row(page, '1003').getByRole('button')).toHaveCount(0);

  /* Do not disturb on the mobile app. */
  await expect(cells(page, '1004').nth(1)).toHaveText('Support');
  await expect(cells(page, '1004').nth(2)).toHaveText('Do not disturb');
  await expect(cells(page, '1004').nth(3)).toContainText('50m');
  await expect(cells(page, '1004').nth(5)).toHaveText('Mobile app');

  /* On holiday: the end date presence carries. */
  await expect(cells(page, '1006').nth(2)).toHaveText('On holiday');
  await expect(cells(page, '1006').nth(3)).toContainText(`until ${holidayEnd.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`);
  await expect(cells(page, '1006').nth(1)).toHaveText('No group');

  /* Offline: no time is sent, so a dash that says why; not signed in. */
  await expect(cells(page, '1005').nth(2)).toHaveText('Offline');
  await expect(cells(page, '1005').nth(3)).toHaveText('—');
  await expect(cells(page, '1005').nth(3).locator('span')).toHaveAttribute('title', /does not send when someone signed out/);
  await expect(cells(page, '1005').nth(5)).toHaveText('Not signed in');

  /* No wall of dashes and zero timers any more. */
  await expect(table).not.toContainText('---');
  await expect(table).not.toContainText('00:00');

  /* The KPI row above agrees with the table. */
  const fig = (label: string) =>
    page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) }).locator('.ab-kv');
  await expect(fig('On a call')).toHaveText('1');
  await expect(fig('Available')).toHaveText('2');
  await expect(fig('Do not disturb')).toHaveText('1');
  await expect(fig('Offline')).toHaveText('1');

  await fits(page);
  await shot(page, 'live36-people-light');

  /* Group chips filter; the search narrows by name or extension. */
  await page.getByRole('group', { name: 'Show group' }).getByRole('button', { name: 'Support' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(row(page, '1001')).toBeVisible();
  await expect(row(page, '1004')).toBeVisible();
  await page.getByRole('group', { name: 'Show group' }).getByRole('button', { name: 'Everyone' }).click();
  await page.getByRole('searchbox', { name: 'Find a person by name or extension' }).fill('turing');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(row(page, '1003')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Find a person by name or extension' }).fill('');

  /* Groups: each department with its members' live state. */
  await page.getByRole('tab', { name: 'Groups' }).click();
  const sales = page.getByTestId('presence-group').filter({ hasText: 'Sales' });
  await expect(sales).toContainText('2 people · 1 on a call · 1 available');
  await expect(sales.locator('tr[data-person="1002"] td').nth(1)).toHaveText('On a call');
  await expect(sales.locator('tr[data-person="1003"] td').nth(1)).toHaveText('Available');
  await expect(sales).not.toContainText('---');
  const support = page.getByTestId('presence-group').filter({ hasText: 'Support' });
  await support.getByRole('button', { name: /Support/ }).click();
  await expect(support.locator('tr[data-person="1004"] td').nth(1)).toHaveText('Do not disturb');
  await fits(page);
  await shot(page, 'live36-groups-light');
});

test('Calls & presence: dark theme reads, nothing scrolls sideways', async ({ page }) => {
  await open(page, '/analytics/phone/live', { theme: 'dark' });
  socketEmits(page, 'user-presence-list', PRESENCE);
  live(page, [GRACE_CALL]);
  await expect(cells(page, '1002').nth(2)).toHaveText('On a call');
  const bg = await page.locator('.ab-panel').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  const [r, g, b] = (bg.match(/\d+/g) || []).map(Number);
  expect(r + g + b, 'the panel is dark in the dark theme').toBeLessThan(200);
  await fits(page);
  await shot(page, 'live36-people-dark');
});

test('Calls & presence: more than fifty people page, fifty at a time', async ({ page }) => {
  const many = Array.from({ length: 62 }, (_, i) => person(`p-${i}`, `Person${String(i).padStart(2, '0')}`, 'Test', String(2000 + i)));
  await open(page, '/analytics/phone/live', { roster: many });
  const table = page.getByTestId('presence-table');
  await expect(table.locator('tbody tr')).toHaveCount(50);
  await expect(page.getByText('1–50 of 62 people')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(12);
  await expect(page.getByText('51–62 of 62 people')).toBeVisible();
  /* Nobody in the presence feed: all offline, each says so in words. */
  await expect(table.locator('tbody tr').first().locator('td').nth(5)).toHaveText('Not signed in');
});

test('Monitoring: no calls is one clear empty state; a queue lists its members with presence', async ({ page }) => {
  await open(page, '/analytics/contact-centre/monitoring?tab=all');
  await answer(page, /\/api\/call-queue\/queue-involvement/, ok([
    {
      uuid: 'q-1',
      name: 'Support line',
      members: [
        { name: 'Grace Hopper', extension: '1002', user_uuid: OTHER_UUID },
        { name: 'Katherine Johnson', extension: '1004', user_uuid: 'u-4' },
      ],
    },
  ]));
  socketEmits(page, 'user-presence-list', PRESENCE);
  live(page, []);

  /* All calls: one empty state, no table of dashes, no second header. */
  await expect(page.getByText('No calls in progress')).toBeVisible();
  await expect(page.getByText('All Calls', { exact: true })).toHaveCount(0);
  await expect(page.locator('.ab-page')).not.toContainText('---');
  await fits(page);
  await shot(page, 'live36-monitoring-empty');

  /* By queue: the queue is quiet, said once; members show their presence. */
  await page.getByRole('tab', { name: 'By queue' }).click();
  await expect(page.getByTestId('monitoring-idle')).toContainText('No calls in progress');
  const grace = page.getByTestId('mon-members').locator('tr', { hasText: 'Grace Hopper' });
  const kath = page.getByTestId('mon-members').locator('tr', { hasText: 'Katherine Johnson' });
  /* Grace is on a call outside this queue (presence onCall); Katherine is on DND. */
  await expect(grace).toContainText('On another call');
  await expect(kath).toContainText('Do not disturb');
  await expect(page.locator('.ab-page')).not.toContainText('---');
  await expect(page.locator('.ab-page')).not.toContainText('00:00');
  await fits(page);
  await shot(page, 'live36-monitoring-queue-idle');

  /* A call in the queue brings the call columns back. */
  live(page, [{ ...GRACE_CALL, forward_type: 'QUEUE', queue_uuid: 'q-1' }]);
  await expect(page.getByTestId('monitoring-idle')).toHaveCount(0);
  await expect(grace).toContainText('On a call');
  await expect(grace).toContainText('Priya Sharma');
});

test('Monitoring: one call in progress shows its row, with listen offered once answered', async ({ page }) => {
  await open(page, '/analytics/contact-centre/monitoring?tab=all');
  live(page, [GRACE_CALL, { call_uuid: 'c-2', status: 'ringing', direction: 'outbound', called_number: '+447700900555', agent_extension: '1003', start_time: NOW - 5_000 }]);
  const rowsNow = page.locator('table tbody tr');
  await expect(rowsNow).toHaveCount(2);
  await expect(page.locator('tr', { hasText: '+447700900555' })).toContainText('Offered once the call is answered');
  await expect(page.locator('.ab-page')).not.toContainText('---');
});
