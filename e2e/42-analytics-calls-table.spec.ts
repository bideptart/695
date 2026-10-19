import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Business Phone › Calls & numbers › All calls: the paged table of
 * the calls behind the tiles. The call list answers like tenant-api
 * (getCallListNew): rows, totalItems, call_stats; the internal list answers like
 * getLocalCallList. Paging, page size, the direction filter and search are all
 * asked of the server, with the same date range as the tiles.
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
const SUMMARY = {
  range: RANGE,
  scope: { level: 'company', role: 'ADMIN' },
  totals: { calls: 139, in: 90, out: 45, internal: 2, answered: 100, missed: 10, abandoned: 2, flowed_out: 0, voicemail: 3, blocked: 0, talk_seconds: 5000, charge: 1.5 },
  buckets: [{ start: `${today} 09:00`, in: 90, out: 45, internal: 2, missed: 12 }],
  heat: [{ dow: 1, hour: 9, count: 139 }],
  outcomes: [{ key: 'answered', status: 'Answered', count: 100 }],
};

const TOTAL = 137;
const at = (i: number) => `${today}T${String(8 + Math.floor(i / 60)).padStart(2, '0')}:${String(59 - (i % 60)).padStart(2, '0')}:00.000Z`;
const row = (i: number): Record<string, unknown> => {
  const kind = i % 4;
  const base = {
    id: i,
    sipcall_id: `call-${i}`,
    xml_cdr_uuid: `cdr-${i}`,
    start_stamp: at(i),
    extension: '1001',
    is_voicemail: 0,
    billsec: '00:01:05',
    billsectotal: 65,
    charge: '0.0200',
    chargeTotal: '0.0200',
    mos: 4.3,
    waitsec: '4',
  };
  if (kind === 0) return { ...base, direction: 'Inbound', caller_id_number: `+1415555${1000 + i}`, display_caller_number: `+1415555${1000 + i}`, contact_name: `Caller ${i}`, caller_destination: '+13159616248', via_did: '+13159616248', forward_type: 'QUEUE', forward_name: 'Support', is_missed: 0 };
  if (kind === 1) return { ...base, direction: 'Outbound', caller_id_number: '1001', display_caller_number: `+1212555${2000 + i}`, destination_number: `+1212555${2000 + i}`, contact_name: `Customer ${i}`, via_did: '+13159616248', mos: 3.2, forward_type: null };
  if (kind === 2) return { ...base, direction: 'Missed', billsec: '00:00:00', billsectotal: 0, charge: '0', chargeTotal: '0', mos: null, caller_id_number: `+1415555${1000 + i}`, display_caller_number: `+1415555${1000 + i}`, via_did: '+13159616248', forward_type: 'IVR', forward_name: 'Main menu', waitsec: null };
  return { ...base, direction: 'Inbound', is_voicemail: 1, caller_id_number: `+1415555${1000 + i}`, display_caller_number: `+1415555${1000 + i}`, via_did: '+13159616248', forward_type: 'VOICEMAIL', forward_value: '1001', mos: 3.8 };
};

const calls: any[] = [];
/* Only this table's own requests (its page sizes); other tiles read the list with their own limits. */
const mine = () => calls.filter((c) => [25, 50, 100].includes(c.limit));
let internalRows: any[] = [];
let callListEmpty = false;

const open = async (page: Page) => {
  calls.length = 0;
  internalRows = [];
  callListEmpty = false;
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: PLAN });
  await page.route(/\/api\/analytics\/capabilities/, (route) => route.fulfill(envelope({ 'calls-summary': true, 'calls-repeat': true, 'calls-dids': true })));
  await page.route(/\/api\/tenant\/report\/calls\/summary/, (route) => route.fulfill(envelope(SUMMARY)));
  await page.route(/\/api\/tenant\/local-call-list/, (route) => {
    const body = route.request().postDataJSON() || {};
    const rows = internalRows.slice((body.page - 1) * body.limit, body.page * body.limit);
    return route.fulfill(envelope({ limit: body.limit, currentPage: body.page, totalItems: internalRows.length, rows }));
  });
  await page.route(/\/api\/tenant\/report\/call-list/, (route) => {
    const body = route.request().postDataJSON() || {};
    calls.push(body);
    if (callListEmpty) return route.fulfill(envelope({ limit: body.limit, currentPage: 1, totalItems: 0, rows: [], call_stats: {} }));
    const dir = (body.filter || []).find((f: any) => f.key === 'direction')?.value;
    const all = Array.from({ length: TOTAL }, (_, i) => row(i)).filter((r) => !dir || r.direction === dir);
    const rows = all.slice((body.page - 1) * body.limit, body.page * body.limit);
    return route.fulfill(envelope({ limit: body.limit, currentPage: body.page, totalItems: all.length, rows, call_stats: { total_calls: all.length } }));
  });
  await signedIn(page);
  await page.goto('/analytics/phone/calls?tab=calls');
};

const table = (page: Page) => page.getByTestId('calls-table');

test('All calls: rows, columns, pager and no sideways page scroll', async ({ page }) => {
  await open(page);
  await expect(table(page).locator('tbody tr')).toHaveCount(25);
  await expect(page.getByTestId('calls-range')).toHaveText('1–25 of 137');
  for (const h of ['Time', 'Direction', 'From', 'To', 'Number', 'Route', 'Agent', 'Duration', 'Wait', 'Outcome', 'Quality', 'Cost']) {
    await expect(table(page).locator('thead th', { hasText: new RegExp(`^${h}`) })).toBeVisible();
  }
  const first = table(page).locator('tbody tr').first();
  await expect(first).toContainText('Incoming');
  await expect(first).toContainText('Caller 0');
  await expect(first).toContainText('Support');
  await expect(first).toContainText('Answered');
  await expect(first).toContainText('4.30');
  await expect(first).toContainText('0.02');
  await expect(table(page).getByText('Missed', { exact: true }).first()).toBeVisible();
  await expect(table(page).getByText('Voicemail', { exact: true }).first()).toBeVisible();
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return main ? main.scrollWidth - main.clientWidth : document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(2);
  expect(mine()[0]).toMatchObject({ page: 1, limit: 25, filter_date: { from: today, to: today } });
});

test('All calls: next page asks the server for page 2 with the same range', async ({ page }) => {
  await open(page);
  await expect(table(page).locator('tbody tr')).toHaveCount(25);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText('26–50 of 137');
  const p2 = mine().find((c) => c.page === 2);
  expect(p2).toBeTruthy();
  expect(p2.filter_date).toEqual(mine()[0].filter_date);
  await page.getByRole('button', { name: 'Last page' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText('126–137 of 137');
  await expect(table(page).locator('tbody tr')).toHaveCount(12);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
  await page.getByRole('button', { name: 'First page' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–25 of 137');
});

test('All calls: page size change restarts at page 1 with the new limit', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText('26–50 of 137');
  await page.getByLabel('Rows per page').selectOption('100');
  await expect(page.getByTestId('calls-range')).toHaveText('1–100 of 137');
  await expect(table(page).locator('tbody tr')).toHaveCount(100);
  expect(mine().some((c) => c.page === 1 && c.limit === 100)).toBeTruthy();
});

test('All calls: the type chips and search go to the server', async ({ page }) => {
  await open(page);
  await expect(table(page).locator('tbody tr')).toHaveCount(25);
  await page.getByRole('button', { name: 'Outgoing' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–25 of 34');
  expect(mine().at(-1).filter).toEqual([{ key: 'direction', value: 'Outbound' }]);
  await page.getByRole('button', { name: 'Missed', exact: true }).click();
  await expect.poll(() => mine().at(-1).filter?.[0]?.value).toBe('Missed');
  await page.getByRole('button', { name: 'Voicemail', exact: true }).click();
  await expect.poll(() => mine().at(-1).filter?.[0]?.value).toBe('Voicemail');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByLabel('Search calls by number or name').fill('Caller 4');
  await expect.poll(() => mine().at(-1).search).toBe('Caller 4');
});

test('All calls: internal calls are merged in All and listed under Internal', async ({ page }) => {
  await open(page);
  internalRows = [0, 1].map((i) => ({
    id: 900 + i,
    sipcall_id: `local-${i}`,
    direction: 'local',
    start_stamp: `${today}T10:3${i}:00.000Z`,
    caller_id_number: '1001',
    destination_number: '1002',
    extension: '1001',
    billsec: '00:00:30',
    billsectotal: 30,
    is_voicemail: 0,
    charge: '0',
    chargeTotal: '0',
  }));
  await page.reload();
  await expect(page.getByTestId('calls-range')).toHaveText('1–25 of 139');
  await expect(table(page).getByText('Internal', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Internal', exact: true }).click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
  await expect(table(page).locator('tbody tr')).toHaveCount(2);
});

test('All calls: an outgoing call names the person called, never the caller as callee', async ({ page }) => {
  await open(page);
  await page.route(/\/api\/tenant\/report\/call-list/, (route) => {
    const body = route.request().postDataJSON() || {};
    const base = { extension: '1001', is_voicemail: 0, billsec: '00:00:28', billsectotal: 28, charge: '0', chargeTotal: '0', mos: 4.4, via_did: '+13159616248', caller_id_number: '+13159616248', direction: 'Outbound', forward_type: null };
    /* The switch stamps the caller's own name on some outgoing calls, and a lead's name on others. */
    const rows = [
      { ...base, id: 1, sipcall_id: 'own-name', start_stamp: at(1), destination_number: '919004583988', display_caller_number: '919004583988', contact_name: 'Ada Lovelace' },
      { ...base, id: 2, sipcall_id: 'lead-name', start_stamp: at(2), destination_number: '+918600831958', display_caller_number: '+918600831958', contact_name: 'Test Lead' },
    ];
    return route.fulfill(envelope({ limit: body.limit, currentPage: 1, totalItems: rows.length, rows, call_stats: { total_calls: rows.length } }));
  });
  await page.reload();
  const own = table(page).locator('tr', { hasText: '919004583988' });
  await expect(own).toBeVisible();
  const toCellOwn = own.locator('td').nth(3);
  await expect(toCellOwn).toContainText('919004583988');
  await expect(toCellOwn).not.toContainText('Ada Lovelace');
  const lead = table(page).locator('tr', { hasText: '+918600831958' });
  await expect(lead.locator('td').nth(3)).toContainText('Test Lead');
});

test('All calls: empty state', async ({ page }) => {
  await open(page);
  callListEmpty = true;
  await page.reload();
  await expect(page.getByText('No calls match')).toBeVisible();
  await expect(page.getByTestId('calls-range')).toHaveText('0 calls');
});
