import { expect, test, type Page } from '@playwright/test';
import { installListMocks, ME_UUID, OTHER_UUID, toasts, type ListMock } from './people-audit/list-fixtures';
import { AGENT_ROLE_UUID, signedIn } from './support/api-mock';

/* The access screens of Admin › People (How access works, Admin scope, the
   reference table, Authentication, Default permissions) after the move to the
   owner's prototype layout, 9 Oct 2026. Mocked data only.

   What this proves is that the restyle kept every control working: the step
   strip still leads everywhere, each save still sends what it sent, and the
   read-only rows stay read-only. */

const KEN = 'p007-0000-0000-0000-000000000000'; // MANAGER, a location admin
const SOPHIE = 'p014-0000-0000-0000-000000000000'; // SUB-ADMIN, a group admin
const DENNIS = 'p005-0000-0000-0000-000000000000'; // SUPERVISOR, read-only row

const SCOPES = [
  { uuid: ME_UUID, system_role: 'ADMIN' },
  { uuid: OTHER_UUID, system_role: 'AGENT' },
  { uuid: KEN, system_role: 'MANAGER', admin_scope: { level: 'location', location_uuids: ['site-2'], group_uuids: [] } },
  { uuid: SOPHIE, system_role: 'SUB-ADMIN' },
  { uuid: DENNIS, system_role: 'SUPERVISOR' },
];

type Saved = { url: string; body: any };

async function open(page: Page, path: string): Promise<{ mock: ListMock; saved: Saved[] }> {
  const mock = await installListMocks(page, {});
  const saved: Saved[] = [];
  await page.route('**/api/person/scope', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: { rows: SCOPES, total: SCOPES.length } } }) }),
  );
  await page.route('**/api/person/scope/*', (route) => {
    saved.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'Saved', data: { result: {} } }) });
  });
  await page.route('**/api/tenant/user/company-settings/save', (route) => {
    const body = route.request().postDataJSON();
    saved.push({ url: '/api/tenant/user/company-settings/save', body });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'Saved', data: { result: { section: body?.section, settings: body?.settings, version: 1 } } }) });
  });
  await signedIn(page);
  await page.goto(path);
  return { mock, saved };
}

test.describe('Admin › People › access screens', () => {
  test('the step strip marks where you are and leads to every step', async ({ page }) => {
    await open(page, '/admin-settings/access-control');
    const strip = page.getByRole('navigation', { name: 'Access control steps' });
    await expect(strip.getByRole('button', { name: '1. How access works' })).toHaveAttribute('aria-current', 'page');
    await expect(strip.getByRole('button')).toHaveText(['1. How access works', '2. Roles', '3. Default permissions', '4. Admin scope', 'Reference table']);
    await expect(page.getByText('You are here')).toBeVisible();

    await strip.getByRole('button', { name: 'Reference table' }).click();
    await expect(page).toHaveURL(/\/admin-settings\/capability-matrix$/);
    await expect(page.getByRole('heading', { name: 'What each role can do' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Access control steps' }).getByRole('button', { name: 'Reference table' })).toHaveAttribute('aria-current', 'page');

    await page.goto('/admin-settings/access-control');
    await page.getByRole('button', { name: 'Open step 4, Admin scope' }).click();
    await expect(page).toHaveURL(/\/admin-settings\/admin-scope$/);

    await page.goto('/admin-settings/access-control');
    await page.getByRole('button', { name: 'See the full table' }).click();
    await expect(page).toHaveURL(/\/admin-settings\/capability-matrix$/);
  });

  test('how access works lists the six kinds with their reach, and the honest notes', async ({ page }) => {
    await open(page, '/admin-settings/access-control');
    const kinds = page.getByTestId('access-kinds');
    await expect(kinds.getByText('Company Admin', { exact: true })).toBeVisible();
    await expect(kinds.getByText('The whole company', { exact: true })).toBeVisible();
    await expect(kinds.getByText('Themselves only', { exact: true })).toHaveCount(2);
    await expect(page.getByText('Reach is worked out but not yet enforced.')).toBeVisible();
    await expect(page.getByText('Coming soon', { exact: true })).toHaveCount(2);
  });

  test('the reference table: six kinds across, a tick or a dash, the reason on each row', async ({ page }) => {
    await open(page, '/admin-settings/capability-matrix');
    const table = page.getByRole('table');
    await expect(table.locator('thead th')).toHaveCount(7);
    const row = table.getByRole('rowheader', { name: /^Locations/ });
    await expect(row).toHaveAttribute('title', /shape of the account/);
    // Not hover-only: the name is a button that shows the reason, for keyboard and touch.
    const nameBtn = row.getByRole('button', { name: 'Locations' });
    await expect(nameBtn).toHaveAttribute('aria-expanded', 'false');
    await nameBtn.focus();
    await page.keyboard.press('Enter');
    await expect(nameBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(row.locator('.pax-cap-why')).toContainText('shape of the account');
    await expect(table.getByRole('row', { name: /^Locations/ }).getByText('Company Admin: yes')).toHaveCount(1);
    await expect(table.getByRole('row', { name: /^Locations/ }).getByText('User: no')).toHaveCount(1);
    await expect(page.getByText(/of 117 guarded routes on the platform, 90 record and 27 refuse/)).toBeVisible();
  });

  test('admin scope: a location admin is changed and saved, a supervisor stays read-only', async ({ page }) => {
    const { saved } = await open(page, '/admin-settings/admin-scope');
    const who = page.getByTestId('admin-scope-who');
    await expect(who.getByText('Ken Thompson')).toBeVisible();
    await expect(who.getByText(/set to refuse/)).toBeVisible();
    await expect(who.getByRole('button', { name: 'Change how far Dennis Ritchie reaches' })).toBeDisabled();

    await who.getByRole('button', { name: 'Change how far Ken Thompson reaches' }).click();
    const editor = page.getByTestId('admin-scope-editor');
    await expect(editor.getByRole('heading', { name: 'How far Ken Thompson reaches' })).toBeVisible();
    await editor.getByRole('radio', { name: 'All offices' }).check();
    await editor.getByRole('button', { name: 'Save scope' }).click();

    await expect.poll(() => saved.filter((s) => s.url.includes('/api/person/scope/')).length).toBe(1);
    const call = saved.find((s) => s.url.includes('/api/person/scope/'))!;
    expect(call.url).toBe(`/api/person/scope/${KEN}`);
    expect(call.body.level).toBe('company');
    await expect.poll(() => toasts(page)).toContain('Admin scope saved.');
    await expect(page.getByTestId('admin-scope-editor')).toHaveCount(0);

    /* The office view is read from the same saved scopes: no "soon", and its
       Change opens the editor that saves. */
    const offices = page.getByTestId('office-coverage-card');
    await expect(offices).toBeVisible();
    await expect(offices.getByRole('button', { name: 'Change which offices Ken Thompson covers' })).toBeEnabled();
  });

  test('authentication: domains are checked, saved into the security section, and a token is shown once', async ({ page }) => {
    const { saved } = await open(page, '/admin-settings/authentication');
    await expect(page.getByRole('heading', { name: 'Authentication' })).toBeVisible();
    const saveBtn = page.getByRole('button', { name: 'Save sessions and domains' });

    await page.getByLabel('Allowed domains').fill('not a domain!');
    await expect(page.getByText(/^Not a domain:/)).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    await page.getByLabel('Allowed domains').fill('example.com, example.co.uk');
    await expect(saveBtn).toBeEnabled();
    await page.getByRole('switch', { name: 'Inactivity timeout' }).click();
    await page.getByLabel('Minutes').fill('3');
    await expect(page.getByText(/Enter a whole number of minutes between/)).toBeVisible();
    await expect(saveBtn).toBeDisabled();
    await page.getByLabel('Minutes').fill('45');
    await saveBtn.click();

    await expect.poll(() => saved.length).toBeGreaterThan(0);
    const body = saved[saved.length - 1].body;
    expect(body.section).toBe('company_security');
    expect(body.settings.allowed_domains).toEqual(['example.com', 'example.co.uk']);
    expect(body.settings.idle_timeout).toMatchObject({ enabled: true, seconds: 45 * 60 });
    await expect.poll(() => toasts(page)).toContain('Saved. The gateway applies it within half a minute.');

    await page.getByRole('button', { name: 'Issue a token' }).click();
    await expect(page.getByText('Copy this token now. It is shown once and stored only as a hash.')).toBeVisible();
    const tokenBody = saved[saved.length - 1].body;
    expect(tokenBody.section).toBe('company_security');
    expect(tokenBody.settings.provisioning.scim).toMatchObject({ enabled: true });
    expect(String(tokenBody.settings.provisioning.scim.token_hash)).toMatch(/^[0-9a-f]{64}$/);

    /* Single sign-on is shown, not switched, here. */
    await expect(page.getByRole('link', { name: 'Change on Company › Security' })).toHaveAttribute('href', '/admin-settings/company/security');
  });

  test('default permissions: the new-person role is saved alone, the reasons open, the gaps say coming soon', async ({ page }) => {
    const { saved } = await open(page, '/admin-settings/default-permissions');
    const picker = page.getByLabel('Role for a new person');
    await expect(picker).toHaveValue('');
    await picker.selectOption({ label: 'AGENT' });
    await expect(page.getByText(/^Agent: /)).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved.length).toBeGreaterThan(0);
    const body = saved[saved.length - 1].body;
    expect(body.section).toBe('new_person_default_role');
    expect(JSON.stringify(body.settings)).toContain(AGENT_ROLE_UUID);

    await page.getByRole('button', { name: 'Why this split' }).first().click();
    await expect(page.getByText('What they are given')).toBeVisible();
    await expect(page.getByText('Allow this person to dial abroad')).toBeVisible();
    await expect(page.getByText('No templates yet.', { exact: false })).toBeVisible();
  });

  test('phone width: no screen scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, '/admin-settings/access-control');
    for (const path of ['access-control', 'admin-scope', 'capability-matrix', 'authentication', 'default-permissions']) {
      await page.goto(`/admin-settings/${path}`);
      await page.locator('.pk-head h1').waitFor();
      await page.waitForTimeout(500);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, path).toBeLessThanOrEqual(375);
    }
  });
});
