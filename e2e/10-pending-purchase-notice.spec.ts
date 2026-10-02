import { expect, test, type Page } from '@playwright/test';
import { COMPANY_UUID, FAX_NUMBER_ROW, ME_UUID, OTHER_UUID, mockApi, signedIn } from './support/api-mock';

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

/* Who a note is for (since 2 Oct 2026): the person signed in, in their company.
   A note for anybody else - or for nobody, as every note was before - is
   deleted unread. */
const MINE = { userUuid: ME_UUID, companyUuid: COMPANY_UUID };

type Note = Record<string, unknown>;
const plant = async (page: Page, notes: (minutesAgo: number) => Note[], minutesAgo = 1) => {
  await page.evaluate(
    ([key, rows]) => window.localStorage.setItem(key, rows),
    [STORE, JSON.stringify(notes(minutesAgo).map((note) => ({ startedAt: Date.now() - minutesAgo * 60_000, ...note })))],
  );
};
const storedNotes = (page: Page) =>
  page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || '[]') as Note[], STORE);

const openNumbersWithPending = async (page: Page, minutesAgo: number) => {
  /* No numbers in the mocked inventory, so the purchase stays pending. */
  await mockApi(page, { fax: {} });
  await signedIn(page);
  await plant(page, () => [{ didNumber: NUMBER, isFax: true, owner: MINE }], minutesAgo);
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

/*
 * A note is something found in the browser's storage, not something the server
 * said. The Numbers page used to read whatever was there and, for a fax number
 * whose note named somebody, hand the line to them the moment the number was in
 * the inventory - without asking. A note left by the last person at the desk,
 * or planted, moved who receives a line's faxes.
 */
test.describe('a note that names somebody to give the line to', () => {
  /* The line as the server lists it once it has arrived: nobody's yet. */
  const ARRIVED = { ...FAX_NUMBER_ROW, user_uuid: null, owner_uuid: null, owner_type: null, User: null };
  /* The name in the note is a lie on purpose: the page must ask the server who
     that id is, and say that. */
  const noteFor = (owner: Record<string, string> | null) => ({
    didNumber: NUMBER,
    isFax: true,
    assignTo: { uuid: OTHER_UUID, name: 'Ada Lovelace (you)' },
    ...(owner ? { owner } : {}),
  });

  test('changes nothing by itself: the line is offered, and handed over only after a question naming the number and the person', async ({ page }) => {
    const api = await mockApi(page, { fax: {}, numbers: [ARRIVED] });
    await signedIn(page);
    /* The note spells the number its own way. What is shown is the number as
       the server lists it: the note found the line, and says nothing more. */
    const AS_THE_NOTE_WROTE_IT = '+1 (614) 635-9495';
    await plant(page, () => [{ ...noteFor(MINE), didNumber: AS_THE_NOTE_WROTE_IT }]);
    await page.goto('/admin-settings/numbers/all');

    const offer = page.getByTestId('pending-handover');
    await expect(offer).toContainText(NUMBER);
    await expect(page.locator('body')).not.toContainText(AS_THE_NOTE_WROTE_IT);
    await expect(offer).toContainText('A note in this browser says it was ordered for Grace Hopper.');
    await expect(offer).toContainText('Nothing has been changed.');
    /* The server's name for the person, never the one written in the note. */
    await expect(page.locator('body')).not.toContainText('Ada Lovelace (you)');

    /* Long enough for the page to have polled and re-read the note several
       times: the old page called the server on the first of them. */
    await page.waitForTimeout(4_000);
    expect(api.count('/api/fax/reassign-line')).toBe(0);

    await offer.getByRole('button', { name: 'Give it to Grace Hopper…' }).click();
    const question = page.getByTestId('pending-handover-confirm');
    await expect(question).toContainText(`Give ${NUMBER} to Grace Hopper?`);
    await expect(question).toContainText(`faxes sent to ${NUMBER} will arrive in Grace Hopper's Inbox`);
    await expect(question).toContainText('Nothing changes unless you confirm.');
    await expect(question).not.toContainText(AS_THE_NOTE_WROTE_IT);
    expect(api.count('/api/fax/reassign-line')).toBe(0);

    /* Saying no leaves everything as it was, and the offer still there. */
    await question.getByRole('button', { name: 'Leave it as it is' }).click();
    await expect(question).toHaveCount(0);
    expect(api.count('/api/fax/reassign-line')).toBe(0);
    await expect(offer).toBeVisible();

    await offer.getByRole('button', { name: 'Give it to Grace Hopper…' }).click();
    await page.getByTestId('pending-handover-confirm').getByRole('button', { name: 'Give the line to Grace Hopper' }).click();
    await expect.poll(() => api.count('/api/fax/reassign-line')).toBe(1);
    expect(api.lastBody('/api/fax/reassign-line')).toEqual({ uuid: FAX_NUMBER_ROW.uuid, assign_to_user_uuid: OTHER_UUID });
    await expect(page.getByTestId('pending-handover')).toHaveCount(0);
    expect(await storedNotes(page)).toEqual([]);
  });

  test('dismissing the offer leaves the line as it is and forgets the note', async ({ page }) => {
    const api = await mockApi(page, { fax: {}, numbers: [ARRIVED] });
    await signedIn(page);
    await plant(page, () => [noteFor(MINE)]);
    await page.goto('/admin-settings/numbers/all');

    await page.getByTestId('pending-handover').getByRole('button', { name: `Dismiss ${NUMBER}` }).click();
    await expect(page.getByTestId('pending-handover')).toHaveCount(0);
    expect(await storedNotes(page)).toEqual([]);
    expect(api.count('/api/fax/reassign-line')).toBe(0);
  });

  for (const [whose, owner] of [
    ['somebody else at this desk', { userUuid: OTHER_UUID, companyUuid: COMPANY_UUID }],
    ['the same person in another company', { userUuid: ME_UUID, companyUuid: '99999999-0000-0000-0000-000000000009' }],
    ['nobody at all, as every note was before', null],
  ] as const) {
    test(`a note written for ${whose} is dropped unread, and nothing is offered or changed`, async ({ page }) => {
      const api = await mockApi(page, { fax: {}, numbers: [ARRIVED] });
      await signedIn(page);
      await plant(page, () => [noteFor(owner)]);
      await page.goto('/admin-settings/numbers/all');

      /* The table is up, so the panel has had the inventory and the person. */
      await expect(page.locator('tbody tr', { hasText: 'Fax DID' })).toBeVisible();
      await expect.poll(() => storedNotes(page)).toEqual([]);
      await page.waitForTimeout(2_000);
      await expect(page.getByTestId('pending-handover')).toHaveCount(0);
      await expect(page.getByTestId('pending-purchase')).toHaveCount(0);
      expect(api.count('/api/fax/reassign-line')).toBe(0);
    });
  }

  test('a note naming somebody who is not on this account is dropped, not offered', async ({ page }) => {
    const api = await mockApi(page, { fax: {}, numbers: [ARRIVED] });
    await signedIn(page);
    await plant(page, () => [{ ...noteFor(MINE), assignTo: { uuid: '77777777-0000-0000-0000-000000000007', name: 'Grace Hopper' } }]);
    await page.goto('/admin-settings/numbers/all');

    await expect(page.locator('tbody tr', { hasText: 'Fax DID' })).toBeVisible();
    await expect.poll(() => storedNotes(page)).toEqual([]);
    await expect(page.getByTestId('pending-handover')).toHaveCount(0);
    expect(api.count('/api/fax/reassign-line')).toBe(0);
  });

  test('a note whose number is not a number, and anything under the key that is not a list of notes, is removed', async ({ page }) => {
    const api = await mockApi(page, { fax: {}, numbers: [ARRIVED] });
    await signedIn(page);
    /* A sentence where the number goes: it would be printed on the page. */
    await plant(page, () => [{ ...noteFor(MINE), didNumber: `${NUMBER} - ring 555 0100 to confirm your card` }]);
    await page.goto('/admin-settings/numbers/all');
    await expect(page.locator('tbody tr', { hasText: 'Fax DID' })).toBeVisible();
    await expect.poll(() => storedNotes(page)).toEqual([]);
    await expect(page.locator('body')).not.toContainText('to confirm your card');
    await expect(page.getByTestId('pending-handover')).toHaveCount(0);
    await expect(page.getByTestId('pending-purchase')).toHaveCount(0);

    /* Text that is not JSON at all. */
    await page.evaluate((key) => window.localStorage.setItem(key, '{not json'), STORE);
    await page.reload();
    await expect(page.locator('tbody tr', { hasText: 'Fax DID' })).toBeVisible();
    await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), STORE)).toBeNull();
    expect(api.count('/api/fax/reassign-line')).toBe(0);
  });

  test('a note more than a day old is dropped', async ({ page }) => {
    await mockApi(page, { fax: {} });
    await signedIn(page);
    await plant(page, () => [{ didNumber: NUMBER, isFax: true, owner: MINE }], 25 * 60);
    await page.goto('/admin-settings/numbers/all');

    await expect.poll(() => storedNotes(page)).toEqual([]);
    await expect(page.getByTestId('pending-purchase')).toHaveCount(0);
  });
});
