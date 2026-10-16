import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics, by product.
 *
 * The menu is cut by product (Business Phone, Contact centre, Captain) and by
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
  for (let i = 0; i < 3; i += 1) {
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
    has: ['Overview', 'Calls & presence', 'Call history', 'Queues', 'Monitoring', 'Voice AI calls', 'All reports', 'Definitions & targets', 'Dashboards', 'My saved views', 'People & groups', 'Usage & cost', 'Call quality', 'Digital channels', 'Outbound'],
    hasNot: ['My calls', 'My day'],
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
    has: ['My day', 'My calls', 'My queues', 'My usage', 'Dashboards', 'My saved views'],
    hasNot: ['Monitoring', 'Calls & presence', 'Call park log', 'Definitions & targets', 'Agents', 'Usage & cost', 'Call quality', 'Outbound'],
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
  ['/reports/workforce/schedules', /\/analytics\/contact-centre\/workforce\?tab=schedules$/],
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
