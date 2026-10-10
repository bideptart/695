import { test, expect } from '@playwright/test';
import { mockApi, signedIn, refusal } from './support/api-mock';

/* Journey 5 of 6: set your own voicemail.
   Each greeting row's switch carries its own id (src/components/common-greetings
   /index.tsx: `switch-${name}`), so the voicemail one can be named rather than
   counted. */
const VOICEMAIL_SWITCH = '#switch-voicemail';

const openMyGreetings = async (page: import('@playwright/test').Page) => {
  await page.goto('/admin-settings/account/greetings');
  /* The personal Greetings screen (My Account redesign, 3 Oct 2026) titles
     each slot instead of asking "Do you want to add …?"; the switch keeps its id. */
  await expect(page.getByText('Voicemail message', { exact: true })).toBeVisible();
  await expect(page.locator('#switch-voicemail')).toBeVisible();
};

test('saves my own voicemail greeting', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await openMyGreetings(page);

  await page.locator(VOICEMAIL_SWITCH).click();
  await page.getByRole('button', { name: 'Save greetings' }).click();

  await expect.poll(() => api.count('/api/update-user-setting'), { timeout: 20_000 }).toBe(1);
  const body = api.lastBody('/api/update-user-setting');
  expect(body).toMatchObject({ key: 'greetings' });
  expect(Object.keys((body as any).value)).toEqual(
    expect.arrayContaining(['welcome', 'voicemail', 'hold', 'ring_tone']),
  );
});

test('shows the server refusal when the save is not allowed', async ({ page }) => {
  const message = 'Your permissions could not be checked, so this was not allowed. Please try again.';
  const api = await mockApi(page, { refuse: { '/api/update-user-setting': refusal(message) } });
  await signedIn(page);
  await openMyGreetings(page);

  await page.locator(VOICEMAIL_SWITCH).click();
  await page.getByRole('button', { name: 'Save greetings' }).click();

  await expect.poll(() => api.count('/api/update-user-setting'), { timeout: 20_000 }).toBe(1);
  await expect(page.getByText(message).first()).toBeVisible();
});
