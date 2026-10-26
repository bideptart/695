import { lowContrast } from './support/contrast';
import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics › Business Phone and Library: the KPI rows and cards the owner
 * found missing against the by-product prototype.
 *
 * The record pages (Call history, SMS log, Fax log, Call park log, Activity
 * timeline) embed older screens that drew a table straight under the title.
 * Each now has the prototype's KPI row between title and table, counted from
 * the same sources the screen reads: the call list's call_stats, the SMS log,
 * the fax ledger, /api/park/report, the activity list and the presence feed.
 * The answers below are realistic shapes of those sources, so the tiles show
 * figures rather than zeros, and each figure is checked against them.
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

const json = (result: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ status: true, message: 'Success', data: { result } }),
});

const CALL_STATS = {
  total_calls: 128,
  inbound_calls: 64,
  outbound_calls: 52,
  missed_calls: 12,
  voicemail: 7,
  blocked_calls: 0,
  total_duration: 18_450,
  total_charge: 4.2,
};

const now = new Date();
const iso = (hour: number, minute = 0) => {
  const d = new Date(now);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
const today = now.toISOString().slice(0, 10);

const sms = (direction: 'Outbound' | 'Inbound', status: string, i: number) => ({
  uuid: `sms-${i}`,
  fromName: direction === 'Outbound' ? 'Ada Lovelace' : '',
  direction,
  dlrStatus: status,
  messageMimeType: 'text',
  messageCost: 0.01,
  messages: [
    {
      from: direction === 'Outbound' ? '+12125550100' : '+14155550101',
      to: direction === 'Outbound' ? '+14155550101' : '+12125550100',
      metaData: { direction, timestamp: iso(9, i) },
    },
  ],
});
const SMS_ROWS = [
  sms('Outbound', 'Delivered', 1),
  sms('Outbound', 'Delivered', 2),
  sms('Outbound', 'Failed', 3),
  sms('Inbound', 'Delivered', 4),
  sms('Inbound', 'Delivered', 5),
];

const fax = (id: string, direction: 'outbound' | 'inbound', status: string, pages: number) => ({
  fax_id: id,
  created_at: `${today}T10:00:00.000Z`,
  finished_at: `${today}T10:02:00.000Z`,
  did_number: '+12125550100',
  user_uuid: ME_UUID,
  user_name: 'Ada Lovelace',
  direction,
  remote_number: '+14155550101',
  status,
  failure_reason: status === 'failed' ? 'No answer' : null,
  pages,
  settled_pages: pages,
  allowance_pages: pages,
  charged_pages: 0,
  rate: 0.07,
  cost: 0,
  refunded: false,
});
const FAX_ROWS = [fax('fx-1', 'outbound', 'delivered', 3), fax('fx-2', 'outbound', 'failed', 2), fax('fx-3', 'inbound', 'received', 4)];

const PARK_REPORT = {
  success: true,
  totals: { parked: 14, picked_up: 11, timed_out: 2, abandoned: 1, other: 0, avg_wait_seconds: 42, max_wait_seconds: 130, pickup_rate: 79 },
  by_day: [{ day: today, parked: 14, picked_up: 11, abandoned: 1, timed_out: 2, avg_wait_seconds: 42 }],
  by_agent: [{ extension: '1001', parked: 9, picked_up: 7 }],
  by_slot: [{ slot: '701', parked: 9, avg_wait_seconds: 40 }],
  recent: [{ parked_at: iso(9), slot: '701', parked_by: '1001', caller_number: '+14155550101', wait_seconds: 40, outcome: 'picked_up', picked_up_by: '1002' }],
};

const open = async (page: Page, path: string, { theme }: { theme?: 'light' | 'dark' } = {}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, {
    planFeatures: PLAN,
    faxLedger: FAX_ROWS,
    socket: {},
  });
  /* Registered after the mock, so these answer first. */
  await page.route(/\/api\/tenant\/report\/call-list/, (route) => route.fulfill(json({ rows: [], call_stats: CALL_STATS, totalItems: 0 })));
  /* The Received tab counts the incoming list itself (P9, 24 Oct 2026). */
  await page.route(/\/api\/tenant\/report\/inbound-calls/, (route) => route.fulfill(json({ totalItems: CALL_STATS.inbound_calls, data: { data: [], call_stats: CALL_STATS } })));
  await page.route(/\/api\/v1\/sms\/logs/, (route) => route.fulfill(json({ rows: SMS_ROWS, totalItems: SMS_ROWS.length })));
  await page.route(/\/api\/park\/report/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PARK_REPORT) }),
  );
  if (theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, theme);
  await signedIn(page);
  await page.goto(path);
};

/** The KPI tile with this label, and its figure. */
const tile = (page: Page, label: string) =>
  page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
const figure = (page: Page, label: string) => tile(page, label).locator('.ab-kv');

const fits = async (page: Page, path: string) => {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `${path} has no sideways scroll at 1366 wide`).toBeLessThanOrEqual(2);
};

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
};

/** The KPI row sits under the title (and tabs) and above the table. */
const rowAboveTable = async (page: Page) => {
  const top = page.locator('.analytics-report-page__top');
  await expect(top).toBeVisible();
  const body = page.locator('.analytics-report-page__body');
  const a = await top.boundingBox();
  const b = await body.boundingBox();
  expect(a && b && a.y + a.height <= b.y + 1, 'KPI row is above the table').toBeTruthy();
};

test('Call history: tabs carry the call totals, and the tabs without count cards get the KPI row', async ({ page }) => {
  await open(page, '/analytics/phone/history?tab=out');
  const tabs = page.getByRole('tablist').first();
  await expect(tabs.getByRole('tab', { name: /All calls\s*128/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /Received\s*64/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /Made\s*52/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /Missed\s*12/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /Voicemail\s*7/ })).toBeVisible();

  await expect(figure(page, 'Calls')).toHaveText('128');
  await expect(figure(page, 'Answered incoming')).toHaveText('64');
  await expect(figure(page, 'Outgoing')).toHaveText('52');
  await expect(figure(page, 'Missed')).toHaveText('12');
  await expect(figure(page, 'Voicemails')).toHaveText('7');
  await expect(figure(page, 'Talk time')).toHaveText('5h 07m');
  await rowAboveTable(page);
  await fits(page, 'history?tab=out');
  await shot(page, 'kpi32-history-made');

  /* All calls keeps its own count cards; no second row is added. */
  await tabs.getByRole('tab', { name: /All calls/ }).click();
  await expect(page.locator('.analytics-report-page__top')).toHaveCount(0);
  await expect(page.getByText('Total Calls', { exact: false }).first()).toBeVisible();
});

test('SMS log: sent, received and failed above the list, from the SMS log itself', async ({ page }) => {
  await open(page, '/analytics/phone/sms');
  await expect(figure(page, 'Messages')).toHaveText('5');
  await expect(figure(page, 'Sent')).toHaveText('3');
  await expect(figure(page, 'Received')).toHaveText('2');
  await expect(figure(page, 'Failed')).toHaveText('1');
  await expect(tile(page, 'Failed')).toHaveClass(/warn/);
  await rowAboveTable(page);
  await fits(page, 'sms');
  await shot(page, 'kpi32-sms');
});

test('Fax log: faxes, sent, received, failed and pages from the fax ledger', async ({ page }) => {
  await open(page, '/analytics/phone/fax');
  await expect(figure(page, 'Faxes')).toHaveText('3');
  await expect(figure(page, 'Sent')).toHaveText('2');
  await expect(figure(page, 'Received')).toHaveText('1');
  await expect(figure(page, 'Failed')).toHaveText('1');
  await expect(figure(page, 'Pages')).toHaveText('9');
  const kpis = await page.locator('.ab-kpis').first().boundingBox();
  const list = await page.getByTestId('fax-history').boundingBox();
  expect(kpis && list && kpis.y < list.y, 'KPI row is above the fax list').toBeTruthy();
  await fits(page, 'fax');
  await shot(page, 'kpi32-fax');
});

test('Call park log: the report totals are KPI tiles in the page look', async ({ page }) => {
  await open(page, '/analytics/phone/park');
  const parked = page.locator('.park-report-tile', { hasText: 'Calls parked' });
  await expect(parked).toContainText('14');
  await expect(page.locator('.park-report-tile', { hasText: 'Picked up' })).toContainText('11');
  await expect(page.locator('.park-report-tile', { hasText: 'Caller hung up' })).toContainText('1');
  await expect(page.locator('.park-report-tile', { hasText: 'Average wait' })).toContainText('0:42');
  /* The tile label reads as the Analytics KPI label: small capitals. */
  await expect(parked.locator('span').first()).toHaveCSS('text-transform', 'uppercase');
  await fits(page, 'park');
  await shot(page, 'kpi32-park');
});

test('Activity timeline: calls, sign-ins and first and last activity sit between the title and the timeline', async ({ page }) => {
  /* The list comes over the socket (user-activity-list), which this mock does
     not answer for the timeline, so the row shows its empty state here. */
  await open(page, '/analytics/phone/activity');
  await expect(figure(page, 'Calls')).toHaveText('0');
  await expect(tile(page, 'Calls')).toContainText('0 received · 0 made');
  await expect(figure(page, 'Sign-ins')).toHaveText('0');
  await expect(figure(page, 'First activity')).toHaveText('None');
  await expect(figure(page, 'Last activity')).toHaveText('None');
  await rowAboveTable(page);
  await fits(page, 'activity');
  await shot(page, 'kpi32-activity');
});

test('Calls & presence: on a call, available, do not disturb and offline above the people table', async ({ page }) => {
  await open(page, '/analytics/phone/live');
  await expect(figure(page, 'Offline')).toHaveText('2');
  await expect.poll(() => socketConnected(page), { timeout: 15_000 }).toBe(true);
  socketEmits(page, 'user-presence-list', [
    { userId: '1001', online: true, status: 'online' },
    { userId: '1002', online: true, status: 'dnd' },
  ]);
  await expect(figure(page, 'Available')).toHaveText('1');
  await expect(figure(page, 'Do not disturb')).toHaveText('1');
  await expect(figure(page, 'Offline')).toHaveText('0');
  await expect(figure(page, 'On a call')).toHaveText('0');
  const kpis = await page.locator('.ab-kpis').first().boundingBox();
  const tabs = await page.getByRole('tablist').first().boundingBox();
  expect(kpis && tabs && kpis.y < tabs.y, 'KPI row is above the tabs').toBeTruthy();
  await fits(page, 'live');
  await shot(page, 'kpi32-live');
});

test('Library › All reports: report cards to search and filter, and old catalogue links still open', async ({ page }) => {
  await open(page, '/analytics/library');
  const cards = page.getByTestId('lib-card');
  await expect.poll(() => cards.count()).toBeGreaterThan(20);
  await expect(cards.filter({ hasText: 'Call history' }).locator('.ab-lc-tag')).toHaveText('RECORDS');
  await expect(cards.filter({ hasText: 'Calls & presence' }).locator('.ab-lc-tag')).toHaveText('LIVE');
  await fits(page, 'library');
  await shot(page, 'kpi32-library');

  await page.getByRole('textbox', { name: 'Search reports' }).fill('fax');
  await expect(cards.filter({ hasText: 'Fax log' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Queues' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Search reports' }).fill('');

  await page.getByRole('group', { name: 'Show reports' }).getByRole('button', { name: 'Captain' }).click();
  await expect(cards.filter({ hasText: 'Business Phone ›' })).toHaveCount(0);
  await expect(cards.first()).toContainText('Captain ›');

  await cards.first().getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/analytics\/captain\//);

  /* An old link to one catalogue report still opens it: in the Library when
     no menu page shows it, on the page that took it over when one does. */
  await page.goto('/analytics/library?report=daily-trend');
  await expect(page.getByRole('heading', { name: 'Daily Trend', level: 1 })).toBeVisible();
  await page.goto('/analytics/library?report=queue-summary');
  await expect(page).toHaveURL(/\/analytics\/contact-centre\/queues$/);
});

test('Scheduled & exports: New schedule shows whole at 1366 wide', async ({ page }) => {
  await open(page, '/analytics/library/scheduled');
  const button = page.getByRole('button', { name: 'New schedule' });
  await expect(button).toBeVisible();
  const clipped = await button.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(clipped, 'the label is not cut off').toBeLessThanOrEqual(1);
  const box = await button.boundingBox();
  expect(box && box.x + box.width <= 1366, 'the button is inside the window').toBeTruthy();
});

test('Call quality and People: the KPI row shows even when the range is empty, above the tabs', async ({ page }) => {
  await open(page, '/analytics/phone/quality');
  await expect(tile(page, 'Average MOS')).toBeVisible();
  await expect(figure(page, 'Calls measured')).toHaveText('0');
  await expect(page.getByText('No measured calls in this range')).toBeVisible();

  await page.goto('/analytics/phone/people');
  await expect(tile(page, 'Active people')).toBeVisible();
  const kpis = await page.locator('.ab-kpis').first().boundingBox();
  const tabs = await page.getByRole('tablist').first().boundingBox();
  expect(kpis && tabs && kpis.y < tabs.y, 'KPI row is above the People / Groups tabs').toBeTruthy();
});

test('dark theme: the record KPI rows and the Library cards read in dark', async ({ page }) => {
  await open(page, '/analytics/phone/sms', { theme: 'dark' });
  await expect(figure(page, 'Sent')).toHaveText('3');
  const bg = await tile(page, 'Sent').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg, 'the tile is not drawn white in dark').not.toBe('rgb(255, 255, 255)');
  await shot(page, 'kpi32-sms-dark');
  await page.goto('/analytics/library');
  await expect(page.getByTestId('lib-card').first()).toBeVisible();
  await shot(page, 'kpi32-library-dark');
  await page.goto('/analytics/phone/park');
  await expect(page.locator('.park-report-tile', { hasText: 'Calls parked' })).toContainText('14');
  const parkBg = await page.locator('.park-report-tile').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(parkBg).not.toBe('rgb(255, 255, 255)');
  await shot(page, 'kpi32-park-dark');
});

test('dark theme: every text and placeholder on the phone report pages meets the contrast floor', async ({ page }) => {
  /* WCAG AA against what is really behind each text (see-through layers blended): 4.5:1, 3:1 large or bold 14 px+. */
  for (const path of ['/analytics/phone/calls', '/analytics/phone/quality', '/analytics/phone/history', '/analytics/phone/sms']) {
    await open(page, path, { theme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForTimeout(800);
    expect.soft(await lowContrast(page, '.mcm-page.analytics-b'), `dark ${path}`).toEqual([]);
  }
});

test('A page opened on a custom range shows those dates in the Date Range picker', async ({ page }) => {
  await open(page, '/analytics/phone/calls?range=custom&from=2026-10-18&to=2026-10-24');
  const picker = page.locator('.react-datepicker__input-container input').first();
  await expect(picker).toBeVisible();
  await expect(picker).toHaveValue(/18.*24|2026-10-18/);
  await expect(picker).not.toHaveValue(new RegExp(new Date().toISOString().slice(0, 10)));
  /* The whole range fits in the field at 1366 and 1365x615 (it was cut to "2026-10-23 - 2026-10"). */
  for (const [w, h] of [[1366, 768], [1365, 615]]) {
    await page.setViewportSize({ width: w, height: h });
    const fit = await picker.evaluate((el: HTMLInputElement) => ({ scroll: el.scrollWidth, client: el.clientWidth, value: el.value }));
    expect(fit.scroll, `${w}x${h}: "${fit.value}" fits (${fit.scroll} <= ${fit.client})`).toBeLessThanOrEqual(fit.client);
  }
});
