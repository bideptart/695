import { test, expect, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/* Stripe test and live per company (server patch apply-stripe-modes.sh).
 *
 * The organisation answers one publishable key for everybody before sign-in.
 * Signed in, /api/user/info says which mode the company pays in and gives its
 * own publishable key: Stripe is loaded with THAT key. Nothing on screen
 * changes. A server without the patch sends no `stripe`: the organisation's
 * key is used, as before.
 *
 * Stripe.js itself is a stand-in here that records the key it was given. */

const ORG_KEY = 'pk_test_e2e0000000000000000000000';

const fakeStripe = async (page: Page) => {
  await page.route('https://js.stripe.com/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        window.__stripeKeys = [];
        window.Stripe = function (key) {
          window.__stripeKeys.push(key);
          var element = { mount: function () {}, unmount: function () {}, destroy: function () {}, on: function () {}, off: function () {}, update: function () {}, focus: function () {}, blur: function () {}, clear: function () {} };
          return {
            elements: function () { return { create: function () { return element; }, getElement: function () { return null; }, update: function () {}, fetchUpdates: function () { return Promise.resolve({}); }, on: function () {} }; },
            registerAppInfo: function () {},
            _registerWrapper: function () {},
          };
        };
        window.Stripe.version = 3;
      `,
    }),
  );
};

const keysLoaded = (page: Page) => page.evaluate(() => (window as unknown as { __stripeKeys?: string[] }).__stripeKeys || []);
/* Stripe may be started more than once while the first page loads (the
   provider renders again as lazy pages arrive; that is as before). What
   matters is WHICH key: every start must be with this one. */
const onlyKey = async (page: Page, key: string) => {
  await expect.poll(async () => (await keysLoaded(page)).length).toBeGreaterThan(0);
  expect(new Set(await keysLoaded(page))).toEqual(new Set([key]));
};

test('a company in live mode: never the organisation\'s test key (on this test host, localhost, the live key is refused too, as before)', async ({ page }) => {
  await fakeStripe(page);
  const refusals: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') refusals.push(message.text()); });
  await mockApi(page, { companyStripe: { mode: 'live', publish_key: 'pk_live_51company0000000000000' } });
  await signedIn(page);
  await page.goto('/dashboard');
  await expect.poll(() => refusals.some((text) => /refusing a live Stripe key on localhost/.test(text))).toBe(true);
  await page.waitForTimeout(1500);
  expect(await keysLoaded(page)).toEqual([]);
});

test('a company in test mode: Stripe is loaded with its own test key, not the organisation\'s', async ({ page }) => {
  await fakeStripe(page);
  await mockApi(page, { companyStripe: { mode: 'test', publish_key: 'pk_test_51company0000000000000' } });
  await signedIn(page);
  await page.goto('/dashboard');
  await onlyKey(page, 'pk_test_51company0000000000000');
});

test('a key that does not match its mode is not trusted: the organisation\'s key is used', async ({ page }) => {
  await fakeStripe(page);
  await mockApi(page, { companyStripe: { mode: 'live', publish_key: 'pk_test_51mismatch000000000000' } });
  await signedIn(page);
  await page.goto('/dashboard');
  await onlyKey(page, ORG_KEY);
});

test('a server without the patch: the organisation\'s key, as before, and nothing said', async ({ page }) => {
  await fakeStripe(page);
  await mockApi(page, {});
  await signedIn(page);
  await page.goto('/dashboard');
  await onlyKey(page, ORG_KEY);
});

test('signed out: the organisation\'s key straight away', async ({ page }) => {
  await fakeStripe(page);
  await mockApi(page, {});
  await page.goto('/login');
  await onlyKey(page, ORG_KEY);
});
