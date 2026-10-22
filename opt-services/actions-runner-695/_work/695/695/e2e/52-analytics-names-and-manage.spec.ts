import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Every Analytics menu item says what it is, once: Contact centre used to list
 * "Queues" and "Agents" twice (the live pages and the performance reports).
 * The live pages are now "… now", the reports "… performance", and the
 * schedule and time-off editor is in the menu under Workforce › Planning, so
 * the menu shows where you are while editing.
 *
 * The editor's header reads like every other Analytics page at the owner's
 * 1366×768: back link, title, tabs, one toolbar row (the week on the left,
 * search and Publish week on the right), then the tiles and the table.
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

type Role = 'ADMIN' | 'AGENT';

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
        },
      };

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

const today = () => new Date().toISOString().slice(0, 10);

const open = async (page: Page, role: Role, path: string) => {
  await mockApi(page, { planFeatures: PLAN, myRecord: asRole(role) });
  /* A published week: nothing left to publish, so Publish week is off. */
  await page.route('**/api/call-queue/workforce/schedule/list', (route) =>
    route.fulfill(json({ status: true, data: { rows: [{ user_uuid: ME_UUID, date: today(), blocks: [{ start: '09:00', end: '17:00', code: 'on_queue' }], published: true }] } })),
  );
  await page.route('**/api/call-queue/workforce/timeoff/list', (route) => route.fulfill(json({ status: true, data: { rows: [] } })));
  await signedIn(page);
  await page.goto(path);
};

const menu = (page: Page) => page.getByRole('complementary', { name: 'Analytics menu' });

/** Unfolds every product and reads every item name in the menu, top to bottom. */
const allNames = async (page: Page) => {
  const buttons = menu(page).locator('button.ab-pbtn');
  await expect(buttons.first()).toBeVisible();
  const n = await buttons.count();
  for (let i = 0; i < n; i += 1) {
    const b = buttons.nth(i);
    if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
    await expect(b).toHaveAttribute('aria-expanded', 'true');
  }
  return menu(page).locator('a.ab-link > span:not(.ab-b)').allTextContents();
};

const repeated = (names: string[]) => names.filter((name, i) => names.indexOf(name) !== i);

test('admin: no two menu items share a name, and Contact centre says live or performance', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics');
  const names = await allNames(page);
  expect(names.length).toBeGreaterThan(30);
  expect(repeated(names), 'names used twice in the menu').toEqual([]);

  const cc = menu(page).locator('.ab-prod', { has: page.locator('.ab-pl b', { hasText: /^Contact centre$/ }) });
  await expect(cc.locator('a.ab-link > span:not(.ab-b)')).toHaveText([
    'Queues now', 'Agents now', 'Monitoring', 'Callbacks', 'Campaigns now', 'Coaching',
    'Queue performance', 'Agent performance', 'Digital channels', 'IVR flows', 'Outbound campaigns',
    'Quality',
  ]);
  const wf = menu(page).locator('.ab-prod', { has: page.locator('.ab-pl b', { hasText: /^Workforce$/ }) });
  await expect(wf.locator('.ab-grp', { has: page.locator('.ab-gh', { hasText: /^Planning/ }) }).locator('a.ab-link > span:not(.ab-b)')).toHaveText([
    'Schedules', 'Coverage & staffing', 'Time off', 'Edit schedules & time off',
  ]);
});

test('agent: their own names are unique too', async ({ page }) => {
  await open(page, 'AGENT', '/analytics');
  const names = await allNames(page);
  expect(repeated(names), 'names used twice in the menu').toEqual([]);
  expect(names).toContain('My queues now');
  expect(names).toContain('My performance');
  expect(names).toContain('Request time off');
});

test('the page titles are the menu names', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/contact-centre/queues');
  await expect(page.locator('h1').first()).toHaveText(/^Queue performance/);
  for (const [path, title] of [
    ['/analytics/contact-centre/queues-live', /^Queues now/],
    ['/analytics/contact-centre/agents-live', /^Agents now/],
    ['/analytics/contact-centre/campaigns-live', /^Campaigns now/],
    ['/analytics/contact-centre/agents', /^Agent performance/],
    ['/analytics/contact-centre/outbound', /^Outbound campaigns/],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('h1').first(), path).toHaveText(title);
  }
});

test('Edit schedules & time off is lit in the menu on both tabs; Schedules is lit on its own page only', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/manage');
  const lit = menu(page).locator('a.ab-link.on');
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveText('Edit schedules & time off');
  await expect(lit).toHaveAttribute('href', '/analytics/workforce/manage');

  await page.goto('/analytics/workforce/manage?tab=time-off');
  await expect(page.getByText('Ask for time off')).toBeVisible();
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveText('Edit schedules & time off');

  await page.goto('/analytics/workforce/schedules');
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveText('Schedules');
});

test('narrow window: the page select names Edit schedules & time off while it is open', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await open(page, 'ADMIN', '/analytics/workforce/manage');
  const select = page.getByRole('combobox', { name: 'Analytics page' });
  await expect(select).toBeVisible();
  await expect(select).toHaveValue('/analytics/workforce/manage');
  await select.selectOption('/analytics/workforce/schedules');
  await expect(page).toHaveURL(/\/analytics\/workforce\/schedules$/);
});

const top = async (page: Page, what: string, selector: string) => {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, `${what} is drawn`).toBeTruthy();
  return box!;
};

const noSidewaysScroll = async (page: Page, what: string) => {
  const wide = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, main ? main.scrollWidth - main.clientWidth : 0);
  });
  expect(wide, `${what} scrolls sideways`).toBeLessThanOrEqual(1);
};

test('1366×768: back link, title, tabs, toolbar, tiles and table read in that order, on both tabs', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/manage');
  const main = '.ab-main';
  await expect(page.locator(main).getByRole('link', { name: 'Back to Schedules' })).toBeVisible();
  await expect(page.locator('h1').first()).toHaveText(/^Edit schedules & time off/);
  await expect(page.getByTestId('cc-schedules-summary')).toBeVisible();

  const back = await top(page, 'back link', `${main} .ab-back`);
  const title = await top(page, 'title', `${main} h1`);
  const tabs = await top(page, 'tabs', `${main} [role="tablist"]`);
  const bar = await top(page, 'toolbar', `${main} .analytics-report-page__toolbar`);
  const tiles = await top(page, 'tiles', '[data-testid="cc-schedules-summary"]');
  const table = await top(page, 'table', `${main} table`);
  expect(back.y + back.height).toBeLessThanOrEqual(title.y + 1);
  expect(title.y + title.height).toBeLessThanOrEqual(tabs.y + 1);
  expect(tabs.y + tabs.height).toBeLessThanOrEqual(bar.y + 1);
  expect(bar.y + bar.height).toBeLessThanOrEqual(tiles.y + 1);
  expect(tiles.y + tiles.height).toBeLessThanOrEqual(table.y + 1);

  /* One row at this width: the week on the left, search and Publish week on the right. */
  const toolbar = page.locator(`${main} .analytics-report-page__toolbar`);
  const prev = await toolbar.getByRole('button', { name: /Previous week/ }).boundingBox();
  const search = await toolbar.getByPlaceholder('Search people').boundingBox();
  const publish = toolbar.getByRole('button', { name: /Publish week/ });
  const pub = await publish.boundingBox();
  expect(Math.abs(prev!.y - pub!.y), 'the toolbar is one row').toBeLessThan(6);
  expect(search!.x).toBeGreaterThan(prev!.x);
  expect(pub!.x + pub!.width).toBeGreaterThan(bar.x + bar.width - 24);
  /* Nothing left to publish: off, and it says why. */
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAttribute('title', /no drafts/);
  await expect(publish).toHaveCSS('cursor', 'not-allowed');
  /* Nothing of the editor's controls is left beside the title. */
  await expect(page.locator(`${main} .analytics-report-page__header .analytics-report-page__filters`)).toHaveCount(0);
  await noSidewaysScroll(page, 'Schedules tab');

  await page.locator(main).getByRole('tab', { name: 'Time off' }).click();
  await expect(page).toHaveURL(/tab=time-off/);
  await expect(page.locator(main).getByRole('link', { name: 'Back to Time off' })).toBeVisible();
  await expect(page.getByTestId('cc-timeoff-summary')).toBeVisible();
  const back2 = await top(page, 'back link', `${main} .ab-back`);
  const title2 = await top(page, 'title', `${main} h1`);
  const tabs2 = await top(page, 'tabs', `${main} [role="tablist"]`);
  const bar2 = await top(page, 'toolbar', `${main} .analytics-report-page__toolbar`);
  const tiles2 = await top(page, 'tiles', '[data-testid="cc-timeoff-summary"]');
  expect(back2.y + back2.height).toBeLessThanOrEqual(title2.y + 1);
  expect(title2.y + title2.height).toBeLessThanOrEqual(tabs2.y + 1);
  expect(tabs2.y + tabs2.height).toBeLessThanOrEqual(bar2.y + 1);
  expect(bar2.y + bar2.height).toBeLessThanOrEqual(tiles2.y + 1);
  await expect(page.locator(`${main} .analytics-report-page__toolbar`).getByRole('button', { name: 'Pending' })).toBeVisible();
  await noSidewaysScroll(page, 'Time off tab');
});
