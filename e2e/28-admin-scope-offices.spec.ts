import { expect, test, type Page } from '@playwright/test';
import { installListMocks, ME_UUID, OTHER_UUID } from './people-audit/list-fixtures';
import { signedIn } from './support/api-mock';

/*
 * Admin › People › Admin scope: "Who administers what" and "Which offices each
 * administrator covers" are working features, not "soon". The office view is
 * read from the saved scopes the server enforces, and its Change saves through
 * the same POST /api/person/scope/:uuid as the card above.
 */

const KEN = 'p007-0000-0000-0000-000000000000'; // location admin, Manchester
const SOPHIE = 'p014-0000-0000-0000-000000000000'; // group admin, Support
const RADIA = 'p010-0000-0000-0000-000000000000'; // location admin, every office
const DENNIS = 'p005-0000-0000-0000-000000000000'; // supervisor

const scopesWith = (radia: unknown) => [
  { uuid: ME_UUID, system_role: 'ADMIN' },
  { uuid: OTHER_UUID, system_role: 'AGENT' },
  {
    uuid: KEN,
    system_role: 'MANAGER',
    admin_scope: { level: 'location', location_uuids: ['site-2'], group_uuids: [] },
  },
  {
    uuid: SOPHIE,
    system_role: 'SUB-ADMIN',
    admin_scope: { level: 'group', location_uuids: [], group_uuids: ['g-support'] },
  },
  ...(radia ? [{ uuid: RADIA, system_role: 'MANAGER', admin_scope: radia }] : []),
  { uuid: DENNIS, system_role: 'SUPERVISOR' },
];

type Saved = { url: string; body: any };

async function open(page: Page, radia: unknown = null): Promise<Saved[]> {
  await page.setViewportSize({ width: 1366, height: 625 });
  await installListMocks(page, {});
  const saved: Saved[] = [];
  const rows = scopesWith(radia);
  await page.route('**/api/person/scope', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { result: { rows, total: rows.length } } }),
    }),
  );
  await page.route('**/api/person/scope/*', (route) => {
    saved.push({
      url: new URL(route.request().url()).pathname,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, message: 'Saved', data: { result: {} } }),
    });
  });
  await signedIn(page);
  await page.goto('/admin-settings/admin-scope');
  return saved;
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR)
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
};

test('neither card says "soon", and the note says what the server refuses', async ({ page }) => {
  await open(page);
  const who = page.getByTestId('admin-scope-who');
  const offices = page.getByTestId('office-coverage-card');
  await expect(who).toBeVisible();
  await expect(offices).toBeVisible();
  await expect(page.getByText(/coming soon/i)).toHaveCount(0);
  await expect(who.getByText(/set to refuse/)).toBeVisible();
  await expect(who.getByText(/extension or manager is still only written down/)).toBeVisible();
  await shot(page, 'admin-scope-page');
});

test('each administrator is shown with the offices they actually cover', async ({ page }) => {
  await open(page);
  const offices = page.getByTestId('office-coverage-card');
  const ken = offices.locator('.pax-row', { hasText: 'Ken Thompson' });
  await expect(ken).toContainText('One office: Manchester contact centre - second floor annex');
  const sophie = offices.locator('.pax-row', { hasText: 'Sophie Wilson' });
  await expect(sophie).toContainText('The people in Support, not an office of their own');
  await expect(
    offices.getByRole('button', { name: 'Change which offices Dennis Ritchie covers' }),
  ).toHaveCount(0);
});

test('offices that only the owner covers are named, and disappear once covered', async ({
  page,
}) => {
  await open(page);
  const offices = page.getByTestId('office-coverage-card');
  const gap = offices.locator('.pax-row', { hasText: 'Offices only the account owner covers' });
  await expect(gap).toContainText('Head office');
  await expect(gap).toContainText('Remote (US East)');
  await expect(gap).not.toContainText('Manchester');
});

test('a company-wide administrator covers every office', async ({ page }) => {
  await open(page, { level: 'company', location_uuids: [], group_uuids: [] });
  const offices = page.getByTestId('office-coverage-card');
  await expect(offices.locator('.pax-row', { hasText: 'Radia Perlman' })).toContainText(
    'Every office (3)',
  );
  await expect(offices.getByText('Every office has an administrator')).toBeVisible();
});

test('Change in the office card opens the real editor and saves the offices', async ({ page }) => {
  const saved = await open(page);
  await page
    .getByTestId('office-coverage-card')
    .getByRole('button', { name: 'Change which offices Ken Thompson covers' })
    .click();
  const editor = page.getByTestId('admin-scope-editor');
  await expect(editor.getByRole('heading', { name: 'How far Ken Thompson reaches' })).toBeVisible();
  await editor.getByRole('checkbox').first().click();
  await editor.getByRole('button', { name: 'Save scope' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0].url).toBe(`/api/person/scope/${KEN}`);
  expect(saved[0].body.level).toBe('location');
  expect(saved[0].body.location_uuids).toEqual(expect.arrayContaining(['site-1', 'site-2']));
});
