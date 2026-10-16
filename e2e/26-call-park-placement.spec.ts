import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * Where Call Park lives.
 *
 * Parking is part of the phone, as in Dialpad's line inbox: the live lot is the
 * Phone screen's Parked tab (beside Keypad, Active Call, History, Recordings, Voicemails), the history is Analytics › Business Phone › Records › Call park log, and
 * /call-park (the full nine-slot board) stays for old links but reads as part of
 * Phone. It is no longer a channel of its own in the Interactions rail.
 */

const PARKED = {
  ok: true,
  rows: [
    {
      slot: '72',
      uuid: 'park-1',
      caller_number: '+14155550142',
      caller_name: 'Ana Lopez',
      seconds: 48,
      pickup: '*72',
      parked_by: '1002',
    },
  ],
};
const HELD = {
  ok: true,
  rows: [
    {
      holder_uuid: 'hold-1',
      holder_extension: '1005',
      caller_uuid: 'c-1',
      caller_number: '+14155550199',
      caller_name: '',
      seconds: 30,
    },
  ],
};
const EMPTY = { ok: true, rows: [] };

const REPORT = {
  success: true,
  totals: {
    parked: 12,
    picked_up: 9,
    timed_out: 2,
    abandoned: 1,
    other: 0,
    avg_wait_seconds: 41,
    max_wait_seconds: 130,
    pickup_rate: 75,
  },
  by_day: [],
  by_agent: [],
  by_slot: [],
  recent: [],
};

const open = async (
  page: Page,
  path: string,
  lots = PARKED,
  held = HELD,
  extra: Record<string, unknown> = {},
) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await mockApi(page, { socket: { acks: { 'park-lots': lots, 'held-calls': held } }, ...extra });
  await page.route(/\/api\/park\/report/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(REPORT) }),
  );
  await signedIn(page);
  await page.goto(path);
};

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR)
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
};

test('the Interactions rail no longer lists Call Park as a channel of its own', async ({
  page,
}) => {
  await open(page, '/phone');
  await expect(page.getByRole('link', { name: 'Phone', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call Park', exact: true })).toHaveCount(0);
});

test('the Phone screen has a Parked tab with every parked and held call', async ({ page }) => {
  await open(page, '/phone');
  await page.getByRole('tablist', { name: 'Phone' }).getByRole('tab', { name: 'Parked' }).click();
  const list = page.getByRole('region', { name: 'Parked calls' });
  await expect(list.getByText('Ana Lopez', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(list.getByText(/Parked by: .*1002/)).toBeVisible();
  await expect(list.getByRole('button', { name: /Pick up/ })).toBeVisible();
  await expect(list.getByText(/Held by: .*1005/)).toBeVisible();
  await expect(list.getByRole('button', { name: 'Take' })).toBeVisible();
  await expect(page.getByPlaceholder('Search contacts & calls…')).toBeHidden();
  await shot(page, 'phone-parked-tab');
});

test('the Parked tab says so when nothing is parked, and links to the full board', async ({
  page,
}) => {
  await open(page, '/phone?view=parked', EMPTY, EMPTY);
  await expect(page.getByText(/No calls are parked right now/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: 'Open the full park board' })).toHaveAttribute(
    'href',
    '/call-park',
  );
  await shot(page, 'phone-parked-empty');
});

test('going back to History brings the call list back', async ({ page }) => {
  await open(page, '/phone?view=parked', EMPTY, EMPTY);
  await page.getByRole('tablist', { name: 'Phone' }).getByRole('tab', { name: 'History' }).click();
  await expect(page.getByPlaceholder('Search contacts & calls…')).toBeVisible();
});

test('/call-park still opens, reads as part of Phone, and points to Phone and the report', async ({
  page,
}) => {
  await open(page, '/call-park', PARKED, HELD, {
    planFeatures: { reports: { IS_SHOW: true, action: { view: true } } },
  });
  await expect(page.getByRole('link', { name: 'Back to Phone' })).toHaveAttribute(
    'href',
    '/phone?view=parked',
  );
  await expect(page.getByRole('link', { name: 'Call Park report' })).toHaveAttribute(
    'href',
    '/analytics/phone/park',
  );
  await expect(page.getByRole('tab', { name: 'Report' })).toHaveCount(0);
  const phone = page.getByRole('link', { name: 'Phone', exact: true }).first();
  await expect(phone).toHaveClass(/bg-ucass-active-bg/);
  await shot(page, 'call-park-board');
});

test('people without Reports are not sent to a report they cannot open', async ({ page }) => {
  await open(page, '/call-park', PARKED, HELD, {
    planFeatures: { reports: { IS_SHOW: false, action: {} } },
  });
  await expect(page.getByRole('link', { name: 'Back to Phone' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call Park report' })).toHaveCount(0);
});

test('the Call Park report sits under Analytics › Business Phone, and the old address forwards to it', async ({ page }) => {
  await open(page, '/reports/call-park', PARKED, HELD, {
    planFeatures: { reports: { IS_SHOW: true, action: { view: true } } },
  });
  await expect(page).toHaveURL(/\/analytics\/phone\/park$/);
  await expect(page.getByRole('heading', { name: 'Call park log' })).toBeVisible();
  await expect(page.getByText('Calls parked')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call park log' })).toBeVisible();
  await shot(page, 'reports-call-park');
});
