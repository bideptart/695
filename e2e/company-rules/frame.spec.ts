import { test, expect } from '@playwright/test';
import { mockApi, signedIn } from '../support/api-mock';

/* The Company Rules frame (owner's prototype, 12 Oct 2026): three areas, each
   showing only its own tabs; one Save settings for the whole area; a prompt
   before leaving a tab with edits; settings search. Duty policy is the section
   these checks edit because its save is two plain requests. */

const SAVE = '/api/tenant/user/company-settings/save';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('the areas show only their own tabs', async ({ page }) => {
  await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/phone-rules');

  await expect(page.getByRole('heading', { name: 'Company Rules', level: 1 })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Company Rules sections' });
  await expect(tabs.getByRole('link', { name: 'Phone Rules' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(tabs.getByRole('link', { name: 'Security' })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Administration' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/company\/security$/);
  await expect(tabs.getByRole('link', { name: 'Desk Phones' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Phone Rules' })).toHaveCount(0);

  /* Back to the area last open: Calls returns to Phone rules, not its first tab by accident. */
  await page.getByRole('radio', { name: 'Calls & communication' }).click();
  await expect(page).toHaveURL(/\/phone-rules$/);
});

test('Save settings is the only save, and sends what the section always sent', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/duty-policy');

  const save = page.getByRole('button', { name: 'Save settings' });
  await expect(save).toBeDisabled();
  await expect(page.getByText('No unsaved changes')).toBeVisible();

  await page.getByRole('switch', { name: 'Supervisors may change an agent’s duty' }).click();
  await expect(page.getByRole('button', { name: /Unsaved changes/ })).toBeVisible();
  await expect(save).toBeEnabled();

  /* The review drawer lists the change, before and after. */
  await page.getByRole('button', { name: /Unsaved changes/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Review changes' });
  await expect(drawer.getByText('Supervisors may change an agent’s duty')).toBeVisible();
  await drawer.getByRole('button', { name: 'Save settings' }).click();

  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(api.lastBody(SAVE)).toMatchObject({
    section: 'duty_policy',
    settings: {
      schema_version: 1,
      lock_own_status: false,
      supervisor_may_change_duty: true,
      idle_signout_minutes: 0,
    },
  });
});

test('Discard puts the section back', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/duty-policy');

  const sw = page.getByRole('switch', { name: 'Agents may change their own duty' });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
  expect(api.count(SAVE)).toBe(0);
});

test('leaving a tab with edits asks first', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/duty-policy');

  await page.getByRole('switch', { name: 'Supervisors may change an agent’s duty' }).click();
  await page
    .getByRole('navigation', { name: 'Company Rules sections' })
    .getByRole('link', { name: 'Alerts' })
    .click();

  const ask = page.getByRole('dialog', { name: 'Unsaved changes' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Continue editing' }).click();
  await expect(page).toHaveURL(/duty-policy$/);
  await expect(
    page.getByRole('switch', { name: 'Supervisors may change an agent’s duty' }),
  ).toHaveAttribute('aria-checked', 'true');

  /* Save changes saves, then goes where the admin was heading. */
  await page
    .getByRole('navigation', { name: 'Company Rules sections' })
    .getByRole('link', { name: 'Alerts' })
    .click();
  await ask.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/alerts$/);
  expect(api.lastBody(SAVE)).toMatchObject({
    section: 'duty_policy',
    settings: { supervisor_may_change_duty: true },
  });
});

test('leaving with Discard changes sends nothing', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/duty-policy');
  await page.getByRole('switch', { name: 'Supervisors may change an agent’s duty' }).click();
  await page
    .getByRole('navigation', { name: 'Company Rules sections' })
    .getByRole('link', { name: 'Break Reasons' })
    .click();
  await page
    .getByRole('dialog', { name: 'Unsaved changes' })
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect(page).toHaveURL(/\/break-reasons$/);
  expect(api.count(SAVE)).toBe(0);
});

test('settings search opens the tab at the setting', async ({ page }) => {
  await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/phone-rules');

  const search = page.getByRole('combobox', { name: 'Search settings' });
  await search.fill('idle agent');
  await page.getByRole('option', { name: /Sign out an idle agent/ }).click();
  await expect(page).toHaveURL(/\/duty-policy$/);
  await expect(page.locator('[data-setting="duty-signout"]')).toBeInViewport();

  await search.fill('zzzz');
  await expect(page.getByText('No settings match “zzzz”')).toBeVisible();
});

test('"On this page" and search scroll only the panel, never the page around it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1745, height: 790 });
  await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/phone-rules');

  /* Every scrollable box outside the Company Rules panel must stay at 0. */
  const outerScroll = () =>
    page.evaluate(() => {
      let moved = 0;
      let el = document.querySelector('.cr-scroll')?.parentElement ?? null;
      while (el) {
        moved += el.scrollTop;
        el = el.parentElement;
      }
      return moved + window.scrollY;
    });

  const rail = page.getByRole('navigation', { name: 'On this page' });
  await rail.getByRole('link', { name: 'Call supervision policy' }).click();
  await expect(page.locator('[data-setting="supervision"]')).toBeInViewport();
  await expect(page.getByRole('heading', { name: 'Company Rules', level: 1 })).toBeInViewport();
  expect(await outerScroll()).toBe(0);

  await rail.getByRole('link', { name: 'Opening hours' }).click();
  await expect(page.locator('[data-setting="hours"]')).toBeInViewport();
  expect(await outerScroll()).toBe(0);

  await page.getByRole('combobox', { name: 'Search settings' }).fill('voicemail card');
  await page.getByRole('option', { name: /Voicemail card/ }).click();
  await expect(page.locator('[data-setting="voicemail"]')).toBeInViewport();
  expect(await outerScroll()).toBe(0);
});
