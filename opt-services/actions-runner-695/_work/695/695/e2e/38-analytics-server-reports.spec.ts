import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Business Phone on a server that has the exact call reports
 * (server/analytics-kits/apply-tenant-reports.sh). The pages used to count the
 * newest 1,000 calls in the browser; with the reports installed every figure
 * comes from tenant-api, counted over every call in the range.
 *
 * The answers below are the report shapes written down in
 * server/analytics-kits/CONTRACT-tenant.md, with figures picked so each tile
 * and table cell can be checked against them. Text messages are not in the
 * cost report (sms_charge is null): the page still counts them from the SMS log.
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

const envelope = (result: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ success: true, data: { message: 'Success.', result } }),
});

const today = new Date().toISOString().slice(0, 10);
const RANGE = { from: today, to: today, tz: 'UTC', interval: 'hour' };
const SCOPE = { level: 'company', role: 'ADMIN' };

const SUMMARY = {
  range: RANGE,
  scope: SCOPE,
  totals: { calls: 2005, in: 921, out: 940, internal: 144, answered: 674, missed: 147, abandoned: 42, flowed_out: 7, voicemail: 51, blocked: 0, talk_seconds: 285527, charge: 19.752 },
  buckets: [
    { start: `${today} 09:00`, in: 400, out: 500, internal: 44, missed: 90 },
    { start: `${today} 10:00`, in: 521, out: 440, internal: 100, missed: 99 },
  ],
  heat: [
    { dow: 1, hour: 9, count: 944 },
    { dow: 1, hour: 10, count: 1061 },
  ],
  outcomes: [
    { key: 'answered', status: 'Answered', count: 674 },
    { key: 'out_answered', status: 'Outgoing, answered', count: 636 },
    { key: 'abandoned', status: 'Abandoned in queue', count: 42 },
  ],
};
const REPEAT = {
  range: RANGE,
  scope: SCOPE,
  total_numbers: 1,
  total_calls: 30,
  rows: [{ number: '19143737206', name: 'Repeat Customer', calls: 30, answered: 17, abandoned: 9, voicemail: 1, queues: ['Support'], last_status: 'Answered', last_at: `${today}T10:00:00.000Z` }],
};
const DIDS = {
  range: RANGE,
  scope: SCOPE,
  sl_seconds: 20,
  rows: [
    { did: '+13159616248', label: 'Main line', routes_to: 'Support', office: 'Head office', calls: 858, offered: 858, answered: 640, abandoned: 160, abandon_pct: 18.65, voicemail: 51, flowed_out: 7, blocked: 0, answered_measured: 300, answered_unmeasured: 340, answered_within: 230, sl_pct: 50, out_calls: 163, talk_seconds: 180000, charge: 2.5, company_number: true },
    { did: '+12568081236', label: '', routes_to: '', office: '', calls: 14, offered: 14, answered: 2, abandoned: 12, abandon_pct: 85.71, voicemail: 0, flowed_out: 0, blocked: 0, answered_measured: 0, answered_unmeasured: 2, answered_within: 0, sl_pct: null, out_calls: 0, talk_seconds: 300, charge: 0, company_number: false },
  ],
};
const QUALITY = {
  range: RANGE,
  scope: SCOPE,
  thresholds: { good_above: 4, poor_below: 3.6 },
  measured: 1438,
  avg_mos: 4.17,
  poor: 84,
  poor_pct: 5.84,
  avg_jitter_ms: 3.2,
  answered: 1500,
  dropped: 4,
  bands: [
    { band: 'good', count: 1206 },
    { band: 'fair', count: 148 },
    { band: 'poor', count: 84 },
  ],
  by_direction: [
    { direction: 'in', label: 'Incoming', calls: 800, avg_mos: 4.2, poor: 40, jitter_ms: 3 },
    { direction: 'out', label: 'Outgoing', calls: 638, avg_mos: 4.13, poor: 44, jitter_ms: 3.5 },
  ],
  by_office: [{ office: 'Head office', calls: 1438, avg_mos: 4.17, poor: 84, jitter_ms: 3.2 }],
  worst: [{ sipcall_id: 'call-worst-1', user: 'Ada Lovelace', extension: '1001', direction: 'out', mos: 1.9, jitter_ms: 40, has_recording: true, start_stamp: `${today}T09:30:00.000Z` }],
};
const COST = {
  range: RANGE,
  scope: SCOPE,
  calls: 2005,
  billed_calls: 428,
  call_charge: 19.75,
  sms_charge: null,
  out_minutes: 1514,
  out_seconds: 90840,
  by_day: [{ day: today, calls: 19.75, billed_calls: 428, sms: null }],
  by_number: [
    { did: '+13159616248', label: 'Main line', billed_calls: 160, calls: 163, charge: 7.5, talk_seconds: 3600 },
    { did: '', label: 'No number (extension caller ID)', billed_calls: 268, calls: 777, charge: 12.25, talk_seconds: 7200 },
  ],
  by_office: [{ office: 'Head office', calls: 2005, out_minutes: 1514, call_charge: 19.75, sms_charge: null }],
};
const USERS = {
  range: RANGE,
  scope: SCOPE,
  rows: [
    { user_uuid: ME_UUID, extension: '1001', in: 61, out: 72, internal: 9, missed: 5, voicemail: 3, talk_seconds: 7260, sms_sent: null, sms_received: null },
    { user_uuid: OTHER_UUID, extension: '1002', in: 40, out: 12, internal: 4, missed: 2, voicemail: 1, talk_seconds: 3600, sms_sent: null, sms_received: null },
  ],
};

/* Five texts at 0.01 each: SMS charges read 0.05 from the message log. */
const SMS_ROWS = [1, 2, 3, 4, 5].map((i) => ({
  uuid: `sms-${i}`,
  direction: 'Outbound',
  dlrStatus: 'Delivered',
  messageMimeType: 'text',
  messageCost: 0.01,
  messages: [{ from: '+12125550100', to: '+14155550101', metaData: { direction: 'Outbound', timestamp: `${today}T09:0${i}:00.000Z` } }],
}));

const asked: string[] = [];
const open = async (page: Page, path: string) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: PLAN });
  /* Registered after the mock, so these answer first. */
  await page.route(/\/api\/analytics\/capabilities/, (route) =>
    route.fulfill(envelope({ 'calls-summary': true, 'calls-repeat': true, 'calls-dids': true, 'calls-quality': true, 'calls-cost': true, 'calls-users': true })),
  );
  const reports: Record<string, unknown> = { summary: SUMMARY, 'repeat-callers': REPEAT, dids: DIDS, quality: QUALITY, cost: COST, users: USERS };
  await page.route(/\/api\/tenant\/report\/calls\/([a-z-]+)/, (route) => {
    const name = /\/report\/calls\/([a-z-]+)/.exec(route.request().url())?.[1] || '';
    asked.push(name);
    const body = route.request().postDataJSON() || {};
    expect(body.from, `report/calls/${name} is asked for a range`).toBeTruthy();
    return reports[name] ? route.fulfill(envelope(reports[name])) : route.fulfill({ status: 404, body: '{}' });
  });
  await page.route(/\/api\/v1\/sms\/logs/, (route) => route.fulfill(envelope({ rows: SMS_ROWS, totalItems: SMS_ROWS.length })));
  await signedIn(page);
  await page.goto(path);
};

const tile = (page: Page, label: string) =>
  page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) }).locator('.ab-kv');

const fits = async (page: Page, path: string) => {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `${path} has no sideways scroll at 1366 wide`).toBeLessThanOrEqual(2);
};

test('Calls & numbers: tiles, outcomes, repeat callers and numbers come from the server reports', async ({ page }) => {
  await open(page, '/analytics/phone/calls');
  await expect(tile(page, 'Calls')).toHaveText('2,005');
  await expect(tile(page, 'Incoming')).toHaveText('921');
  await expect(tile(page, 'Internal')).toHaveText('144');
  await expect(tile(page, 'Missed or abandoned')).toHaveText('189');
  await expect(page.getByText(/Counted from the latest/)).toHaveCount(0);
  await fits(page, '/analytics/phone/calls');

  await page.getByRole('tab', { name: 'Outcomes' }).click();
  await expect(page.getByRole('cell', { name: 'Abandoned in queue' })).toBeVisible();

  await page.getByRole('tab', { name: 'Repeat callers' }).click();
  await expect(page.getByText('Repeat Customer')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Support' })).toBeVisible();

  await page.getByRole('tab', { name: 'Numbers (DNIS)' }).click();
  await expect(page.getByRole('row', { name: /^Number Name Routes to/ })).toContainText('SL % (20s)');
  const main = page.getByRole('row', { name: /\+13159616248/ });
  await expect(main).toContainText('Main line');
  await expect(main).toContainText('50.0%');
  await expect(page.getByRole('row', { name: /\+12568081236/ })).toContainText('Not measured');
  await fits(page, '/analytics/phone/calls?tab=numbers');
});

test('Call quality: bands are named, and the split is by direction', async ({ page }) => {
  await open(page, '/analytics/phone/quality');
  await expect(tile(page, 'Average MOS')).toHaveText('4.17');
  await expect(tile(page, 'Calls measured')).toHaveText('1,438');
  await expect(page.getByText('Good (4.0 or more)')).toBeVisible();
  await expect(page.getByText('Poor (below 3.6)')).toBeVisible();
  const byDirection = page.locator('.ab-panel', { hasText: 'By direction' });
  await expect(byDirection.getByRole('row', { name: /Incoming/ })).toContainText('800');
  await expect(page.getByText('By device')).toHaveCount(0);
  /* P44 (24 Oct 2026): a worst call reads as its time, person and direction; the Call-ID is in the export only. */
  const worst = page.locator('.ab-panel', { hasText: 'Worst calls' }).getByRole('row', { name: /Ada Lovelace/ });
  await expect(worst).toContainText('Outgoing');
  await expect(worst.getByRole('link')).toHaveAttribute('href', /call=call-worst-1/);
  await expect(page.getByRole('cell', { name: 'call-worst-1' })).toHaveCount(0);
  await fits(page, '/analytics/phone/quality');
});

test('Usage & cost: call charges from the report, texts from the message log, and a by-number table', async ({ page }) => {
  await open(page, '/analytics/phone/cost');
  await expect(tile(page, 'Call charges')).toContainText('19.75');
  await expect(tile(page, 'SMS charges')).toContainText('0.05');
  await expect(tile(page, 'Total spend')).toContainText('19.80');
  await expect(tile(page, 'Outgoing minutes')).toHaveText('1,514');
  const byNumber = page.locator('.ab-panel', { hasText: 'By number' });
  await expect(byNumber.getByRole('row', { name: /\+13159616248/ })).toContainText('7.50');
  await expect(byNumber.getByText('No number (extension caller ID)')).toBeVisible();
  const byOffice = page.locator('.ab-panel', { hasText: 'By office' });
  await expect(byOffice.getByRole('row').first()).toContainText('Call charges');
  await expect(byOffice.getByText('SMS charges')).toHaveCount(0);
  await expect(page.getByText(/Text charges come from the message log/)).toBeVisible();
  await fits(page, '/analytics/phone/cost');
});

test('People & groups: per-person figures from the users report, no empty text columns', async ({ page }) => {
  await open(page, '/analytics/phone/people');
  const ada = page.getByRole('row', { name: /Ada Lovelace/ });
  await expect(ada).toContainText('61');
  await expect(ada).toContainText('72');
  await expect(page.getByRole('row', { name: /Grace Hopper/ })).toContainText('40');
  await expect(page.getByText('SMS sent')).toHaveCount(0);
  expect(asked).toContain('users');
  await fits(page, '/analytics/phone/people');
});
