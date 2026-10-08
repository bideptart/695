import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, SESSION_UUID, mockApi, refusal, signedIn } from './support/api-mock';

/*
 * Sign-out, from the server's side of it.
 *
 * 06 checks that the server is told and the browser forgets. These check the
 * two things that decide whether that is worth anything:
 *
 *   what is sent is what POST /api/logout accepts for ending ONE session - its
 *   validator wants type, user_uuid and, for "single", the session row itself;
 *
 *   a server that refuses, or never answers, does not keep anybody signed in.
 *   Somebody leaving a shared desk leaves, whatever the API is doing.
 */

const token = (page: Page) => page.evaluate(() => window.localStorage.getItem('ucaas-public-token'));

const pressSignOut = async (page: Page) => {
  await page.goto('/dashboard');
  const avatar = page.getByRole('button', { name: 'Ada Lovelace' });
  await expect(avatar).toBeVisible();
  await avatar.click();
  await page.getByText('Sign out', { exact: true }).click();
};

test('sign-out names this session and this person, and nothing wider', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await pressSignOut(page);

  await expect.poll(() => api.count('/api/logout'), { timeout: 20_000 }).toBe(1);
  expect(api.lastBody('/api/logout')).toEqual({
    type: 'single',
    user_uuid: ME_UUID,
    device_securities: [SESSION_UUID],
  });
  await expect.poll(() => token(page), { timeout: 20_000 }).toBeNull();
});

test('a server that refuses the sign-out does not keep the person signed in', async ({ page }) => {
  const api = await mockApi(page, {
    refuse: { '/api/logout': refusal('The session service is unavailable.', undefined, 500) },
  });
  await signedIn(page);
  await pressSignOut(page);

  /* It was asked - the refusal is the server's, not a call that was skipped. */
  await expect.poll(() => api.count('/api/logout'), { timeout: 20_000 }).toBe(1);
  await expect.poll(() => token(page), { timeout: 20_000 }).toBeNull();
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
});

test('a server that never answers is waited for briefly, then the person is signed out anyway', async ({ page }) => {
  await mockApi(page);
  /* Registered after the mock, so it wins for this one path: the request is
     taken and never answered, which is what a hung API looks like. */
  let asked = 0;
  await page.route('**/api/logout', () => {
    asked += 1;
  });
  await signedIn(page);
  await pressSignOut(page);

  /* Still signed in a moment later: the server is being given its chance, and
     the token it needs has not been thrown away underneath the request. */
  await expect.poll(() => asked, { timeout: 5_000 }).toBe(1);
  expect(await token(page)).not.toBeNull();

  /* And gone once the bounded wait (four seconds) is up. */
  await expect.poll(() => token(page), { timeout: 15_000 }).toBeNull();
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
  expect(asked).toBe(1);
});
