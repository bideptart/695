import { expect, test, type Page, type Route } from '@playwright/test';
import { ME_UUID, mockApi, signedIn, type Recorder } from './support/api-mock';

/*
 * Analytics › Library, as real features.
 *
 *  All reports       one catalogue: the menu's report pages and the old
 *                    catalogue's table reports, searched, filtered by product
 *                    and type, starred (users.settings.analytics.favourites)
 *                    and remembered as recently used (…analytics.recent).
 *  My saved views    open, rename, duplicate, set as default and delete, every
 *                    change written to the person's own settings, no browser
 *                    dialogs.
 *  Scheduled         the company's report_schedules through
 *                    /api/tenant/report/schedules/*: the list, create, toggle,
 *                    run now and delete, with the bodies the server takes.
 *  Recent exports    a note of every Export, on the person's account, with
 *                    Export again.
 *
 * The mock keeps what is saved under `settings` (keepSettings), so a change is
 * read back the way the server would answer it.
 */

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const ok = (result: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ status: true, success: true, message: 'Success', data: { message: 'Success', result } }),
});

const TYPES = [
  { value: 'call-history', label: 'Call history' },
  { value: 'call-list', label: 'Call list' },
  { value: 'call-volume', label: 'Call volume' },
  { value: 'call-queue', label: 'Queue performance' },
  { value: 'inbound-calls', label: 'Inbound calls' },
  { value: 'agents', label: 'Agent performance' },
];

/* Rows as tenant-api hydrates them. The first is like the sample rows on the
   test company: paused, no next run, last send fine. */
const SCHEDULES = () => [
  {
    uuid: '5eed0a11-sched-0',
    name: 'Daily call summary (sample)',
    report_type: 'call-list',
    filters: { range: 'previous_period' },
    frequency: 'daily',
    send_hour: 7,
    send_day: null,
    timezone: 'Europe/London',
    recipients: ['ada@example.invalid'],
    format: 'csv',
    enabled: 0,
    next_run_at: null,
    last_run_at: '2026-10-17T07:00:12.000Z',
    last_status: 'ok',
    last_error: null,
    created_by_name: 'Ada Lovelace',
  },
  {
    uuid: 'sched-2',
    name: 'Weekly queue performance',
    report_type: 'call-queue',
    filters: {},
    frequency: 'weekly',
    send_hour: 8,
    send_day: 1,
    timezone: 'UTC',
    recipients: ['ops@example.invalid', 'lead@example.invalid'],
    format: 'csv',
    enabled: 1,
    next_run_at: '2026-10-26T08:00:00.000Z',
    last_run_at: '2026-10-19T08:00:40.000Z',
    last_status: 'failed',
    last_error: 'media-api returned no upload URL',
    created_by_name: 'Ada Lovelace',
  },
];

type Sent = { path: string; body: any }[];

/** A stateful stand-in for default-api's schedule routes. */
const mockSchedules = async (page: Page, sent: Sent) => {
  let rows = SCHEDULES();
  await page.route(/\/api\/tenant\/report\/schedules\//, async (route: Route) => {
    const url = new URL(route.request().url());
    const action = url.pathname.split('/').pop() || '';
    let body: any = {};
    try {
      body = route.request().postDataJSON() || {};
    } catch {
      body = {};
    }
    if (!['types', 'list'].includes(action)) sent.push({ path: action, body });
    if (action === 'types') return route.fulfill(ok(TYPES));
    if (action === 'list') return route.fulfill(ok(rows));
    if (action === 'toggle') {
      rows = rows.map((r) => (r.uuid === body.uuid ? { ...r, enabled: body.enabled ? 1 : 0, next_run_at: body.enabled ? '2026-10-20T07:00:00.000Z' : r.next_run_at } : r));
      return route.fulfill(ok(rows.find((r) => r.uuid === body.uuid)));
    }
    if (action === 'run-now') {
      rows = rows.map((r) => (r.uuid === body.uuid ? { ...r, enabled: 1, next_run_at: new Date().toISOString() } : r));
      return route.fulfill(ok(rows.find((r) => r.uuid === body.uuid)));
    }
    if (action === 'delete') {
      rows = rows.filter((r) => r.uuid !== body.uuid);
      return route.fulfill(ok({ deleted: true }));
    }
    if (action === 'create') {
      const row = { ...body, uuid: 'sched-new', format: 'csv', enabled: body.enabled ? 1 : 0, next_run_at: '2026-11-05T09:00:00.000Z', last_run_at: null, last_status: null, last_error: null, created_by_name: 'Ada Lovelace' };
      rows = [row, ...rows];
      return route.fulfill(ok(row));
    }
    if (action === 'update') {
      rows = rows.map((r) => (r.uuid === body.uuid ? { ...r, ...body } : r));
      return route.fulfill(ok(rows.find((r) => r.uuid === body.uuid)));
    }
    return route.fulfill(ok(null));
  });
};

type Role = 'ADMIN' | 'MANAGER';

const open = async (
  page: Page,
  path: string,
  {
    role = 'ADMIN',
    settings,
    theme,
    caps,
    extra,
  }: { role?: Role; settings?: Record<string, unknown>; theme?: 'dark'; caps?: Record<string, boolean>; extra?: (page: Page) => Promise<void> } = {},
): Promise<{ recorder: Recorder; sent: Sent }> => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const myRecord: any = { settings: settings || {} };
  if (role !== 'ADMIN') {
    myRecord.user_info = {
      uuid: ME_UUID,
      extension: '1001',
      first_name: 'Ada',
      last_name: 'Lovelace',
      email: 'ada@example.invalid',
      role,
      role_data: { name: role, permission: { plan_features: PLAN } },
    };
  }
  const recorder = await mockApi(page, { planFeatures: PLAN, myRecord, keepSettings: true });
  const sent: Sent = [];
  await mockSchedules(page, sent);
  if (caps) await page.route(/\/api\/analytics\/capabilities/, (route) => route.fulfill(ok(caps)));
  if (extra) await extra(page);
  if (theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, theme);
  page.on('dialog', (d) => {
    throw new Error(`a browser dialog opened: ${d.message()}`);
  });
  await signedIn(page);
  await page.goto(path);
  return { recorder, sent };
};

/** The analytics part of the last settings body sent. */
const lastAnalytics = (recorder: Recorder): any => (recorder.lastBody('/api/update-user-setting') as any)?.value?.analytics || {};

const fits = async (page: Page, what: string) => {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return main ? main.scrollWidth - main.clientWidth : 0;
  });
  expect(overflow, `${what} has no sideways scroll at 1366 wide`).toBeLessThanOrEqual(2);
};

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
};

/* ------------------------------------------------------------ All reports */

test('All reports: one catalogue with search, type and product filters, details and the table reports', async ({ page }) => {
  await open(page, '/analytics/library');
  const cards = page.getByTestId('lib-card');
  await expect.poll(() => cards.count()).toBeGreaterThan(40);
  await fits(page, 'All reports');
  await shot(page, 'lib-all');

  /* The old catalogue is no longer a second tab. */
  await expect(page.getByRole('tab', { name: 'Report catalogue' })).toHaveCount(0);

  /* A menu page names the catalogue reports it took over, and what it measures. */
  const calls = cards.filter({ has: page.locator('b', { hasText: /^Calls & numbers$/ }) });
  await expect(calls).toContainText('Includes Call outcome summary · Repeat callers · DNIS performance');
  await expect(calls).toContainText('Measures');
  await expect(calls).toContainText('CSV export');
  await expect(calls).toContainText('Can be emailed');
  await expect(calls.getByRole('link', { name: 'Schedule' })).toHaveAttribute('href', '/analytics/library/scheduled?new=call-volume');

  /* A table report no menu page shows is an entry of its own, once. */
  const search = page.getByRole('textbox', { name: 'Search reports' });
  await search.fill('abandon');
  await expect(cards.filter({ hasText: 'Abandon Insights' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Repeat Callers' })).toHaveCount(0);
  await search.fill('repeat');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Calls & numbers');
  await search.fill('');

  /* Type filter. */
  await page.getByRole('combobox', { name: 'Report type' }).selectOption('rec');
  const tags = await cards.locator('.ab-lc-tag').allTextContents();
  expect(tags.length).toBeGreaterThan(3);
  expect(new Set(tags)).toEqual(new Set(['RECORDS']));
  await page.getByRole('combobox', { name: 'Report type' }).selectOption('all');

  /* Product filter. */
  await page.getByRole('group', { name: 'Show reports' }).getByRole('button', { name: /^Captain/ }).click();
  await expect(cards.filter({ hasText: 'Business Phone ›' })).toHaveCount(0);
  await expect(cards.first()).toContainText('Captain ›');
  await page.getByRole('group', { name: 'Show reports' }).getByRole('button', { name: /^All/ }).click();

  /* The six reports with no source are listed apart, not offered to open. */
  await page.getByText('Not available yet').click();
  await expect(page.locator('.ab-lib-na')).toContainText('Forecast vs Actual');
  await expect(cards.filter({ hasText: 'Forecast vs Actual' })).toHaveCount(0);
});

test('All reports: a star saves a favourite to the account and the Favourites filter shows it', async ({ page }) => {
  const { recorder } = await open(page, '/analytics/library');
  const card = page.getByTestId('lib-card').filter({ hasText: 'Daily Trend' });
  const saved = page.waitForRequest((r) => r.url().includes('/api/update-user-setting'));
  await card.getByRole('button', { name: 'Favourite Daily Trend' }).click();
  await saved;
  await expect.poll(() => lastAnalytics(recorder).favourites).toContain('/analytics/library?report=daily-trend');
  await expect(card.getByRole('button', { name: 'Favourite Daily Trend' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('group', { name: 'Show reports' }).getByRole('button', { name: /Favourites/ }).click();
  await expect(page.getByTestId('lib-card')).toHaveCount(1);
  await expect(page.getByTestId('lib-card')).toContainText('Daily Trend');

  /* The Overview lists it too, and opens the Library's table report. */
  await page.goto('/analytics');
  const panel = page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Favourite reports' }) });
  await panel.getByRole('link', { name: 'Daily Trend' }).click();
  await expect(page).toHaveURL(/\/analytics\/library\?report=daily-trend/);
  await expect(page.getByRole('heading', { name: 'Daily Trend', level: 1 })).toBeVisible();
});

test('All reports: opening reports fills Recently used, and old ?report= links still open', async ({ page }) => {
  const { recorder } = await open(page, '/analytics/phone/quality');
  await expect(page.getByRole('heading', { name: 'Call quality' })).toBeVisible();
  await expect.poll(() => lastAnalytics(recorder).recent, { timeout: 8000 }).toEqual(['/analytics/phone/quality']);

  await page.goto('/analytics/library?report=daily-trend&range=30d');
  await expect(page.getByRole('heading', { name: 'Daily Trend', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /Back to All reports/ })).toBeVisible();
  await expect(page.locator('.ab-lib-cols')).toContainText('Columns');
  /* The old screen's own catalogue and picker are gone; the Library is the catalogue. */
  await expect(page.getByRole('button', { name: /All reports \(/ })).toHaveCount(0);
  await fits(page, 'Daily Trend');
  await shot(page, 'lib-table-report');
  await expect.poll(() => lastAnalytics(recorder).recent, { timeout: 8000 }).toEqual(['/analytics/library?report=daily-trend', '/analytics/phone/quality']);

  await page.goto('/analytics/library');
  const recent = page.getByRole('group', { name: 'Recently used' });
  await expect(recent.getByRole('link')).toHaveText(['Daily Trend', 'Call quality']);

  /* A catalogue report a menu page took over forwards there, range kept. */
  await page.goto('/analytics/library?report=repeat-callers&range=30d');
  await expect(page).toHaveURL(/\/analytics\/phone\/calls\?tab=repeat&range=30d$/);
  await page.goto('/performance?view=reports&report=abandon-insights');
  await expect(page).toHaveURL(/\/analytics\/library\?report=abandon-insights$/);
  await expect(page.getByRole('heading', { name: 'Abandon Insights', level: 1 })).toBeVisible();
});

/* --------------------------------------------------------- My saved views */

const VIEWS = {
  analytics: {
    savedViews: [
      { id: 'view-1', name: 'Weekly queues', path: '/analytics/contact-centre/queues', query: 'range=7d', savedAt: '2026-10-10T09:00:00.000Z' },
      { id: 'view-2', name: 'Repeat callers this month', path: '/analytics/phone/calls', query: 'range=month&tab=repeat', savedAt: '2026-10-12T09:00:00.000Z' },
    ],
  },
};

test('My saved views: open, rename, duplicate, set as default and delete, all on the account', async ({ page }) => {
  const { recorder } = await open(page, '/analytics/library/saved', { settings: VIEWS });
  const rows = page.getByTestId('saved-view');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Repeat callers this month');
  await expect(rows.first()).toContainText('Calls & numbers');
  await expect(rows.first()).toContainText('This Month · Tab: Repeat');
  await fits(page, 'My saved views');
  await shot(page, 'lib-saved');

  /* Rename in place. */
  await rows.first().getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'New name for Repeat callers this month' }).fill('Repeat callers');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect.poll(() => lastAnalytics(recorder).savedViews?.find((v: any) => v.id === 'view-2')?.name).toBe('Repeat callers');
  await expect(rows.first()).not.toContainText('this month');

  /* Duplicate. */
  await rows.filter({ hasText: 'Weekly queues' }).getByRole('button', { name: 'Duplicate' }).click();
  await expect(rows).toHaveCount(3);
  await expect.poll(() => lastAnalytics(recorder).savedViews.map((v: any) => v.name)).toContain('Weekly queues (copy)');

  /* Default: the report opens with this view from the menu. */
  await rows.filter({ hasText: 'Repeat callers' }).getByRole('button', { name: 'Set as default' }).click();
  await expect(rows.filter({ hasText: 'Repeat callers' }).locator('.ab-tag')).toHaveText('Default');
  await expect.poll(() => lastAnalytics(recorder).defaultViews).toEqual({ '/analytics/phone/calls': 'view-2' });
  await page.goto('/analytics/phone/calls');
  await expect(page).toHaveURL(/\/analytics\/phone\/calls\?range=month&tab=repeat$/);
  /* A link with filters of its own opens as asked. */
  await page.goto('/analytics/phone/calls?range=7d');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/analytics\/phone\/calls\?range=7d$/);

  /* Open restores the filters. */
  await page.goto('/analytics/library/saved');
  await rows.filter({ hasText: 'Weekly queues (copy)' }).getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/analytics\/contact-centre\/queues\?range=7d$/);

  /* Delete asks in the page, and also clears the default. */
  await page.goto('/analytics/library/saved');
  const target = rows.filter({ hasText: 'Repeat callers' });
  await target.getByRole('button', { name: 'Delete Repeat callers' }).click();
  await expect(target.getByRole('alert')).toContainText('It is also this report’s default.');
  await target.getByRole('button', { name: 'Keep it' }).click();
  await expect(rows).toHaveCount(3);
  await target.getByRole('button', { name: 'Delete Repeat callers' }).click();
  await target.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect.poll(() => lastAnalytics(recorder).savedViews.map((v: any) => v.id)).not.toContain('view-2');
  expect(lastAnalytics(recorder).defaultViews).toEqual({});
});

test('My saved views: with none, the page says how to save one', async ({ page }) => {
  await open(page, '/analytics/library/saved');
  await expect(page.getByText('No saved views yet')).toBeVisible();
  await expect(page.getByText(/choose Save view at the top of the page/)).toBeVisible();
});

/* ------------------------------------------------------ Scheduled reports */

test('Scheduled reports: the company’s rows as they are, toggle, run now and delete with the server’s bodies', async ({ page }) => {
  const { sent } = await open(page, '/analytics/library/scheduled');
  const rows = page.getByTestId('schedule-row');
  await expect(rows).toHaveCount(2);
  const sample = rows.filter({ hasText: 'Daily call summary (sample)' });
  await expect(sample).toContainText('Call list · CSV');
  await expect(sample).toContainText('Every day at 07:00 Europe/London');
  await expect(sample).toContainText('Covers the 24 hours before it is sent');
  await expect(sample).toContainText('Paused');
  await expect(sample).toContainText('Sent');
  const weekly = rows.filter({ hasText: 'Weekly queue performance' });
  await expect(weekly).toContainText('Every Monday at 08:00 UTC');
  await expect(weekly).toContainText('and 1 more');
  await expect(weekly).toContainText('Failed');
  await expect(weekly).toContainText('media-api returned no upload URL');
  await expect(page.getByRole('tab', { name: /Scheduled reports/ })).toContainText('2');
  await fits(page, 'Scheduled reports');
  await shot(page, 'lib-scheduled');

  /* Toggle. */
  await sample.getByRole('switch', { name: 'Switch on Daily call summary (sample)' }).click();
  await expect.poll(() => sent.filter((s) => s.path === 'toggle').length).toBe(1);
  expect(sent.find((s) => s.path === 'toggle')!.body).toEqual({ uuid: '5eed0a11-sched-0', enabled: true });
  await expect(sample.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  await sample.getByRole('switch').click();
  await expect.poll(() => sent.filter((s) => s.path === 'toggle').length).toBe(2);
  expect(sent.filter((s) => s.path === 'toggle')[1].body).toEqual({ uuid: '5eed0a11-sched-0', enabled: false });

  /* Run now asks first, and says a paused schedule is switched on. */
  await sample.getByRole('button', { name: 'Run now' }).click();
  await expect(sample.getByRole('alert')).toContainText('within 15 minutes');
  await expect(sample.getByRole('alert')).toContainText('It is paused, so this also switches it back on.');
  await sample.getByRole('button', { name: 'Send now' }).click();
  await expect.poll(() => sent.filter((s) => s.path === 'run-now').length).toBe(1);
  expect(sent.find((s) => s.path === 'run-now')!.body).toEqual({ uuid: '5eed0a11-sched-0' });

  /* Delete asks in the page. */
  await weekly.getByRole('button', { name: 'Delete Weekly queue performance' }).click();
  await weekly.getByRole('button', { name: 'Cancel' }).click();
  expect(sent.filter((s) => s.path === 'delete')).toHaveLength(0);
  await weekly.getByRole('button', { name: 'Delete Weekly queue performance' }).click();
  await weekly.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(rows).toHaveCount(1);
  expect(sent.find((s) => s.path === 'delete')!.body).toEqual({ uuid: 'sched-2' });
});

test('Scheduled reports: New schedule sends exactly the fields the server takes, and Edit keeps the stored filters', async ({ page }) => {
  const { sent } = await open(page, '/analytics/library/scheduled');
  await expect(page.getByTestId('schedule-row')).toHaveCount(2);
  await page.getByRole('button', { name: 'New schedule' }).click();
  const drawer = page.getByRole('dialog', { name: 'New schedule' });
  await expect(drawer).toBeVisible();
  /* The footer stays in view on a 768-high laptop. */
  const save = drawer.getByRole('button', { name: 'Create schedule' });
  const box = await save.boundingBox();
  expect(box && box.y + box.height <= 768, 'Create schedule is in view').toBeTruthy();
  await shot(page, 'lib-schedule-drawer');

  await save.click();
  await expect(drawer).toContainText('Give the schedule a name');
  await expect(drawer).toContainText('Choose a report');
  expect(sent.filter((s) => s.path === 'create')).toHaveLength(0);

  await drawer.getByRole('textbox', { name: 'Name', exact: true }).fill('Monthly volume');
  await drawer.getByRole('combobox', { name: 'Report' }).selectOption('call-volume');
  await drawer.getByRole('combobox', { name: 'How often' }).selectOption('monthly');
  await drawer.getByRole('combobox', { name: 'Day of the month' }).selectOption('5');
  await drawer.getByRole('combobox', { name: 'Hour' }).selectOption('9');
  await drawer.getByRole('combobox', { name: 'Time zone' }).selectOption('UTC');
  await expect(drawer).toContainText('On the 5th of each month at 09:00 UTC. Each e-mail covers the month before it is sent.');
  const address = drawer.getByRole('textbox', { name: 'E-mail address to add' });
  await address.fill('not-an-address');
  await drawer.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(drawer).toContainText('is not an e-mail address');
  await address.fill('boss@example.invalid');
  await address.press('Enter');
  /* The last address left in the box is taken on Save. */
  await address.fill('second@example.invalid');
  await save.click();
  await expect(drawer).toHaveCount(0);
  const create = sent.find((s) => s.path === 'create')!.body;
  expect(create).toEqual({
    name: 'Monthly volume',
    report_type: 'call-volume',
    frequency: 'monthly',
    send_hour: 9,
    send_day: 5,
    timezone: 'UTC',
    recipients: ['boss@example.invalid', 'second@example.invalid'],
    enabled: true,
    filters: {},
  });
  await expect(page.getByTestId('schedule-row')).toHaveCount(3);

  /* Edit: the uuid, the changed field, and the row's own filters. */
  const sample = page.getByTestId('schedule-row').filter({ hasText: 'Daily call summary (sample)' });
  await sample.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit schedule' });
  await expect(edit).toContainText('range = previous_period');
  await edit.getByRole('textbox', { name: 'Name', exact: true }).fill('Daily call list');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toHaveCount(0);
  expect(sent.find((s) => s.path === 'update')!.body).toEqual({
    uuid: '5eed0a11-sched-0',
    name: 'Daily call list',
    report_type: 'call-list',
    frequency: 'daily',
    send_hour: 7,
    send_day: null,
    timezone: 'Europe/London',
    recipients: ['ada@example.invalid'],
    enabled: false,
    filters: { range: 'previous_period' },
  });
});

test('Scheduled reports: All reports › Schedule opens the drawer on that report', async ({ page }) => {
  await open(page, '/analytics/library');
  const queues = page.getByTestId('lib-card').filter({ has: page.locator('b', { hasText: /^Queues$/ }) }).filter({ hasText: 'Performance' });
  await queues.getByRole('link', { name: 'Schedule' }).click();
  const drawer = page.getByRole('dialog', { name: 'New schedule' });
  await expect(drawer.getByRole('combobox', { name: 'Report' })).toHaveValue('call-queue');
  await expect(page).toHaveURL(/\/analytics\/library\/scheduled$/);
});

test('Scheduled reports: a manager sees the list but cannot change it', async ({ page }) => {
  await open(page, '/analytics/library/scheduled', { role: 'MANAGER' });
  await expect(page.getByTestId('schedule-row')).toHaveCount(2);
  await expect(page.getByText('Only an administrator can create or change a schedule')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New schedule' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Run now' })).toHaveCount(0);
  await expect(page.getByRole('switch').first()).toBeDisabled();
  /* And All reports offers no Schedule button, only the hint. */
  await page.goto('/analytics/library');
  await expect(page.getByTestId('lib-card').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Schedule', exact: true })).toHaveCount(0);
});

/* --------------------------------------------------------- Recent exports */

test('Recent exports: an Export is noted on the account, listed, and Export again makes the file again', async ({ page }) => {
  const { recorder } = await open(page, '/analytics/library/saved', { settings: VIEWS });
  const exportBtn = page.getByRole('button', { name: 'Export' });
  await expect(exportBtn).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
  expect(download.suggestedFilename()).toMatch(/^my-saved-views-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect.poll(() => (lastAnalytics(recorder).exports || []).length).toBe(1);
  const note = lastAnalytics(recorder).exports[0];
  expect(note).toMatchObject({ name: 'My saved views', path: '/analytics/library/saved', query: '', rows: 2 });
  expect(note.file).toBe(download.suggestedFilename());

  await page.goto('/analytics/library/scheduled?tab=exports');
  const rows = page.getByTestId('export-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('My saved views');
  await expect(rows.first()).toContainText(note.file);
  await expect(page.getByText(/made in your browser, so the server keeps\s+no copy/)).toBeVisible();
  await fits(page, 'Recent exports');
  await shot(page, 'lib-exports');

  const [again] = await Promise.all([page.waitForEvent('download'), rows.first().getByRole('button', { name: 'Export again' }).click()]);
  expect(again.suggestedFilename()).toMatch(/^my-saved-views-/);
  await expect(page).toHaveURL(/\/analytics\/library\/saved$/);
  await expect.poll(() => (lastAnalytics(recorder).exports || []).length).toBe(2);
});

test('Recent exports: none yet says how to make one', async ({ page }) => {
  await open(page, '/analytics/library/scheduled?tab=exports');
  await expect(page.getByText('No exports yet')).toBeVisible();
});

/* ------------------------------------------------------------ dark theme */

test('dark theme: the Library pages and the drawer read in dark', async ({ page }) => {
  await open(page, '/analytics/library', { theme: 'dark', settings: VIEWS });
  await expect(page.getByTestId('lib-card').first()).toBeVisible();
  const bg = await page.getByTestId('lib-card').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg, 'a card is not drawn white in dark').not.toBe('rgb(255, 255, 255)');
  await shot(page, 'lib-all-dark');
  await page.goto('/analytics/library/saved');
  await expect(page.getByTestId('saved-view').first()).toBeVisible();
  await shot(page, 'lib-saved-dark');
  await page.goto('/analytics/library/scheduled');
  await expect(page.getByTestId('schedule-row').first()).toBeVisible();
  await shot(page, 'lib-scheduled-dark');
  await page.getByRole('button', { name: 'New schedule' }).click();
  const drawerBg = await page.getByRole('dialog', { name: 'New schedule' }).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(drawerBg).not.toBe('rgb(255, 255, 255)');
  await shot(page, 'lib-drawer-dark');
});

test('Scheduled: with the person filter and webhook on, a schedule is cut to chosen people and posts to a webhook', async ({ page }) => {
  const { sent } = await open(page, '/analytics/library/scheduled', {
    caps: { 'report-schedules-person': true, 'report-schedules-webhook': true },
    extra: (p) =>
      p.route('**/api/user/list', (route) =>
        route.fulfill(ok({ rows: [{ uuid: ME_UUID, first_name: 'Ada', last_name: 'Lovelace', extension: '1001' }, { uuid: 'person-grace', first_name: 'Grace', last_name: 'Hopper', extension: '1002' }], totalItems: 2, total: 2, totalPages: 1 })),
      ),
  });
  await expect(page.getByTestId('schedule-row')).toHaveCount(2);
  await page.getByRole('button', { name: 'New schedule' }).click();
  const drawer = page.getByRole('dialog', { name: 'New schedule' });
  await expect(drawer.getByTestId('schedule-people')).toBeVisible();
  await expect(drawer.getByText('also posts to a webhook')).toHaveCount(0);
  await drawer.getByRole('textbox', { name: 'Name', exact: true }).fill('Grace weekly');
  await drawer.getByRole('combobox', { name: 'Report', exact: true }).selectOption('call-list');
  await drawer.getByRole('combobox', { name: 'Add a person' }).selectOption({ label: 'Grace Hopper' });
  await expect(drawer.getByLabel('People in this schedule')).toContainText('Grace Hopper');
  await drawer.getByRole('textbox', { name: 'Webhook URL' }).fill('http://not-secure.example');
  await drawer.getByRole('textbox', { name: 'E-mail address to add' }).fill('lead@example.invalid');
  await drawer.getByRole('button', { name: 'Create schedule' }).click();
  await expect(drawer.getByText('A webhook must be an https:// address')).toBeVisible();
  await drawer.getByRole('textbox', { name: 'Webhook URL' }).fill('https://hooks.example.invalid/reports');
  await drawer.getByRole('button', { name: 'Create schedule' }).click();
  await expect.poll(() => sent.filter((x) => x.path === 'create').length).toBe(1);
  const body = sent.find((x) => x.path === 'create')!.body;
  expect(body.filters).toEqual({ user_uuids: ['person-grace'] });
  expect(body.webhook_url).toBe('https://hooks.example.invalid/reports');
  await shot(page, 'lib-schedule-person');
});
