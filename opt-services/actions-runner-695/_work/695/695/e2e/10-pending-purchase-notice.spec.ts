import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * What Numbers says about a number that was paid for and has not arrived.
 *
 * The browser knows three things: the checkout was told the payment was
 * authorized, how long ago, and that the number is not in the inventory. On
 * 1 Oct 2026 the strip went further - "the authorization is cancelled and your
 * card is not charged" - about an order whose card HAD been charged and whose
 * number was live at the carrier. Somebody reading that buys the number again.
 *
 * So these read the strip as a customer would, and check it says what to do
 * and claims nothing it cannot see.
 */

const NUMBER = '+16146359495';
/* The key and shape lib/pending-number-purchases.ts writes at checkout. */
const STORE = 'mcm.pendingNumberPurchases.v1';

const openNumbersWithPending = async (page: Page, minutesAgo: number) => {
  /* No numbers in the mocked inventory, so the purchase stays pending. */
  await mockApi(page, { fax: {} });
  await signedIn(page);
  await page.evaluate(
    ([key, number, ago]) => {
      window.localStorage.setItem(
        key,
        JSON.stringify([{ didNumber: number, startedAt: Date.now() - Number(ago) * 60_000, isFax: true }]),
      );
    },
    [STORE, NUMBER, String(minutesAgo)],
  );
  await page.goto('/admin-settings/numbers/all');
};

test('a purchase that has taken too long says it is unconfirmed, and nothing about the card being safe', async ({ page }) => {
  await openNumbersWithPending(page, 25);

  const strip = page.getByTestId('pending-purchase');
  await expect(strip).toHaveAttribute('data-status', 'unconfirmed');
  await expect(strip).toContainText(NUMBER);
  await expect(strip).toContainText('Not confirmed');

  /* The four things that are true whichever way the order went. */
  await expect(strip).toContainText('We could not confirm this order');
  await expect(strip).toContainText('Your card may have been charged');
  await expect(strip).toContainText('Do not buy this number again');
  await expect(strip).toContainText(`contact support and quote ${NUMBER}`);

  /* And none of what it used to assert. */
  await expect(strip).not.toContainText('not charged');
  await expect(strip).not.toContainText('cancelled');
  await expect(strip).not.toContainText('Paid for');
});

test('a purchase still inside its time says it is being set up, and does not send anyone to support', async ({ page }) => {
  await openNumbersWithPending(page, 1);

  const strip = page.getByTestId('pending-purchase');
  await expect(strip).toHaveAttribute('data-status', 'provisioning');
  await expect(strip).toContainText('Setting up');
  await expect(strip).toContainText('Payment authorized');
  await expect(strip).toContainText('it should appear in the list below');
  await expect(strip).not.toContainText('support');
  await expect(strip).not.toContainText('charged');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('the unconfirmed notice wraps inside the page instead of widening it', async ({ page }) => {
    await openNumbersWithPending(page, 25);
    const strip = page.getByTestId('pending-purchase');
    await expect(strip).toContainText('Do not buy this number again');

    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    expect(overflow).toBe(0);
    /* The strip itself is no wider than the window it sits in. */
    const box = await strip.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360 + 1).toBe(true);
  });
});
