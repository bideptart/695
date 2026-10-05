import { expect, test, type Page } from '@playwright/test';
import { FAX_LINE, mockApi, signedIn } from './support/api-mock';

/*
 * When a session ends, the signed-in screen goes with it.
 *
 * A session ends under somebody when the server answers 401 (and when the idle
 * timeout fires, or the device is signed out from elsewhere - all three raise
 * the same event). The portal used to answer by drawing a dialog over the
 * screen that was open, on a half-transparent backdrop. On the Inbox that left
 * fax numbers, names and links to documents in the page - readable through the
 * dimming, and in the DOM - until somebody pressed Okay.
 *
 * Now the screens are taken off the page first and the notice is shown in
 * their place.
 */

/* Everything on the fax screen that says something about somebody. */
const SENSITIVE = '.mcm-row, [data-testid="fax-doc-name"], [data-testid="fax-status"], a[href*="/api/media/"]';

const openAFaxConversation = async (page: Page) => {
  await mockApi(page, { fax: { threads: 6, faxesPerThread: 4 } });
  /* What is on the page one turn after the session-ended event: a timer is
     behind every microtask, so this runs after the screens should be gone and
     before anybody could have pressed anything. */
  await page.addInitScript((selector) => {
    window.addEventListener('unauthorized-session', () => {
      window.setTimeout(() => {
        (window as any).__leftOnThePage = document.querySelectorAll(selector).length;
        (window as any).__noticeUp = Boolean(document.querySelector('[data-testid="session-ended"]'));
      }, 0);
    });
  }, SENSITIVE);
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await page.locator('.mcm-row').first().click();
  await expect(page.getByTestId('fax-doc-name').first()).toBeVisible();
};

const everythingAnswers401 = (page: Page) =>
  page.route('**/api/**', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Unauthorized' }) }),
  );

test('after a 401 no fax row, document name or document link is left in the page, and the notice stands in their place', async ({ page }) => {
  await openAFaxConversation(page);

  /* The screen as it is while the session is good: rows, names, links. */
  expect(await page.locator('.mcm-row').count()).toBeGreaterThan(1);
  expect(await page.locator('a[href*="/api/media/"]').count()).toBeGreaterThan(0);
  const line = FAX_LINE.slice(2, 5);
  await expect(page.locator('body')).toContainText(line);

  /* The session ends: the next thing the page asks for is answered 401. */
  await everythingAnswers401(page);
  await page.locator('.mcm-row').nth(1).click();

  const notice = page.getByTestId('session-ended');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Session Terminated');
  await expect(notice).toContainText('Your session has been terminated or has expired.');

  /* Gone from the page - not hidden behind something. */
  await expect(page.locator(SENSITIVE)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ada Lovelace' })).toHaveCount(0);
  const words = await page.locator('body').innerText();
  expect(words).not.toMatch(/\+?1?\d{10}/);
  expect(words).not.toContain('document-');
  expect(words).not.toContain('Ada Lovelace');
  expect(await page.content()).not.toContain('/api/media/');

  /* And gone at once: one turn after the event the screens were already off
     the page and the notice was up. */
  expect(await page.evaluate(() => (window as any).__leftOnThePage)).toBe(0);
  expect(await page.evaluate(() => (window as any).__noticeUp)).toBe(true);

  /* The session is gone from the browser as well as from the page. */
  expect(await page.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBeNull();
});

test('what the portal stored for the person is forgotten when the session ends, without waiting for Okay', async ({ page }) => {
  await openAFaxConversation(page);
  await page.evaluate(() => {
    window.localStorage.setItem('floatchat.messenger.conversationListFilters', '{"inbox":"7"}');
    window.localStorage.setItem('mcm-theme', 'dark');
    window.sessionStorage.setItem('a-draft', 'half a message');
  });

  await everythingAnswers401(page);
  await page.locator('.mcm-row').nth(1).click();
  await expect(page.getByTestId('session-ended')).toBeVisible();

  const left = await page.evaluate(() => ({
    filters: window.localStorage.getItem('floatchat.messenger.conversationListFilters'),
    draft: window.sessionStorage.getItem('a-draft'),
    theme: window.localStorage.getItem('mcm-theme'),
  }));
  expect(left).toEqual({ filters: null, draft: null, theme: 'dark' });
});

test('Okay leads to the sign-in page', async ({ page }) => {
  await openAFaxConversation(page);
  await everythingAnswers401(page);
  await page.locator('.mcm-row').nth(1).click();
  await expect(page.getByTestId('session-ended')).toBeVisible();

  /* The server is back, as it is for somebody signing in again. */
  await page.unroute('**/api/**');
  await mockApi(page);
  await page.getByRole('button', { name: 'Okay' }).click();
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('session-ended')).toHaveCount(0);
});

test('a stale session found on opening the portal goes to the sign-in page as before, with no notice about a screen nobody saw', async ({ page }) => {
  await mockApi(page);
  await signedIn(page);
  /* The token is no longer good: the server will not say who it belongs to.
     (What the sign-in page itself asks for is still answered.) */
  await page.route('**/api/user/info', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Unauthorized' }) }),
  );
  await page.goto('/inbox');

  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('session-ended')).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBeNull();
});
