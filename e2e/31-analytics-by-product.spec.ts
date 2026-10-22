import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics, by product.
 *
 * The menu is cut by product (Business Phone, Contact centre, Captain,
 * Workforce) and by
 * role. These journeys open the area as each of the four roles, open every
 * page that role's menu offers, and check three things a person would notice:
 * the page draws (no error screen, a heading), it fits the window (no sideways
 * scroll), and the menu holds what that role should see and nothing else.
 * They also check that every old /performance and /reports address lands on
 * its new page.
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

type Role = 'ADMIN' | 'MANAGER' | 'SUB-ADMIN' | 'AGENT';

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

const open = async (page: Page, role: Role, path: string) => {
  await mockApi(page, { planFeatures: PLAN, myRecord: asRole(role) });
  await signedIn(page);
  await page.goto(path);
};

/** Every link the Analytics menu offers, with every product folded open. */
const menuLinks = async (page: Page) => {
  const menu = page.getByRole('complementary', { name: 'Analytics menu' });
  await expect(menu).toBeVisible();
  for (let i = 0; i < 6; i += 1) {
    const closed = menu.locator('button.ab-pbtn[aria-expanded="false"]');
    if ((await closed.count()) === 0) break;
    await closed.first().click();
  }
  return menu.locator('a.ab-link').evaluateAll((links) =>
    links.map((a) => ({ href: a.getAttribute('href') || '', text: (a.textContent || '').trim() })),
  );
};

const pageIsHealthy = async (page: Page, path: string) => {
  await expect(page.getByText(/Something went wrong|Error Occurred/i)).toHaveCount(0);
  await expect(page.locator('h1').first(), `${path} has a heading`).toBeVisible();
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return main ? main.scrollWidth - main.clientWidth : 0;
  });
  expect(overflow, `${path} fits the window`).toBeLessThanOrEqual(2);
};

const EXPECT: Record<Role, { has: string[]; hasNot: string[] }> = {
  ADMIN: {
    has: ['Overview', 'Calls & presence', 'Call history', 'Queues now', 'Agents now', 'Campaigns now', 'Queue performance', 'Agent performance', 'Monitoring', 'Voice AI calls', 'All reports', 'Targets & settings', 'Dashboards', 'My saved views', 'People & groups', 'Usage & cost', 'Call quality', 'Digital channels', 'Outbound campaigns', 'Edit schedules & time off'],
    hasNot: ['My calls', 'My day', 'Queues', 'Agents', 'Campaigns', 'Outbound'],
  },
  MANAGER: {
    has: ['Overview', 'Call history', 'Monitoring', 'IVR flows'],
    hasNot: ['Voice AI calls', 'Leads & forms', 'My calls'],
  },
  'SUB-ADMIN': {
    has: ['Overview', 'Call history', 'Monitoring'],
    hasNot: ['IVR flows', 'Voice AI calls', 'My calls'],
  },
  AGENT: {
    has: ['My day', 'My calls', 'My queues now', 'My performance', 'My usage', 'Dashboards', 'My saved views', 'Request time off'],
    hasNot: ['Monitoring', 'Calls & presence', 'Call park log', 'Targets & settings', 'Agents now', 'Agent performance', 'Usage & cost', 'Call quality', 'Outbound campaigns', 'Edit schedules & time off'],
  },
};

for (const role of Object.keys(EXPECT) as Role[]) {
  test(`${role}: the Analytics menu fits the role and every page in it opens`, async ({ page }) => {
    /* Opens every page in the menu, up to thirty of them. */
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, role, '/analytics');
    const links = await menuLinks(page);
    const names = links.map((l) => l.text);
    for (const name of EXPECT[role].has) expect(names, `${role} sees ${name}`).toContain(name);
    for (const name of EXPECT[role].hasNot) expect(names, `${role} does not see ${name}`).not.toContain(name);
    for (const link of links) {
      await page.goto(link.href);
      await page.waitForTimeout(400);
      await pageIsHealthy(page, link.href);
    }
    expect(errors, 'no script errors').toEqual([]);
  });
}

const REDIRECTS: [string, RegExp][] = [
  ['/performance', /\/analytics\/contact-centre\/queues-live$/],
  ['/performance?view=agents', /\/analytics\/contact-centre\/agents-live$/],
  ['/performance?view=reports&report=repeat-callers', /\/analytics\/phone\/calls\?tab=repeat$/],
  ['/performance?view=ai-wallboard', /\/analytics\/captain\/live$/],
  ['/reports', /\/analytics\/phone\/history$/],
  ['/reports/inbound', /\/analytics\/phone\/history\?tab=in$/],
  ['/reports/voicemail', /\/analytics\/phone\/history\?tab=voicemail$/],
  ['/reports/sms-log', /\/analytics\/phone\/sms$/],
  ['/reports/agent-reports', /\/analytics\/contact-centre\/agents$/],
  ['/reports/workforce/schedules', /\/analytics\/workforce\/schedules$/],
  ['/reports/scheduled', /\/analytics\/library\/scheduled$/],
  ['/monitoring/all-calls', /\/analytics\/contact-centre\/monitoring\?tab=all-calls$/],
  ['/coaching', /\/analytics\/contact-centre\/coaching$/],
];

test('every old Performance, Reports, Monitoring and Coaching address lands on its new page', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics');
  for (const [from, to] of REDIRECTS) {
    await page.goto(from);
    await expect(page, `${from} forwards`).toHaveURL(to);
  }
});

test('the top bar has one Analytics entry and it opens the Overview', async ({ page }) => {
  await open(page, 'ADMIN', '/dashboard');
  await page.getByRole('button', { name: /Analytics/ }).first().click();
  await expect(page).toHaveURL(/\/analytics$/);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

/* ---------- Dashboards, Overview and the report-page actions (prototype round) ---------- */

test('admin: the Business Phone dashboard holds the prototype widgets, with section text and the board line', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/dashboards');
  await expect(page.getByRole('tab', { name: /Business Phone.*Calls, voicemail, messages, call quality and cost for everyone\./ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Contact centre.*Queues, agents, callbacks, campaigns and digital channels\./ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Business Phone dashboard' })).toBeVisible();
  await expect(page.locator('.ab-d-meta')).toContainText('Everyone in the company');
  await expect(page.locator('.ab-d-meta')).toContainText('Ada Lovelace');
  await expect(page.locator('.ab-d-meta')).toContainText('10 Business Phone widgets');
  for (const name of ['Calls logged', 'Missed calls', 'Voicemails', 'Call quality', 'Calls by hour', 'Team presence', 'Missed calls to return', 'Spend', 'Meetings', 'Text messages']) {
    await expect(page.locator('.ab-d-w .ab-d-wt', { hasText: new RegExp(`^${name}$`) }), `${name} is on the board`).toHaveCount(1);
  }
  await expect(page.locator('.ab-d-w.locked')).toHaveCount(0);
  /* No widget here has a table to export. */
  await expect(page.getByRole('button', { name: 'Export' })).toHaveCount(0);
  await page.getByRole('tab', { name: /Captain/ }).click();
  for (const name of ['Solved by AI', 'Handed to people', 'Leads captured', 'Copilot used', 'Assistants', 'Top knowledge gaps', 'AI caller sentiment']) {
    await expect(page.locator('.ab-d-w .ab-d-wt', { hasText: new RegExp(`^${name}$`) }), `${name} is on the Captain board`).toHaveCount(1);
  }
});

test('agent: gets the personal ready-made boards, scoped to their own figures', async ({ page }) => {
  await open(page, 'AGENT', '/analytics/dashboards');
  await expect(page.getByRole('tab', { name: 'My phone' })).toBeVisible();
  await expect(page.locator('.ab-d-meta')).toContainText('Only your own figures');
  await expect(page.locator('.ab-d-w.locked')).toHaveCount(0);
});

test('Favourite on a report page saves it to the account, and the Overview lists it', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/quality');
  const star = page.getByRole('button', { name: 'Favourite' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  const saved = page.waitForRequest((r) => r.url().includes('/api/update-user-setting') && r.method() === 'POST');
  await star.click();
  const body = (await saved).postDataJSON();
  expect(body?.value?.analytics?.favourites).toContain('/analytics/phone/quality');
  await expect(star).toHaveAttribute('aria-pressed', 'true');

  /* The account now holds the favourite: the Overview reads it back. */
  await mockApi(page, { planFeatures: PLAN, myRecord: { settings: body.value } });
  await page.goto('/analytics');
  const panel = page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Favourite reports' }) });
  await expect(panel.getByRole('link', { name: 'Call quality' })).toBeVisible();
  await expect(page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Your dashboards' }) }).getByRole('link', { name: 'Business Phone today' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shortcuts' })).toHaveCount(0);
});

test('Overview: product cards carry a status pill, the rule behind it, and the way into dashboards and reports', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics');
  const phone = page.locator('.ab-ov-card[data-product="phone"]');
  await expect(phone.locator('.ab-pill')).toHaveText(/On track|Watch|Act now|Not measured yet|No goal set/);
  await expect(phone.locator('.ab-ov-rule')).toContainText('call quality');
  await expect(phone.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/analytics/dashboards?section=phone');
  await expect(page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Favourite reports' }) })).toContainText('choose Favourite');
});

test('Copy link is no longer offered: the address bar carries the page and its filters', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/quality?range=7d');
  await expect(page.getByRole('button', { name: 'Favourite' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Copy link|Link copied/ })).toHaveCount(0);
});

test('Export downloads the page table as a guarded CSV', async ({ page }) => {
  await mockApi(page, {
    planFeatures: PLAN,
    myRecord: {
      settings: {
        analytics: {
          savedViews: [
            { id: 'view-1', name: '=Weekly queues', path: '/analytics/contact-centre/queues', query: 'range=7d', savedAt: '2026-10-10T09:00:00.000Z' },
          ],
        },
      },
    },
  });
  await signedIn(page);
  await page.goto('/analytics/library/saved');
  const exportBtn = page.getByRole('button', { name: 'Export' });
  await expect(exportBtn).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
  expect(download.suggestedFilename()).toMatch(/^my-saved-views-\d{4}-\d{2}-\d{2}\.csv$/);
  const path = await download.path();
  const text = (await import('node:fs')).readFileSync(path!, 'utf8');
  expect(text).toContain('Name,Report,Filters,Saved,Link');
  /* A name that starts like a formula is written as text. */
  expect(text).toContain("'=Weekly queues");
  expect(text).toContain('/analytics/contact-centre/queues?range=7d');
});

test('Queues now shows Callers waiting and Agents now shows Find a person, which filters people', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/contact-centre/queues-live');
  await expect(page.getByTestId('callers-waiting')).toBeVisible();
  await expect(page.getByTestId('callers-waiting').getByRole('heading', { name: 'Callers waiting' })).toBeVisible();

  await page.goto('/analytics/contact-centre/agents-live');
  const find = page.getByTestId('find-person');
  await expect(find).toBeVisible();
  const box = find.getByRole('searchbox', { name: /Find a person/ });
  await box.fill('zzzz-nobody');
  await expect(find.getByText('No one matches.')).toBeVisible();
  await box.fill('');
  await find.getByRole('button', { name: /^All/ }).click();
  const first = find.locator('.lv-res').first();
  await expect(first).toBeVisible();
  const name = (await first.locator('b').first().textContent()) || '';
  await box.fill(name.slice(0, 3).toLowerCase());
  await expect(find.locator('.lv-res', { hasText: name }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
