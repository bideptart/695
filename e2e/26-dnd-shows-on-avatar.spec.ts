import { test, expect, type Page } from '@playwright/test';

type Json = Record<string, unknown>;
import { mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/* Do Not Disturb turned on from My Phone - the switch, or the schedule while
   it is in force - sends callers to voicemail exactly as the "Do not disturb"
   status does. The avatar used to keep its green "Available" dot, so people
   could not tell their calls were being held back (owner, 9 Oct 2026). */

const UTC = { operational_hours: { regional: { timezone: { label: 'UTC', value: 'UTC' } } } };

const hhmm = (offsetMinutes: number) => {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
const EVERY_DAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/* The signed-in user's record with `call_forwarding` and `settings` laid over
   what the mock sends, and a live presence of Available for extension 1001. */
const openAs = async (page: Page, path: string, record: { call_forwarding?: Json; settings?: Json }) => {
  await mockApi(page, { socket: {}, myRecord: record });
  await signedIn(page);
  await page.goto(path);
  await expect.poll(() => socketConnected(page), { message: 'the page never connected its socket' }).toBe(true);
  socketEmits(page, 'user-presence-list', [{ userId: '1001', online: true, status: 'online', onCall: false }]);
};

const headerDot = (page: Page) => page.getByRole('button', { name: 'Ada Lovelace' }).locator('[data-status="dnd"]');

const statusRow = async (page: Page) => {
  await page.getByRole('button', { name: 'Ada Lovelace' }).click();
  return page.getByText('Status', { exact: true }).locator('..');
};

test('nothing set: Available, green dot', async ({ page }) => {
  await openAs(page, '/dashboard', { call_forwarding: { dnd: false }, settings: UTC });
  await expect(page.getByRole('button', { name: 'Ada Lovelace' }).locator('.bg-green-500')).toBeVisible();
  await expect(headerDot(page)).toHaveCount(0);
  const row = await statusRow(page);
  await expect(row).toContainText('Available');
  await expect(row.getByRole('button', { name: 'Change' })).toHaveCount(0);
});

test('the My Phone switch on: the dot and the status say Do not disturb', async ({ page }) => {
  await openAs(page, '/dashboard', { call_forwarding: { dnd: true }, settings: UTC });
  await expect(headerDot(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ada Lovelace' })).toHaveAttribute(
    'title',
    'Do not disturb · Turned on in My Phone',
  );
  const row = await statusRow(page);
  await expect(row).toContainText('Do not disturb');
  await expect(row).toContainText('Turned on in My Phone');
  await row.getByRole('button', { name: 'Change' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/account\/phone/);
});

test('the schedule in force: Do not disturb until its end, and My Phone says so', async ({ page }) => {
  const schedule = { enabled: true, days: EVERY_DAY, start: hhmm(-30), end: hhmm(30) };
  await openAs(page, '/dashboard', { call_forwarding: { dnd: false, dnd_schedule: schedule }, settings: UTC });
  await expect(headerDot(page)).toBeVisible();
  const row = await statusRow(page);
  await expect(row).toContainText('Do not disturb');
  await expect(row).toContainText('On a schedule until');
  await row.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByText(/On now · schedule until/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Times are in UTC.')).toBeVisible();
});

test('a schedule not in force right now: still Available', async ({ page }) => {
  const schedule = { enabled: true, days: EVERY_DAY, start: hhmm(60), end: hhmm(90) };
  await openAs(page, '/dashboard', { call_forwarding: { dnd: false, dnd_schedule: schedule }, settings: UTC });
  const row = await statusRow(page);
  await expect(row).toContainText('Available');
  await expect(headerDot(page)).toHaveCount(0);
});

test('a schedule with no timezone: not followed, and My Phone says why', async ({ page }) => {
  const schedule = { enabled: true, days: EVERY_DAY, start: hhmm(-30), end: hhmm(30) };
  await openAs(page, '/admin-settings/account/phone', { call_forwarding: { dnd: false, dnd_schedule: schedule }, settings: {} });
  await expect(page.getByText(/No timezone is set, so this schedule is not followed yet/)).toBeVisible({ timeout: 20_000 });
  await expect(headerDot(page)).toHaveCount(0);
});
