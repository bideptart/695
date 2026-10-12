import { test, expect } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/* Journey 4 of 6: set a company rule, and see a person blocked by it.
   Two halves, and the second is the point: the company locks the voicemail
   greeting, and the person's own Greetings screen can no longer edit theirs and
   says why.

   HONEST NOTE ON "who locked it": the product names the COMPANY, not the
   person. The chip reads "Set by your company" and its hover carries the full
   sentence from src/lib/company-policy.ts:52. There is no name anywhere in this
   path today - the company-settings response does carry updated_by_name, and
   nothing renders it - so this test asserts what is really there. */
const COMPANY_LOCK_WORDING = 'Set by your company, so you cannot change it here.';

test('an admin saves the company greeting rule', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await page.goto('/admin-settings/company/greetings');

  /* Company Rules prototype (12 Oct 2026): one "Save settings" in the page
     header, enabled once something has changed. The edit: switch the voicemail
     message on (the recording chooser opens; closed unused) and off again,
     which clears its recording exactly as the old switch did. */
  await expect(page.getByRole('heading', { name: 'Greetings', level: 2 })).toBeVisible();
  const vm = page.getByRole('switch', { name: 'Voicemail message on or off' });
  await vm.click();
  await page.getByRole('dialog', { name: /Choose recording/ }).getByRole('button', { name: 'Cancel' }).click();
  await vm.click();
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();

  await expect.poll(() => api.count('/api/tenant/user/company-settings/save'), { timeout: 20_000 }).toBeGreaterThan(0);
  const body = api.lastBody('/api/tenant/user/company-settings/save');
  expect(body).toMatchObject({ section: 'greetings' });
  expect(typeof (body as any).version).toBe('number');
});

test('a person cannot edit a greeting their company has locked, and is told why', async ({ page }) => {
  await mockApi(page, { lockVoicemailGreeting: true });
  await signedIn(page);
  await page.goto('/admin-settings/account/greetings');

  /* The personal Greetings screen (My Account redesign, 3 Oct 2026) titles
     each slot instead of asking "Do you want to add …?"; the switch keeps its id. */
  await expect(page.getByText('Voicemail message', { exact: true })).toBeVisible();
  await expect(page.locator('#switch-voicemail')).toBeVisible();
  await expect(page.locator('#switch-voicemail')).toBeDisabled();

  const chip = page.getByRole('button', { name: 'Set by your company' });
  await expect(chip).toBeVisible();
  await chip.hover();
  await expect(page.getByText(COMPANY_LOCK_WORDING).first()).toBeVisible();
});

test('CONTROL: the same screen with no company lock is editable', async ({ page }) => {
  // Without this the test above proves nothing - a switch can be disabled for
  // any number of reasons, and a chip can be on the page permanently.
  await mockApi(page, { lockVoicemailGreeting: false });
  await signedIn(page);
  await page.goto('/admin-settings/account/greetings');

  /* The personal Greetings screen (My Account redesign, 3 Oct 2026) titles
     each slot instead of asking "Do you want to add …?"; the switch keeps its id. */
  await expect(page.getByText('Voicemail message', { exact: true })).toBeVisible();
  await expect(page.locator('#switch-voicemail')).toBeVisible();
  await expect(page.locator('#switch-voicemail')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Set by your company' })).toHaveCount(0);
});
