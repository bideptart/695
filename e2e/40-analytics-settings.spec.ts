import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Settings › Targets & settings (owner, 19 Oct 2026: "this is not
 * a guide, this is an application").
 *
 * The page edits the company's Analytics targets, saved in the company-settings
 * section `analytics_targets` (POST /api/tenant/user/company-settings/get|save,
 * tenant-api: everyone reads, ADMIN saves). These journeys check that it loads
 * what is stored, sends the whole section with its version on Save, resets a
 * field to its default, refuses a bad value, guards unsaved changes, keeps the
 * Save bar in view on a 1366x768 laptop, is read-only for a manager - and that
 * a saved value reaches a page that uses it (the Overview's call-quality and
 * Captain rules).
 */

const PATH = '/analytics/settings/definitions';

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const QUEUES = [
  {
    _id: 'q-sales',
    name: 'Sales',
    type: 'QUEUE',
    settings: { after_call: { service_level: { enabled: true, percent: 90, seconds: 15, short_abandon_seconds: 3 } } },
  },
  { _id: 'q-support', name: 'Support', type: 'QUEUE', settings: {} },
  { _id: 'q-camp', name: 'Autumn campaign', type: 'CAMPAIGN', settings: {} },
];

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

type Store = { settings: Record<string, unknown> | null; version: number; saves: any[] };

const open = async (page: Page, opts: { role?: 'ADMIN' | 'MANAGER'; stored?: Record<string, unknown> | null; path?: string } = {}) => {
  const role = opts.role || 'ADMIN';
  const store: Store = { settings: opts.stored === undefined ? { mosGood: 4.2, captainSolvedGoalPct: 65 } : opts.stored, version: 3, saves: [] };
  await mockApi(page, {
    planFeatures: PLAN,
    myRecord:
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
          },
  });
  await page.route('**/api/tenant/user/company-settings/get', (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.section !== 'analytics_targets') return route.fallback();
    if (!store.settings) return route.fulfill(json({ success: false, message: 'No settings saved for section "analytics_targets"' }, 404));
    return route.fulfill(json({ status: true, message: 'Success', data: { result: { section: 'analytics_targets', settings: store.settings, version: store.version } } }));
  });
  await page.route('**/api/tenant/user/company-settings/save', (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.section !== 'analytics_targets') return route.fallback();
    store.saves.push(body);
    store.settings = body.settings;
    store.version += 1;
    return route.fulfill(json({ status: true, message: 'Saved', data: { result: { section: 'analytics_targets', version: store.version } } }));
  });
  await page.route('**/api/call-queue/list', (route) =>
    route.fulfill(json({ status: true, message: 'Success', data: { result: { rows: QUEUES, total: QUEUES.length } } })),
  );
  await signedIn(page);
  await page.goto(opts.path || PATH);
  return store;
};

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const bar = (page: Page) => page.getByRole('region', { name: 'Save changes' });

test('admin: loads the stored targets over the defaults, edits one and saves the whole section with its version', async ({ page }) => {
  const store = await open(page);
  await expect(page.getByRole('heading', { name: 'Targets & settings', level: 1 })).toBeVisible();
  /* Stored values, and defaults for what is not stored. */
  await expect(field(page, 'Good call from')).toHaveValue('4.2');
  await expect(field(page, 'Poor call below')).toHaveValue('3.6');
  await expect(field(page, 'Solved by AI goal')).toHaveValue('65');
  await expect(field(page, 'Adherence goal')).toHaveValue('90');
  await expect(field(page, 'Out-of-adherence alert after')).toHaveValue('5');
  await expect(field(page, 'Occupancy target')).toHaveValue('85');
  await expect(field(page, 'Near-goal band')).toHaveValue('8');
  /* The long glossary is gone: at most a folded list of one-liners. */
  await expect(page.getByText('How figures are counted')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Definitions' })).toHaveCount(0);

  /* Queue goals are read here and edited on the queue. */
  const sales = page.getByRole('row', { name: /Sales/ });
  await expect(sales).toContainText('90% within 15 s');
  await expect(sales).toContainText('Under 3 s left out');
  await expect(sales.getByRole('link', { name: 'Edit in queue settings' })).toHaveAttribute('href', '/admin-settings/phone/queues/q-sales/routing');
  await expect(page.getByRole('row', { name: /Support/ })).toContainText('No goal · measured at 20 s');
  await expect(page.getByRole('row', { name: /Autumn campaign/ })).toContainText('Set by its campaign');

  const save = bar(page).getByRole('button', { name: 'Save changes' });
  await expect(save).toBeDisabled();
  await field(page, 'Solved by AI goal').fill('70');
  await expect(bar(page)).toContainText('One unsaved change: Solved by AI goal');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Targets saved. Every Analytics page now uses them.')).toBeVisible();
  await expect(bar(page)).toContainText('No unsaved changes.');

  expect(store.saves).toHaveLength(1);
  const body = store.saves[0];
  expect(body.section).toBe('analytics_targets');
  expect(body.version).toBe(3);
  expect(body.settings).toEqual({
    adherenceGoalPct: 90,
    outOfAdherenceMinutes: 5,
    occupancyTargetPct: 85,
    captainSolvedGoalPct: 70,
    mosGood: 4.2,
    mosPoor: 3.6,
    nearGoalPts: 8,
  });
});

test('admin: Reset puts one field back to its default, a bad value blocks Save, Discard undoes everything', async ({ page }) => {
  await open(page);
  const good = field(page, 'Good call from');
  await page.getByRole('button', { name: 'Reset Good call from to default (4.0 MOS)' }).click();
  await expect(good).toHaveValue('4.0');
  await expect(bar(page)).toContainText('One unsaved change: Good call from');

  await field(page, 'Poor call below').fill('4.3');
  await expect(page.getByText('Must be below the good-call score.')).toBeVisible();
  await expect(bar(page)).toContainText('Fix the highlighted value to save.');
  await expect(bar(page).getByRole('button', { name: 'Save changes' })).toBeDisabled();

  await field(page, 'Adherence goal').fill('120');
  await expect(page.getByText('Enter 50 to 100.')).toBeVisible();

  await bar(page).getByRole('button', { name: 'Discard' }).click();
  await expect(good).toHaveValue('4.2');
  await expect(field(page, 'Adherence goal')).toHaveValue('90');
  await expect(bar(page)).toContainText('No unsaved changes.');
});

test('admin: a section nobody saved yet opens on the defaults and saves without a version', async ({ page }) => {
  const store = await open(page, { stored: null });
  await expect(field(page, 'Good call from')).toHaveValue('4.0');
  await expect(field(page, 'Solved by AI goal')).toHaveValue('60');
  await field(page, 'Occupancy target').fill('80');
  await bar(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Targets saved. Every Analytics page now uses them.')).toBeVisible();
  expect(store.saves[0].version).toBeUndefined();
  expect(store.saves[0].settings.occupancyTargetPct).toBe(80);
});

test('admin: leaving with unsaved changes asks first', async ({ page }) => {
  await open(page);
  await field(page, 'Near-goal band').fill('5');
  const menu = page.getByRole('complementary', { name: 'Analytics menu' });
  await menu.getByRole('link', { name: 'Overview' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Leave without saving?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(new RegExp(`${PATH}$`));
  await expect(field(page, 'Near-goal band')).toHaveValue('5');
  await menu.getByRole('link', { name: 'Overview' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard and leave' }).click();
  await expect(page).toHaveURL(/\/analytics$/);
});

for (const size of [
  { width: 1366, height: 768 },
  { width: 1365, height: 615 },
]) {
  test(`admin: the Save bar is in view at ${size.width}x${size.height}, at the top and the bottom of the page`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    await field(page, 'Solved by AI goal').fill('72');
    const save = bar(page).getByRole('button', { name: 'Save changes' });
    const inView = async () => {
      const box = await save.boundingBox();
      expect(box, 'Save button has a box').not.toBeNull();
      expect(box!.y + box!.height, 'Save button bottom inside the window').toBeLessThanOrEqual(size.height);
      expect(box!.y, 'Save button top inside the window').toBeGreaterThanOrEqual(0);
    };
    await page.evaluate(() => document.querySelector('.ab-main')?.scrollTo(0, 0));
    await inView();
    await page.evaluate(() => {
      const main = document.querySelector('.ab-main');
      main?.scrollTo(0, main.scrollHeight);
    });
    await inView();
    const overflow = await page.evaluate(() => {
      const main = document.querySelector('.ab-main');
      return main ? main.scrollWidth - main.clientWidth : 0;
    });
    expect(overflow, 'no sideways scroll').toBeLessThanOrEqual(2);
  });
}

test('manager: sees the targets read-only, with a note and no Save bar', async ({ page }) => {
  await open(page, { role: 'MANAGER' });
  await expect(page.getByRole('heading', { name: 'Targets & settings', level: 1 })).toBeVisible();
  await expect(page.getByText('Only the account owner can change these.')).toBeVisible();
  await expect(field(page, 'Good call from')).toHaveValue('4.2');
  await expect(field(page, 'Good call from')).toHaveAttribute('readonly', '');
  await expect(page.getByRole('button', { name: /Reset .* to default/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Save changes' })).toHaveCount(0);
});

test('saved targets reach the pages that use them: the Overview call-quality and Captain rules', async ({ page }) => {
  await open(page, { stored: { mosGood: 4.4, mosPoor: 4.1, captainSolvedGoalPct: 72, nearGoalPts: 5 }, path: '/analytics' });
  await expect(page.locator('.ab-ov-card[data-product="phone"] .ab-ov-rule')).toContainText('4.4 MOS or more is on track');
  await expect(page.locator('.ab-ov-card[data-product="captain"] .ab-ov-rule')).toContainText('against the 72% goal');
  await expect(page.locator('.ab-ov-card[data-product="cc"] .ab-ov-rule')).toContainText(/Rule: service level/);
});

test('screenshots: Targets & settings, light and dark', async ({ page }) => {
  const dir = process.env.SHOTS_DIR;
  test.skip(!dir, 'SHOTS_DIR not set');
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await expect(field(page, 'Good call from')).toHaveValue('4.2');
  await page.screenshot({ path: `${dir}/settings-light-clean.png` });
  await field(page, 'Solved by AI goal').fill('70');
  await page.screenshot({ path: `${dir}/settings-light.png` });
  await page.evaluate(() => document.querySelector('.ab-main')?.scrollTo(0, 10_000));
  await page.screenshot({ path: `${dir}/settings-light-bottom.png` });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.evaluate(() => document.querySelector('.ab-main')?.scrollTo(0, 0));
  await page.screenshot({ path: `${dir}/settings-dark.png` });
  await page.evaluate(() => document.querySelector('.ab-main')?.scrollTo(0, 10_000));
  await page.getByText('How figures are counted').click();
  await page.evaluate(() => document.querySelector('.ab-main')?.scrollTo(0, 10_000));
  await page.screenshot({ path: `${dir}/settings-dark-bottom.png` });
  await bar(page).getByRole('button', { name: 'Discard' }).click();
  await page.evaluate(() => document.querySelector('.ab-main')?.scrollTo(0, 0));
  await page.screenshot({ path: `${dir}/settings-dark-clean.png` });
});
