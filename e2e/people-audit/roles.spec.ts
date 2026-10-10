import { test, expect, type Page, type Locator } from '@playwright/test';
import { signedIn } from '../support/api-mock';
import {
  installRolesMocks,
  callsTo,
  AGENT_ROLE_UUID,
  CUSTOM_ROLE_UUID,
  MANAGER_ROLE_UUID,
  MANAGER_TREE,
  NIGHT_ROLE_UUID,
  OTHER_UUID,
  NIGHT_TREE,
  type RolesFixture,
  type RolesMock,
} from './roles-fixtures';

/* Admin › People › Roles, rebuilt to the owner's prototype (9 Oct 2026):
   the list, the full-page editor and its wizard, Compare roles, Check access,
   Change history and the Role rules drawer. Mocked API only. What each test
   pins is the behaviour that must not drift: real data on screen, the save
   payload's shape, the dependency rule, and the refusals. */

const DESKTOP = { width: 1366, height: 625 };
test.use({ viewport: DESKTOP, deviceScaleFactor: 1 });

const MANAGER_ROW = 'perm-manager-000-0000-000000000008';

async function open(page: Page, path: string, fx: RolesFixture = {}): Promise<RolesMock> {
  const mock = await installRolesMocks(page, fx);
  await signedIn(page);
  await page.goto(path);
  return mock;
}

const rowOf = (page: Page, name: string) => page.locator('tbody tr', { hasText: name }).first();

async function inViewport(locator: Locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.top >= -1 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1;
  });
}

const leaf = (tree: any, path: string) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), tree);

/* ------------------------------------------------------------- list */
test('R1 the list shows real roles: owner row, built-ins with stored keys, customs with their parent', async ({ page }) => {
  await open(page, '/admin-settings/roles');
  await expect(page.getByRole('heading', { name: 'Roles', level: 1 })).toBeVisible();
  const owner = rowOf(page, 'Account owner');
  await expect(owner).toContainText('Built in · owner');
  await expect(owner).toContainText('ADMIN');
  await expect(owner).toContainText('Whole company');
  await expect(rowOf(page, 'Location admin')).toContainText('MANAGER');
  await expect(rowOf(page, 'Location admin')).toContainText('Chosen locations');
  const custom = rowOf(page, 'Sales team lead');
  await expect(custom).toContainText('Custom');
  await expect(custom).toContainText('from Agent');
  await expect(custom).toContainText('Only themselves');
  /* The platform's placeholder description never shows. */
  await expect(page.getByText('This is test description')).toHaveCount(0);
  /* Stat strip from the real lists: 4 built in (owner added) + 2 custom. */
  await expect(page.getByTestId('kpi-roles')).toContainText('6');
  await expect(page.getByTestId('kpi-roles')).toContainText('4 built in · 2 custom');
  await expect(page.getByTestId('kpi-changes')).toContainText('3');
  await expect(page.getByTestId('kpi-changes')).toContainText('1 refused attempt');
  /* No invented limit. */
  await expect(page.getByTestId('kpi-custom')).not.toContainText('/');
  await expect(page.getByRole('navigation', { name: 'Roles screens' }).getByRole('link', { name: /Roles/ })).toHaveAttribute('aria-current', 'page');
  /* The access-control strip is still here. */
  await expect(page.getByRole('navigation', { name: 'Access control steps' })).toBeVisible();
});

test('R2 search and the All / Built in / Custom filter narrow the list', async ({ page }) => {
  await open(page, '/admin-settings/roles');
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Built in', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByLabel('Search roles').fill('night');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('Search roles').fill('zzzz');
  await expect(page.getByText('No roles match')).toBeVisible();
});

test('R3 today’s refusals hold: the owner role cannot be copied or assigned, built-ins cannot be deleted', async ({ page }) => {
  await open(page, '/admin-settings/roles');
  await expect(page.getByRole('button', { name: 'Duplicate Account owner' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: 'Assign people to Account owner' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: 'Delete Location admin' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Delete Location admin' }).click({ force: true });
  await expect(page.getByTestId('delete-role-modal')).toHaveCount(0);
  /* Assign people still opens the same dialog. */
  await page.getByRole('button', { name: 'Assign people to Agent' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

/* ----------------------------------------------------------- editor */
test('R4 a built-in role opens read-only: no Save, switches cannot change', async ({ page }) => {
  const mock = await open(page, `/admin-settings/roles/${MANAGER_ROW}`);
  await expect(page.getByText('Built-in role', { exact: true })).toBeVisible();
  await expect(page.getByText('Read only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save role' })).toHaveCount(0);
  const sw = page.getByRole('switch').first();
  const before = await sw.getAttribute('aria-checked');
  await expect(sw).toHaveAttribute('aria-disabled', 'true');
  await sw.click({ force: true });
  await expect(sw).toHaveAttribute('aria-checked', String(before));
  expect(callsTo(mock, 'role/custom/upsert')).toHaveLength(0);
});

test('R5 editing a custom role saves the same payload shape as before, with only the ticked change', async ({ page }) => {
  const mock = await open(page, `/admin-settings/roles/${NIGHT_ROLE_UUID}`);
  await expect(page.getByText('Custom role', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'SMS and fax', exact: false }).first().click();
  await page.getByRole('switch', { name: 'SMS and fax › Channels' }).click();
  await expect(page.getByTestId('change-count')).toContainText('changes');
  await page.getByRole('button', { name: 'Save role' }).click();
  const preview = page.getByTestId('preview-modal');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Turned on');
  await expect(preview).toContainText('SMS and fax');
  await preview.getByRole('button', { name: 'Save role' }).click();
  await expect.poll(() => callsTo(mock, 'role/custom/upsert').length).toBe(1);
  const body = callsTo(mock, 'role/custom/upsert')[0].body!;
  expect(Object.keys(body).sort()).toEqual(['description', 'name', 'permission', 'role_uuid', 'uuid']);
  expect(Object.keys(body.permission)).toEqual(['plan_features']);
  expect(body.uuid).toBe(NIGHT_ROLE_UUID);
  /* An edited role keeps its own parent. */
  expect(body.role_uuid).toBe(MANAGER_ROLE_UUID);
  expect(body.name).toBe('Night shift lead');
  expect(body.description).toBe('Watches the night queues.');
  /* What was on stays on; what was ticked is on; nothing else moved. */
  const sent = body.permission.plan_features;
  expect(leaf(sent, 'messages.access.SMS')).toBe(true);
  expect(leaf(sent, 'messages.access.MMS')).toBe(true);
  expect(leaf(sent, 'chat.action.add')).toBe(true);
  expect(leaf(sent, 'monitoring.action.view')).toBe(true);
  expect(leaf(sent, 'billing.action.view')).toBe(leaf(NIGHT_TREE, 'billing.action.view'));
  expect(sent.messages.IS_SHOW).toBe(NIGHT_TREE.messages.IS_SHOW);
  await expect(page).toHaveURL(/\/admin-settings\/roles$/);
});

test('R5b a stored name that breaks today’s name rule is refused in the preview, not sent', async ({ page }) => {
  const mock = await open(page, `/admin-settings/roles/${CUSTOM_ROLE_UUID}`);
  await page.getByRole('switch').first().click();
  await page.getByRole('button', { name: 'Save role' }).click();
  const preview = page.getByTestId('preview-modal');
  await expect(preview).toContainText('Only letters, numbers');
  await expect(preview.getByRole('button', { name: 'Save role' })).toBeDisabled();
  expect(callsTo(mock, 'role/custom/upsert')).toHaveLength(0);
});

test('R6 ticking an action turns its view on; turning view off asks and lists what goes with it', async ({ page }) => {
  await open(page, `/admin-settings/roles/${CUSTOM_ROLE_UUID}`);
  await page.getByRole('button', { name: /^People/ }).first().click();
  const editPeople = page.locator('label.prl-pc', { hasText: 'Edit people' });
  /* The section is off, so search reaches its boxes. */
  await page.getByLabel('Find a permission').fill('edit people');
  await page.locator('label.prl-pc', { hasText: 'Edit people' }).locator('input').check();
  await expect(page.locator('label.prl-pc', { hasText: 'See people' }).locator('input')).toBeChecked();
  await expect(page.locator('label.prl-pc', { hasText: 'See people' })).toContainText('needed');
  await page.getByLabel('Find a permission').fill('see people');
  await page.locator('label.prl-pc', { hasText: 'See people' }).locator('input').click();
  const modal = page.getByTestId('cascade-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Edit people');
  await modal.getByRole('button', { name: 'Keep everything on' }).click();
  await expect(page.locator('label.prl-pc', { hasText: 'See people' }).locator('input')).toBeChecked();
  await page.locator('label.prl-pc', { hasText: 'See people' }).locator('input').click();
  await page.getByTestId('cascade-modal').getByRole('button', { name: 'Turn them off too' }).click();
  await page.getByLabel('Find a permission').fill('people');
  await expect(editPeople.locator('input')).not.toBeChecked();
});

test('R7 leaving with unsaved changes asks first', async ({ page }) => {
  await open(page, `/admin-settings/roles/${NIGHT_ROLE_UUID}`);
  await page.getByRole('switch').first().click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  const modal = page.getByTestId('discard-modal');
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(new RegExp(NIGHT_ROLE_UUID));
  await page.getByRole('button', { name: 'Back to roles' }).click();
  await page.getByTestId('discard-modal').getByRole('button', { name: 'Leave and lose them' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/roles$/);
});

test('R8 the role name keeps today’s rules: empty and reserved names are refused before saving', async ({ page }) => {
  const mock = await open(page, '/admin-settings/roles/new');
  await page.getByRole('button', { name: 'Continue to permissions' }).click();
  await expect(page.getByText('Name is required')).toBeVisible();
  await expect(page.getByText('Description is required')).toBeVisible();
  await page.getByLabel('Role name').fill('Super Admin');
  await page.getByLabel('Description').fill('Should be refused');
  await page.getByRole('button', { name: 'Continue to permissions' }).click();
  await expect(page.locator('.prl-ferr')).toBeVisible();
  expect(callsTo(mock, 'role/custom/upsert')).toHaveLength(0);
});

/* ----------------------------------------------------------- wizard */
test('R9 the new-role wizard creates the role, then assigns the chosen people with the bulk route', async ({ page }) => {
  const mock = await open(page, '/admin-settings/roles/new');
  await page.getByLabel('Role name').fill('Quality reviewer');
  await page.getByLabel('Description').fill('Listens to calls for quality.');
  await page.getByRole('button', { name: 'Continue to permissions' }).click();
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('button', { name: /^Reports/ }).click();
  await page.getByRole('button', { name: 'Turn on everything in Reports' }).click();
  await page.getByRole('button', { name: 'Continue to assign users' }).click();
  await page.getByLabel('Search people').fill('Grace');
  await page.locator('label.prl-assignrow', { hasText: 'Grace Hopper' }).locator('input').check();
  await page.getByRole('button', { name: 'Continue to summary' }).click();
  await expect(page.getByText('Quality reviewer').first()).toBeVisible();
  await expect(page.locator('.prl-diffbox').last()).toContainText('Grace Hopper');
  await page.getByRole('button', { name: 'Create role' }).click();
  await expect.poll(() => callsTo(mock, 'assign-role-bulk-users').length).toBe(1);
  const created = callsTo(mock, 'role/custom/upsert')[0].body!;
  expect(Object.keys(created).sort()).toEqual(['description', 'name', 'permission', 'role_uuid']);
  /* "Nothing — start empty" is saved under Agent, as before. */
  expect(created.role_uuid).toBe(AGENT_ROLE_UUID);
  expect(leaf(created.permission.plan_features, 'reports.action.call')).toBe(true);
  const assign = callsTo(mock, 'assign-role-bulk-users')[0].body!;
  expect(assign).toEqual({ role_uuid: 'new-role-0000-0000-0000-000000000099', users: [OTHER_UUID] });
  await expect(page).toHaveURL(/\/admin-settings\/roles$/);
});

test('R10 copying a built-in starts from its switches and saves under it', async ({ page }) => {
  const mock = await open(page, '/admin-settings/roles');
  await page.getByRole('button', { name: 'Duplicate Location admin' }).click();
  await expect(page).toHaveURL(/roles\/new\?from=/);
  await expect(page.getByLabel('Role name')).toHaveValue('Copy of Location admin');
  await expect(page.getByLabel('Start from')).toHaveValue(MANAGER_ROW);
  await page.getByRole('button', { name: 'Continue to permissions' }).click();
  await page.getByRole('button', { name: 'Continue to assign users' }).click();
  await page.getByRole('button', { name: 'Continue to summary' }).click();
  await page.getByRole('button', { name: 'Create role' }).click();
  await expect.poll(() => callsTo(mock, 'role/custom/upsert').length).toBe(1);
  const body = callsTo(mock, 'role/custom/upsert')[0].body!;
  expect(body.role_uuid).toBe(MANAGER_ROLE_UUID);
  expect(body.uuid).toBeUndefined();
  expect(body.permission.plan_features).toEqual(MANAGER_TREE);
  expect(callsTo(mock, 'assign-role-bulk-users')).toHaveLength(0);
});

test('R11 changing the starting point after editing asks before replacing the switches', async ({ page }) => {
  await open(page, '/admin-settings/roles/new');
  await page.getByLabel('Role name').fill('Desk lead');
  await page.getByLabel('Description').fill('Front desk.');
  await page.getByRole('button', { name: 'Continue to permissions' }).click();
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('button', { name: /^Chat/ }).click();
  await page.getByRole('button', { name: 'Turn on everything in Chat' }).click();
  await page.getByRole('button', { name: /Role setup/ }).click();
  await page.getByLabel('Start from').selectOption({ label: 'Agent' });
  await expect(page.getByTestId('preset-modal')).toBeVisible();
  await page.getByTestId('preset-modal').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Start from')).toHaveValue('__blank__');
});

/* ----------------------------------------------------------- delete */
test('R12 deleting a held custom role moves its people first, then deletes', async ({ page }) => {
  const mock = await open(page, '/admin-settings/roles');
  await expect(rowOf(page, 'Sales team lead')).toContainText('1');
  await page.getByRole('button', { name: /^Delete Sales team lead/ }).click();
  const modal = page.getByTestId('delete-role-modal');
  await expect(modal).toContainText('1 person holds this role');
  await expect(modal.getByLabel('Move them to')).toBeVisible();
  await modal.getByRole('button', { name: 'Delete role' }).click();
  await expect.poll(() => callsTo(mock, 'role/custom/remove').length).toBe(1);
  expect(callsTo(mock, 'assign-role-bulk-users')[0].body).toEqual({
    role_uuid: AGENT_ROLE_UUID,
    users: ['long-0000-0000-0000-000000000099'],
  });
  expect(callsTo(mock, 'role/custom/remove')[0].url).toContain(CUSTOM_ROLE_UUID);
});

/* ---------------------------------------------- compare, check, history */
test('R13 compare lines up the built-ins from their real trees and narrows to differences', async ({ page }) => {
  await open(page, '/admin-settings/roles/compare');
  const table = page.locator('table.prl-cmp');
  await expect(table.locator('thead')).toContainText('Account owner');
  await expect(table.locator('thead')).toContainText('Agent');
  const billing = table.locator('tr.modrow', { hasText: 'Billing' });
  /* The owner has the whole plan; a location admin has billing off. */
  await expect(billing.locator('td').nth(1)).toContainText('Full');
  /* Calling rates sit in Billing too, and a location admin can see them. */
  await expect(billing.locator('td').nth(2)).toContainText('View only');
  await billing.getByRole('button', { name: 'Billing' }).click();
  await expect(table.locator('tr.sub1', { hasText: 'Billing and plan' })).toBeVisible();
  const before = await table.locator('tr.modrow').count();
  await page.getByRole('button', { name: 'Only areas that differ' }).click();
  expect(await table.locator('tr.modrow').count()).toBeLessThanOrEqual(before);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('Pick at least 2 roles')).toBeVisible();
});

test('R14 check access preselects ?person and answers from their role', async ({ page }) => {
  await open(page, `/admin-settings/roles/check?person=${OTHER_UUID}`);
  await expect(page.getByLabel('Person')).toHaveValue(OTHER_UUID);
  await page.getByRole('button', { name: 'Buy a number' }).click();
  await expect(page.getByTestId('check-answer')).toContainText('No — Grace can’t buy a number');
  await expect(page.getByTestId('check-answer')).toContainText('Roles that do: Account owner, Location admin');
  await page.getByRole('button', { name: 'Send an SMS' }).click();
  await expect(page.getByTestId('check-answer')).toContainText('No');
  await page.getByLabel('Search a permission').fill('transfer');
  await page.getByRole('button', { name: /Phone › Call controls › Transfer/ }).click();
  await expect(page.getByTestId('check-answer')).toContainText('Yes');
  await expect(page.getByText('What Grace can do')).toBeVisible();
  await expect(page.getByText('What they see in the menu')).toBeVisible();
});

test('R15 change history lists role and people events only, filters and expands them', async ({ page }) => {
  await open(page, '/admin-settings/roles/history');
  await expect(page.locator('.prl-aud')).toHaveCount(3);
  await expect(page.getByText('Assigned a number')).toHaveCount(0);
  await page.getByRole('button', { name: 'Role changes' }).click();
  await expect(page.locator('.prl-aud')).toHaveCount(1);
  await page.getByRole('button', { name: 'Refused' }).click();
  await expect(page.locator('.prl-aud')).toHaveCount(1);
  await expect(page.locator('.prl-aud')).toContainText('Rejected');
  await page.getByRole('button', { name: 'Everything' }).click();
  await page.getByRole('button', { name: /Changed the role of Grace Hopper/ }).click();
  await expect(page.locator('.prl-audb')).toContainText('MANAGER');
  await expect(page.locator('.prl-audb')).toContainText('AGENT');
});

test('R16 without the audit route, history says so and invents nothing', async ({ page }) => {
  await open(page, '/admin-settings/roles/history', { auditMissing: true });
  await expect(page.getByTestId('history-unavailable')).toBeVisible();
  await expect(page.locator('.prl-aud')).toHaveCount(0);
  await page.goto('/admin-settings/roles');
  await expect(page.getByTestId('kpi-changes')).toContainText('not available');
});

test('R17 Role rules opens with the true built-in table and the server facts', async ({ page }) => {
  await open(page, '/admin-settings/roles');
  await page.getByRole('button', { name: 'Role rules' }).click();
  const drawer = page.getByRole('dialog', { name: 'Role rules' });
  await expect(drawer).toContainText('Account owner');
  await expect(drawer).not.toContainText('Contact centre admin');
  await drawer.getByRole('tab', { name: 'What the server checks' }).click();
  await expect(drawer).toContainText('Refused by the server today');
  await drawer.getByRole('tab', { name: 'Video meetings' }).click();
  await expect(drawer).toContainText('Target model, not today’s behaviour');
});

/* ----------------------------------------------------------- layout */
test('R18 at 1366x625 Save role stays in view after scrolling the editor', async ({ page }) => {
  await open(page, `/admin-settings/roles/${NIGHT_ROLE_UUID}`);
  await page.getByRole('button', { name: 'Open all' }).click();
  await page.locator('.pk-scroll').evaluate((el) => el.scrollTo(0, 3000));
  await expect.poll(() => inViewport(page.getByRole('button', { name: 'Save role' }))).toBe(true);
});

/* Changed 10 Oct 2026: the step footers no longer pin to the bottom (they
   covered the step's content); Back and Next live in the top bar instead. */
test('R18b at 1366x625 the wizard’s Next is in view on every step, and no footer covers the step', async ({ page }) => {
  await open(page, '/admin-settings/roles/new');
  const next = page.getByRole('button', { name: /^Next step:/ });
  await expect.poll(() => inViewport(next)).toBe(true);
  await page.getByLabel('Role name').fill('Desk lead');
  await page.getByLabel('Description').fill('Front desk.');
  await next.click();
  await page.getByRole('button', { name: 'Open all' }).click();
  await page.evaluate(() => document.querySelector('.prl-editing')?.scrollBy(0, 900));
  await expect.poll(() => inViewport(next)).toBe(true);
  for (const footer of await page.locator('.prl-stepcard-f, .prl-wizf').all()) {
    expect(await footer.evaluate((el) => getComputedStyle(el).position)).not.toBe('sticky');
  }
  await next.click();
  await expect.poll(() => inViewport(next)).toBe(true);
  await page.getByRole('button', { name: 'Continue to summary' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Continue to summary' })).toBeInViewport();
  await next.click();
  await expect.poll(() => inViewport(page.getByRole('button', { name: 'Create this role' }))).toBe(true);
});

/* The prototype's reach list: choosing a reach chooses the built-in role the new
   role is saved under; the two the server has no parent for can't be picked. */
test('R18c the wizard’s Reach picks the parent role, and unavailable reaches say why', async ({ page }) => {
  const mock = await open(page, '/admin-settings/roles/new');
  const reach = page.getByRole('radiogroup', { name: 'Reach' });
  await expect(reach.getByRole('radio', { name: /^Only themselves/ })).toHaveAttribute('aria-checked', 'true');
  await expect(reach.getByRole('radio', { name: /^Whole company/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(reach.getByRole('radio', { name: /^Contact centres/ })).toHaveAttribute('aria-disabled', 'true');
  await reach.getByRole('radio', { name: /^Whole company/ }).click({ force: true });
  await expect(reach.getByRole('radio', { name: /^Only themselves/ })).toHaveAttribute('aria-checked', 'true');
  await reach.getByRole('radio', { name: /^Locations/ }).click();
  await expect(reach.getByRole('radio', { name: /^Locations/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/Behaves as\s*MANAGER/)).toBeVisible();
  await page.getByLabel('Role name').fill('Regional lead');
  await page.getByLabel('Description').fill('Runs two offices.');
  await page.getByRole('button', { name: 'Continue to permissions' }).click();
  await page.getByRole('button', { name: 'Continue to assign users' }).click();
  await page.getByRole('button', { name: 'Continue to summary' }).click();
  await page.getByRole('button', { name: 'Create role' }).click();
  await expect.poll(() => callsTo(mock, 'role/custom/upsert').length).toBe(1);
  expect(callsTo(mock, 'role/custom/upsert')[0].body!.role_uuid).toBe(MANAGER_ROLE_UUID);
});

for (const path of ['/admin-settings/roles', `/admin-settings/roles/${CUSTOM_ROLE_UUID}`, '/admin-settings/roles/new', '/admin-settings/roles/compare', '/admin-settings/roles/check', '/admin-settings/roles/history']) {
  test(`R19 at 375 px ${path} does not scroll sideways`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, path);
    await page.locator('.pk-scroll').first().waitFor();
    await page.waitForTimeout(800);
    const overflow = await page.locator('.pk-scroll').first().evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}
